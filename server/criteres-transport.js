export function comparerPriorite(a, b, priorite) {
  if (priorite === 'simplicite') return a.transfers - b.transfers
  if (priorite === 'confort') return a.walkMin - b.walkMin
  return a.arrivalMin - b.arrivalMin
}

export function explicationsParPriorite(alternatives, trajet, priorite) {
  const autres = alternatives.filter((a) => a.id !== trajet.id)
  const reference = autres.sort((a, b) => priorite === 'arrivee'
    ? a.walkMin - b.walkMin || a.arrivalMin - b.arrivalMin
    : a.arrivalMin - b.arrivalMin)[0]
  const correspondances = trajet.transfers === 0 ? 'sans correspondance'
    : `avec ${trajet.transfers} correspondance${trajet.transfers > 1 ? 's' : ''}`
  const marche = reference ? reference.walkMin - trajet.walkMin : 0
  const attente = reference ? trajet.arrivalMin - reference.arrivalMin : 0
  const changements = reference ? reference.transfers - trajet.transfers : 0
  const explications = []

  if (priorite === 'arrivee' && attente < 0) {
    if (marche < 0) {
      explications.push(
        `Vous arrivez ${-attente} min plus tôt en acceptant ${-marche} min de marche en plus.`,
        `${-marche} min de marche en plus vous font gagner ${-attente} min sur l’autre option comparée.`,
      )
    } else {
      explications.push(`Vous arrivez ${-attente} min plus tôt que pour l’autre option comparée.`)
    }
  }
  if (priorite === 'confort' && marche > 0) {
    if (attente > 0) {
      explications.push(
        `Vous marchez ${marche} min de moins et arrivez ${attente} min après l’option la plus rapide.`,
        `Pour économiser ${marche} min de marche, comptez ${attente} min de plus avant d’arriver.`,
      )
    } else {
      explications.push(`Vous marchez ${marche} min de moins que pour l’autre option comparée.`)
    }
  }
  if (priorite === 'simplicite' && changements > 0) {
    const reduction = `${changements} correspondance${changements > 1 ? 's' : ''} de moins`
    explications.push(attente > 0
      ? `Vous faites ${reduction} en arrivant ${attente} min plus tard que pour l’option la plus rapide.`
      : `Vous faites ${reduction} que pour l’autre option comparée.`)
  }
  if (priorite === 'simplicite' && changements === 0 && attente < 0) {
    explications.push(`À nombre de correspondances égal, vous arrivez ${-attente} min plus tôt.`)
  }
  return explications.length ? explications : [`Comptez ${trajet.walkMin} min de marche pour ce trajet, ${correspondances}.`]
}
