// ============================================================
//  Calculateur d'itinéraires RÉEL, sans clé, sur les données ouvertes d'un réseau :
//   - horaires officiels (GTFS) ;
//   - retards et suppressions en temps réel (GTFS-RT) ;
//   - adresses de la Base Adresse Nationale via la Géoplateforme.
//  Réseau branché : Ilévia (métropole de Lille). Un autre réseau = une autre adresse GTFS.
//
//  Méthode : « Connection Scan Algorithm » (meilleure arrivée), avec correspondances à pied.
//  Les durées de marche sont des estimations (vol d'oiseau x 1,3 à 4,5 km/h), pas un calcul de
//  trottoirs : l'application le dit dans l'interface.
// ============================================================
import fs from 'node:fs'
import path from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'
import GtfsRt from 'gtfs-realtime-bindings'
import { partiesParis, origineJourGtfs, ajouterJours, dateIso, jourVise, hhmmVersSecondes } from '../temps.js'
import { creerInfosTrafic } from './infos-trafic.js'
import { appliquerTempsReel, frais, horodatageFlux } from './gtfs-temps-reel.js'

const URL_GTFS = 'https://media.ilevia.fr/opendata/gtfs.zip'
const URL_RT = 'https://proxy.transport.data.gouv.fr/resource/ilevia-lille-gtfs-rt'
const URL_BAN = 'https://data.geopf.fr/geocodage/search'
const VITESSE_MARCHE = 1.25 // m/s (4,5 km/h)
const DETOUR = 1.3 // facteur vol d'oiseau -> chemin réel
const TAMPON_CORRESPONDANCE = 60 // s
const SEUIL_RETARD = 300 // s : en dessous, pas de « perturbation »
const INF = 1e9
const modeDe = (t) => (t === 1 ? 'metro' : t === 0 ? 'tram' : t === 2 ? 'train' : 'bus')

const normaliser = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

function distanceM(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2
  return 6371000 * 2 * Math.asin(Math.sqrt(a))
}
const marcheSec = (m) => Math.round((m * DETOUR) / VITESSE_MARCHE)

const heureGtfs = (t) => (t.length >= 8 ? Number(t.slice(0, 2)) * 3600 + Number(t.slice(3, 5)) * 60 + Number(t.slice(6, 8)) : -1)

// CSV avec guillemets (petits fichiers)
function lireCsv(texte) {
  const lignes = texte.split(/\r?\n/).filter((l) => l.length)
  const decouper = (l) => {
    if (!l.includes('"')) return l.split(',')
    const out = []
    let cur = ''
    let q = false
    for (let i = 0; i < l.length; i++) {
      const c = l[i]
      if (c === '"') { if (q && l[i + 1] === '"') { cur += '"'; i++ } else q = !q } else if (c === ',' && !q) { out.push(cur); cur = '' } else cur += c
    }
    out.push(cur)
    return out
  }
  const entetes = decouper(lignes[0]).map((h) => h.replace(/^﻿/, '').trim())
  return lignes.slice(1).map((l) => { const v = decouper(l); const o = {}; entetes.forEach((h, i) => { o[h] = v[i] ?? '' }); return o })
}

// ------------------------------------------------------------ moteur

