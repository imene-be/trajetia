import React, { useState } from 'react'
import { Entete } from '../composants.jsx'
import { enMinutes } from '../data.js'
import { classer, trierParArrivee } from '../ia.js'
import { useRecommandation } from '../useRecommandation.js'
import { CarteTrajet } from './Accueil.jsx'

const PRIORITES = [['arrivee', 'Arrivée'], ['simplicite', 'Correspondances'], ['confort', 'Marche']]

export default function Itineraires({ app }) {
  const [priorite, setPriorite] = useState(app.prefs.priorite)
  const info = app.recherche.perturbation
  const trajets = info?.alternatives || app.recherche.trajets.filter((t) => t.disponible)
  const { statut, reco } = useRecommandation(trajets, priorite, app.prefs, app.mode === 'arrival' ? app.arriverPour : null, info?.continuerArrivee, Boolean(info))
  const liste = statut === 'secours' ? trierParArrivee(trajets) : classer(trajets, priorite, app.prefs, app.mode === 'arrival' ? enMinutes(app.arriverPour) : Infinity)

  return (
    <div className="ecran">
      <Entete onRetour={() => app.aller(info ? 'perturbation' : 'accueil')} onCloche={() => app.aller('alertes')} />
      <h1 className="titre-page" tabIndex={-1}>Itinéraires alternatifs</h1>
      {trajets.length ? (
        <>
          <p className="sous-titre">{app.depart?.label} → {app.arrivee?.label}</p>
          <div className="priorites" aria-label="Classement des alternatives">
            {PRIORITES.map(([id, label]) => <button key={id} type="button" className={'chip' + (priorite === id ? ' actif' : '')}
              aria-pressed={priorite === id} onClick={() => setPriorite(id)}>{label}</button>)}
          </div>
          {liste.map((t) => <div key={t.id}>
            {reco?.idTrajet === t.id && reco.raison && <p className="note vert" role="status">{reco.raison}</p>}
            <CarteTrajet trajet={t} cible={app.recherche.cible} choisir={app.choisir} />
          </div>)}
        </>
      ) : <p className="note gris">Aucune alternative dans la recherche actuelle.</p>}
    </div>
  )
}
