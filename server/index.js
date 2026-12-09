import { assembler } from './serveur.js'
import { demarrerSurveillance } from './monitor.js'

const { config, db, provider, app, push } = await assembler()

demarrerSurveillance({ db, provider, push }, config.monitorIntervalMin)

app.listen(config.port, config.host, () => {
  console.log(`TrajetIA : http://localhost:${config.port}`)
  console.log(`  base de données : ${db.type === 'postgres' ? 'PostgreSQL (DATABASE_URL)' : 'PostgreSQL local intégré (' + config.databaseUrl + ')'}`)
  console.log(`  données de transport : ${provider.real ? provider.name + ' (réelles)' : 'DÉMONSTRATION (fictives)'}`)
  const nomIa = config.aiBaseUrl ? `${new URL(config.aiBaseUrl).host} · ${config.aiModel}`
    : config.aiAppleExecutable ? 'Apple Intelligence' : 'Claude · ' + config.aiModel
  console.log(`  IA : ${config.aiEnabled ? nomIa : 'non configurée : recommandation automatique par règles (gratuite)'}`)
  console.log(`  notifications : ${push.configure ? 'actives' : 'non configurées (npm run vapid)'}`)
})

// Les horaires se chargent en arrière-plan : le serveur répond déjà, et dit « chargement » le temps qu'il faut
if (typeof provider.charger === 'function') {
  const recharger = () => provider.charger().catch((e) => console.error('horaires Ilévia indisponibles :', e.message))
  recharger()
  setInterval(recharger, 15 * 60_000).unref()
}
