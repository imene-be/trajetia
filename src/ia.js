// Le classement par critères reste disponible pendant la réponse du serveur.
import { api } from './api.js'
import { arriveAvant, enMinutes, heureDate, minuteAffichee } from './data.js'
import { comparerPriorite, explicationsParPriorite } from '../server/criteres-transport.js'

const DELAI_CLIENT_MS = 12_000

function score(t, prefs, arrivee, arriverPour) {
  let s = arrivee
  if (prefs.arriverHeure && arriverPour !== null && arrivee > arriverPour) s += 20 + (arrivee - arriverPour)
  if (prefs.moinsChangements) s += t.correspondances * 4
  if (prefs.moinsMarche) s += t.marche * 0.5
  if (prefs.eviterRetards) s += t.risque
  return s
}

function mesures(t, dates) {
  return {
    id: t.id, arrivalMin: dates ? minuteAffichee(t.arriveeAt) : t.arrivee,
    transfers: t.correspondances, walkMin: t.marche,
  }
}

const arriveesDatees = (trajets) => trajets.every((t) => minuteAffichee(t.arriveeAt) !== null)
const minuteCible = (cible, dates) => dates ? minuteAffichee(cible) : cible ? enMinutes(heureDate(cible)) : null

export function expliquerChoix(trajets, trajet, priorite) {
  const dates = arriveesDatees(trajets)
  return explicationsParPriorite(trajets.map((t) => mesures(t, dates)), mesures(trajet, dates), priorite)[0]
}

export function classer(trajets, priorite, prefs, cible) {
  const dates = arriveesDatees(trajets)
  const arriveeVoulue = minuteCible(cible, dates)
  return [...trajets].sort((a, b) => {
    const ma = mesures(a, dates)
    const mb = mesures(b, dates)
    const premier = priorite === 'arrivee' ? arriveAvant(a, b) : comparerPriorite(ma, mb, priorite)
    return premier || score(a, prefs, ma.arrivalMin, arriveeVoulue) - score(b, prefs, mb.arrivalMin, arriveeVoulue) || arriveAvant(a, b)
  })
}

export function trierParArrivee(trajets) {
  return [...trajets].sort(arriveAvant)
}

const SECOURS = { idTrajet: null, raison: '', source: 'secours' }

export async function demanderRecommandation(trajets, priorite, prefs, cible, trajetInitial, signal) {
  const dates = arriveesDatees(trajets)
  const horaires = trajets.map((t) => mesures(t, dates))
  // Les minutes du jour de service ne sont pas comparables entre deux jours GTFS.
  const origine = dates ? Math.min(...horaires.map((t) => t.arrivalMin)) : 0
  const relative = (min) => min === null ? null : min - origine
  const demande = {
    alternatives: trajets.map((t, i) => ({
      ...horaires[i], arrivalMin: relative(horaires[i].arrivalMin), arrivalLabel: heureDate(t.arriveeAt, t.arrivee),
      durationMin: t.duree, reliability: t.reliabilite, modes: t.etapes.map((e) => e.mode),
    })),
    arriveByMin: relative(minuteCible(cible, dates)),
    continueArrivalMin: trajetInitial ? relative(mesures(trajetInitial, dates).arrivalMin) : null,
    prefs: {
      priorite, arriverHeure: prefs.arriverHeure, moinsChangements: prefs.moinsChangements,
      moinsMarche: prefs.moinsMarche, eviterRetards: prefs.eviterRetards,
    },
  }
  try {
    const delai = AbortSignal.timeout(DELAI_CLIENT_MS)
    const rep = await api.recommander(demande, signal ? AbortSignal.any([signal, delai]) : delai)
    if (rep.source !== 'ia' && rep.source !== 'regles') return { ...SECOURS, cause: rep.cause }
    return { idTrajet: rep.routeId, raison: rep.reason, source: rep.source }
  } catch {
    return { ...SECOURS, cause: 'erreur' }
  }
}
