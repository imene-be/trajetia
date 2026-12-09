import React, { useEffect, useState } from 'react'
import { Entete, EtatVide, Pastille } from '../composants.jsx'
import { Icone } from '../Icones.jsx'
import { ChampLieu } from '../formulaires.jsx'
import { dateParis, heureDate, suffixeJour } from '../data.js'
import { api } from '../api.js'

const STATUT = { estimated: 'Estimé', planned: 'Horaire prévu', skipped: 'Arrêt non desservi', cancelled: 'Supprimé' }

const CLE_FAVORIS_ARRETS = 'trajetia.arrets'

function lireFavoris() {
  try {
    const liste = JSON.parse(localStorage.getItem(CLE_FAVORIS_ARRETS) || '[]')
    return Array.isArray(liste) ? liste.filter((a) => typeof a?.id === 'string' && typeof a.label === 'string') : []
  } catch {
    return []
  }
}

export default function Departs({ app }) {
  const [station, setStation] = useState(null)
  const [etat, setEtat] = useState({})
  const [numero, actualiser] = useState(0)
  const [favoris, setFavoris] = useState(lireFavoris)
  const stationId = station?.id
  const affichage = etat.stationId === stationId ? etat : { chargement: true }
  const date = dateParis()
  const dejaFavori = favoris.some((f) => f.id === station?.id)
  const basculerFavori = () => {
    const suivants = dejaFavori ? favoris.filter((f) => f.id !== station.id) : [...favoris, station].slice(-20)
    try { localStorage.setItem(CLE_FAVORIS_ARRETS, JSON.stringify(suivants)) } catch { /* utilisable pendant la session */ }
    setFavoris(suivants)
  }

  useEffect(() => {
    if (!stationId) return undefined
    const controle = new AbortController()
    setEtat((avant) => ({ stationId, rep: avant.stationId === stationId ? avant.rep : null, chargement: true }))
    const lire = async () => {
      try {
        const rep = await api.departs(stationId, controle.signal)
        if (!controle.signal.aborted) setEtat({ stationId, rep })
      } catch (e) {
        if (!controle.signal.aborted) setEtat((avant) => ({ stationId, rep: avant.rep, erreur: e.message }))
      }
    }
    lire()
    const timer = setInterval(() => { if (!document.hidden) lire() }, 30_000)
    return () => { controle.abort(); clearInterval(timer) }
  }, [stationId, numero])

  return (
    <div className="ecran">
      <Entete onCloche={() => app.aller('alertes')} />
      <h1 className="titre-page" tabIndex={-1}>Prochains départs</h1>
      <p className="sous-titre">Consultez les horaires à votre arrêt.</p>
      <div className="carte-blanche">
        <ChampLieu etiquette="Arrêt" lieu={station} onChoisir={setStation} arretsSeulement />
      </div>

      {favoris.length > 0 && <section className="arrets-favoris" aria-label="Arrêts favoris sur cet appareil">
        <h2>Arrêts favoris</h2>
        <div className="actions-resultat">
          {favoris.map((f) => <button key={f.id} className="bouton-contour" onClick={() => setStation(f)}><Icone nom="pin" taille={16} /> {f.label}</button>)}
        </div>
      </section>}
      {!station && favoris.length === 0 && <EtatVide icone="clock" titre="Choisissez un arrêt">
        <p>Les prochains passages s’afficheront ici.</p>
      </EtatVide>}
      {station && <section aria-label={'Départs depuis ' + station.label}>
        <div className="titre-station">
          <span className="embleme"><Icone nom="pin" taille={20} /></span>
          <div><h2>{station.label}</h2>{station.detail && <small>{station.detail}</small>}</div>
          <button className={`bouton-rond${dejaFavori ? ' favori-actif' : ''}`} aria-pressed={dejaFavori}
            aria-label={dejaFavori ? 'Retirer des arrêts favoris' : 'Ajouter aux arrêts favoris'}
            onClick={basculerFavori}><Icone nom="heart" taille={20} /></button>
          <button className="bouton-rond" aria-label="Actualiser" onClick={() => actualiser((n) => n + 1)}>
            <Icone nom="refresh" taille={19} />
          </button>
        </div>
        {affichage.chargement && <p className="note gris" role="status">Consultation des prochains départs…</p>}
        {affichage.erreur && <p className="note orange" role="alert">{affichage.erreur}{affichage.rep && ' Derniers horaires connus affichés.'}</p>}
        {!affichage.erreur && affichage.rep?.departures.length === 0 && <p className="note gris" role="status">Aucun départ disponible dans les deux prochaines heures.</p>}
        {affichage.rep?.departures.length > 0 && <ul className="carte-blanche liste-departs" aria-label="Horaires de départ">
          {affichage.rep.departures.map((d) => {
            const prevu = heureDate(d.plannedAt) + suffixeJour(d.plannedAt, date)
            const estime = d.estimatedAt ? heureDate(d.estimatedAt) + suffixeJour(d.estimatedAt, date) : null
            return (
              <li key={d.id}>
                <div className="depart-direction">
                  <b className="ligne-transport">{d.line}</b>
                  <span>{d.direction || 'Direction non renseignée'}</span>
                </div>
                <div className="depart-horaire">
                  <strong>{estime ?? prevu}</strong>
                  {estime && estime !== prevu && <small>Prévu à {prevu}</small>}
                  <Pastille type={d.status === 'estimated' && !affichage.erreur ? 'vert' : ['skipped', 'cancelled'].includes(d.status) ? 'orange' : 'gris'}>
                    {affichage.erreur && d.status === 'estimated' ? 'Dernière estimation' : STATUT[d.status]}
                  </Pastille>
                </div>
              </li>
            )
          })}
        </ul>}
      </section>}
    </div>
  )
}