export function creerMoteur(brut) {
  // --- arrêts (points d'arrêt uniquement)
  const arrets = []
  const idArret = new Map()
  const donneesArrets = lireCsv(brut.stops)
  for (const r of donneesArrets) {
    if (r.location_type && r.location_type !== '0') continue
    idArret.set(r.stop_id, arrets.length)
    arrets.push({ id: r.stop_id, parent: r.parent_station, nom: r.stop_name, cle: normaliser(r.stop_name), lat: Number(r.stop_lat), lon: Number(r.stop_lon) })
  }
  const groupes = new Map() // identifiant GTFS de station -> indices des quais
  const anciensLieux = new Map()
  const stations = new Map(donneesArrets
    .filter((r) => r.location_type === '1')
    .map((r) => [r.stop_id, r]))
  arrets.forEach((arret, i) => {
    const id = arret.parent || arret.id
    if (!groupes.has(id)) groupes.set(id, [])
    groupes.get(id).push(i)
    for (const nom of new Set([arret.cle, normaliser(stations.get(id)?.stop_name || arret.nom)])) {
      if (!anciensLieux.has(nom)) anciensLieux.set(nom, new Set())
      anciensLieux.get(nom).add(id)
    }
  })

  // --- lignes et courses
  const lignes = []
  const idLigne = new Map()
  for (const r of lireCsv(brut.routes)) {
    idLigne.set(r.route_id, lignes.length)
    const couleur = (c) => (/^[0-9a-f]{6}$/i.test(c || '') ? '#' + c : null) // couleurs officielles du réseau (route_color)
    lignes.push({ id: r.route_id, court: r.route_short_name || r.route_long_name || r.route_id, type: Number(r.route_type), couleur: couleur(r.route_color), couleurTexte: couleur(r.route_text_color) })
  }
  const courses = []
  const idCourse = new Map()
  for (const r of lireCsv(brut.trips)) {
    if (!idLigne.has(r.route_id)) continue
    idCourse.set(r.trip_id, courses.length)
    courses.push({ id: r.trip_id, ligne: idLigne.get(r.route_id), service: r.service_id, destination: r.trip_headsign })
  }

  // --- calendrier : services actifs par jour
  const services = new Map() // AAAAMMJJ -> Set(service_id)
  const ajouter = (jour, s) => { if (!services.has(jour)) services.set(jour, new Set()); services.get(jour).add(s) }
  if (brut.calendar) {
    for (const r of lireCsv(brut.calendar)) {
      let jour = r.start_date
      const jours = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
      let garde = 0
      while (jour <= r.end_date && garde++ < 800) {
        const j = new Date(Date.UTC(Number(jour.slice(0, 4)), Number(jour.slice(4, 6)) - 1, Number(jour.slice(6, 8)), 12)).getUTCDay()
        if (r[jours[j]] === '1') ajouter(jour, r.service_id)
        jour = ajouterJours(jour, 1)
      }
    }
  }
  if (brut.calendar_dates) {
    const l = brut.calendar_dates.split(/\r?\n/)
    for (let i = 1; i < l.length; i++) {
      const [service, jour, type] = l[i].split(',')
      if (!service) continue
      if (type === '1') ajouter(jour, service)
      else if (type === '2') services.get(jour)?.delete(service)
    }
  }

  // --- horaires (stop_times), stockés en tableaux compacts
  const lignesTexte = brut.stop_times.split(/\r?\n/)
  const entete = lignesTexte[0].replace(/^﻿/, '').split(',')
  const iTrip = entete.indexOf('trip_id')
  const iArr = entete.indexOf('arrival_time')
  const iDep = entete.indexOf('departure_time')
  const iStop = entete.indexOf('stop_id')
  const iSeq = entete.indexOf('stop_sequence')
  const iMontee = entete.indexOf('pickup_type')
  const iDescente = entete.indexOf('drop_off_type')
  const n = lignesTexte.length - 1
  const stTrip = new Int32Array(n)
  const stStop = new Int32Array(n)
  const stArr = new Int32Array(n)
  const stDep = new Int32Array(n)
  const stSeq = new Int32Array(n)
  const stMontee = new Uint8Array(n)
  const stDescente = new Uint8Array(n)
  let k = 0
  for (let i = 1; i <= n; i++) {
    const l = lignesTexte[i]
    if (!l) continue
    const v = l.split(',')
    const c = idCourse.get(v[iTrip])
    const a = idArret.get(v[iStop])
    if (c === undefined || a === undefined) continue
    const arr = heureGtfs(v[iArr])
    const dep = heureGtfs(v[iDep])
    if (arr < 0 || dep < 0) continue
    stTrip[k] = c; stStop[k] = a; stArr[k] = arr; stDep[k] = dep; stSeq[k] = Number(v[iSeq])
    stMontee[k] = Number(!v[iMontee] || v[iMontee] === '0')
    stDescente[k] = Number(!v[iDescente] || v[iDescente] === '0')
    k++
  }
  const nbHoraires = k
  // début et fin de chaque course (les lignes d'une course sont contiguës)
  const debutCourse = new Int32Array(courses.length).fill(-1)
  const finCourse = new Int32Array(courses.length).fill(-1)
  for (let i = 0; i < nbHoraires; i++) {
    const c = stTrip[i]
    if (debutCourse[c] === -1) debutCourse[c] = i
    else if (finCourse[c] !== i - 1 || stSeq[i] <= stSeq[i - 1]) {
      throw new Error('Horaires GTFS non contigus ou non ordonnés par course.')
    }
    finCourse[c] = i
  }

  // --- correspondances à pied entre arrêts proches (grille)
  const voisins = Array.from({ length: arrets.length }, () => [])
  const grille = new Map()
  const cellule = (lat, lon) => `${Math.floor(lat / 0.003)}:${Math.floor(lon / 0.005)}`
  arrets.forEach((a, i) => { const c = cellule(a.lat, a.lon); if (!grille.has(c)) grille.set(c, []); grille.get(c).push(i) })
  arrets.forEach((a, i) => {
    const cy = Math.floor(a.lat / 0.003)
    const cx = Math.floor(a.lon / 0.005)
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      for (const j of grille.get(`${cy + dy}:${cx + dx}`) || []) {
        if (j === i) continue
        const d = distanceM(a.lat, a.lon, arrets[j].lat, arrets[j].lon)
        if (d <= 250) voisins[i].push({ vers: j, sec: marcheSec(d) })
      }
    }
  })

  const jours = new Map() // cache des journées construites

  // Construit les « connexions » (un tronçon entre deux arrêts consécutifs) d'un jour de service
  function journee(jour) {
    if (jours.has(jour)) return jours.get(jour)
    const actifs = services.get(jour) || new Set()
    const courseActive = []
    let total = 0
    for (let c = 0; c < courses.length; c++) {
      if (debutCourse[c] < 0 || !actifs.has(courses[c].service)) continue
      courseActive.push(c)
      total += finCourse[c] - debutCourse[c]
    }
    const dStop = new Int32Array(total); const aStop = new Int32Array(total)
    const depS = new Int32Array(total); const arrS = new Int32Array(total)
    const tCourse = new Int32Array(total); const seqDep = new Int32Array(total); const seqArr = new Int32Array(total)
    const premiere = new Int32Array(courses.length).fill(-1) // première connexion de chaque course
    const nbConn = new Int32Array(courses.length)
    const embarquement = new Uint8Array(total)
    const descente = new Uint8Array(total)
    let m = 0
    for (const c of courseActive) {
      premiere[c] = m
      for (let i = debutCourse[c]; i < finCourse[c]; i++) {
        dStop[m] = stStop[i]; aStop[m] = stStop[i + 1]
        depS[m] = stDep[i]; arrS[m] = stArr[i + 1]
        tCourse[m] = c; seqDep[m] = stSeq[i]; seqArr[m] = stSeq[i + 1]
        embarquement[m] = stMontee[i]
        descente[m] = stDescente[i + 1]
        m++
      }
      nbConn[c] = finCourse[c] - debutCourse[c]
    }
    const ordre = (dep) => Int32Array.from({ length: total }, (_, i) => i).sort((a, b) => dep[a] - dep[b] || a - b)
    const j = { jour, origineMs: origineJourGtfs(jour), total, dStop, aStop, depS, arrS, tCourse, seqDep, seqArr, premiere, nbConn, embarquement, descente, ordS: ordre(depS), ordre }
    jours.set(jour, j)
    if (jours.size > 4) jours.delete(jours.keys().next().value)
    return j
  }

  const vueTheorique = (j) => ({
    dep: j.depS, arr: j.arrS, ord: j.ordS, annulees: new Set(), sautees: new Set(),
    embarquement: j.embarquement, descente: j.descente, misesAJour: 0,
  })
  const vuesRT = new WeakMap()
  function vueTempsReel(j, flux, origineMs) {
    const enCache = vuesRT.get(flux)
    if (enCache?.journee === j) return enCache.vue
    const vue = appliquerTempsReel(j, flux, origineMs, arrets, idCourse, vueTheorique)
    vuesRT.set(flux, { journee: j, vue })
    return vue
  }

  // Incident simulé : plus aucun départ sur la ligne entre t0 et t1 (trains à l'arrêt), puis reprise
  function avecIncident(j, vue, ligne, t0, t1) {
    const dep = Int32Array.from(vue.dep)
    const arr = Int32Array.from(vue.arr)
    for (let i = 0; i < j.total; i++) {
      if (courses[j.tCourse[i]].ligne === ligne && dep[i] >= t0 && dep[i] < t1) {
        const decalage = t1 - dep[i] + Math.floor((dep[i] - t0) / 10)
        dep[i] += decalage
        arr[i] += decalage
      }
    }
    return { ...vue, dep, arr, ord: j.ordre(dep), simule: true }
  }

  // Refait le MÊME trajet (mêmes lignes, mêmes arrêts) aux horaires d'une vue : « si vous continuez »
  function retimer(j, vue, trajet, sortie) {
    let t = trajet.departSec
    let apresVehicule = false
    let cumul = 0
    let arretFinal = trajet.brut.arretFinal
    const etapes = []
    const lignesRetard = new Set()
    for (const e of trajet.brut.etapes) {
      if (e.type === 'acces' || e.type === 'marche') {
        t += e.sec
        etapes.push(e)
        arretFinal = e.vers
        continue
      }
      const sb = j.dStop[e.board]
      const sa = j.aStop[e.alight]
      const ligne = courses[j.tCourse[e.board]].ligne
      const mini = t + (apresVehicule ? TAMPON_CORRESPONDANCE : 0)
      let lo = 0
      let hi = vue.ord.length
      while (lo < hi) { const mid = (lo + hi) >> 1; if (vue.dep[vue.ord[mid]] < mini) lo = mid + 1; else hi = mid }
      let trouve = null
      for (let i = lo; i < vue.ord.length && !trouve; i++) {
        const c = vue.ord[i]
        if (vue.dep[c] > mini + 4 * 3600) break
        if (j.dStop[c] !== sb || !vue.embarquement[c]) continue
        const crs = j.tCourse[c]
        if (courses[crs].ligne !== ligne || vue.annulees.has(crs)) continue
        const p = j.premiere[crs]
        for (let m = c - p; m < j.nbConn[crs]; m++) {
          const alight = p + m
          if (j.aStop[alight] === sa && vue.descente[alight]) { trouve = { c, alight }; break }
        }
      }
      if (!trouve) return null
      const retardLeg = vue.arr[trouve.alight] - j.arrS[e.alight] // retard par rapport au trajet prévu
      if (retardLeg - cumul >= SEUIL_RETARD || vue.dep[trouve.c] - j.depS[trouve.c] >= SEUIL_RETARD) lignesRetard.add(ligne)
      cumul = Math.max(cumul, retardLeg)
      t = vue.arr[trouve.alight]
      arretFinal = j.aStop[trouve.alight]
      etapes.push({ type: e.type, board: trouve.c, alight: trouve.alight })
      apresVehicule = true
    }
    const sortieSec = sortie.get(arretFinal) ?? 0
    const arriveeSec = t + sortieSec
    return { arriveeSec, lignesRetard, brut: { etapes, arriveeSec, arretFinal, sortieSec } }
  }

  // ---------------------------------------------------------- lieux
  function resoudre(id) {
    if (id.startsWith('station:') || id.startsWith('stop:')) {
      const anciens = id.startsWith('stop:') ? anciensLieux.get(id.slice(5)) : null
      if (anciens?.size > 1) return { ambigu: true }
      const groupe = id.startsWith('station:') ? id.slice(8) : anciens?.values().next().value
      const idx = groupes.get(groupe)
      if (!idx) return null
      return { acces: idx.map((s) => ({ s, sec: 0 })), nom: stations.get(groupe)?.stop_name || arrets[idx[0]].nom, point: null }
    }
    if (id.startsWith('addr:')) {
      const [lon, lat] = id.slice(5).split(',').map(Number)
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null
      const proches = arrets.map((a, s) => ({ s, d: distanceM(lat, lon, a.lat, a.lon) })).filter((x) => x.d <= 1000).sort((a, b) => a.d - b.d).slice(0, 12)
      if (!proches.length) return null
      return { acces: proches.map((x) => ({ s: x.s, sec: marcheSec(x.d) })), nom: 'votre adresse', point: { lat, lon } }
    }
    return null
  }

  // Recherche souple : sans accents, tirets ni apostrophes, et tous les mots tapés, dans n'importe quel ordre
  // (« republique beaux arts » trouve « République Beaux-Arts », « flandres gare » trouve « Gare Lille Flandres »)
  const souple = (s) => normaliser(s).replace(/[^a-z0-9]+/g, ' ').trim()
  const lieuStation = (id) => {
    const arret = arrets[groupes.get(id)[0]]
    const station = stations.get(id)
    return {
      id: 'station:' + id, label: station?.stop_name || arret.nom, type: 'stop_area',
      detail: station?.stop_desc?.match(/\b\d{5} (.+)$/)?.[0] || station?.stop_desc || undefined, lat: arret.lat, lon: arret.lon,
    }
  }
  const nomsSouples = new Map([...groupes.keys()].map((id) => {
    const lieu = lieuStation(id)
    return [id, souple([lieu.label, lieu.detail].filter(Boolean).join(' '))]
  }))

  function actualiserLieu(id) {
    if (!id.startsWith('stop:')) return null
    const candidats = anciensLieux.get(id.slice(5))
    if (candidats?.size !== 1) return { aCorriger: true }
    return lieuStation(candidats.values().next().value)
  }

  function lieuxParNom(q, max = 5) {
    const cle = souple(q)
    const mots = cle.split(' ').filter(Boolean)
    if (!mots.length) return []
    const trouves = []
    for (const [id, idx] of groupes) {
      const texte = nomsSouples.get(id)
      if (!mots.every((m) => texte.includes(m))) continue
      const pos = texte.indexOf(cle)
      trouves.push({ id, score: (pos === 0 ? 0 : pos > 0 ? 50 : 100) + texte.length - Math.min(idx.length, 8) * 3 })
    }
    return trouves.sort((a, b) => a.score - b.score).slice(0, max).map(({ id }) => lieuStation(id))
  }

  // ---------------------------------------------------------- recherche (CSA)
  function csa(j, vue, acces, sortie, debutSec, interdites) {
    const nA = arrets.length
    const arrivee = new Int32Array(nA).fill(INF)
    const type = new Uint8Array(nA) // 1 = accès à pied, 2 = véhicule, 3 = correspondance à pied
    const ref = new Int32Array(nA).fill(-1)
    const embarque = new Int32Array(courses.length).fill(-1)
    let meilleur = INF
    let arretFinal = -1

    const sortiePossible = (s, t) => {
      const e = sortie.get(s)
      if (e !== undefined && t + e < meilleur) { meilleur = t + e; arretFinal = s }
    }
    const marcher = (s, t) => {
      for (const v of voisins[s]) {
        const tt = t + v.sec
        if (tt < arrivee[v.vers]) { arrivee[v.vers] = tt; type[v.vers] = 3; ref[v.vers] = s; sortiePossible(v.vers, tt) }
      }
    }
    for (const a of acces) {
      const t = debutSec + a.sec
      if (t < arrivee[a.s]) { arrivee[a.s] = t; type[a.s] = 1; ref[a.s] = a.sec; sortiePossible(a.s, t); marcher(a.s, t) }
    }

    const { dep, arr, ord } = vue
    // recherche du premier tronçon qui part à partir de debutSec
    let lo = 0
    let hi = ord.length
    while (lo < hi) { const mid = (lo + hi) >> 1; if (dep[ord[mid]] < debutSec) lo = mid + 1; else hi = mid }

    for (let i = lo; i < ord.length; i++) {
      const c = ord[i]
      if (dep[c] >= meilleur) break
      const course = j.tCourse[c]
      if (vue.annulees.has(course)) continue
      if (interdites && interdites.has(courses[course].ligne)) continue
      let monte = embarque[course] !== -1
      if (!monte && vue.embarquement[c]) {
        const s = j.dStop[c]
        const tampon = type[s] === 2 ? TAMPON_CORRESPONDANCE : 0
        if (arrivee[s] + tampon <= dep[c]) { embarque[course] = c; monte = true }
      }
      if (monte && vue.descente[c]) {
        const s2 = j.aStop[c]
        if (arr[c] < arrivee[s2]) { arrivee[s2] = arr[c]; type[s2] = 2; ref[s2] = c; sortiePossible(s2, arr[c]); marcher(s2, arr[c]) }
      }
    }
    if (arretFinal < 0) return null

    // reconstruction du trajet en remontant
    const etapes = []
    let s = arretFinal
    let securite = 0
    while (securite++ < 60) {
      if (type[s] === 2) {
        const alight = ref[s]
        const board = embarque[j.tCourse[alight]]
        etapes.unshift({ type: 'bus', board, alight })
        s = j.dStop[board]
      } else if (type[s] === 3) {
        const de = ref[s]
        etapes.unshift({ type: 'marche', de, vers: s, sec: marcheSec(distanceM(arrets[de].lat, arrets[de].lon, arrets[s].lat, arrets[s].lon)) })
        s = de
      } else {
        etapes.unshift({ type: 'acces', vers: s, sec: ref[s] })
        break
      }
    }
    return { etapes, arriveeSec: meilleur, arretFinal, sortieSec: sortie.get(arretFinal) }
  }

  const libelleLigne = (ligne) => {
    if (ligne.type === 1) return /^M/i.test(ligne.court) ? ligne.court : 'M' + ligne.court
    const mode = ligne.type === 0 ? 'Tram' : 'Bus'
    if (ligne.court.toLowerCase() === mode.toLowerCase()) return mode
    return ligne.court.toLowerCase().startsWith(mode.toLowerCase() + ' ') ? ligne.court : mode + ' ' + ligne.court
  }

  // Transforme le résultat brut en trajet lisible. `vue` donne les horaires utilisés.
  // `sortieDest` / `entree` : coordonnées de l'adresse d'arrivée / de départ (null pour un arrêt).
  // Chaque étape porte son tracé `path` ([[lat, lon], …]) pour la carte : arrêts successifs pour un véhicule,
  // ligne droite pour la marche (le client la cale ensuite sur les rues).
  const pt = (s) => [arrets[s].lat, arrets[s].lon]
  function enTrajet(j, vue, r, sortieDest, id, entree = null) {
    const legs = []
    const lignesUtilisees = []
    const courseIds = []
    let marche = 0
    let correspondances = 0
    const origineMs = j.origineMs
    const premier = r.etapes.findIndex((e) => e.type === 'bus')
    if (premier < 0) return null
    const acces = r.etapes.slice(0, premier).reduce((sec, e) => sec + e.sec, 0)
    const depart = vue.dep[r.etapes[premier].board] - acces
    const iso = (sec) => new Date(origineMs + sec * 1000).toISOString()
    let instant = depart
    for (const e of r.etapes) {
      if (e.type === 'acces' || e.type === 'marche') {
        const debutMarche = instant
        instant += e.sec
        if (e.type === 'acces' && e.sec < 30) continue
        const mn = Math.max(1, Math.round(e.sec / 60))
        const debut = correspondances === 0 ? 'Marchez' : 'Correspondance : marchez'
        const departMarche = e.type === 'marche' ? pt(e.de) : entree ? [entree.lat, entree.lon] : pt(e.vers)
        legs.push({
          mode: 'marche', label: 'Marche', minutes: mn, text: `${debut} ${mn} min jusqu’à ${arrets[e.vers].nom}`,
          path: [departMarche, pt(e.vers)], departureAt: iso(debutMarche), arrivalAt: iso(instant),
        })
        marche += mn
      } else {
        const course = courses[j.tCourse[e.board]]
        const ligne = lignes[course.ligne]
        const minutes = Math.max(1, Math.round((vue.arr[e.alight] - vue.dep[e.board]) / 60))
        const nomLigne = libelleLigne(ligne)
        // les connexions d'une course sont contiguës : de la montée à la descente, arrêt par arrêt
        const chemin = [pt(j.dStop[e.board])]
        for (let c = e.board; c <= e.alight; c++) chemin.push(pt(j.aStop[c]))
        legs.push({
          mode: modeDe(ligne.type), label: nomLigne, minutes, color: ligne.couleur, textColor: ligne.couleurTexte, path: chemin,
          from: arrets[j.dStop[e.board]].nom, to: arrets[j.aStop[e.alight]].nom,
          departureMin: Math.round(vue.dep[e.board] / 60), arrivalMin: Math.round(vue.arr[e.alight] / 60),
          departureSource: vue.simule ? 'simulated' : vue.depEstime?.[e.board] ? 'estimated' : 'planned',
          arrivalSource: vue.simule ? 'simulated' : vue.arrEstime?.[e.alight] ? 'estimated' : 'planned',
          departureAt: iso(vue.dep[e.board]),
          arrivalAt: iso(vue.arr[e.alight]),
          fromId: 'station:' + (arrets[j.dStop[e.board]].parent || arrets[j.dStop[e.board]].id),
          lineId: ligne.id, tripId: course.id, direction: course.destination || null,
          text: `Prendre ${ligne.type === 1 ? 'le métro' : ligne.type === 0 ? 'le tram' : 'le bus'} ${ligne.court}${course.destination ? ' direction ' + course.destination : ''} jusqu’à ${arrets[j.aStop[e.alight]].nom}`,
        })
        lignesUtilisees.push(course.ligne)
        courseIds.push(j.tCourse[e.board])
        instant = vue.arr[e.alight]
        correspondances++
      }
    }
    if (sortieDest && r.sortieSec >= 30) {
      const mn = Math.max(1, Math.round(r.sortieSec / 60))
      legs.push({
        mode: 'marche', label: 'Marche', minutes: mn, text: `Marchez ${mn} min jusqu’à destination`,
        path: [pt(r.arretFinal), [sortieDest.lat, sortieDest.lon]],
        departureAt: iso(r.arriveeSec - r.sortieSec), arrivalAt: iso(r.arriveeSec),
      })
      marche += mn
    }
    const arrivee = r.arriveeSec
    return {
      id, cle: courseIds.map((index) => String(courses[index].id).replace(/[^A-Za-z0-9:_.-]/g, '_')).join('>'), lignes: [...new Set(lignesUtilisees)], courses: courseIds,
      legs, departSec: depart, arriveeSec: arrivee, durationMin: Math.round((arrivee - depart) / 60),
      transfers: Math.max(0, correspondances - 1), walkMin: marche, brut: r,
    }
  }

  return { arrets, lignes, courses, groupes, journee, vueTheorique, vueTempsReel, avecIncident, retimer, resoudre, actualiserLieu, lieuxParNom, csa, enTrajet, voisins, services, libelleLigne }
}

