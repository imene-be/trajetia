// Configuration lue dans les variables d'environnement (voir .env.example).
// Aucun secret n'est écrit dans le code.
const isProd = process.env.NODE_ENV === 'production'

export function loadConfig(overrides = {}) {
  const aiAppleExecutable = process.platform === 'darwin' ? process.env.AI_APPLE_EXECUTABLE || '' : ''
  const config = {
    isProd,
    port: Number(process.env.PORT || 3001),
    host: process.env.HOST || (isProd ? '0.0.0.0' : '127.0.0.1'),
    // PostgreSQL : DATABASE_URL (ou POSTGRES_URL fournie par Vercel/Neon). Sans adresse : PostgreSQL local intégré (PGlite) dans data/pgdata
    databaseUrl: process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.DB_PATH || 'data/pgdata',
    // Dossier où télécharger les horaires (sur Vercel seul /tmp est inscriptible)
    gtfsDir: process.env.GTFS_DIR || 'data/gtfs',
    // Secret pour la route de surveillance appelée de l'extérieur (Vercel)
    cronSecret: process.env.CRON_SECRET || '',
    jwtSecret: process.env.JWT_SECRET || (isProd ? '' : 'dev-only-secret-change-me-please-0123456789'),
    bcryptCost: Number(process.env.BCRYPT_COST || 12),
    // Origines autorisées pour les requêtes qui modifient des données (protection CSRF en plus du cookie SameSite)
    allowedOrigins: (process.env.ALLOWED_ORIGINS || (isProd ? '' : 'http://localhost:5173,http://localhost:3001')).split(',').map((s) => s.trim()).filter(Boolean),
    trustProxy: process.env.TRUST_PROXY === '1',
    simulationEnabled: !isProd && process.env.ENABLE_SIMULATION === 'true',
    // IA de recommandation. Deux façons de la brancher :
    //  - un service compatible « OpenAI » (Groq, Gemini, OpenRouter, Ollama sur votre ordinateur…) : AI_BASE_URL + AI_MODEL (+ AI_API_KEY),
    //    plusieurs ont une offre GRATUITE ;
    //  - l'API Claude (payante) : ANTHROPIC_API_KEY (lue par le SDK).
    aiBaseUrl: (process.env.AI_BASE_URL || '').replace(/\/+$/, ''),
    aiApiKey: process.env.AI_API_KEY || '',
    aiAppleExecutable,
    aiEnabled: Boolean(process.env.AI_BASE_URL && process.env.AI_MODEL) || Boolean(process.env.ANTHROPIC_API_KEY || aiAppleExecutable),
    // Plusieurs modèles possibles, séparés par des virgules : si le premier a épuisé son quota gratuit du jour (erreur 429), on essaie le suivant
    aiModels: (process.env.AI_MODEL || (process.env.AI_BASE_URL ? '' : 'claude-haiku-5-5')).split(',').map((m) => m.trim()).filter(Boolean),
    aiModel: (process.env.AI_MODEL || (process.env.AI_BASE_URL ? '' : 'claude-haiku-5-5')).split(',')[0].trim(),
    aiTimeoutMs: Number(process.env.AI_TIMEOUT_MS || (aiAppleExecutable ? 10_000 : 3000)),
    aiBudgetMinute: 30,
    // Notifications web push (générées avec `npm run vapid`)
    vapidPublicKey: process.env.VAPID_PUBLIC_KEY || '',
    vapidPrivateKey: process.env.VAPID_PRIVATE_KEY || '',
    vapidSubject: process.env.VAPID_SUBJECT || 'mailto:contact@example.com',
    // Surveillance des perturbations
    monitorIntervalMin: Number(process.env.MONITOR_INTERVAL_MIN || 5),
    // Page publique des résultats des QR codes (/stats.html) : on ne compte que les visiteurs apparus APRÈS cette date,
    // pour écarter les visites de test d'avant la distribution (rien n'est supprimé dans la base)
    statsDepuis: process.env.STATS_DEPUIS || '2026-11-24T10:20:00Z',
    // Accès au tableau de bord des KPI
    adminToken: process.env.ADMIN_TOKEN || '',
    ...overrides,
  }
  if (config.isProd && config.jwtSecret.length < 32) {
    throw new Error('JWT_SECRET (32 caractères minimum) est obligatoire en production')
  }
  for (const [valeur, min, max] of [
    ['port', 0, 65535], ['bcryptCost', 4, 15], ['aiTimeoutMs', 1, 12000], ['monitorIntervalMin', 0.05, 1440],
  ]) {
    if (!Number.isFinite(config[valeur]) || config[valeur] < min || config[valeur] > max) {
      throw new Error(`Configuration numérique invalide pour ${valeur}.`)
    }
  }
  if (config.aiBaseUrl && !/^https?:$/.test(new URL(config.aiBaseUrl).protocol)) {
    throw new Error('AI_BASE_URL doit utiliser HTTP ou HTTPS.')
  }
  if (Number.isNaN(Date.parse(config.statsDepuis))) throw new Error('STATS_DEPUIS doit être une date valide.')
  return config
}
