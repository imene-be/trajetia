import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { scenarioPresentation } from './presentation.js'
import { MODES_TRANSPORT } from './modes-transport.js'
import { fraicheurIlevia } from './providers/ilevia.js'

const HEURE = /^([01]\d|2[0-3]):[0-5]\d$/

// Recherche de lieux et d'itinéraires, départs par arrêt et état du temps réel.
export function creerItineraires({ provider, fraicheur = provider?.mesurer || fraicheurIlevia }) {
  const router = Router()
  router.use(['/places', '/journeys', '/departures', '/traffic', '/data-freshness'], rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false }))

  const source = () => ({ name: provider.name, real: provider.real })
  // Les horaires d'un réseau se chargent au démarrage (quelques secondes) : on le dit clairement
  const enChargement = (res) => res.status(503).json({
    error: provider.error ? 'source_indisponible' : 'chargement',
    message: provider.error ? 'Les horaires Ilévia sont temporairement indisponibles.' : 'Les horaires Ilévia se chargent.',
  })
  const erreurSource = (res, e) => ([400, 404].includes(e.status)
    ? res.status(e.status).json({ error: e.code || 'introuvable', message: e.message })
    : res.status(502).json({ error: 'source_en_erreur', message: 'La source de données ne répond pas.' }))
  const indisponible = (res) => res.status(503).json({
    error: 'source_indisponible',
    message: 'La source Ilévia est temporairement indisponible.',
  })

  router.get('/places', async (req, res) => {
    if (!provider) return indisponible(res)
    if (provider.ready === false) return enChargement(res)
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
    if (q.length < 2 || q.length > 100) {
      return res.status(400).json({ error: 'requete_invalide', message: 'Saisissez au moins 2 caractères.' })
    }
    try {
      res.json({ source: source(), places: await provider.places({ q, arretsSeulement: req.query.type === 'stop_area' }) })
    } catch (e) {
      erreurSource(res, e)
    }
  })

  router.get('/departures', async (req, res) => {
    if (!provider?.departures) return indisponible(res)
    if (provider.ready === false) return enChargement(res)
    const stationId = req.query.station
    if (typeof stationId !== 'string' || stationId.length > 120 || !stationId.startsWith('station:')) {
      return res.status(400).json({ error: 'requete_invalide', message: 'Sélectionnez un arrêt Ilévia.' })
    }
    try {
      const rep = await provider.departures({ stationId })
      if (!rep.station) return res.status(404).json({ error: 'lieu_inconnu', message: 'Cet arrêt est introuvable.' })
      return res.json({ source: source(), ...rep })
    } catch (e) {
      return erreurSource(res, e)
    }
  })

  router.get('/traffic', async (_req, res) => {
    try {
      if (provider?.infosTrafic) return res.json(await provider.infosTrafic())
    } catch { /* l’interface affiche l’état du service et permet de réessayer */ }
    return res.status(503).json({ error: 'trafic_indisponible', message: 'L’info trafic Ilévia est temporairement indisponible.' })
  })

  router.get('/journeys', async (req, res) => {
    if (!provider) return indisponible(res)
    if (provider.ready === false) return enChargement(res)
    const { from, to, arrive, scenario, date, mode = 'arrival', transports } = req.query
    const lieuValide = (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 120
    const dateValide = date === undefined || (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
      && !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date)
    if (!lieuValide(from) || !lieuValide(to) || !dateValide || !['arrival', 'departure'].includes(mode)
      || (mode === 'arrival' && (typeof arrive !== 'string' || !HEURE.test(arrive))) || (mode === 'departure' && date)) {
      return res.status(400).json({ error: 'requete_invalide', message: 'Sélectionnez deux lieux et une heure d’arrivée valide ou un départ maintenant.' })
    }
    let modesTransport
    if (transports !== undefined) {
      modesTransport = typeof transports === 'string' ? transports.split(',') : []
      if (!modesTransport.length || modesTransport.length > Object.keys(MODES_TRANSPORT).length
        || modesTransport.some((type) => !Object.hasOwn(MODES_TRANSPORT, type))) {
        return res.status(400).json({ error: 'transports_invalides', message: 'Sélectionnez le métro, le tram ou le bus.' })
      }
    }
    if (from === to && provider.real) {
      return res.status(400).json({ error: 'lieux_identiques', message: 'Le départ et l’arrivée doivent être différents.' })
    }
    try {
      // Gare Lille Flandres → Euratechnologies est le trajet de démonstration : retard toujours simulé
      const presentation = provider.real
        ? scenarioPresentation({ from, to, mode, arrive, date, modesTransport })
        : null
      if (presentation) return res.json({ source: { name: provider.name, real: false }, ...presentation })

      const donnees = await provider.journeys({
        fromId: from, toId: to, arriveBy: arrive, mode, dateIso: date, modesTransport,
        scenario: provider.real ? undefined : scenario,
      })
      return res.json({ source: source(), ...donnees })
    } catch (e) {
      return erreurSource(res, e)
    }
  })

  // Mesure réelle de l'âge du flux temps réel (aide à trancher l'incertitude « fraîcheur des données »)
  router.get('/data-freshness', async (_req, res) => {
    try {
      res.json({ reseaux: [await fraicheur()] })
    } catch {
      res.status(502).json({ error: 'source_en_erreur', message: 'Flux temps réel injoignable.' })
    }
  })

  return router
}
