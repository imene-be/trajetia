import React, { useId, useState } from 'react'
import { Icone } from '../Icones.jsx'
import { LigneEtapes, Pastille } from '../composants.jsx'
import CoeurFavori from '../CoeurFavori.jsx'
import { heureDate, horodatage, libelleHoraire, minuteAffichee, suffixeJour } from '../data.js'
import { classer, expliquerChoix } from '../ia.js'
import { useRecommandation } from '../useRecommandation.js'

const PRIORITES = [
  ['arrivee', 'Arriver tôt', 'clock'],
  ['simplicite', 'Moins de changements', 'transfer'],
  ['confort', 'Moins de marche', 'walk'],
]

const heureArrivee = (trajet) => heureDate(trajet.arriveeAt, trajet.arrivee)
const correspondances = (nombre) => nombre === 0 ? 'Direct' : `${nombre} correspondance${nombre > 1 ? 's' : ''}`

function ecartArrivees(a, b) {
  const minuteA = minuteAffichee(a.arriveeAt)
  const minuteB = minuteAffichee(b.arriveeAt)
  return minuteA !== null && minuteB !== null ? minuteA - minuteB : a.arrivee - b.arrivee
}

function Incident({ info }) {
  return (
    <div className="assistant-incident">
      <span className="embleme trafic"><Icone nom="alert" taille={23} /></span>
      <div>
        <strong>{info.ligne}</strong>
        {!info.simulee && info.cause && <small>{info.cause}</small>}
      </div>
      {Number.isFinite(info.dureeMin) && <Pastille type="orange">+{info.dureeMin} min</Pastille>}
    </div>
  )
}

function Indicateurs({ trajet, afficherDuree = true }) {
  return (
    <div className="assistant-indicateurs">
      <span><Icone nom="walk" taille={16} /> {trajet.marche} min de marche</span>
      <span><Icone nom="transfer" taille={16} /> {correspondances(trajet.correspondances)}</span>
      {afficherDuree && <span><Icone nom="clock" taille={16} /> {trajet.duree} min de trajet</span>}
    </div>
  )
}

function OptionTrajet({ app, option, recommandation, date, onChoisir }) {
  const temps = ecartArrivees(option, recommandation)
  const marche = option.marche - recommandation.marche
  const changements = option.correspondances - recommandation.correspondances
  const variation = (ecart) => ecart < 0 ? 'en moins' : 'en plus'
  const ecarts = [
    { valeur: temps, icone: 'clock', texte: `${Math.abs(temps)} min plus ${temps < 0 ? 'tôt' : 'tard'}` },
    { valeur: marche, icone: 'walk', texte: `${Math.abs(marche)} min de marche ${variation(marche)}` },
    { valeur: changements, icone: 'transfer',
      texte: `${Math.abs(changements)} changement${Math.abs(changements) > 1 ? 's' : ''} ${variation(changements)}` },
  ].filter(({ valeur }) => valeur !== 0)
  const arrivee = heureArrivee(option)

  return (
    <div className="assistant-option">
      <div className="assistant-option-horaires">
        <div><small>Arrivée{suffixeJour(option.arriveeAt, date)}</small><strong>{arrivee}</strong></div>
        <div><small>Départ{suffixeJour(option.departAt, date)}</small><b>{heureDate(option.departAt, option.depart)}</b></div>
        {option.perturbations.length > 0 && <Pastille type="orange">Perturbé</Pastille>}
        <CoeurFavori app={app} trajet={option} />
      </div>
      <LigneEtapes etapes={option.etapes} avecLigne />
      {ecarts.length > 0 ? <ul className="assistant-ecarts" aria-label="Écarts avec le trajet recommandé">
        {ecarts.map(({ valeur, icone, texte }) => <li key={icone} className={valeur < 0 ? 'favorable' : undefined}>
          <Icone nom={icone} taille={15} /> {texte}
        </li>)}
      </ul> : <small>Même heure d’arrivée, même marche et mêmes correspondances</small>}
      <button type="button" className="bouton-contour assistant-choisir" aria-label={`Choisir ce trajet, arrivée à ${arrivee}`}
        onClick={() => onChoisir(option)}>
        Choisir ce trajet <Icone nom="arrowRight" taille={16} />
      </button>
    </div>
  )
}

