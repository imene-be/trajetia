import React, { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { MODES_TRANSPORT } from '../../server/modes-transport.js'
import { Icone } from '../Icones.jsx'
import { Entete, IconeMode, LigneEtapes, Pastille } from '../composants.jsx'
import { ChampLieu } from '../formulaires.jsx'
import AssistantTrajet from './AssistantTrajet.jsx'
import CoeurFavori from '../CoeurFavori.jsx'
import { dateParis, heureDate, jourLocal, libelleHoraire, suffixeJour } from '../data.js'

const Carte = lazy(() => import('../Carte.jsx'))

export function CarteTrajet({ trajet, cible, date = dateParis(), action, choisir, surCarte, lectureSeule, app }) {
  const etape = trajet.etapes.find((e) => e.mode !== 'marche')
  const enRetard = cible && trajet.arriveeAt && Date.parse(trajet.arriveeAt) > Date.parse(cible)
  const avantage = trajet.etiquettes[0]
  const perturbe = trajet.perturbations.length > 0
  const tempsReel = !lectureSeule && ['estimated', 'mixed'].includes(trajet.horaire)
  return (
    <article className={`carte-blanche trajet${trajet.disponible ? '' : ' indisponible'}`}>
      {trajet.disponible ? (
        <>
          <div className="badges statut-trajet">
            {perturbe && <Pastille type="orange" icone="alert">Trajet perturbé</Pastille>}
            {avantage && <Pastille type="citron">{avantage}</Pastille>}
            {(lectureSeule || trajet.horaire !== 'simulated') &&
              <Pastille type={tempsReel ? 'vert' : 'gris'} icone={tempsReel ? 'radio' : 'clock'}>{lectureSeule ? 'Dernier résultat connu' : libelleHoraire(trajet.horaire)}</Pastille>}
            {enRetard && <Pastille type="orange">Après l’heure demandée</Pastille>}
            {!lectureSeule && <CoeurFavori app={app} trajet={trajet} />}
          </div>
          <div className="horaires-trajet horaires-carte">
            <div><small>Départ{suffixeJour(trajet.departAt, date)}</small><b>{heureDate(trajet.departAt, trajet.depart)}</b></div>
            <Icone nom="arrowRight" taille={18} />
            <div><small>Arrivée{suffixeJour(trajet.arriveeAt, date)}</small><b>{heureDate(trajet.arriveeAt, trajet.arrivee)}</b></div>
            <span className="duree-carte">{trajet.duree} min</span>
          </div>
          <LigneEtapes etapes={trajet.etapes} avecLigne />
          {etape && <div className="premier-embarquement">
            <Icone nom="pin" taille={17} />
            <p><b>{etape.ligne}</b>{etape.direction && ' · Direction ' + etape.direction}
              {etape.de && <small>{heureDate(etape.departAt)} · {etape.de}</small>}</p>
          </div>}
          {trajet.badges.length > 0 && <div className="badges">{trajet.badges.map((b) => <Pastille key={b.texte} type={b.type} icone={b.icone}>{b.texte}</Pastille>)}</div>}
          {!lectureSeule && <div className="actions-resultat">
            <button type="button" className="bouton-detail" onClick={() => choisir(trajet)}>{action || 'Voir le détail'} <Icone nom="arrowRight" taille={16} /></button>
            {surCarte && <button type="button" className="bouton-contour" onClick={(event) => surCarte(trajet, event.currentTarget)}>
              <Icone nom="pin" taille={16} /> Voir sur la carte
            </button>}
          </div>}
        </>
      ) : (
        <>
          <strong>{trajet.perturbations[0]?.title || 'Trajet indisponible'}</strong>
          <p>Cette option ne peut plus être suivie. {trajet.perturbations[0]?.message}</p>
        </>
      )}
    </article>
  )
}

export default function Accueil({ app }) {
  const { depart, arrivee, setDepart, setArrivee, arriverPour, setArriverPour, recherche, mode, setMode, date, setDate } = app
  const [carte, setCarte] = useState(false)
  const [selection, setSelection] = useState(null)
  const formulaire = useRef(null)
  const resultats = useRef(null)
  const defilerVersResultats = useRef(false)
  const titreCarte = useRef(null)
  const declencheurCarte = useRef(null)
  const proposes = recherche.trajets.filter((t) => t.disponible)
  const affiche = proposes.find((t) => t.id === selection) || proposes[0] || null

  useEffect(() => {
    if (carte && titreCarte.current) {
      titreCarte.current.focus({ preventScroll: true })
      titreCarte.current.scrollIntoView({ block: 'start' })
    }
  }, [carte, selection, recherche.etat])

  useEffect(() => {
    if (!defilerVersResultats.current) return
    if (recherche.etat === 'ok' || recherche.etat === 'erreur') {
      defilerVersResultats.current = false
      resultats.current?.scrollIntoView({ block: 'start' })
    }
  }, [recherche.etat])

  const lancerRecherche = (e) => {
    e.preventDefault()
    defilerVersResultats.current = Boolean(depart && arrivee)
    setCarte(false)
    app.chercher()
  }

  const modifierRecherche = () => {
    formulaire.current?.focus({ preventScroll: true })
    formulaire.current?.scrollIntoView({ block: 'start' })
  }

  const afficherSurCarte = (trajet, bouton) => {
    declencheurCarte.current = bouton
    if (carte && selection === trajet.id) titreCarte.current?.focus()
    setSelection(trajet.id)
    setCarte(true)
  }

  return (
    <div className="ecran ecran-recherche">
      <header className="accueil-hero">
        <Entete onCloche={() => app.aller('alertes')} />
        <p className="zone-reseau"><Icone nom="pin" taille={14} /> Lille · Réseau Ilévia</p>
        <h1 className="titre-page" tabIndex={-1}>Où allez-vous ?</h1>
      </header>
      <form className="carte-blanche recherche-form" ref={formulaire} aria-label="Recherche d’itinéraire" tabIndex={-1} onSubmit={lancerRecherche}>
        <div className="formulaire">
          <div className="ab" aria-hidden="true">
            <span className="point-depart" /><span className="trait-ab" /><span className="point-arrivee" />
          </div>
          <div className="champs">
            <ChampLieu etiquette="Départ" lieu={depart} onChoisir={setDepart} onSaisie={app.annulerDepartLocalise}
              action={<button type="button" className="localiser-depart" aria-label="Utiliser ma position comme départ"
                disabled={app.position.etat === 'recherche'} onClick={() => app.localiser({ pourDepart: true })}>
                <span><Icone nom="locate" taille={16} /></span>
              </button>} />
            <ChampLieu etiquette="Arrivée" lieu={arrivee} onChoisir={setArrivee} />
          </div>
          <button type="button" className="bouton-rond echange" onClick={() => { setDepart(arrivee); setArrivee(depart) }}
            aria-label="Inverser départ et arrivée"><Icone nom="swap" taille={18} /></button>
        </div>
        {app.position.pourDepart && app.position.etat === 'erreur' && <p className="note orange" role="alert">{app.position.erreur}</p>}
        <span className="sr-only" role="status">{app.position.pourDepart && app.position.etat === 'recherche'
          ? 'Recherche de votre position.'
          : app.position.departRenseigne && depart?.type === 'position' ? 'Votre position est définie comme départ.' : ''}</span>
        <div className="recherche-actions">
          <fieldset className="choix-horaire">
            <legend className="sr-only">Quand souhaitez-vous voyager ?</legend>
            <label><input type="radio" name="horaire" checked={mode === 'departure'} onChange={() => setMode('departure')} />
              <span><Icone nom="clock" taille={16} /> Partir maintenant</span>
            </label>
            <label><input type="radio" name="horaire" checked={mode === 'arrival'} onChange={() => setMode('arrival')} />
              <span><Icone nom="calendar" taille={16} /> Arriver à</span>
            </label>
          </fieldset>
          {mode === 'arrival' && <div className="champs-horaire">
            <label className="champ"><small>Date du voyage</small><input type="date" min={dateParis()} required value={date} onChange={(e) => setDate(e.target.value)} /></label>
            <label className="champ"><small>Heure d’arrivée</small><input type="time" required value={arriverPour} onChange={(e) => setArriverPour(e.target.value)} /></label>
          </div>}
          <fieldset className="modes-transport">
            <legend>Modes de transport</legend>
            <div className="modes-boutons">
              <button type="button" className="mode-transport" aria-pressed={!app.modesTransport.length} onClick={() => app.basculerTransport()}>Tous</button>
              {Object.entries(MODES_TRANSPORT).map(([id, libelle]) =>
                <button key={id} type="button" className="mode-transport" aria-pressed={app.modesTransport.includes(id)} onClick={() => app.basculerTransport(id)}>
                  <IconeMode mode={id} /> {libelle}
                </button>
              )}
            </div>
          </fieldset>
          <button className="bouton-principal" type="submit" disabled={recherche.etat === 'chargement'}>
            Rechercher <span className="action-fleche"><Icone nom="arrowRight" taille={18} /></span>
          </button>
        </div>
      </form>

      {recherche.etat === 'vide' && <section className="carte-blanche carte-accueil" aria-labelledby="titre-carte-accueil">
        <h2 className="titre-icone" id="titre-carte-accueil"><Icone nom="pin" taille={19} /> Carte</h2>
        <Suspense fallback={<p className="chargement" role="status">Chargement de la carte…</p>}>
          <Carte depart={depart} arrivee={arrivee} position={app.position} onLocaliser={app.localiser} />
        </Suspense>
      </section>}

      {recherche.etat === 'vide' && <div className="raccourcis">
        <button className="raccourci raccourci-departs" type="button" onClick={() => app.aller('departs')}>
          <span className="embleme"><Icone nom="clock" taille={22} /></span>
          <Icone nom="arrowRight" taille={17} />
          <span className="raccourci-texte"><b>Prochains départs</b><small>Horaires par arrêt</small></span>
        </button>
        <button className="raccourci raccourci-trafic" type="button" onClick={() => app.aller('trafic')}>
          <span className="embleme trafic"><Icone nom="alert" taille={21} /></span>
          <Icone nom="arrowRight" taille={17} />
          <span className="raccourci-texte"><b>Info trafic</b><small>Perturbations Ilévia</small></span>
        </button>
      </div>}

      {recherche.etat !== 'vide' && <section className="resultats" aria-label="Résultats de la recherche" ref={resultats}>
        {recherche.etat === 'chargement' && <div className="chargement" role="status"><span className="rouleau" /> Recherche des trajets Ilévia…</div>}
        {recherche.etat === 'erreur' && <div className="note orange" role="alert">{recherche.erreur}</div>}
        {recherche.etat === 'ok' && (
          <>
            <div className="entete-resultats">
              <div className="titre-liste">
                <h2>Trajets proposés</h2>
                <button type="button" className="bouton-contour" onClick={modifierRecherche}>Modifier</button>
              </div>
              {recherche.parametres && <p className="ligne-recherche">
                <Icone nom="route" taille={19} />
                <span>{recherche.parametres.d.label} → {recherche.parametres.a.label}</span>
              </p>}
              {recherche.date && <p className="contexte-trajet">{jourLocal(recherche.date)}{recherche.realtimeAt && recherche.tempsReel && ' · Données mises à jour à ' + heureDate(recherche.realtimeAt)}</p>}
            </div>
            {recherche.ancien && <p className="note orange" role="status">{recherche.erreur} Résultat conservé à {heureDate(recherche.consulteA)}. Relancez la recherche avant de partir.</p>}
            {carte && !recherche.ancien && <aside className="carte-resultats" aria-label="Carte du trajet">
              <div className="titre-liste">
                <h2 ref={titreCarte} tabIndex={-1}>Carte du trajet</h2>
                <button className="lien" onClick={() => { setCarte(false); declencheurCarte.current?.focus() }}>Masquer</button>
              </div>
              <Suspense fallback={<p role="status">Chargement de la carte…</p>}>
                <Carte depart={depart} arrivee={arrivee} trajet={affiche} position={app.position} onLocaliser={app.localiser} />
              </Suspense>
            </aside>}
            {!recherche.ancien && <AssistantTrajet app={app} info={recherche.perturbation} trajets={proposes} presentation={recherche.presentation}
              cible={recherche.cible} date={recherche.date} prefs={app.prefs} modeleActif={app.sante?.ia} onChoisir={app.choisir} onCarte={afficherSurCarte} />}
            {recherche.trajets.filter((t) => recherche.ancien || (!t.disponible && t !== recherche.perturbation?.habituel))
              .map((t) => <CarteTrajet key={t.id} trajet={t} cible={recherche.cible} date={recherche.date} choisir={app.choisir}
                lectureSeule={recherche.ancien} surCarte={afficherSurCarte} app={app} />)}
            {recherche.simulation && !recherche.ancien && <p className="mention-demo">Exemple de démonstration : retard simulé.</p>}
          </>
        )}
      </section>}
    </div>
  )
}
