import { test } from 'node:test'
import assert from 'node:assert/strict'
import { creerMoteur, chercher } from '../providers/gtfs.js'
import { minuitParis, origineJourGtfs, jourVise } from '../temps.js'
import { horaireParDefaut, heureDate } from '../../src/data.js'
import { classer, expliquerChoix } from '../../src/ia.js'

// Réseau minimal inventé pour tester le calcul : A -(métro R1)-> B -> C -(bus R2)-> D, et un bus lent direct A -> D (R3)
const JOUR = '20261103'
const hh = (s) => `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:00`
const MIN = 60

function reseau() {
  const stops = ['stop_id,stop_name,stop_lat,stop_lon,location_type', 'A,Alpha,50.630,3.060,0', 'B,Bravo,50.640,3.060,0', 'C,Charlie,50.650,3.060,0', 'D,Delta,50.660,3.060,0']
  const routes = ['route_id,route_short_name,route_type', 'R1,1,1', 'R2,2,3', 'R3,3,3']
  const trips = ['route_id,service_id,trip_id,trip_headsign']
  const st = ['trip_id,arrival_time,departure_time,stop_id,stop_sequence']
  const ajouterCourse = (route, id, arrets) => {
    trips.push(`${route},S1,${id},Terminus`)
    arrets.forEach(([stop, t], i) => st.push(`${id},${hh(t)},${hh(t)},${stop},${i + 1}`))
  }
  for (let t = 8 * 3600 + 10 * MIN; t <= 10 * 3600; t += 10 * MIN) {
    ajouterCourse('R1', `R1-${t}`, [['A', t], ['B', t + 5 * MIN], ['C', t + 10 * MIN]])
    ajouterCourse('R2', `R2-${t}`, [['C', t + 12 * MIN], ['D', t + 17 * MIN]])
  }
  for (const t of [8 * 3600 + 15 * MIN, 8 * 3600 + 45 * MIN, 9 * 3600 + 15 * MIN]) ajouterCourse('R3', `R3-${t}`, [['A', t], ['D', t + 40 * MIN]])
  return creerMoteur({
    stops: stops.join('\n'), routes: routes.join('\n'), trips: trips.join('\n'), stop_times: st.join('\n'),
    calendar_dates: ['service_id,date,exception_type', `S1,${JOUR},1`].join('\n'), calendar: null,
  })
}

const MAINTENANT = new Date('2026-11-03T07:00:00Z') // 08:00 à Paris
const demande = (extra = {}) => ({ origine: 'stop:alpha', destination: 'stop:delta', arriveBySec: 9 * 3600 + 30 * MIN, maintenant: MAINTENANT, ...extra })
const epoch = (secondes) => String(Math.round(minuitParis(JOUR) / 1000) + secondes)
const flux = (entites, at = MAINTENANT.getTime()) => ({ header: { timestamp: at / 1000 }, entity: entites })
const retard = (tripId, depart, minutes) => ({ tripUpdate: { trip: { tripId }, stopTimeUpdate: [{ stopSequence: 1, departure: { time: epoch(depart + minutes * MIN) } }] } })

test('trouve un trajet avec correspondance et des horaires cohérents', () => {
  const r = chercher(reseau(), demande())
  assert.equal(r.erreur, undefined)
  const j = r.journeys[0]
  assert.deepEqual(j.legs.filter((l) => l.mode !== 'marche').map((l) => l.mode), ['metro', 'bus'])
  assert.equal(j.transfers, 1)
  assert.ok(j.durationMin >= 15 && j.durationMin <= 25, 'durée : ' + j.durationMin)
  assert.ok(j.arrivalMin <= 9 * 60 + 30, 'arrive avant l’heure voulue')
  assert.equal(r.disruption, null)
})

test('propose aussi un trajet différent (bus direct) comme alternative', () => {
  const r = chercher(reseau(), demande())
  const lignes = r.journeys.map((j) => j.legs.filter((l) => l.mode !== 'marche').map((l) => l.label).join('+'))
  assert.ok(lignes.some((l) => l.includes('Bus 3')), 'le bus direct R3 doit apparaître : ' + lignes.join(' | '))
})

test('respecte les modes choisis dans le calcul et pendant une perturbation', () => {
  const m = reseau()
  for (const incident of [false, true]) {
    const rep = chercher(m, demande({ modesTransport: ['bus'], incident }))
    assert.ok(rep.journeys.length > 0)
    assert.ok(rep.journeys.every((j) => j.legs.every((leg) => ['bus', 'marche'].includes(leg.mode))))
  }
  assert.equal(chercher(m, demande({ modesTransport: ['metro'] })).erreur, 'aucun_trajet')
})