export default function AssistantTrajet({ app, info, trajets, presentation, date, cible, prefs, modeleActif, onChoisir, onCarte }) {
  const titre = useId()
  const titreAlternative = useId()
  const [priorite, setPriorite] = useState(prefs.priorite)
  const habituel = info?.habituel
  const alternatives = info?.alternatives ?? trajets
  const candidats = habituel?.disponible ? [...alternatives, habituel] : alternatives
  const classements = PRIORITES.map(([id, label, icone]) => ({ id, label, icone, liste: classer(candidats, id, prefs, cible) }))
  const classement = classements.find(({ id }) => id === priorite) ?? classements[0]
  const { liste } = classement
  const trajet = liste[0]
  const { statut, reco } = useRecommandation(candidats, classement.id, prefs, cible,
    habituel?.disponible ? habituel : null, Boolean(modeleActif && liste.length > 1))

  if (!trajet) {
    if (!habituel) return null
    return <section className="assistant-trajet" aria-label="Perturbation et itinéraire">
      <Incident info={info} />
      <p className="note gris">Aucun trajet disponible pour cet horaire. Essayez un autre départ ou consultez l’info trafic Ilévia.</p>
    </section>
  }

  const conserve = trajet === habituel
  const comparerInitial = Boolean(habituel) && !conserve
  const gain = habituel?.disponible && !conserve ? ecartArrivees(habituel, trajet) : null
  const margeMs = horodatage(cible) - horodatage(trajet.arriveeAt)
  const marge = Math.abs(minuteAffichee(cible) - minuteAffichee(trajet.arriveeAt))
  const ecartObjectif = marge === 0 ? 'Moins d’une minute' : `${marge} min`
  const limite = heureDate(cible) + suffixeJour(cible, date)
  const motif = statut === 'ia' && reco.idTrajet === trajet.id ? reco.raison : expliquerChoix(liste, trajet, classement.id)
  const groupes = new Map()
  for (const critere of classements) {
    const idTrajet = critere.liste[0].id
    const groupe = groupes.get(idTrajet) ?? []
    groupe.push(critere)
    groupes.set(idTrajet, groupe)
  }
  const options = liste.slice(1).filter((option) => option !== habituel)
  const sansPerturbation = options.filter((option) => option.perturbations.length === 0)
  const optionsEnVedette = sansPerturbation.length ? sansPerturbation : options
  const alternative = optionsEnVedette.find((option) => groupes.has(option.id)) ?? optionsEnVedette[0]
  const autres = options.filter((option) => option !== alternative)
  const libelleAutres = autres.length === 1 ? 'Voir un autre trajet' : `Voir les ${autres.length} autres trajets`

  return (
    <section className="assistant-trajet" aria-labelledby={titre}>
      {info && <Incident info={info} />}
      <div className="assistant-plan">
        <header className="assistant-entete">
          <span className="embleme"><Icone nom="sparkles" taille={24} /></span>
          <h2 id={titre}>Assistant TrajetIA</h2>
          <CoeurFavori app={app} trajet={trajet} />
        </header>
        {groupes.size > 1 && <fieldset className="assistant-priorites">
          <legend className="sr-only">Choisir une priorité</legend>
          <div>
            {Array.from(groupes, ([idTrajet, [critere, ...associes]]) => (
              <button type="button" className="chip" key={idTrajet} aria-pressed={trajet.id === idTrajet}
                onClick={() => trajet.id !== idTrajet && setPriorite(critere.id)}>
                <Icone nom={critere.icone} taille={17} />
                <span>{critere.label}{associes.length > 0 && <small>{associes.map(({ label }) => label).join(' · ')}</small>}</span>
              </button>
            ))}
          </div>
        </fieldset>}
        <div className="assistant-recommandation">
          <div role="status" aria-atomic="true">
            <small>Arrivée recommandée{suffixeJour(trajet.arriveeAt, date)}</small>
            <div className="assistant-horaire">
              <strong>{heureArrivee(trajet)}</strong>
              <span className={`assistant-gain${gain > 0 ? ' favorable' : ''}`}>
                {gain === null ? `${trajet.duree} min de trajet`
                  : gain > 0 ? `${gain} min gagnées` : gain < 0 ? `${-gain} min de plus` : 'Même heure d’arrivée'}
              </span>
            </div>
          </div>
          {comparerInitial ? (
            habituel.disponible ? <div className="assistant-initial">
              <div>
                <b>Trajet initial</b>
                <small>Arrivée à {heureArrivee(habituel)}{suffixeJour(habituel.arriveeAt, date)}</small>
                {presentation && <small>Sans retard à {heureDate(presentation.arriveeInitiale)}{suffixeJour(presentation.arriveeInitiale, date)}</small>}
              </div>
              <button type="button" className="bouton-contour" onClick={() => onChoisir(habituel)}>
                Choisir le trajet initial
              </button>
            </div> : <p>Trajet initial indisponible</p>
          )
            : <p>
              <span>Départ à <b>{heureDate(trajet.departAt, trajet.depart)}</b>{suffixeJour(trajet.departAt, date)}</span>
              {conserve ? <small>Trajet initial conservé</small>
                : trajet.horaire !== 'simulated' && <small>{libelleHoraire(trajet.horaire)}</small>}
            </p>}
        </div>
        <LigneEtapes etapes={trajet.etapes} avecLigne />
        <Indicateurs trajet={trajet} afficherDuree={gain !== null} />
        {Number.isFinite(margeMs) && <p className={`assistant-echeance${margeMs < 0 ? ' retard' : ''}`}>
          <Icone nom={margeMs < 0 ? 'alert' : 'checkCircle'} taille={17} />
          {margeMs < 0 ? `${ecartObjectif} après votre objectif de ${limite}`
            : margeMs === 0 ? `Arrivée à l’heure prévue de ${limite}`
              : `${ecartObjectif} d’avance sur votre objectif de ${limite}`}
        </p>}
        <div className="assistant-motif" aria-live="polite">
          <h3><Icone nom="sparkles" taille={18} /> Pourquoi ce trajet ?</h3>
          <p>{motif}</p>
        </div>
        <div className="assistant-actions">
          <button type="button" className="bouton-principal" onClick={() => onChoisir(trajet)}>
            {conserve ? 'Choisir le trajet initial' : 'Voir les étapes'} <Icone nom="arrowRight" taille={17} />
          </button>
          {onCarte && <button type="button" className="bouton-contour" onClick={(event) => onCarte(trajet, event.currentTarget)}>
            <Icone nom="pin" taille={17} /> Carte
          </button>}
        </div>
      </div>
      {alternative && <section className="carte-blanche assistant-alternative" aria-labelledby={titreAlternative}>
        <h3 id={titreAlternative}>Autre itinéraire</h3>
        <OptionTrajet app={app} option={alternative} recommandation={trajet} date={date} onChoisir={onChoisir} />
      </section>}
      {autres.length > 0 && <details className="assistant-options">
        <summary>{libelleAutres} <Icone nom="chevronRight" taille={17} /></summary>
        <ul className="assistant-autres">
          {autres.map((option) => <li key={option.id}>
            <OptionTrajet app={app} option={option} recommandation={trajet} date={date} onChoisir={onChoisir} />
          </li>)}
        </ul>
      </details>}
    </section>
  )
}
