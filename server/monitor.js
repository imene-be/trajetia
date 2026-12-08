// Surveillance des perturbations : à intervalle régulier, pour chaque trajet enregistré
// avec alertes actives, on demande les itinéraires en temps réel. Si l'arrivée dépasse
// l'heure voulue ou si une perturbation grave touche le trajet, on crée une alerte
// (une seule par trajet, par jour et par type) et on envoie une notification.
//
// Deux façons de la déclencher :
//  - serveur permanent : un minuteur (demarrerSurveillance) ;
//  - Vercel : la route /api/cron/surveillance, appelée de l'extérieur toutes les 5 minutes.

import { dateIso, hhmmVersSecondes, partiesParis } from './temps.js'

const hhmm = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
const enCours = new WeakSet()

export async function surveillerUneFois(options) {
  if (enCours.has(options.db)) return { vérifiés: 0, alertes: 0, raison: 'surveillance déjà en cours' }
  enCours.add(options.db)
  try {
    return await surveiller(options)
  } finally {
    enCours.delete(options.db)
  }
}

async function surveiller({ db, provider, push, maintenant = new Date(), log = () => {} }) {
  if (!provider || !provider.real) return { vérifiés: 0, alertes: 0, raison: 'aucune source de données réelle' }
  if (provider.ready === false) return { vérifiés: 0, alertes: 0, enErreur: 1, raison: 'horaires indisponibles' }
  const { jour, secondes } = partiesParis(maintenant)
  const minutes = Math.floor(secondes / 60)
  const trajets = await db.all('SELECT t.*, u.id AS uid FROM trips t JOIN users u ON u.id = t.user_id WHERE t.alerts_on = 1')
  let verifies = 0
  let alertes = 0
  let enErreur = 0
  for (const t of trajets) {
    const limite = hhmmVersSecondes(t.arrive_by) / 60
    if (minutes < limite - 120 || minutes >= limite) continue // seulement dans les 2 h avant l'heure d'arrivée
    verifies++
    try {
      const { journeys, realtime } = await provider.journeys({
        fromId: t.from_id, toId: t.to_id, arriveBy: t.arrive_by, dateIso: dateIso(jour), maintenant,
      })
      if (!journeys.length) continue
      const candidates = journeys.filter((j) => j.availability !== 'unavailable' && Number.isFinite(j.arrivalMin))
      const meilleur = candidates.sort((a, b) => a.arrivalMin - b.arrivalMin)[0]
      const habituel = journeys.find((j) => j.habitual && j.disruptions?.length)
      const enRetard = realtime !== false && meilleur && meilleur.arrivalMin > limite
      const grave = realtime !== false && candidates.length > 0 && candidates.every((j) => j.reliability === 'low')
      if (!enRetard && !grave && !habituel) continue
      const type = enRetard ? 'retard' : 'perturbation'
      const titre = `Perturbation sur « ${t.name} »`
      const impact = habituel?.disruptions[0].message
      const corps = enRetard
        ? `Arrivée ${meilleur.timing === 'planned' ? 'prévue' : 'estimée'} à ${hhmm(meilleur.arrivalMin)}, après ${t.arrive_by}.`
        : impact && meilleur
        ? `${impact} Option disponible à ${hhmm(meilleur.arrivalMin)}.`
        : impact || 'Une perturbation touche votre trajet. Consultez les options disponibles.'
      // Une seule alerte par trajet, par jour et par type : la base refuse le doublon
      const { count } = await db.run(
        'INSERT INTO alerts (user_id, trip_id, signature, title, body, severity) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (user_id, signature) DO NOTHING',
        [t.uid, t.id, `${t.id}:${jour}:${type}`, titre, corps, 'warn'],
      )
      if (count) {
        alertes++
        await push.envoyerAUtilisateur(t.uid, { title: titre, body: corps, url: '/?ecran=alertes&favori=' + t.id })
      }
    } catch (e) {
      if (e.code !== 'aucun_trajet' && e.code !== 'pas_de_service') enErreur++
      log(`surveillance trajet ${t.id}: ${e.message}`)
    }
  }
  return { vérifiés: verifies, alertes, ...(enErreur ? { enErreur } : {}) }
}

export function demarrerSurveillance(deps, intervalleMin) {
  const minuteur = setInterval(() => { surveillerUneFois({ ...deps, log: console.warn }).catch((e) => console.warn('surveillance:', e.message)) }, intervalleMin * 60_000)
  minuteur.unref()
  return () => clearInterval(minuteur)
}
