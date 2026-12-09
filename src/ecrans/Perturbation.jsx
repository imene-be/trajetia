import React from 'react'
import { Entete, EtatVide } from '../composants.jsx'
import AssistantTrajet from './AssistantTrajet.jsx'

export default function Perturbation({ app }) {
  const { perturbation: info, presentation, cible, date } = app.recherche

  return (
    <div className="ecran">
      <Entete onRetour={() => app.aller('accueil')} onCloche={() => app.aller('alertes')} />
      <h1 className="titre-page" tabIndex={-1}>Perturbations du trajet</h1>
      {info ? (
        <>
          <p className="sous-titre">{app.depart?.label} → {app.arrivee?.label}</p>
          <AssistantTrajet info={info} presentation={presentation} cible={cible} date={date} prefs={app.prefs}
            modeleActif={app.sante?.ia} onChoisir={app.choisir} />
        </>
      ) : (
        <EtatVide icone="route" titre="Aucun trajet sélectionné">
          <p>Recherchez un trajet pour voir les perturbations qui le concernent.</p>
          <button className="bouton-principal" onClick={() => app.aller('accueil')}>Rechercher un trajet</button>
        </EtatVide>
      )}
    </div>
  )
}