// ------------------------------------------------------------ recherche de trajets (au-dessus du moteur)

export function chercher(moteur, {
  origine, destination, arriveBySec, maintenant = new Date(), tempsReel = null, incident = false,
  date, mode = 'arrival', service, modesTransport,
}) {
  const o = moteur.resoudre(origine)
  const d = moteur.resoudre(destination)
  if (o?.ambigu || d?.ambigu) return { erreur: 'lieu_ambigu', message: 'Plusieurs arrêts portent ce nom. Sélectionnez de nouveau le départ ou l’arrivée dans les suggestions.' }
  if (!o || !d) return { erreur: 'lieu_inconnu', message: 'Départ ou arrivée introuvable : choisissez-les dans les suggestions.' }
  const cible = jourVise(arriveBySec, maintenant, { date, mode, service })
  if (!cible) return { erreur: 'heure_invalide', message: 'Cette heure locale est passée ou indisponible. Choisissez une autre date ou heure.' }
  const j = moteur.journee(cible.jour)
  if (!j.total) return { erreur: 'pas_de_service', message: 'Aucun horaire n’est disponible pour ce jour dans les données du réseau.' }

  const sortie = new Map(d.acces.map((a) => [a.s, a.sec]))
  const fin = cible.cibleSec
  const debut = Math.max(cible.maintenantSec, fin - 7200)
  const pas = 300

  const lignesHorsModes = new Set()
  if (modesTransport) {
    moteur.lignes.forEach((ligne, index) => {
      if (!modesTransport.includes(modeDe(ligne.type))) lignesHorsModes.add(index)
    })
  }
  const exclureLignes = (interdites) => interdites ? new Set([...lignesHorsModes, ...interdites]) : lignesHorsModes

  const balayage = (vue, lignesAEviter) => {
    const interdites = exclureLignes(lignesAEviter)
    const trouves = new Map()
    for (let t = debut; t <= fin; t += pas) {
      const r = moteur.csa(j, vue, o.acces, sortie, t, interdites)
      if (!r) continue
      const tr = moteur.enTrajet(j, vue, r, d.point, '', o.point)
      if (tr && !trouves.has(tr.cle)) trouves.set(tr.cle, tr)
    }
    if (!trouves.size || ![...trouves.values()].some((x) => x.arriveeSec <= fin)) {
      const r = moteur.csa(j, vue, o.acces, sortie, debut, interdites)
      const tr = r && moteur.enTrajet(j, vue, r, d.point, '', o.point)
      if (tr) trouves.set(tr.cle, tr)
    }
    return [...trouves.values()]
  }
  const dansLeTemps = (x) => x.arriveeSec <= fin
  const pertinence = (a, b) => mode === 'departure' ? a.arriveeSec - b.arriveeSec || a.departSec - b.departSec
    : Number(dansLeTemps(b)) - Number(dansLeTemps(a)) || (dansLeTemps(a) ? b.departSec - a.departSec || a.durationMin - b.durationMin : a.arriveeSec - b.arriveeSec)
  const habituelle = (liste) => [...liste].sort(pertinence)[0]

  const vueT = moteur.vueTheorique(j)
  const theoriques = balayage(vueT)
  const habituel = habituelle(theoriques)

  let vueR = null
  if (cible.aujourdhui && frais(tempsReel, maintenant.getTime())) {
    const candidate = moteur.vueTempsReel(j, tempsReel, cible.origineMs)
    if (candidate.misesAJour) vueR = candidate
  }
  let simule = false
  if (incident && habituel) {
    const ligneCible = habituel.lignes[0]
    const t0 = Math.max(cible.maintenantSec, habituel.departSec - 300)
    vueR = moteur.avecIncident(j, vueR || vueT, ligneCible, t0, t0 + 25 * 60)
    simule = true
  }
  const vue = vueR || vueT
  const rt = vueR ? balayage(vueR) : theoriques
  if (!habituel && !rt.length) return { erreur: 'aucun_trajet', message: lignesHorsModes.size ? 'Aucun trajet avec les modes choisis à cet horaire.' : 'Aucun trajet trouvé entre ces lieux pour cet horaire.' }

  // L'itinéraire habituel est-il perturbé ? On refait le même trajet (mêmes lignes) aux horaires réels
  let retardSec = 0
  let continuer = null
  const lignesPerturbees = new Set()
  const supprime = habituel?.courses.some((c) => vue.annulees.has(c))
  if (vueR && habituel) {
    continuer = moteur.retimer(j, vueR, habituel, sortie)
    retardSec = continuer ? continuer.arriveeSec - habituel.arriveeSec : 0
    for (const l of continuer ? continuer.lignesRetard : habituel.lignes) lignesPerturbees.add(l)
  }
  const perturbe = vueR && habituel && (supprime || !continuer || retardSec >= SEUIL_RETARD)

  const fiabilite = (x) => {
    if (!vueR || !x.legs.some((l) => l.departureSource === 'estimated' || l.arrivalSource === 'estimated')) return 'unknown'
    let pire = 0
    for (const e of x.brut.etapes) if (e.type === 'bus') pire = Math.max(pire, vueR.dep[e.board] - j.depS[e.board])
    return pire >= 600 ? 'low' : pire >= 180 ? 'medium' : 'high'
  }
  const vers = (x, extra = {}) => {
    const passages = x.legs.filter((l) => l.mode !== 'marche')
    const estimations = passages.flatMap((l) => [l.departureSource, l.arrivalSource])
    const estimes = estimations.filter((s) => s === 'estimated').length
    const serviceDate = dateIso(cible.jour)
    const iso = (secondes) => new Date(cible.origineMs + secondes * 1000).toISOString()
    return {
      id: serviceDate + ':' + x.cle, operator: 'Ilévia', legs: x.legs, durationMin: x.durationMin,
      departureMin: Math.round(x.departSec / 60), arrivalMin: Math.round(x.arriveeSec / 60), serviceDate,
      departureAt: iso(x.departSec), arrivalAt: iso(x.arriveeSec),
      transfers: x.transfers, walkMin: x.walkMin, reliability: fiabilite(x), disruptions: [], availability: 'available',
      timing: simule ? 'simulated' : estimes === 0 ? 'planned' : estimes === estimations.length ? 'estimated' : 'mixed',
      ...extra,
    }
  }

  const reponse = (journeys) => ({
    journeys,
    realtime: !simule && journeys.some((j) => j.timing === 'estimated' || j.timing === 'mixed' || j.disruptions.some((d) => d.source === 'realtime')),
    realtimeAt: !simule && vueR?.horodatageMs ? new Date(vueR.horodatageMs).toISOString() : null,
    simulated: simule,
    day: cible.aujourdhui ? 'today' : 'future',
    date: dateIso(cible.jourCivil),
    targetAt: mode === 'arrival' ? new Date(cible.origineMs + fin * 1000).toISOString() : null,
    disruption: null,
    continueArrivalMin: null,
  })

  const choisir = (liste, n) => {
    // d'abord ceux qui arrivent à l'heure, en partant le plus tard possible, puis les plus courts
    const tries = [...liste].sort(pertinence)
    const pris = []
    const vus = new Set()
    for (const x of tries) {
      const sig = x.lignes.join(',')
      if (vus.has(sig)) continue
      vus.add(sig)
      pris.push(x)
      if (pris.length >= n) break
    }
    return pris
  }

  if (!perturbe) {
    // Trajets variés : le meilleur, puis les meilleurs qui évitent chacune des lignes du premier
    const variantes = (habituel || habituelle(rt)).lignes.flatMap((l) => balayage(vue, new Set([l])))
    return reponse(choisir([...rt, ...variantes], 4).map((x) => vers(x)))
  }

  // L'option initiale reste visible pour expliquer l'incident, sans ETA si elle ne peut plus être suivie.
  const noms = [...lignesPerturbees].map((l) => moteur.libelleLigne(moteur.lignes[l])).join(', ') || 'votre trajet'
  const indisponible = supprime || !continuer
  const arretSaute = !supprime && !continuer && habituel.courses.some((c) => vue.sautees.has(c))
  const retardMin = indisponible ? null : Math.round(retardSec / 60)
  const titre = supprime ? 'Course supprimée' : arretSaute ? 'Arrêt non desservi' : indisponible ? 'Trajet à recalculer' : 'Retard sur le trajet'
  const message = simule
    ? `Simulation sur ${noms}.`
    : `${titre} · ${noms}.`
  const recalcul = !indisponible && moteur.enTrajet(j, vue, continuer.brut, d.point, '', o.point)
  const habituelReel = vers(recalcul || habituel, {
    id: 'habituel:' + habituel.cle, habitual: true,
    arrivalMin: indisponible ? null : Math.round(continuer.arriveeSec / 60),
    arrivalAt: indisponible ? null : new Date(cible.origineMs + continuer.arriveeSec * 1000).toISOString(),
    durationMin: indisponible ? null : Math.round((continuer.arriveeSec - (recalcul || habituel).departSec) / 60),
    availability: indisponible ? 'unavailable' : 'available',
    reliability: 'low',
    disruptions: [{
      id: 'impact-trajet', effect: supprime ? 'NO_SERVICE' : arretSaute ? 'STOP_SKIPPED' : indisponible ? 'REPLAN' : 'SIGNIFICANT_DELAYS',
      title: titre, message, delayMin: retardMin, simulated: simule, source: simule ? 'simulation' : 'realtime',
    }],
  })
  // Alternatives : l'utilisateur est au départ à l'heure de son trajet habituel. On cherche les arrivées les plus tôt
  // en évitant les lignes perturbées, puis en variant le premier choix.
  const alt = new Map()
  // Une seule alternative par combinaison de lignes (la même, un départ plus tard, n'est pas une vraie option) :
  // on garde celle qui arrive le plus tôt
  const essayer = (debutSec, interdites) => {
    const r = moteur.csa(j, vue, o.acces, sortie, debutSec, exclureLignes(interdites))
    const tr = r && moteur.enTrajet(j, vue, r, d.point, '', o.point)
    if (!tr) return tr
    const sig = tr.lignes.join(',')
    const deja = alt.get(sig)
    if (!deja || tr.arriveeSec < deja.arriveeSec) alt.set(sig, tr)
    return tr
  }
  const t0 = Math.max(cible.maintenantSec, habituel.departSec - 300)
  const premiere = essayer(t0, lignesPerturbees)
  if (premiere) essayer(t0, new Set([...lignesPerturbees, ...premiere.lignes]))
  essayer(t0 + 600, lignesPerturbees)
  if (!alt.size && indisponible && rt.length) {
    // Une autre course de la même ligne peut être la seule solution encore possible.
    for (const x of rt) {
      if (x.departSec >= t0 && x.cle !== habituel.cle) alt.set(x.lignes.join(','), x)
    }
  }
  const alternatives = [...alt.values()].sort((a, b) => a.arriveeSec - b.arriveeSec).slice(0, 3).map((x) => vers(x))
  return reponse([habituelReel, ...alternatives])
}

