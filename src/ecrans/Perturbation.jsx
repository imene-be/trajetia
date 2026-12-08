import React from 'react'
import { Icone } from '../Icones.jsx'
import { Entete, EtatVide } from '../composants.jsx'
import { heureDate } from '../data.js'
import { trierParArrivee } from '../ia.js'
import { useRecommandation } from '../useRecommandation.js'
import { CarteTrajet } from './Accueil.jsx'

export default function Perturbation({ app }) {
  const info = app.recherche.perturbation
  const alternatives = info?.alternatives || []
  const { statut, reco } = useRecommandation(alternatives, app.prefs.priorite, app.prefs, app.mode === 'arrival' ? app.arriverPour : null, info?.continuerArrivee, Boolean(info && alternatives.length))
  const prioritaire = alternatives.find((t) => t.id === reco?.idTrajet) || trierParArrivee(alternatives)[0]
  const habituel = info?.habituel
  const gain = habituel?.disponible && habituel.arriveeAt && prioritaire?.arriveeAt
    ? Math.round((Date.parse(habituel.arriveeAt) - Date.parse(prioritaire.arriveeAt)) / 60000) : null

  return (
    <div className="ecran">
      <Entete onRetour={() => app.aller('accueil')} onCloche={() => app.aller('alertes')} />
      <h1 className="titre-page" tabIndex={-1}>{info ? info.ligne : 'Perturbations du trajet'}</h1>
      {info ? (
        <>
          <p className="sous-titre">{app.depart?.label} → {app.arrivee?.label}</p>
          <div className="note orange contexte-incident" role="status">
            <span className="embleme trafic"><Icone nom="alert" taille={22} /></span>
            <p>{info.cause}</p>
          </div>
          <div className="carte-blanche comparaison">
            <div className="comp-ligne"><div><b>Option initiale</b><small>{habituel.disponible ? 'Arrivée après mise à jour' : 'Indisponible'}</small></div>
              {habituel.disponible && <b className="grand">{heureDate(habituel.arriveeAt, habituel.arrivee)}</b>}</div>
            {prioritaire && <div className="comp-ligne ia"><div><b>Alternative</b><small>{gain > 0 ? 'Vous gagnez ' + gain + ' min' : 'Arrivée'}</small></div>
              <b className="grand">{heureDate(prioritaire.arriveeAt, prioritaire.arrivee)}</b></div>}
          </div>
          {prioritaire ? (
            <>
              {reco?.raison && <p className="contexte-trajet" role="status">{reco.raison}{statut === 'ia' && ' · Explication assistée par IA'}</p>}
              <CarteTrajet trajet={prioritaire} cible={app.recherche.cible} choisir={app.choisir} action="Voir le détail de l’alternative" />
              {alternatives.length > 1 && <button className="bouton-contour" onClick={() => app.aller('itineraires')}>Comparer les autres options</button>}
            </>
          ) : <p className="note gris">Aucune alternative praticable pour cet horaire. Essayez un autre départ ou consultez l’info trafic Ilévia.</p>}
          {habituel.disponible && <button className="bouton-contour" onClick={() => app.choisir(habituel)}>Voir l’option initiale</button>}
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