test('lieu inconnu et jour sans service : erreurs claires', () => {
  const m = reseau()
  assert.equal(chercher(m, demande({ origine: 'stop:nulle part' })).erreur, 'lieu_inconnu')
  // 06:00 est passée : on vise demain, jour sans service dans ce réseau
  assert.equal(chercher(m, demande({ arriveBySec: 6 * 3600 })).erreur, 'pas_de_service')
})

test('recherche de lieux par nom (sans accents ni majuscules)', () => {
  const m = reseau()
  assert.equal(m.lieuxParNom('CHARL')[0].label, 'Charlie')
})

test('recherche de lieux souple : tirets, apostrophes et ordre des mots', () => {
  const stops = ['stop_id,stop_name,stop_lat,stop_lon', 'X,République Beaux-Arts,50.63,3.06', 'Y,Gare Lille Flandres,50.64,3.07', 'Z,Porte d\'Arras,50.62,3.06']
  const m = creerMoteur({ stops: stops.join('\n'), routes: 'route_id,route_short_name,route_type', trips: 'route_id,service_id,trip_id', stop_times: 'trip_id,arrival_time,departure_time,stop_id,stop_sequence', calendar: null, calendar_dates: null })
  assert.equal(m.lieuxParNom('republique beaux arts')[0].label, 'République Beaux-Arts')
  assert.equal(m.lieuxParNom('flandres gare')[0].label, 'Gare Lille Flandres')
  assert.equal(m.lieuxParNom('porte d arras')[0].label, 'Porte d\'Arras')
  assert.equal(m.lieuxParNom('republique beaux arts')[0].id, 'station:X')
  assert.deepEqual(m.resoudre('stop:republique beaux-arts'), m.resoudre('station:X'))
  assert.equal(m.lieuxParNom('--').length, 0)
})

test('retard réel (GTFS-RT) : le trajet habituel est signalé perturbé avec son nouveau retard', () => {
  const m = reseau()
  // quelques courses du métro R1 (celles de 09:00 à 09:30) partent 25 minutes en retard
  const entites = []
  for (let t = 9 * 3600; t < 9 * 3600 + 30 * MIN; t += 10 * MIN) entites.push(retard(`R1-${t}`, t, 25))
  const r = chercher(m, demande({ tempsReel: flux(entites) }))
  assert.equal(r.realtime, true)
  const habituel = r.journeys[0]
  assert.equal(habituel.habitual, true, 'premier trajet = trajet habituel perturbé')
  assert.ok(habituel.disruptions[0].delayMin >= 5, 'retard annoncé : ' + habituel.disruptions[0].delayMin)
  assert.equal(habituel.reliability, 'low')
  assert.ok(r.journeys.length > 1, 'des alternatives sont proposées')
  assert.ok(r.journeys.slice(1).every((j) => j.disruptions.length === 0))
})

test('course supprimée (GTFS-RT) : signalée comme supprimée', () => {
  const m = reseau()
  const habituel = chercher(m, demande()).journeys[0]
  const idCourse = m.courses.find((c) => c.id.startsWith('R1-') && m.lignes[c.ligne].court === '1')
  assert.ok(idCourse)
  // on supprime toutes les courses R1 : plus aucun métro
  const entites = m.courses.filter((c) => c.id.startsWith('R1-')).map((c) => ({ tripUpdate: { trip: { tripId: c.id, scheduleRelationship: 3 } } }))
  const r = chercher(m, demande({ tempsReel: flux(entites) }))
  assert.equal(r.journeys[0].habitual, true)
  assert.match(r.journeys[0].disruptions[0].message, /supprimée/)
  assert.ok(r.journeys.length >= 2, 'le bus direct reste proposé')
  assert.ok(habituel)
})

test('incident simulé : les horaires restent ceux du réseau, un retard apparaît sur la ligne du trajet', () => {
  const r = chercher(reseau(), demande({ incident: true }))
  assert.equal(r.simulated, true)
  const habituel = r.journeys[0]
  assert.equal(habituel.habitual, true)
  assert.match(habituel.disruptions[0].message, /Simulation/)
  assert.equal(r.realtime, false)
  assert.ok(habituel.disruptions[0].delayMin >= 15)
  assert.ok(habituel.arrivalMin > r.journeys[1].arrivalMin - 60)
})

test('sans temps réel, pas de fausse perturbation', () => {
  const r = chercher(reseau(), demande({ tempsReel: flux([]) }))
  assert.ok(!r.journeys.some((j) => j.disruptions.length))
})

