import React, { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

const LILLE = [50.6365, 3.0635]
const COULEUR_MODE = { metro: '#b41c2e', tram: '#0f766e', bus: '#1d4ed8' }

const coord = (lieu) => (lieu && Number.isFinite(lieu.lat) && Number.isFinite(lieu.lon)) ? [lieu.lat, lieu.lon] : null

function repere(carte, point, classe, texte, etiquette) {
  if (!point) return
  const html = document.createElement('span')
  html.className = 'repere ' + classe
  html.textContent = texte
  L.marker(point, { icon: L.divIcon({ className: '', html, iconSize: [28, 28], iconAnchor: [14, 14] }), title: etiquette })
    .addTo(carte)
}

export default function Carte({ depart, arrivee, trajet }) {
  const conteneur = useRef(null)
  const carte = useRef(null)
  const trace = useRef(null)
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
    carte.current = m
    return () => { m.remove(); carte.current = null; trace.current = null }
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

  return <div>
    <div className="carte-zone">
      <div className="carte-leaflet" ref={conteneur} role="region" aria-label="Carte du trajet" />
    </div>
    {fondIndisponible && <p className="note orange" role="status">Le fond de carte est indisponible. Les étapes restent consultables.</p>}
    <p className="contexte-trajet">Tracé indicatif entre les arrêts.</p>
  </div>
}
