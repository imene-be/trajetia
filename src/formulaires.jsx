import React, { useEffect, useId, useRef, useState } from 'react'
import { Icone } from './Icones.jsx'
import { api } from './api.js'

export function ChampLieu({ etiquette, lieu, onChoisir, onSaisie, action, arretsSeulement = false }) {
  const [texte, setTexte] = useState(lieu?.label || '')
  const [options, setOptions] = useState([])
  const [etat, setEtat] = useState('')
  const [ouvert, setOuvert] = useState(false)
  const [actif, setActif] = useState(-1)
  const libelleSelection = useRef(lieu?.label)
  const zone = useRef(null)
  const toucher = useRef(0) // hauteur où le doigt s’est posé, pour distinguer un toucher d’un défilement
  const idListe = useId()
  const idChamp = useId()

  useEffect(() => {
    const precedent = libelleSelection.current
    libelleSelection.current = lieu?.label
    if (lieu?.label) setTexte(lieu.label)
    else setTexte((valeur) => valeur === precedent ? '' : valeur)
  }, [lieu?.id, lieu?.label])

  const choisir = (o) => {
    setTexte(o.label)
    setOptions([])
    setOuvert(false)
    setEtat('')
    onChoisir(o)
  }

  useEffect(() => {
    const q = texte.trim()
    if (!ouvert || q.length < 2 || texte === lieu?.label) return undefined
    const controle = new AbortController()
    setEtat('recherche')
    const minuteur = setTimeout(async () => {
      let complet = false
      // Les arrêts répondent tout de suite, les adresses dépendent d'un service externe plus lent :
      // on affiche les arrêts d'abord, puis on ajoute les adresses à la suite quand elles arrivent.
      if (!arretsSeulement) {
        api.lieux(q, controle.signal, true).then((r) => {
          const arrets = r.places.filter((p) => p.type === 'stop_area').slice(0, 5)
          if (controle.signal.aborted || complet || !arrets.length) return
          setOptions(arrets)
          setActif(-1)
          setEtat('')
        }).catch(() => {})
      }
      try {
        const r = await api.lieux(q, controle.signal, arretsSeulement)
        if (controle.signal.aborted) return
        complet = true
        const candidats = arretsSeulement ? r.places.filter((p) => p.type === 'stop_area') : r.places
        setOptions(candidats)
        setEtat(candidats.length ? '' : 'aucun')
      } catch {
        // Si les arrêts sont déjà affichés, on les garde
        if (!controle.signal.aborted) setOptions((liste) => { if (!liste.length) setEtat('erreur'); return liste })
      }
    }, 120)
    return () => { controle.abort(); clearTimeout(minuteur) }
  }, [texte, ouvert, lieu?.label, arretsSeulement])

  // Sur téléphone, toucher une suggestion peut retirer le focus du champ avant le « clic ».
  // La liste ne se ferme donc pas à la simple perte de focus, mais quand on touche en dehors du champ.
  useEffect(() => {
    if (!ouvert) return undefined
    const fermerSiDehors = (e) => {
      if (!zone.current?.contains(e.target)) { setOuvert(false); setActif(-1) }
    }
    document.addEventListener('pointerdown', fermerSiDehors)
    return () => document.removeEventListener('pointerdown', fermerSiDehors)
  }, [ouvert])

  const changer = (valeur) => {
    onSaisie?.()
    setTexte(valeur); setOuvert(true); setActif(-1); setOptions([]); setEtat('')
    if (lieu && valeur !== lieu.label) onChoisir(null)
  }

  const montrer = ouvert && texte.trim().length >= 2 && texte !== lieu?.label
  const listeVisible = montrer && options.length > 0
  const idOption = (i) => idListe + '-' + i

  const clavier = (e) => {
    if (e.key === 'Escape' && montrer) {
      e.preventDefault(); setOuvert(false); setActif(-1)
      return
    }
    if (!listeVisible) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setActif((i) => (i + 1) % options.length) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActif((i) => i <= 0 ? options.length - 1 : i - 1) }
    else if (e.key === 'Enter' && actif >= 0) { e.preventDefault(); choisir(options[actif]) }
  }

  useEffect(() => {
    if (listeVisible && actif >= 0) document.getElementById(idOption(actif))?.scrollIntoView({ block: 'nearest' })
  }, [actif, listeVisible])

  return (
    <div className={`champ champ-lieu${action ? ' avec-action' : ''}`} ref={zone}>
      <small><label htmlFor={idChamp}>{etiquette}</label></small>
      <input
        id={idChamp} value={texte} placeholder={arretsSeulement ? 'Saisissez un arrêt Ilévia' : 'Arrêt ou adresse'} autoComplete="off"
        role="combobox" aria-expanded={listeVisible} aria-controls={listeVisible ? idListe : undefined}
        aria-activedescendant={listeVisible && actif >= 0 ? idOption(actif) : undefined} aria-autocomplete="list"
        onChange={(e) => changer(e.target.value)} onFocus={(e) => { e.target.select(); setOuvert(true) }}
        onBlur={(e) => {
          // Navigation au clavier : le focus passe à un autre élément, on ferme la liste
          if (e.relatedTarget) { setOuvert(false); setActif(-1) }
        }} onKeyDown={clavier}
      />
      {action}
      {listeVisible && (
        <ul className="suggestions" role="listbox" id={idListe} aria-label={etiquette}>
          {options.map((o, i) => (
            <li className={i === actif ? 'actif' : ''} key={o.id} role="option" id={idOption(i)} aria-selected={i === actif}
              onPointerDown={(e) => e.preventDefault()} onClick={() => choisir(o)}
              onTouchStart={(e) => { toucher.current = e.touches[0].clientY }}
              onTouchEnd={(e) => {
                // Sur téléphone, on choisit dès que le doigt se lève : le clavier peut se fermer et déplacer la page avant le « clic »
                if (Math.abs(e.changedTouches[0].clientY - toucher.current) > 10) return // c’était un défilement
                e.preventDefault() // évite un second clic sur ce qui se trouve dessous
                choisir(o)
              }}>
              <Icone nom={o.type === 'address' ? 'pin' : 'bus'} taille={16} />
              <span>{o.label}{o.detail && <small>{o.detail}</small>}</span>
              <small>{o.type === 'address' ? 'Adresse' : 'Arrêt'}</small>
            </li>
          ))}
        </ul>
      )}
      <span className="sr-only" role="status">{montrer && options.length ? options.length + ' suggestions disponibles.' : ''}</span>
      {montrer && etat === 'aucun' && <div className="suggestions vide" role="status">Aucun lieu dans la zone desservie. Essayez un autre nom.</div>}
      {montrer && etat === 'erreur' && <div className="suggestions vide" role="status">Suggestions indisponibles. Réessayez dans un instant.</div>}
    </div>
  )
}

