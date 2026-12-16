import React, { useState } from 'react'
import { Icone } from './Icones.jsx'

export default function CoeurFavori({ app, trajet }) {
  const [attente, setAttente] = useState(false)
  if (!app?.peutEnregistrer) return null
  const actif = Boolean(app.favoriDe(trajet))
  const libelle = actif ? 'Retirer de mes favoris' : 'Ajouter à mes favoris'
  return (
    <button type="button" className={`bouton-rond coeur-trajet${actif ? ' favori-actif' : ''}`} aria-pressed={actif}
      aria-label={libelle} title={libelle} disabled={attente}
      onClick={async () => { setAttente(true); await app.basculerFavori(trajet); setAttente(false) }}>
      <Icone nom="heart" taille={19} />
    </button>
  )
}
