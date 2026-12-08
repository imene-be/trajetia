import React, { useEffect, useState } from 'react'
import { Entete, EtatVide, Pastille } from '../composants.jsx'
import { Icone } from '../Icones.jsx'
import { api } from '../api.js'
import { heureDate } from '../data.js'

const datePublication = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'medium', timeStyle: 'short' })

const FORMATS = { B: 'strong', STRONG: 'strong', I: 'em', EM: 'em', U: 'u' }
const BLOCS = new Set(['DIV', 'P', 'LI'])
const MASQUES = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'TEMPLATE'])

function lienIlevia(href) {
  if (!href) return null
  try {
    const url = new URL(href, 'https://www.ilevia.fr/')
    if (url.protocol === 'https:' && ['ilevia.fr', 'www.ilevia.fr'].includes(url.host) && !url.username && !url.password) return url.href
  } catch { /* adresse inexploitable */ }
  return null
}

function formaterMessage(parent, avecLiens) {
  return Array.from(parent.childNodes, (noeud, index) => {
    if (noeud.nodeType === Node.TEXT_NODE) {
      let texte = noeud.textContent
      if (noeud.previousSibling?.nodeName === 'BR') texte = texte.trimStart()
      if (noeud.nextSibling?.nodeName === 'BR') texte = texte.trimEnd()
      return texte
    }
    const balise = noeud.nodeName
    if (noeud.nodeType !== Node.ELEMENT_NODE || MASQUES.has(balise)) return null
    if (balise === 'BR') return <br key={index} />

    const contenu = formaterMessage(noeud, avecLiens)
    if (Object.hasOwn(FORMATS, balise)) return React.createElement(FORMATS[balise], { key: index }, contenu)
    if (balise === 'A' && avecLiens) {
      const url = lienIlevia(noeud.getAttribute('href'))
      if (url) return <a key={index} href={url} target="_blank" rel="noopener noreferrer">{contenu}</a>
    }
    return <React.Fragment key={index}>{balise === 'LI' && '• '}{contenu}{BLOCS.has(balise) && <br />}</React.Fragment>
  })
}

function AnnonceTrafic({ annonce }) {
  // Le contenu du template reste inerte. Seuls les éléments React ci-dessus sont affichés.
  const source = document.createElement('template')
  source.innerHTML = annonce.message

  return (
    <details className="carte-blanche annonce-trafic">
      <summary>
        <span className="annonce-entete">
          <span className="annonce-meta">
            <span className="annonce-lignes">{(annonce.lignes.length ? annonce.lignes : ['Réseau Ilévia']).map((ligne) =>
              <Pastille key={ligne} type="orange">{ligne}</Pastille>
            )}</span>
            {annonce.publieA && <time dateTime={annonce.publieA}>{datePublication.format(new Date(annonce.publieA))}</time>}
          </span>
          <span className="annonce-apercu">{formaterMessage(source.content, false)}</span>
        </span>
        <span className="annonce-fleche"><Icone nom="chevronRight" taille={16} /></span>
      </summary>
      <p className="annonce-message">{formaterMessage(source.content, true)}</p>
    </details>
  )
}

export default function InfoTrafic({ app }) {
  const [etat, setEtat] = useState({ attente: true })
  const [numero, actualiser] = useState(0)

  useEffect(() => {
    const controle = new AbortController()
    setEtat((avant) => ({ donnees: avant.donnees, attente: true }))
    api.infosTrafic(controle.signal).then((donnees) => {
      if (!controle.signal.aborted) setEtat({ donnees })
    }).catch((e) => {
      if (!controle.signal.aborted) setEtat((avant) => ({ donnees: avant.donnees, erreur: e.message }))
    })
    return () => controle.abort()
  }, [numero])

  const { donnees, attente, erreur } = etat
  return (
    <div className="ecran">
      <Entete onRetour={() => app.aller('accueil')} onCloche={() => app.aller('alertes')} />
      <header className="intro-trafic">
        <span className="embleme trafic"><Icone nom="alert" taille={24} /></span>
        <div>
          <h1 className="titre-page" tabIndex={-1}>Info trafic</h1>
          <p>Les annonces du réseau Ilévia</p>
        </div>
      </header>
      <div className="titre-liste barre-trafic">
        {donnees && <small><Icone nom="clock" taille={16} /> Consulté à {heureDate(donnees.consulteA)}</small>}
        <button className="bouton-contour" type="button" disabled={attente} onClick={() => actualiser((n) => n + 1)}>
          <Icone nom="refresh" taille={16} /> Actualiser
        </button>
      </div>
      {attente && <p className="chargement" role="status"><span className="rouleau" /> Chargement de l’info trafic…</p>}
      {erreur && <p className="note orange" role="alert">{erreur}{donnees && ' Dernières annonces consultées ci-dessous.'}</p>}
      {donnees?.annonces.length === 0 && !erreur && <EtatVide icone="checkCircle" titre="Aucune annonce Ilévia">
        <p>Le flux public ne contient aucune annonce.</p>
      </EtatVide>}
      {donnees?.annonces.map((annonce) => <AnnonceTrafic key={annonce.id} annonce={annonce} />)}
    </div>
  )
}
