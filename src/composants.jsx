// Petits morceaux d'interface réutilisés dans plusieurs écrans
import React from 'react'
import { Icone } from './Icones.jsx'

// ---------- Logo ----------
export function Logo() {
  return (
    <div className="logo">
      <span className="logo-symbole">
        <svg width="37" height="37" viewBox="0 0 64 64" aria-hidden="true">
          <path d="M16 44 L30 26 L48 22" stroke="currentColor" strokeWidth="5" strokeLinecap="round" fill="none" />
          <circle cx="15" cy="45" r="6" fill="currentColor" />
          <circle cx="30" cy="26" r="5" fill="currentColor" />
          <circle cx="49" cy="21" r="6" fill="currentColor" />
        </svg>
      </span>
      <span>Trajet<b>IA</b></span>
    </div>
  )
}

// ---------- En-tête ----------
export function Entete({ onRetour, onCloche }) {
  return (
    <div className="entete">
      <div className="entete-ligne">
        {onRetour && (
          <button className="bouton-rond" onClick={onRetour} aria-label="Retour"><Icone nom="arrowLeft" taille={20} /></button>
        )}
        <Logo />
        <div className="entete-droite">
          {onCloche && <button className="bouton-rond cloche" onClick={onCloche} aria-label="Alertes personnelles"><Icone nom="bell" taille={20} /></button>}
        </div>
      </div>
    </div>
  )
}

// ---------- Barre d'onglets ----------
const ONGLETS = [
  ['accueil', 'Accueil', 'home'],
  ['departs', 'Départs', 'clock'],
  ['favoris', 'Mes favoris', 'heart'],
  ['profil', 'Profil', 'user'],
]

export function BarreOnglets({ actif, onChange }) {
  return (
    <nav className="onglets" aria-label="Navigation principale">
      {ONGLETS.map(([id, nom, icone]) => (
        <button key={id} className={actif === id ? 'actif' : ''} aria-current={actif === id ? 'page' : undefined} onClick={() => onChange(id)}>
          <Icone nom={icone} taille={21} />
          <span>{nom}</span>
        </button>
      ))}
    </nav>
  )
}

export function EtatVide({ icone, titre, children }) {
  return (
    <section className="carte-blanche bloc etat-vide">
      <span className="embleme"><Icone nom={icone} taille={27} /></span>
      <h2>{titre}</h2>
      {children}
    </section>
  )
}

// ---------- Icône d'un mode de transport ----------
export function IconeMode({ mode }) {
  if (mode === 'metro') return <span className="icone metro" aria-hidden="true">M</span>
  if (mode === 'tram') return <span className="icone tram"><Icone nom="tram" taille={18} /></span>
  if (mode === 'bus') return <span className="icone bus"><Icone nom="bus" taille={18} /></span>
  if (mode === 'train') return <span className="icone train"><Icone nom="train" taille={18} /></span>
  return <span className="icone marche"><Icone nom="walk" taille={18} /></span>
}

// ---------- Les étapes d'un trajet : marche 5 min → métro 16 min → marche 8 min ----------
export function LigneEtapes({ etapes, avecLigne }) {
  return (
    <div className="etapes-ligne">
      {etapes.filter((e) => e.mode !== 'marche' || e.min >= 2).map((e, i) => (
        <div className="segment-etape" key={i}>
          {i > 0 && <Icone nom="chevronRight" taille={12} className="fleche" />}
          <div className="etape-mini">
            <IconeMode mode={e.mode} />
            <small>
              {avecLigne && e.mode !== 'marche' && <b>{e.ligne}</b>}
              {' '}{e.min} min
            </small>
          </div>
        </div>
      ))}
    </div>
  )
}

// ---------- Petite étiquette colorée ----------
export function Pastille({ type = 'gris', icone, children }) {
  return (
    <span className={'pastille ' + type}>
      {icone && <Icone nom={icone} taille={13} className="pastille-icone" />}
      {children}
    </span>
  )
}

// ---------- Interrupteur ----------
export function Interrupteur({ actif, onChange, label }) {
  return (
    <button
      role="switch"
      aria-checked={actif}
      aria-label={label}
      className={'interrupteur' + (actif ? ' actif' : '')}
      onClick={() => onChange(!actif)}
    >
      <span />
    </button>
  )
}
