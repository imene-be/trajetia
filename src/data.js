const heureParis = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const jourParis = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' })
const jourLisible = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', month: 'long', day: 'numeric' })

export const dateParis = (date = Date.now()) => jourParis.format(new Date(date))
export const jourLocal = (jour) => jour ? jourLisible.format(new Date(jour + 'T12:00:00Z')) : ''
export const heureParDefaut = (maintenant = Date.now()) => heureParis.format(Math.ceil((Number(maintenant) + 3600_000) / 900_000) * 900_000)

export function heure(min) {
  if (!Number.isFinite(min)) return '—'
  return String(Math.floor(min / 60) % 24).padStart(2, '0') + ':' + String(Math.round(min) % 60).padStart(2, '0')
}

export function heureDate(instant, minutes) {
  return instant ? heureParis.format(new Date(instant)) : heure(minutes)
}

export function enMinutes(hhmm) {
  const [h, m] = String(hhmm || '').split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}

export function libelleHoraire(source) {
  return { estimated: 'Estimé', mixed: 'Estimations partielles', simulated: 'Simulation', planned: 'Horaire prévu' }[source] || 'Horaire prévu'
}

export const arriveAvant = (a, b) => a.arriveeAt && b.arriveeAt
  ? Date.parse(a.arriveeAt) - Date.parse(b.arriveeAt)
  : a.arrivee - b.arrivee

export function versTrajet(j) {
  const disponible = j.availability !== 'unavailable'
  const badges = []
  if (j.walkMin > 0) badges.push({ texte: j.walkMin + ' min de marche', type: 'gris', icone: 'walk' })
  badges.push({ texte: j.transfers === 0 ? 'Direct' : j.transfers + ' correspondance' + (j.transfers > 1 ? 's' : ''), type: 'gris', icone: 'transfer' })
  return {
    id: j.id, disponible, horaire: j.timing || 'planned',
    etapes: j.legs.map((l) => ({
      mode: l.mode, ligne: l.label, min: l.minutes, texte: l.text, chemin: l.path || null, couleur: l.color || null,
      de: l.from, vers: l.to, station: l.fromId, direction: l.direction,
      departAt: l.departureAt, arriveeAt: l.arrivalAt, departSource: l.departureSource, arriveeSource: l.arrivalSource,
    })),
    duree: j.durationMin, depart: j.departureMin, arrivee: j.arrivalMin, departAt: j.departureAt, arriveeAt: j.arrivalAt,
    correspondances: j.transfers, marche: j.walkMin, reliabilite: j.reliability,
    risque: ({ high: 0, medium: 3, low: 8 })[j.reliability] ?? 3,
    perturbations: j.disruptions || [], badges,
  }
}

export function etiqueter(trajets) {
  const possibles = trajets.filter((t) => t.disponible)
  const premier = [...possibles].sort(arriveAvant)[0]
  const sansChangement = [...possibles].sort((a, b) => a.correspondances - b.correspondances || arriveAvant(a, b))[0]
  const moinsMarche = [...possibles].sort((a, b) => a.marche - b.marche || arriveAvant(a, b))[0]
  return trajets.map((t) => ({
    ...t, etiquettes: !t.disponible ? [] : [
      ...(t === premier ? ['Arrive le plus tôt'] : []),
      ...(t === sansChangement && t.correspondances > 0 ? ['Moins de correspondances'] : []),
      ...(t === moinsMarche && t.marche > 0 ? ['Moins de marche'] : []),
    ],
  }))
}
