import { Router } from 'express'
import webpush from 'web-push'
import rateLimit from 'express-rate-limit'
import { exigerConnexion } from './auth.js'

const SERVICES_PUSH = new Set([
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com',
  'wns.windows.com',
  'notify.windows.com',
])

function destinationAutorisee(endpoint) {
  if (typeof endpoint !== 'string' || endpoint.length > 1800) return false
  try {
    const url = new URL(endpoint)
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) return false
    return SERVICES_PUSH.has(url.hostname)
      || url.hostname.endsWith('.push.apple.com') || url.hostname.endsWith('.notify.windows.com')
  } catch {
    return false
  }
}

const cleValide = (cle, longueur) => typeof cle === 'string' && /^[A-Za-z0-9_-]+={0,2}$/.test(cle)
  && Buffer.from(cle, 'base64url').length === longueur

// Notifications web push (standard VAPID, sans service tiers payant).
// Les clés se génèrent avec `npm run vapid` (voir .env.example).
export function creerPush({ db, config, sender }) {
  const configure = Boolean(config.vapidPublicKey && config.vapidPrivateKey)
  if (configure && !sender) webpush.setVapidDetails(config.vapidSubject, config.vapidPublicKey, config.vapidPrivateKey)
  const envoyer = sender || ((sub, charge) => webpush.sendNotification(sub, charge, { timeout: 5000 }))

  async function envoyerAUtilisateur(userId, payload) {
    if (!configure && !sender) return 0
    const abonnements = await db.all('SELECT * FROM push_subscriptions WHERE user_id = $1', [userId])
    let envoyes = 0
    for (const a of abonnements) {
      if (!destinationAutorisee(a.endpoint)) continue
      try {
        await envoyer({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } }, JSON.stringify(payload))
        envoyes++
      } catch (e) {
        // Abonnement expiré ou révoqué : on le supprime
        if (e?.statusCode === 404 || e?.statusCode === 410) await db.run('DELETE FROM push_subscriptions WHERE id = $1', [a.id])
      }
    }
    return envoyes
  }

  const router = Router()
  const limiteur = rateLimit({ windowMs: 60_000, limit: 6, standardHeaders: true, legacyHeaders: false })
  router.get('/push/key', (_req, res) => res.json({ publicKey: configure ? config.vapidPublicKey : null }))

  router.post('/push/subscribe', limiteur, exigerConnexion({ db, config }), async (req, res) => {
    const s = req.body?.subscription
    const ok = s && destinationAutorisee(s.endpoint) && cleValide(s.keys?.p256dh, 65) && cleValide(s.keys?.auth, 16)
    if (!ok) return res.status(400).json({ error: 'abonnement_invalide', message: 'Abonnement invalide.' })
    const count = (await db.get('SELECT COUNT(*)::int AS n FROM push_subscriptions WHERE user_id = $1 AND endpoint <> $2',
      [req.user.id, s.endpoint])).n
    if (count >= 8) return res.status(400).json({ error: 'trop_appareils', message: 'Nombre maximum d’appareils atteint.' })
    await db.run(
      'INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4) ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth',
      [req.user.id, s.endpoint, s.keys.p256dh, s.keys.auth],
    )
    res.status(201).json({ ok: true })
  })

  // Envoie une vraie notification de test à tous les appareils de l'utilisateur (pour vérifier que tout fonctionne)
  router.post('/push/test', limiteur, exigerConnexion({ db, config }), async (req, res) => {
    const envoyes = await envoyerAUtilisateur(req.user.id, {
      title: 'TrajetIA : notification de test', body: 'Les notifications fonctionnent. Vous serez prévenu en cas de perturbation sur vos trajets.', url: '/',
    })
    res.json({ envoyes })
  })

  router.delete('/push/subscribe', exigerConnexion({ db, config }), async (req, res) => {
    await db.run('DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2', [String(req.body?.endpoint || ''), req.user.id])
    res.json({ ok: true })
  })

  return { router, envoyerAUtilisateur, configure }
}