export function FeuilleCompte({ onFermer, onConnecte, message }) {
  const [mode, setMode] = useState('inscription')
  const [email, setEmail] = useState('')
  const [motDePasse, setMotDePasse] = useState('')
  const [erreur, setErreur] = useState('')
  const [attente, setAttente] = useState(false)
  const dialogue = useRef(null)
  const champEmail = useRef(null)
  const titre = useId()

  useEffect(() => {
    const precedent = document.activeElement
    const fenetre = dialogue.current
    fenetre.showModal()
    champEmail.current.focus()
    return () => {
      fenetre.close()
      precedent?.focus()
    }
  }, [])

  const envoyer = async (e) => {
    e.preventDefault()
    setErreur('')
    setAttente(true)
    try {
      const rep = mode === 'inscription' ? await api.inscription(email, motDePasse) : await api.connexion(email, motDePasse)
      await onConnecte(rep.user, mode === 'inscription')
    } catch (err) {
      setErreur(err.message)
    } finally {
      setAttente(false)
    }
  }

  return (
    <dialog ref={dialogue} className="dialogue-compte" aria-labelledby={titre} onCancel={(e) => { e.preventDefault(); if (!attente) onFermer() }}>
      <form className="feuille" onSubmit={envoyer}>
        <button type="button" className="fermer" onClick={onFermer} disabled={attente} aria-label="Fermer"><Icone nom="x" taille={16} /></button>
        <h2 id={titre}>{mode === 'inscription' ? 'Créer mon compte' : 'Me connecter'}</h2>
        <p className="sous-titre sans-limite">{message || 'Retrouvez vos favoris sur vos appareils et gérez vos alertes.'}</p>
        <label className="champ">
          <small>Adresse e-mail</small>
          <input ref={champEmail} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="champ">
          <small>Mot de passe {mode === 'inscription' ? '(10 caractères minimum)' : ''}</small>
          <input type="password" autoComplete={mode === 'inscription' ? 'new-password' : 'current-password'} required
            minLength={mode === 'inscription' ? 10 : undefined} value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)} />
        </label>
        {erreur && <div className="note orange" role="alert">{erreur}</div>}
        <button className="bouton-principal large" disabled={attente}>{attente ? 'Un instant…' : mode === 'inscription' ? 'Créer mon compte' : 'Me connecter'}</button>
        <button type="button" className="lien centre" onClick={() => { setMode(mode === 'inscription' ? 'connexion' : 'inscription'); setErreur('') }}>
          {mode === 'inscription' ? 'J’ai déjà un compte' : 'Pas encore de compte ? S’inscrire'}
        </button>
      </form>
    </dialog>
  )
}

export function BandeauSource({ sante, reessayer }) {
  if (sante === undefined) return null
  const source = sante?.source
  if (!source || (source.ready === false && source.error)) {
    return <div className="bandeau-source rouge" role="alert">Les horaires Ilévia sont temporairement indisponibles. <button className="lien" onClick={reessayer}>Réessayer</button></div>
  }
  if (source.ready === false) return <div className="bandeau-source" role="status"><Icone nom="clock" taille={16} /> Les horaires Ilévia se chargent.</div>
  if (!source.real) return <div className="bandeau-source" role="status">Environnement de test · données fictives</div>
  return null
}
