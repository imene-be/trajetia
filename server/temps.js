const FORMAT = new Intl.DateTimeFormat('fr-CA', {
  timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

export function partiesParis(date = new Date()) {
  const p = Object.fromEntries(FORMAT.formatToParts(date).map((x) => [x.type, x.value]))
  return {
    jour: `${p.year}${p.month}${p.day}`,
    secondes: Number(p.hour) * 3600 + Number(p.minute) * 60 + Number(p.second),
  }
}

function repereUTC(jour, secondes = 0) {
  return Date.UTC(Number(jour.slice(0, 4)), Number(jour.slice(4, 6)) - 1, Number(jour.slice(6, 8))) + secondes * 1000
}

export function ajouterJours(jour, n) {
  return new Date(repereUTC(jour) + n * 86400_000).toISOString().slice(0, 10).replaceAll('-', '')
}

export const dateIso = (jour) => jour.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3')

function instantParis(jour, secondes) {
  const cible = repereUTC(jour, secondes)
  // Les deux offsets voisins permettent de reconnaître une heure civile absente ou répétée.
  const offsets = [-1, 0, 1].map((n) => {
    const repere = repereUTC(ajouterJours(jour, n), 12 * 3600)
    return partiesParis(new Date(repere)).secondes - 12 * 3600
  })
  const valides = [...new Set(offsets)].map((s) => cible - s * 1000).filter((ms) => {
    const lu = partiesParis(new Date(ms))
    return lu.jour === jour && lu.secondes === secondes
  })
  return valides.sort((a, b) => a - b)
}

export function minuitParis(jour) {
  return instantParis(jour, 0)[0]
}

// GTFS compte depuis le midi local moins douze heures. Ce n'est pas toujours minuit civil.
export function origineJourGtfs(jour) {
  return instantParis(jour, 12 * 3600)[0] - 12 * 3600_000
}

export function jourVise(arriveBySecondes, maintenant = new Date(), { date, mode = 'arrival', service } = {}) {
  const paris = partiesParis(maintenant)
  const maintenantMs = maintenant.getTime()
  let jourCivil = date ? date.replaceAll('-', '') : paris.jour
  let instant
  if (mode === 'departure') {
    instant = maintenantMs + 2 * 3600_000
  } else {
    let heures = instantParis(jourCivil, arriveBySecondes)
    if (!date && heures.length && heures.every((ms) => ms < maintenantMs)) {
      jourCivil = ajouterJours(jourCivil, 1)
      heures = instantParis(jourCivil, arriveBySecondes)
    }
    instant = heures.find((ms) => ms >= maintenantMs)
  }
  if (instant === undefined) return null
  const jour = service || jourCivil
  const origineMs = origineJourGtfs(jour)
  return {
    jour, jourCivil, origineMs, aujourdhui: jourCivil === paris.jour,
    maintenantSec: Math.max(0, Math.ceil((maintenantMs - origineMs) / 1000)),
    cibleSec: Math.round((instant - origineMs) / 1000),
  }
}

export const hhmmVersSecondes = (hhmm) => Number(hhmm.slice(0, 2)) * 3600 + Number(hhmm.slice(3, 5)) * 60