// ------------------------------------------------------------ chargement des données et fournisseur

async function chargerHoraires(url, fichier, fetchImpl, log, moteur) {
  const fichierPresent = fs.existsSync(fichier)
  if (fichierPresent && Date.now() - fs.statSync(fichier).mtimeMs < 24 * 3600 * 1000) {
    return moteur || creerMoteur(lireZip(fichier))
  }
  const temporaire = fichier + '.' + process.pid + '.tmp'
  try {
    log(`téléchargement des horaires : ${url}`)
    const rep = await fetchImpl(url, { signal: AbortSignal.timeout(25_000) })
    if (!rep.ok) throw new Error('HTTP ' + rep.status)
    fs.mkdirSync(path.dirname(fichier), { recursive: true })
    fs.writeFileSync(temporaire, Buffer.from(await rep.arrayBuffer()))
    const prochain = creerMoteur(lireZip(temporaire))
    if (!prochain.services.size || !prochain.arrets.length || !prochain.courses.length) throw new Error('Horaires GTFS incomplets.')
    fs.renameSync(temporaire, fichier)
    return prochain
  } catch (e) {
    if (!fichierPresent) throw e
    log('horaires non renouvelés, utilisation de la copie existante : ' + e.message)
    return moteur || creerMoteur(lireZip(fichier))
  } finally {
    if (fs.existsSync(temporaire)) fs.unlinkSync(temporaire)
  }
}

