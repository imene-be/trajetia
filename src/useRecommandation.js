import { useEffect, useState } from 'react'
import { demanderRecommandation } from './ia.js'

// Demande la recommandation de l'IA et dit où on en est :
// Le classement local reste disponible quand le modèle est désactivé.
//  statut = 'sans' | 'chargement' | 'ia' (vraie IA) | 'regles' (recommandation automatique gratuite) | 'secours' (plan B)
export function useRecommandation(trajets, priorite, prefs, cible, trajetInitial, active = true) {
  const cle = JSON.stringify([
    priorite, cible, trajetInitial?.arriveeAt, trajetInitial?.arrivee, prefs.arriverHeure, prefs.moinsChangements, prefs.moinsMarche, prefs.eviterRetards,
    trajets.map((t) => [t.id, t.arriveeAt, t.arrivee, t.duree, t.correspondances, t.marche, t.reliabilite, t.etapes.map((e) => e.mode)]),
  ])
  const [reponse, setReponse] = useState(null)

  useEffect(() => {
    if (!active || !trajets.length) return undefined
    const controle = new AbortController()
    demanderRecommandation(trajets, priorite, prefs, cible, trajetInitial, controle.signal).then((reco) => {
      if (!controle.signal.aborted) setReponse({ cle, statut: reco.source, reco })
    })
    return () => controle.abort()
  }, [active, cle])

  if (!active || !trajets.length) return { statut: 'sans', reco: null }
  return reponse?.cle === cle ? reponse : { statut: 'chargement', reco: null }
}
