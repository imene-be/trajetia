import React, { useState } from 'react'
import { Entete, EtatVide, Pastille } from '../composants.jsx'
import { Icone } from '../Icones.jsx'
import { ChampLieu } from '../formulaires.jsx'

function Favori({ app, trajet }) {
  const [edition, setEdition] = useState(false)
  const [confirmer, setConfirmer] = useState(false)
  const [attente, setAttente] = useState(false)
  const [name, setName] = useState(trajet.name)
  const [arriveBy, setArriveBy] = useState(trajet.arriveBy)
  const [from, setFrom] = useState(trajet.from)
  const [to, setTo] = useState(trajet.to)
  const aCorriger = trajet.from.aCorriger || trajet.to.aCorriger

  const editer = () => {
    setConfirmer(false); setName(trajet.name); setArriveBy(trajet.arriveBy)
    setFrom(trajet.from.aCorriger ? null : trajet.from)
    setTo(trajet.to.aCorriger ? null : trajet.to)
    setEdition(true)
  }

  const modifier = async (champs, fermer = false) => {
    setAttente(true)
    if (await app.modifierFavori(trajet.id, { ...trajet, ...champs }) && fermer) setEdition(false)
    setAttente(false)
  }

  return <article className="carte-blanche favori">
    <div className="titre-liste"><h2>{trajet.name}</h2><Pastille type={trajet.alertsOn ? 'vert' : 'gris'}>{trajet.alertsOn ? 'Surveillé' : 'Enregistré'}</Pastille></div>
    <p>{trajet.from.label} → {trajet.to.label}</p>
    <small>Arriver à {trajet.arriveBy}</small>
    {edition ? <form className="actions-resultat" onSubmit={(e) => { e.preventDefault(); modifier({ name, arriveBy, from, to }, true) }}>
      <label className="champ"><small>Nom du favori</small><input type="text" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} required /></label>
      <ChampLieu etiquette="Départ du favori" lieu={from} onChoisir={setFrom} />
      <ChampLieu etiquette="Arrivée du favori" lieu={to} onChoisir={setTo} />
      <label className="champ"><small>Heure d’arrivée</small><input type="time" value={arriveBy} onChange={(e) => setArriveBy(e.target.value)} required /></label>
      <button className="bouton-contour" disabled={attente || !from || !to}>Enregistrer</button>
      <button type="button" className="lien" onClick={() => setEdition(false)}>Annuler</button>
    </form> : <div className="actions-resultat">
      {aCorriger
        ? <p className="note orange">Confirmez l’arrêt indiqué dans cet ancien favori.</p>
        : <button className="bouton-contour" onClick={() => app.ouvrirTrajet(trajet)}>Voir les trajets <Icone nom="arrowRight" taille={16} /></button>}
      <button className="lien" disabled={attente || (aCorriger && !trajet.alertsOn)}
        onClick={() => modifier({ alertsOn: !trajet.alertsOn })}>{trajet.alertsOn ? 'Arrêter la surveillance' : 'Surveiller ce trajet'}</button>
      <button className="lien" onClick={editer}>{aCorriger ? 'Choisir les arrêts' : 'Modifier'}</button>
      <button className="lien rouge-texte" onClick={() => setConfirmer(true)} aria-label={'Supprimer ' + trajet.name}>Supprimer</button>
    </div>}
    {confirmer && !edition && <div className="note orange">
      <p>Supprimer ce favori et arrêter sa surveillance ?</p>
      <button className="lien rouge-texte" onClick={() => app.supprimerTrajet(trajet.id)}>Confirmer la suppression</button>
      <button className="lien" onClick={() => setConfirmer(false)}>Annuler</button>
    </div>}
  </article>
}

export default function Favoris({ app }) {
  return (
    <div className="ecran">
      <Entete onCloche={() => app.aller('alertes')} />
      <h1 className="titre-page" tabIndex={-1}>Mes favoris</h1>
      {!app.user && <EtatVide icone="heart" titre="Vos trajets habituels">
        <p>Connectez-vous pour synchroniser vos trajets et recevoir des alertes sur ceux que vous surveillez.</p>
        <button className="bouton-principal" onClick={app.ouvrirCompte}>Créer un compte ou me connecter</button>
      </EtatVide>}
      {app.user && !app.trajetsEnregistres.length && <EtatVide icone="heart" titre="Aucun trajet enregistré">
        <p>Choisissez une heure d’arrivée dans votre recherche pour enregistrer un trajet.</p>
        <button className="bouton-principal" onClick={() => app.aller('accueil')}>Rechercher un trajet</button>
      </EtatVide>}
      {app.trajetsEnregistres.map((trajet) => <Favori key={trajet.id} app={app} trajet={trajet} />)}
    </div>
  )
}