function courseUnique() {
  return creerMoteur({
    stops: 'stop_id,stop_name,stop_lat,stop_lon\nA,Alpha,50.630,3.060\nD,Delta,50.660,3.060',
    routes: 'route_id,route_short_name,route_type\nM1,1,1',
    trips: 'route_id,service_id,trip_id,trip_headsign\nM1,S1,C,Delta',
    stop_times: 'trip_id,arrival_time,departure_time,stop_id,stop_sequence\nC,09:00:00,09:00:00,A,1\nC,09:10:00,09:10:00,D,2',
    calendar_dates: 'service_id,date,exception_type\nS1,20261103,1',
    calendar: null,
  })
}

test('course supprimée sans alternative : aucune ETA ni trajet disponible', () => {
  const r = chercher(courseUnique(), demande({ tempsReel: flux([{ tripUpdate: { trip: { tripId: 'C', scheduleRelationship: 3 } } }]) }))
  assert.equal(r.journeys.length, 1)
  assert.equal(r.journeys[0].availability, 'unavailable')
  assert.equal(r.journeys[0].arrivalMin, null)
  assert.equal(r.journeys[0].arrivalAt, null)
  assert.equal(r.journeys[0].disruptions[0].effect, 'NO_SERVICE')
  assert.equal(r.journeys[0].disruptions[0].source, 'realtime')
})

test('interdit la montée ou la descente à un arrêt non desservi', () => {
  for (const stopId of ['A', 'D']) {
    const tempsReel = flux([{ tripUpdate: { trip: { tripId: 'C' }, stopTimeUpdate: [{ stopId, scheduleRelationship: 1 }] } }])
    const r = chercher(courseUnique(), demande({ tempsReel }))
    assert.equal(r.journeys.length, 1)
    assert.equal(r.journeys[0].availability, 'unavailable')
    assert.equal(r.journeys[0].disruptions[0].effect, 'STOP_SKIPPED')
  }
})

test('retard relatif et heure absolue au terminus', () => {
  for (const arret of [{ stopId: 'A', departure: { delay: 600 } }, { stopSequence: 2, arrival: { time: epoch(9 * 3600 + 20 * MIN) } }]) {
    const tempsReel = flux([{ tripUpdate: { trip: { tripId: 'C' }, stopTimeUpdate: [arret] } }])
    const r = chercher(courseUnique(), demande({ tempsReel }))
    assert.equal(r.journeys[0].arrivalMin, 9 * 60 + 20)
    assert.equal(r.journeys[0].availability, 'available')
    assert.equal(r.realtime, true)
  }
})

test('propose une course retardée que son horaire théorique ferait déjà partir', () => {
  const maintenant = new Date('2026-11-03T08:05:00Z')
  const maj = { tripUpdate: { trip: { tripId: 'C' }, stopTimeUpdate: [{ stopSequence: 1, departure: { delay: 600 } }] } }
  const r = chercher(courseUnique(), demande({ tempsReel: flux([maj], maintenant.getTime()), maintenant, mode: 'departure' }))
  assert.equal(r.journeys[0].departureMin, 9 * 60 + 10)
  assert.equal(r.journeys[0].timing, 'estimated')
  assert.equal(r.journeys[0].availability, 'available')
})

test('flux vide, périmé, autre jour et horaires incohérents restent théoriques', () => {
  const annulation = { tripUpdate: { trip: { tripId: 'C', scheduleRelationship: 3 } } }
  const autreJour = { tripUpdate: { trip: { ...annulation.tripUpdate.trip, startDate: '20261104' } } }
  const incoherent = { tripUpdate: { trip: { tripId: 'C' }, stopTimeUpdate: [{ stopSequence: 2, arrival: { time: epoch(8 * 3600) } }] } }
  for (const tempsReel of [flux([]), flux([annulation], MAINTENANT.getTime() - 91_000), flux([autreJour]), flux([incoherent])]) {
    const r = chercher(courseUnique(), demande({ tempsReel }))
    assert.equal(r.realtime, false)
    assert.equal(r.journeys[0].timing, 'planned')
    assert.equal(r.journeys[0].reliability, 'unknown')
    assert.equal(r.journeys[0].arrivalMin, 9 * 60 + 10)
  }
})

test('les stations homonymes ne sont pas regroupées et le favori ambigu est reconnu', () => {
  const m = creerMoteur({
    stops: 'stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station,stop_desc\nS1,Place,50.63,3.06,1,,Place 59000 Lille\nA,Place,50.63,3.06,0,S1,\nS2,Place,50.66,3.06,1,,Place 59200 Tourcoing\nB,Place,50.66,3.06,0,S2,',
    routes: 'route_id,route_short_name,route_type', trips: 'route_id,service_id,trip_id',
    stop_times: 'trip_id,arrival_time,departure_time,stop_id,stop_sequence',
    calendar: null, calendar_dates: null,
  })
  const lieux = m.lieuxParNom('place')
  assert.deepEqual(lieux.map((l) => l.id), ['station:S1', 'station:S2'])
  assert.deepEqual(lieux.map((l) => l.detail), ['59000 Lille', '59200 Tourcoing'])
  assert.equal(m.resoudre('station:S1').acces.length, 1)
  assert.equal(m.resoudre('stop:place').ambigu, true)
})

