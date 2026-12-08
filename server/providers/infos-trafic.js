const URL_TRAFIC = 'https://data.lillemetropole.fr/geoserver/ogc/features/v1/collections/dsp_ilevia:perturbations/items'
const TAILLE_PAGE = 250

function libelleLigne(cible) {
  const ref = /^ILEVIA:LineRef::([A-Z0-9-]+):LOC$/i.exec(cible)?.[1].toUpperCase()
  if (!ref) return null
  if (ref === '71') return 'Tramway'
  if (ref === 'ME1' || ref === 'ME2') return 'Métro ' + ref.slice(-1)
  return 'Bus ' + ref
}

export function lireInfosTrafic(entites) {
  const annonces = new Map()
  for (const { id, properties: p } of entites) {
    if (typeof p?.message !== 'string') continue
    const message = p.message.replace(/\u200b/g, '\n').trim().replace(/\n{3,}/g, '\n\n')
    if (!message) continue
    const date = Date.parse(p.date_modification)
    const publieA = Number.isFinite(date) ? new Date(date).toISOString() : null
    const ligne = libelleLigne(p.cible)
    const cle = message.replace(/\s+/g, ' ')
    const precedente = annonces.get(cle)
    if (!precedente) {
      annonces.set(cle, { id: id ?? p.identifiant_message ?? cle, publieA, message, lignes: ligne ? [ligne] : [] })
      continue
    }
    if (ligne && !precedente.lignes.includes(ligne)) precedente.lignes.push(ligne)
    if (publieA && (!precedente.publieA || publieA > precedente.publieA)) precedente.publieA = publieA
  }
  return [...annonces.values()].sort((a, b) => (b.publieA || '').localeCompare(a.publieA || ''))
}

export function creerInfosTrafic(fetchImpl = fetch) {
  let cache
  let enCours
  return async () => {
    if (cache && Date.now() - Date.parse(cache.consulteA) < 30_000) return cache
    if (!enCours) {
      enCours = (async () => {
        const signal = AbortSignal.timeout(7000)
        const entites = []
        let suite
        do {
          const url = new URL(URL_TRAFIC)
          url.search = new URLSearchParams({ limit: TAILLE_PAGE, startIndex: entites.length })
          const rep = await fetchImpl(url, { signal, headers: { Accept: 'application/geo+json' } })
          if (!rep.ok) throw new Error('HTTP ' + rep.status)
          const page = await rep.json()
          if (page.type !== 'FeatureCollection' || !Array.isArray(page.features)) throw new Error('Flux de perturbations invalide.')
          entites.push(...page.features)
          suite = page.features.length > 0 && page.links?.some((lien) => lien.rel === 'next')
        } while (suite)
        cache = { consulteA: new Date().toISOString(), annonces: lireInfosTrafic(entites) }
        return cache
      })().finally(() => { enCours = null })
    }
    return enCours
  }
}
