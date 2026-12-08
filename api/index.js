// Toutes les routes /api sont traitées par Express, y compris au démarrage à froid.
import { assembler } from '../server/serveur.js'

let instance

function demarrer() {
  if (!instance) {
    instance = assembler().catch((e) => { instance = null; throw e })
  }
  return instance
}

export default async function handler(req, res) {
  try {
    const { app, provider } = await demarrer()
    // La session et les réglages restent indépendants de la disponibilité des horaires.
    if (/^\/api\/(places|journeys|departures|cron\/surveillance)(?:[/?]|$)/.test(req.url)) {
      await provider.charger().catch((e) => console.error('horaires Ilévia :', e.message))
    }
    return app(req, res)
  } catch (e) {
    console.error('démarrage impossible :', e.message)
    res.statusCode = 503
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ error: 'demarrage_impossible', message: 'TrajetIA est temporairement indisponible.' }))
  }
}
