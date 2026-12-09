import itineraireTypes from './presentation-itineraires.json' with { type: 'json' }
import { dateIso, hhmmVersSecondes, jourVise } from './temps.js'

const DEPART = 'station:920'  // Gare Lille Flandres
const ARRIVEE = 'station:3941' // Euratechnologies
const RETARD_MIN = 31
const DELAI_CIBLE_MIN = 35
const PREMIERE_ETAPE = Math.min(...itineraireTypes.map(({ depart }) => depart))

// Les parcours et leurs tracés sont issus du GTFS Ilévia. Le retard et le
// placement des horaires constituent un scénario de présentation, pas un bulletin trafic.
export function scenarioPresentation({ from, to, mode, arrive, date, modesTransport, maintenant = new Date() }) {
  if (from !== DEPART || to !== ARRIVEE) return null
  if (modesTransport && !['metro', 'bus'].every((type) => modesTransport.includes(type))) return null

  const cible = jourVise(mode === 'arrival' ? hhmmVersSecondes(arrive) : null, maintenant, { date, mode })
  if (!cible) return null
  const premierDepart = Math.ceil(cible.maintenantSec / 60) - PREMIERE_ETAPE
  const depart = mode === 'arrival' ? Math.max(premierDepart, cible.cibleSec / 60 - DELAI_CIBLE_MIN) : premierDepart
  const iso = (min) => new Date(cible.origineMs + min * 60_000).toISOString()
  const dateService = dateIso(cible.jour)

  const conduire = ({ id, depart: debut, arrivee: fin, transfers, walkMin, legs }, retard = 0) => {
    const horaire = (delta) => iso(depart + retard + delta)
    return {
      id, operator: 'Ilévia', durationMin: fin - debut, transfers, walkMin,
      departureMin: depart + retard + debut, arrivalMin: depart + retard + fin,
      departureAt: horaire(debut), arrivalAt: horaire(fin), serviceDate: dateService,
      timing: 'simulated', reliability: 'unknown', availability: 'available', disruptions: [],
      legs: legs.map(({ depart: montee, arrivee: descente, ...etape }) => ({
        ...etape,
        departureAt: montee === undefined ? undefined : horaire(montee),
        arrivalAt: descente === undefined ? undefined : horaire(descente),
        departureSource: 'simulated', arrivalSource: 'simulated',
      })),
    }
  }

  const [ancien, ...alternatives] = itineraireTypes
  const initial = conduire(ancien)
  const retarde = conduire(ancien, RETARD_MIN)
  return {
    journeys: [{
      ...retarde, habitual: true, reliability: 'low',
      disruptions: [{
        id: 'presentation-retard-m2', effect: 'SIGNIFICANT_DELAYS',
        title: 'Retard sur le métro M2', message: `Un retard de ${RETARD_MIN} minutes est simulé sur le trajet initial.`,
        delayMin: RETARD_MIN, source: 'simulation', simulated: true,
      }],
    }, ...alternatives.map((t) => conduire(t))],
    presentation: { arriveeInitiale: initial.arrivalAt },
    simulated: true, realtime: false, realtimeAt: null, date: dateIso(cible.jourCivil),
    targetAt: iso(mode === 'arrival' ? cible.cibleSec / 60 : depart + DELAI_CIBLE_MIN),
  }
}
