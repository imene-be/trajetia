// Appels au serveur TrajetIA. Le cookie de session est envoyé automatiquement (httpOnly).

async function appeler(methode, chemin, corps, signal) {
  const budget = AbortSignal.timeout(12_000)
  const rep = await fetch('/api' + chemin, {
    method: methode,
    signal: signal ? AbortSignal.any([signal, budget]) : budget,
    credentials: 'same-origin',
    headers: corps ? { 'Content-Type': 'application/json' } : undefined,
    body: corps ? JSON.stringify(corps) : undefined,
  }).catch((e) => {
    if (signal?.aborted) throw e
    throw new Error(budget.aborted ? 'Le service met trop de temps à répondre. Réessayez.' : 'Connexion indisponible. Réessayez dans un instant.')
  })
  let donnees = null
  try { donnees = await rep.json() } catch { /* pas de contenu */ }
  if (!rep.ok) {
    const erreur = new Error(donnees?.message || 'Erreur ' + rep.status)
    erreur.status = rep.status
    erreur.code = donnees?.error
    throw erreur
  }
  if (!donnees) throw new Error('La réponse du service est indisponible.')
  return donnees
}

export const api = {
  sante: () => appeler('GET', '/health'),
  moi: async () => { const r = await appeler('GET', '/session'); if (!r.user) { const e = new Error('non connecté'); e.status = 401; throw e } return r },
  inscription: (email, password, prefs) => appeler('POST', '/auth/register', { email, password, prefs }),
  connexion: (email, password) => appeler('POST', '/auth/login', { email, password }),
  deconnexion: () => appeler('POST', '/auth/logout'),
  majPrefs: (prefs) => appeler('PUT', '/me/prefs', prefs),
  exporter: () => appeler('GET', '/me/export'),
  supprimerCompte: (password) => appeler('DELETE', '/me', { password }),
  trajets: () => appeler('GET', '/trips'),
  creerTrajet: (t) => appeler('POST', '/trips', t),
  majTrajet: (id, t) => appeler('PUT', '/trips/' + id, t),
  supprimerTrajet: (id) => appeler('DELETE', '/trips/' + id),
  alertes: () => appeler('GET', '/alerts'),
  lieux: (q, signal, arretsSeulement) => appeler('GET', '/places?' + new URLSearchParams(arretsSeulement ? { q, type: 'stop_area' } : { q }), null, signal),
  itineraires: ({ from, to, arrive, date, mode, incident, modesTransport }, signal) => {
    const params = new URLSearchParams({ from, to, mode })
    if (mode === 'arrival') { params.set('arrive', arrive); if (date) params.set('date', date) }
    if (incident) params.set('incident', '1')
    if (modesTransport) params.set('transports', modesTransport.join(','))
    return appeler('GET', '/journeys?' + params, null, signal)
  },
  departs: (station, signal) => appeler('GET', '/departures?' + new URLSearchParams({ station }), null, signal),
  infosTrafic: (signal) => appeler('GET', '/traffic', null, signal),
  fraicheur: () => appeler('GET', '/data-freshness'),
  recommander: (demande, signal) => appeler('POST', '/recommend', demande, signal),
  cleePush: () => appeler('GET', '/push/key'),
  abonnerPush: (subscription) => appeler('POST', '/push/subscribe', { subscription }),
  testerPush: () => appeler('POST', '/push/test'),
  desabonnerPush: (endpoint) => appeler('DELETE', '/push/subscribe', { endpoint }),
}

// Les mesures de la campagne QR ne sont envoyées qu'après activation volontaire.
export function mesurerAudience(actif) {
  try {
    if (actif !== undefined) {
      localStorage.setItem('trajetia.audience', actif ? '1' : '0')
      if (!actif) {
        localStorage.removeItem('trajetia.visiteur')
        localStorage.removeItem('trajetia.canal')
        sessionStorage.removeItem('trajetia.visite')
        for (const cle of Object.keys(sessionStorage)) if (cle.startsWith('trajetia.scan.')) sessionStorage.removeItem(cle)
      }
    }
    return localStorage.getItem('trajetia.audience') === '1'
  } catch { return false }
}
function identifiantVisiteur() {
  try {
    let id = localStorage.getItem('trajetia.visiteur')
    if (!id) { id = crypto.randomUUID(); localStorage.setItem('trajetia.visiteur', id) }
    return id
  } catch { return crypto.randomUUID() }
}

export function canal() {
  try {
    const src = new URLSearchParams(window.location.search).get('src')
    if (src && /^[a-z0-9_-]{1,32}$/.test(src)) localStorage.setItem('trajetia.canal', src)
    return localStorage.getItem('trajetia.canal') || 'direct'
  } catch { return 'direct' }
}

export function suivre(name) {
  if (!mesurerAudience()) return
  appeler('POST', '/events', { visitorId: identifiantVisiteur(), name, channel: canal() }).catch(() => {})
}

// Scan d'un QR code : la page vient d'être ouverte avec une étiquette (?src=flyer…) dans l'adresse.
// Compté une seule fois par session et par étiquette (un rechargement de page n'est pas un nouveau scan).
export function suivreScan() {
  try {
    const src = new URLSearchParams(window.location.search).get('src')
    if (!src || !/^[a-z0-9_-]{1,32}$/.test(src)) return
    const cle = 'trajetia.scan.' + src
    if (sessionStorage.getItem(cle)) return
    sessionStorage.setItem(cle, '1')
    suivre('qr_scan')
  } catch { /* mesure facultative : ne jamais gêner l'appli */ }
}
