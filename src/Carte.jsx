import React, { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import { Icone } from './Icones.jsx'
import 'leaflet/dist/leaflet.css'

const LILLE = [50.6365, 3.0635]
const COULEUR_MODE = { metro: '#b41c2e', tram: '#0f766e', bus: '#1d4ed8' }

function coord(lieu) {
  if (!lieu) return null
  if (Number.isFinite(lieu.lat) && Number.isFinite(lieu.lon)) return [lieu.lat, lieu.lon]
  if (!lieu.id?.startsWith('addr:')) return null
  const [lon, lat] = lieu.id.slice(5).split(',').map(Number)
  return Number.isFinite(lat) && Number.isFinite(lon) ? [lat, lon] : null
}

function repere(carte, point, classe, texte, etiquette) {
  if (!point) return
  const html = document.createElement('span')
  html.className = 'repere ' + classe
  html.textContent = texte
  L.marker(point, { icon: L.divIcon({ className: '', html, iconSize: [28, 28], iconAnchor: [14, 14] }), title: etiquette, alt: etiquette })
    .addTo(carte)
}

export default function Carte({ depart, arrivee, trajet, position, onLocaliser }) {
  const conteneur = useRef(null)
  const carte = useRef(null)
  const trace = useRef(null)
  const reperePosition = useRef(null)
  const positionPrecedente = useRef(position?.point)
  const [fondIndisponible, setFondIndisponible] = useState(false)

  useEffect(() => {
    const m = L.map(conteneur.current, { scrollWheelZoom: false }).setView(LILLE, 13)
    const tuiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">Contributeurs OpenStreetMap</a>',
    })
    tuiles.on('tileerror', () => setFondIndisponible(true))
    tuiles.on('tileload', () => setFondIndisponible(false))
    tuiles.addTo(m)
    trace.current = L.layerGroup().addTo(m)
    reperePosition.current = L.layerGroup().addTo(m)
    carte.current = m
    return () => { m.remove(); carte.current = null; trace.current = null; reperePosition.current = null }
  }, [])

  useEffect(() => {
    const groupe = trace.current
    if (!groupe) return
    groupe.clearLayers()
    const lignes = trajet?.etapes || []
    const points = lignes.flatMap((e) => e.chemin || [])
    const a = coord(depart) || points[0]
    const b = coord(arrivee) || points.at(-1)
    for (const e of lignes) {
      if (!e.chemin || e.chemin.length < 2) continue
      const marche = e.mode === 'marche'
      const couleur = /^#[0-9a-f]{6}$/i.test(e.couleur || '') ? e.couleur : COULEUR_MODE[e.mode] || '#475569'
      L.polyline(e.chemin, { color: '#fff', weight: 8, interactive: false }).addTo(groupe)
      const ligne = L.polyline(e.chemin, { color: couleur, weight: 5, dashArray: marche ? '3 6' : null }).addTo(groupe)
      const etiquette = document.createElement('span')
      etiquette.textContent = e.ligne + (e.vers ? ' → ' + e.vers : '')
      ligne.bindTooltip(etiquette)
    }
    repere(groupe, a, 'a', 'A', 'Départ')
    repere(groupe, b, 'b', 'B', 'Arrivée')
    const cadre = [...points, a, b].filter(Boolean)
    if (cadre.length > 1) carte.current.fitBounds(L.latLngBounds(cadre), { padding: [24, 24], maxZoom: 16 })
    else if (cadre.length === 1) carte.current.setView(cadre[0], 15)
  }, [depart, arrivee, trajet])

  useEffect(() => {
    const groupe = reperePosition.current
    if (!groupe) return
    groupe.clearLayers()
    const point = position?.point
    const ici = coord(point)
    if (!ici) return
    if (Number.isFinite(point.precision) && point.precision > 0) {
      L.circle(ici, { radius: point.precision, color: '#1551a1', weight: 1, fillOpacity: .12, interactive: false }).addTo(groupe)
    }
    repere(groupe, ici, 'moi', '', 'Votre position')
    if (!trajet || positionPrecedente.current !== point) carte.current.setView(ici, 16)
    positionPrecedente.current = point
  }, [position?.point, trajet])

  return <div>
    <div className="carte-zone">
      <div className="carte-leaflet" ref={conteneur} role="region" aria-label={trajet ? 'Carte du trajet' : 'Carte de Lille'} />
      <button className="bouton-contour me-localiser" type="button" onClick={() => onLocaliser()} disabled={position?.etat === 'recherche'}>
        <Icone nom="locate" taille={18} /> {position?.etat === 'recherche' ? 'Localisation…' : 'Me localiser'}
      </button>
    </div>
    {position?.etat === 'recherche' && !position.pourDepart && <span className="sr-only" role="status">Recherche de votre position.</span>}
    {position?.etat === 'erreur' && !position.pourDepart && <p className="note orange" role="alert">{position.erreur}</p>}
    {position?.etat === 'trouvee' && <small className="carte-position" role="status">
      <Icone nom="checkCircle" taille={17} /> Position trouvée
    </small>}
    {fondIndisponible && <p className="note orange" role="status">Le fond de carte est indisponible.</p>}
    {trajet && <p className="contexte-trajet">Tracé indicatif entre les arrêts.</p>}
  </div>
}