test('jour civil et origine du service GTFS autour des changements d’heure', () => {
  assert.equal(new Date(minuitParis('20260329')).toISOString(), '2026-03-28T23:00:00.000Z')
  assert.equal(new Date(origineJourGtfs('20260329')).toISOString(), '2026-03-28T22:00:00.000Z')
  assert.equal(new Date(minuitParis('20261025')).toISOString(), '2026-10-24T22:00:00.000Z')
  assert.equal(new Date(origineJourGtfs('20261025')).toISOString(), '2026-10-24T23:00:00.000Z')
  assert.equal(jourVise(2 * 3600 + 30 * MIN, new Date('2026-03-28T22:00:00Z'), { date: '2026-03-29' }), null)
  assert.equal(jourVise(2 * 3600 + 30 * MIN, new Date('2026-03-29T00:00:00Z')).jourCivil, '20260330')
  const apresBascule = jourVise(2 * 3600 + 30 * MIN, new Date('2026-10-25T00:45:00Z'), { date: '2026-10-25' })
  assert.equal(new Date(apresBascule.origineMs + apresBascule.cibleSec * 1000).toISOString(), '2026-10-25T01:30:00.000Z')
})

test('le formulaire et les explications conservent le bon jour et la bonne minute après minuit', () => {
  assert.deepEqual(horaireParDefaut(new Date('2026-12-09T22:52:00Z')), { date: '2026-12-10', arriverPour: '01:00' })
  const avant = { id: 'soir', arriveeAt: '2026-12-09T22:59:49Z', arrivee: 1440, marche: 1, correspondances: 0, risque: 0 }
  const apres = { id: 'nuit', arriveeAt: '2026-12-09T23:01:00Z', arrivee: 1, marche: 1, correspondances: 0, risque: 0 }
  assert.equal(heureDate(avant.arriveeAt), '23:59')
  assert.equal(heureDate(apres.arriveeAt), '00:01')
  assert.equal(classer([apres, avant], 'simplicite', {}, null)[0], avant)
  assert.match(expliquerChoix([apres, avant], avant, 'arrivee'), /2 min plus tôt/)
})

// ---- Données RÉELLES Ilévia (nécessite Internet la première fois ; ensuite le fichier est en cache dans data/gtfs)
test('données réelles Ilévia : calcul Gare Lille Flandres → Euratechnologies', { skip: process.env.TEST_ILEVIA_LIVE !== '1' }, async (t) => {
  const { creerIlevia } = await import('../providers/gtfs.js')
  const p = creerIlevia({}, { log: () => {} })
  try { await p.charger() } catch (e) { return t.skip('horaires indisponibles : ' + e.message) }

  const lieux = await p.places({ q: 'euratech' })
  assert.ok(lieux.some((l) => l.label === 'Euratechnologies'), 'l’arrêt Euratechnologies doit être proposé')
  const gare = (await p.places({ q: 'gare lille flandres', arretsSeulement: true })).find((l) => l.label === 'Gare Lille Flandres')
  const destination = lieux.find((l) => l.label === 'Euratechnologies')
  assert.ok(gare && destination)

  const params = { fromId: gare.id, toId: destination.id, arriveBy: '12:00' }
  const r = await p.journeys(params)
  assert.ok(r.journeys.length >= 2, 'plusieurs trajets réels')
  for (const j of r.journeys) {
    assert.ok(j.durationMin > 5 && j.durationMin < 90, 'durée plausible : ' + j.durationMin)
    assert.ok(j.legs.some((l) => l.mode !== 'marche'), 'au moins un transport')
    let heurePrecedente = Date.parse(j.departureAt)
    for (const etape of j.legs) {
      assert.ok(Date.parse(etape.departureAt) >= heurePrecedente, 'les étapes se suivent')
      heurePrecedente = Date.parse(etape.arrivalAt)
      assert.ok(heurePrecedente >= Date.parse(etape.departureAt))
    }
    assert.ok(Date.parse(j.arrivalAt) >= heurePrecedente)
  }
  const depuisPosition = await p.journeys({ ...params, fromId: 'addr:3.0709,50.6378' })
  assert.ok(depuisPosition.journeys.length > 0, 'un trajet est calculable depuis ces coordonnées')
  const inc = await p.journeys({ ...params, incident: true })
  assert.equal(inc.journeys[0].habitual, true)
  assert.ok(inc.journeys.length >= 2)
  console.log('  trajet réel :', r.journeys[0].legs.map((l) => l.label + ' ' + l.minutes + ' min').join(' > '))
})
