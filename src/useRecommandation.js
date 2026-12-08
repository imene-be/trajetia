import { useEffect, useState } from 'react'
import { demanderRecommandation } from './ia.js'

// Demande la recommandation de l'IA et dit où on en est :
//  active = false : pas d'appel (l'IA n'est utilisée que lorsqu'une perturbation touche un trajet)
//  statut = 'sans' | 'chargement' | 'ia' (vraie IA) | 'regles' (recommandation automatique gratuite) | 'secours' (plan B)
export function useRecommandation(trajets, priorite, prefs, arriverPour, continuerArrivee, active = true) {
  const [etat, setEtat] = useState({ statut: active ? 'chargement' : 'sans', reco: null })
  const cle = JSON.stringify(trajets.map((t) => [t.id, t.arrivee, t.duree, t.correspondances, t.marche, t.reliabilite, t.etapes.map((e) => e.mode)]))

  useEffect(() => {
    const controle = new AbortController()
    if (!active) { setEtat({ statut: 'sans', reco: null }); return undefined }
    setEtat({ statut: 'chargement', reco: null })
    if (trajets.length === 0) { setEtat({ statut: 'secours', reco: null }); return undefined }
    demanderRecommandation(trajets, priorite, prefs, arriverPour, continuerArrivee, controle.signal).then((reco) => {
      if (!controle.signal.aborted) setEtat({ statut: reco.source === 'ia' || reco.source === 'regles' ? reco.source : 'secours', reco })
    })
    return () => controle.abort()
  }, [active, cle, priorite, arriverPour, continuerArrivee, prefs.arriverHeure, prefs.moinsChangements, prefs.moinsMarche, prefs.eviterRetards])

  return etat
}
