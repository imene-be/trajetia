import React from 'react'
import { Entete } from '../composants.jsx'
import { Icone } from '../Icones.jsx'

const date = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' })

export default function Alertes({ app }) {
  const alerteLiee = app.favoriLie ? app.trajetsEnregistres.find((t) => t.id === app.favoriLie) : null
  return (
    <div className="ecran">
      <Entete onRetour={() => app.aller('accueil')} />
      <h1 className="titre-page" tabIndex={-1}>Alertes</h1>
      <section className="carte-blanche bloc bloc-trafic">
        <span className="embleme trafic"><Icone nom="alert" taille={24} /></span>
        <h2>Info trafic Ilévia</h2>
        <p>Consultez le réseau pour connaître les interruptions et les déviations signalées.</p>
        <button className="lien" onClick={() => app.aller('trafic')}>Voir l’info trafic <Icone nom="arrowRight" taille={16} /></button>
      </section>
      <section className="carte-blanche bloc">
        <h2 className="titre-icone"><Icone nom="bell" taille={19} /> Mes alertes</h2>
        {!app.user && <><p>Connectez-vous pour consulter les alertes sur vos trajets.</p>
          <button className="bouton-principal" onClick={app.ouvrirCompte}>Créer un compte ou me connecter</button></>}
        {alerteLiee && <button className="bouton-contour" onClick={() => app.ouvrirTrajet(alerteLiee)}>Rechercher {alerteLiee.name}</button>}
        {app.user && app.alertes.length === 0 && <p>Aucune alerte enregistrée pour le moment.</p>}
        {app.alertes.map((a) => {
          const favori = app.trajetsEnregistres.find((t) => t.id === a.trip_id)
          return <div key={a.id} className="ligne-alerte">
            <span className="rond-type warn"><Icone nom="alert" taille={16} /></span>
            <div><b>{a.title}</b><small>{date.format(new Date(a.created_at))} · {a.body}</small>
              {favori && <button className="lien" onClick={() => app.ouvrirTrajet(favori)}>Voir les options</button>}</div>
          </div>
        })}
      </section>
      <button className="bouton-contour" onClick={() => app.aller('favoris')}>Gérer les trajets surveillés</button>
    </div>
  )
}
