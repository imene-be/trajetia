import React, { lazy, Suspense, useState } from 'react'
import { Icone } from '../Icones.jsx'
import { Entete, IconeMode, Pastille } from '../composants.jsx'
import { heureDate, libelleHoraire } from '../data.js'

const Carte = lazy(() => import('../Carte.jsx'))

export default function TrajetEnCours({ app }) {
  const [carte, setCarte] = useState(false)
  if (!app.choix) {
    return (
      <div className="ecran">
        <Entete onRetour={() => app.aller('accueil')} />
        <h1 className="titre-page" tabIndex={-1}>Détail du trajet</h1>
        <p className="sous-titre">Lancez une recherche pour sélectionner un itinéraire.</p>
        <button className="bouton-principal" onClick={() => app.aller('accueil')}>Rechercher un trajet</button>
      </div>
    )
  }
  const { trajet, depart, arrivee } = app.choix
  return (
    <div className="ecran">
      <Entete onRetour={() => app.aller('accueil')} onCloche={() => app.aller('alertes')} />
      <h1 className="titre-page" tabIndex={-1}>Détail du trajet</h1>
      <p className="sous-titre">{depart.label} → {arrivee.label}</p>
      <div className="carte-blanche resume-trajet">
        <div className="horaires-trajet">
          <div><small>Départ</small><b>{heureDate(trajet.departAt, trajet.depart)}</b></div>
          <Icone nom="arrowRight" taille={18} />
          <div><small>Arrivée</small><b>{heureDate(trajet.arriveeAt, trajet.arrivee)}</b></div>
          <span className="duree-carte">{trajet.duree} min</span>
        </div>
        <Pastille>{libelleHoraire(trajet.horaire)}</Pastille>
      </div>
      <h2>Votre itinéraire</h2>
      <ol className="carte-blanche etapes-detail">
        {trajet.etapes.map((e, i) => <li key={i}>
          <IconeMode mode={e.mode} />
          <div><b>{e.texte}</b><small>{e.departAt ? `${heureDate(e.departAt)} · ${libelleHoraire(e.departSource)} · ` : ''}{e.min} min</small>
            {e.station && e.de && <button className="lien" onClick={() => app.recalculer({ id: e.station, label: e.de })}>Recalculer depuis {e.de}</button>}</div>
        </li>)}
      </ol>
      <div className="actions-resultat">
        <button className="bouton-principal" onClick={() => app.recalculer()}><Icone nom="refresh" taille={16} /> Recalculer depuis le départ</button>
        <button className="bouton-contour" onClick={() => app.partager(trajet)}>Copier l’heure d’arrivée</button>
        <button className="bouton-contour" aria-expanded={carte} onClick={() => setCarte(!carte)}>{carte ? 'Masquer la carte' : 'Afficher la carte'}</button>
      </div>
      {carte && <Suspense fallback={<p role="status">Chargement de la carte…</p>}>
        <Carte depart={depart} arrivee={arrivee} trajet={trajet} />
      </Suspense>}
    </div>
  )
}