export function lireZip(fichier) {
  const voulus = new Set(['stops.txt', 'routes.txt', 'trips.txt', 'stop_times.txt', 'calendar.txt', 'calendar_dates.txt'])
  const f = unzipSync(new Uint8Array(fs.readFileSync(fichier)), { filter: (x) => voulus.has(x.name) })
  const txt = (nom) => (f[nom] ? strFromU8(f[nom]) : null)
  return { stops: txt('stops.txt'), routes: txt('routes.txt'), trips: txt('trips.txt'), stop_times: txt('stop_times.txt'), calendar: txt('calendar.txt'), calendar_dates: txt('calendar_dates.txt') }
}

export function creerIlevia(config = {}, { fetchImpl = fetch, log = console.log, dossier = config.gtfsDir || 'data/gtfs' } = {}) {
  let moteur = null
  let erreur = null
  let cache = { at: 0, flux: null }
  let requeteRT = null
  let chargement = null
  const adressesEnMemoire = new Map()

  function fluxTempsReel() {
    if (Date.now() - cache.at < (cache.flux ? 20_000 : 5_000)) {
      return Promise.resolve(frais(cache.flux, Date.now()) ? cache.flux : null)
    }
    if (!requeteRT) {
      requeteRT = (async () => {
        try {
          const rep = await fetchImpl(URL_RT, { signal: AbortSignal.timeout(8000) })
          if (!rep.ok) throw new Error('HTTP ' + rep.status)
          const flux = GtfsRt.transit_realtime.FeedMessage.decode(new Uint8Array(await rep.arrayBuffer()))
          const nouveau = frais(flux, Date.now()) && horodatageFlux(flux) >= (horodatageFlux(cache.flux) ?? 0)
          cache = { at: Date.now(), flux: nouveau ? flux : cache.flux }
        } catch (e) {
          log('temps réel indisponible : ' + e.message)
          cache.at = Date.now()
        }
        return frais(cache.flux, Date.now()) ? cache.flux : null
      })().finally(() => { requeteRT = null })
    }
    return requeteRT
  }

  const mesurer = async () => {
    const flux = await fluxTempsReel()
    if (!flux) return { reseau: 'Ilévia (Lille)', status: 'unavailable', source: URL_RT }
    const horodatage = horodatageFlux(flux)
    return {
      reseau: 'Ilévia (Lille)', status: 'fresh', source: URL_RT, horodatageFlux: new Date(horodatage).toISOString(),
      ageSecondes: Math.max(0, Math.round((Date.now() - horodatage) / 1000)), entites: flux.entity.length,
      miseAJourDeCourses: flux.entity.filter((e) => e.tripUpdate).length,
      alertes: flux.entity.filter((e) => e.alert).length,
    }
  }

  return {
    name: 'Ilévia (données ouvertes)',
    real: true,
    get ready() { return Boolean(moteur) },
    get error() { return erreur },

    mesurer,
    infosTrafic: creerInfosTrafic(fetchImpl),
    actualiserLieu: (id) => moteur?.actualiserLieu(id) ?? null,
    charger() {
      if (!chargement) {
        chargement = (async () => {
          try {
            const fichier = path.join(dossier, 'ilevia.zip')
            const debut = Date.now()
            const prochain = await chargerHoraires(config.gtfsUrl || URL_GTFS, fichier, fetchImpl, log, moteur)
            moteur = prochain
            erreur = null
            log(`horaires chargés : ${moteur.arrets.length} arrêts, ${moteur.courses.length} courses, en ${Date.now() - debut} ms`)
          } catch (e) {
            erreur = e.message
            throw e
          }
        })().finally(() => { chargement = null })
      }
      return chargement
    },

    async places({ q, arretsSeulement = false }) {
      if (!moteur) throw new Error('chargement')
      const arrets = moteur.lieuxParNom(q, arretsSeulement ? 10 : 5)
      if (arretsSeulement) return arrets
      let adresses = []
      const clePlace = q.toLowerCase().trim()
      const connue = adressesEnMemoire.get(clePlace)
      if (connue && Date.now() - connue.at < 300000) return [...arrets, ...connue.adresses]
      try {
        const url = `${URL_BAN}?q=${encodeURIComponent(q)}&limit=8&lat=50.63&lon=3.06`
        const rep = await fetchImpl(url, { signal: AbortSignal.timeout(4000) })
        if (rep.ok) {
          adresses = ((await rep.json()).features || [])
            .filter((f) => f.properties.postcode?.startsWith('59') || f.properties.postcode?.startsWith('62'))
            .filter((f) => typeof f.properties.label === 'string' && Array.isArray(f.geometry?.coordinates) && f.geometry.coordinates.length === 2 && f.geometry.coordinates.every(Number.isFinite))
            .map((f) => ({ id: `addr:${f.geometry.coordinates[0].toFixed(5)},${f.geometry.coordinates[1].toFixed(5)}`, label: f.properties.label, type: 'address', lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] }))
            .filter((lieu) => moteur.resoudre(lieu.id))
            .slice(0, 3)
          adressesEnMemoire.set(clePlace, { at: Date.now(), adresses }) // on ne mémorise que les réponses réussies
          if (adressesEnMemoire.size > 200) adressesEnMemoire.delete(adressesEnMemoire.keys().next().value)
        }
      } catch { /* sans les adresses, les arrêts restent proposés */ }
      return [...arrets, ...adresses]
    },

    async departures({ stationId }) {
      if (!moteur) throw new Error('chargement')
      if (!stationId.startsWith('station:')) return { departures: [], station: null }
      const lieu = moteur.resoudre(stationId)
      if (!lieu) return { departures: [], station: null }
      const maintenant = new Date()
      const paris = partiesParis(maintenant)
      const flux = await fluxTempsReel()
      const station = new Set(lieu.acces.map(({ s }) => s))
      const jours = [paris.jour, ajouterJours(paris.jour, -1), ajouterJours(paris.jour, 1)]
      const departs = []
      const limite = maintenant.getTime() + 2 * 3600_000
      for (const jour of jours) {
        const j = moteur.journee(jour)
        const origine = origineJourGtfs(jour)
        const vue = jour !== jours[2] && frais(flux, maintenant.getTime()) ? moteur.vueTempsReel(j, flux, origine) : moteur.vueTheorique(j)
        for (let c = 0; c < j.total; c++) {
          if (!j.embarquement[c] || !station.has(j.dStop[c])) continue
          const course = moteur.courses[j.tCourse[c]]
          const ligne = moteur.lignes[course.ligne]
          const prevu = origine + j.depS[c] * 1000
          const statut = vue.annulees.has(j.tCourse[c]) ? 'cancelled'
            : !vue.embarquement[c] ? 'skipped' : vue.depEstime?.[c] ? 'estimated' : 'planned'
          const estimate = statut === 'estimated' ? origine + vue.dep[c] * 1000 : null
          const quand = estimate ?? prevu
          if (quand < maintenant.getTime() || quand > limite) continue
          // Une course qui termine sur un autre quai de la même station n'offre aucun départ utile.
          const indexCourse = j.tCourse[c]
          const finCourse = j.premiere[indexCourse] + j.nbConn[indexCourse]
          let dessertUnAutreArret = false
          for (let suite = c; suite < finCourse; suite++) {
            if (j.descente[suite] && !station.has(j.aStop[suite])) {
              dessertUnAutreArret = true
              break
            }
          }
          if (!dessertUnAutreArret) continue
          departs.push({
            id: jour + ':' + course.id + ':' + j.seqDep[c], when: quand,
            line: moteur.libelleLigne(ligne), direction: course.destination || null,
            plannedAt: new Date(prevu).toISOString(), estimatedAt: estimate === null ? null : new Date(estimate).toISOString(),
            status: statut,
          })
        }
      }
      return {
        station: { id: stationId, label: lieu.nom },
        departures: departs.sort((a, b) => a.when - b.when).slice(0, 25).map(({ when, ...depart }) => depart),
        through: new Date(limite).toISOString(), realtimeAt: flux ? new Date(horodatageFlux(flux)).toISOString() : null,
      }
    },

    async journeys({ fromId, toId, arriveBy, incident, dateIso: date, mode = 'arrival', maintenant = new Date(), modesTransport }) {
      if (!moteur) throw new Error('chargement')
      const arriveBySec = mode === 'departure' ? null : hhmmVersSecondes(arriveBy)
      const cible = jourVise(arriveBySec, maintenant, { date, mode })
      const tempsReel = cible?.aujourdhui ? await fluxTempsReel() : null
      const entree = { origine: fromId, destination: toId, arriveBySec, maintenant, tempsReel, incident: incident === true, date, mode, modesTransport }
      let r = chercher(moteur, entree)
      // Les courses d'un jour GTFS peuvent continuer après minuit civil.
      const changement = cible && (
        mode === 'arrival' && partiesParis(new Date(cible.origineMs + cible.cibleSec * 1000)).secondes < 4 * 3600 ? -1
          : mode === 'departure' && partiesParis(maintenant).secondes < 4 * 3600 ? -1
          : mode === 'departure' && partiesParis(maintenant).secondes >= 22 * 3600 ? 1
          : 0
      )
      if (changement && !incident) {
        const supplement = chercher(moteur, { ...entree, service: ajouterJours(cible.jour, changement), tempsReel: changement > 0 ? null : tempsReel })
        if (r.erreur === 'aucun_trajet' || r.erreur === 'pas_de_service') {
          if (!supplement.erreur) r = supplement
        } else if (!r.erreur && !supplement.erreur) {
          const incidentDetecte = r.journeys.some((j) => j.habitual) ? r : supplement.journeys.some((j) => j.habitual) ? supplement : null
          if (incidentDetecte) return incidentDetecte
          const trier = mode === 'departure' ? (a, b) => a.arrivalAt.localeCompare(b.arrivalAt)
            : (a, b) => {
              const cibleMs = cible.origineMs + cible.cibleSec * 1000
              const ponctuel = (j) => Date.parse(j.arrivalAt) <= cibleMs
              return Number(ponctuel(b)) - Number(ponctuel(a))
                || (ponctuel(a) ? b.departureAt.localeCompare(a.departureAt) : a.arrivalAt.localeCompare(b.arrivalAt))
            }
          const journeys = [...r.journeys, ...supplement.journeys].sort(trier).slice(0, 4)
          r = { ...r, journeys, realtime: journeys.some((j) => ['mixed', 'estimated'].includes(j.timing)) }
        }
      }
      if (r.erreur) {
        const e = new Error(r.message)
        e.code = r.erreur
        e.status = r.erreur === 'heure_invalide' ? 400 : 404
        throw e
      }
      return r
    },
  }
}

export { partiesParis }
