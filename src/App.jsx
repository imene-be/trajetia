import React, { useState, useEffect, useRef } from 'react'
import { BarreOnglets } from './composants.jsx'
import { FeuilleCompte, BandeauSource } from './formulaires.jsx'
import Accueil from './ecrans/Accueil.jsx'
import Perturbation from './ecrans/Perturbation.jsx'
import Itineraires from './ecrans/Itineraires.jsx'
import Favoris from './ecrans/Favoris.jsx'
import TrajetEnCours from './ecrans/TrajetEnCours.jsx'
import Alertes from './ecrans/Alertes.jsx'
import Profil from './ecrans/Profil.jsx'
import Departs from './ecrans/Departs.jsx'
import InfoTrafic from './ecrans/InfoTrafic.jsx'
import { MODES_TRANSPORT } from '../server/modes-transport.js'
import { api, mesurerAudience, suivre, suivreScan } from './api.js'
import { dateIso, hhmmVersSecondes, jourVise } from '../server/temps.js'
import { heureDate, horaireParDefaut, versTrajet, etiqueter, heure } from './data.js'

const PREFS_PAR_DEFAUT = {
  priorite: 'arrivee', arriverHeure: true, moinsChangements: true, moinsMarche: false, eviterRetards: true,
  notifications: false,
}

function lirePrefsLocales() {
  try {
    const enregistrees = { ...JSON.parse(localStorage.getItem('trajetia.prefs') || '{}') }
    delete enregistrees.position
    return { ...PREFS_PAR_DEFAUT, ...enregistrees }
  } catch {
    return PREFS_PAR_DEFAUT
  }
}

const ECRANS = {
  accueil: Accueil, departs: Departs, perturbation: Perturbation, itineraires: Itineraires,
  trajet: TrajetEnCours, alertes: Alertes, trafic: InfoTrafic, favoris: Favoris, profil: Profil,
}
const ONGLET = { trajet: 'accueil', itineraires: 'accueil', perturbation: 'accueil', trafic: 'accueil' }

function lireEcran() {
  const nom = new URLSearchParams(location.search).get('ecran')
  return Object.hasOwn(ECRANS, nom) ? nom : 'accueil'
}

function lienFavori() {
  const id = new URLSearchParams(location.search).get('favori')
  return /^\d{1,9}$/.test(id || '') ? Number(id) : null
}

const TOUS_TRANSPORTS = Object.keys(MODES_TRANSPORT)
const RECHERCHE_VIDE = { etat: 'vide', trajets: [], perturbation: null }
const ERREURS_POSITION = {
  1: 'Autorisez la localisation dans les réglages du site, puis réessayez.',
  2: 'Votre appareil ne parvient pas à vous localiser. Réessayez dans un instant.',
  3: 'La localisation prend trop de temps. Réessayez.',
}
const base64VersOctets = (b64) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

export default function App() {
  const [ecran, setEcran] = useState(lireEcran)
  const [sante, setSante] = useState(undefined)
  const [user, setUser] = useState(null)
  const [prefs, setPrefs] = useState(lirePrefsLocales)
  const [depart, setDepart] = useState(null)
  const [arrivee, setArrivee] = useState(null)
  const [{ arriverPour, date }, setHoraire] = useState(horaireParDefaut)
  const [modesTransport, setModesTransport] = useState([])
  const [mode, setMode] = useState('departure')
  const [recherche, setRecherche] = useState(RECHERCHE_VIDE)
  const [choix, setChoix] = useState(null)
  const [trajetsEnregistres, setTrajetsEnregistres] = useState([])
  const [alertes, setAlertes] = useState([])
  const [feuille, setFeuille] = useState(null)
  const [message, toast] = useState('')
  const [position, setPosition] = useState({ etat: 'repos' })
  const [favoriLie, setFavoriLie] = useState(lienFavori)
  const [audience, setAudience] = useState(() => mesurerAudience())
  const requete = useRef(null)
  const appliquerPositionAuDepart = useRef(false)
  const derniereRecherche = useRef(null)
  const contenu = useRef(null)
  const focusAuChangement = useRef(false)

  const rechargerSante = async () => {
    try { setSante(await api.sante()) } catch { setSante(null) }
  }

  const chargerCompte = async (u) => {
    if (!u) return
    setUser(u)
    setPrefs((p) => ({ ...p, ...u.prefs }))
    const [t, a] = await Promise.allSettled([api.trajets(), api.alertes()])
    if (t.status === 'fulfilled') setTrajetsEnregistres(t.value.trips)
    if (a.status === 'fulfilled') setAlertes(a.value.alerts)
    if (t.status === 'rejected' || a.status === 'rejected') toast('Une partie de vos données est indisponible. Réessayez dans un instant.')
  }

  useEffect(() => {
    rechargerSante()
    api.moi().then((r) => chargerCompte(r.user)).catch(() => {})
    const revenir = () => {
      appliquerPositionAuDepart.current = false
      focusAuChangement.current = true
      setEcran(lireEcran())
      setFavoriLie(lienFavori())
    }
    window.addEventListener('popstate', revenir)
    return () => { window.removeEventListener('popstate', revenir); requete.current?.abort() }
  }, [])

  useEffect(() => {
    if (sante?.source?.ready !== false || sante.source.error) return undefined
    const t = setTimeout(rechargerSante, 4500)
    return () => clearTimeout(t)
  }, [sante])

  useEffect(() => {
    if (!audience) return
    try {
      if (!sessionStorage.getItem('trajetia.visite')) {
        sessionStorage.setItem('trajetia.visite', '1')
        suivre('visit')
      }
    } catch { /* le site reste utilisable */ }
    suivreScan()
  }, [audience])

  useEffect(() => {
    try { localStorage.setItem('trajetia.prefs', JSON.stringify(prefs)) } catch { /* stockage facultatif */ }
  }, [prefs])

  useEffect(() => {
    if (!message) return undefined
    const t = setTimeout(() => toast(''), 3500)
    return () => clearTimeout(t)
  }, [message])

  useEffect(() => {
    if (!focusAuChangement.current) return
    focusAuChangement.current = false
    contenu.current?.querySelector('h1')?.focus({ preventScroll: true })
    contenu.current?.scrollTo(0, 0)
  }, [ecran])

  const annulerRecherche = () => {
    requete.current?.abort()
    setRecherche(RECHERCHE_VIDE)
  }

  const chercher = async (d = depart, a = arrivee, options = {}) => {
    if (!d || !a) { toast('Choisissez le départ et l’arrivée dans les suggestions.'); return null }
    requete.current?.abort()
    const controle = new AbortController()
    requete.current = controle
    const params = {
      from: d.id, to: a.id, arrive: options.arrive || arriverPour, mode: options.mode || mode,
      date: options.date ?? date,
      modesTransport: modesTransport.length ? modesTransport : undefined,
    }
    const cle = JSON.stringify([params.from, params.to, params.mode, params.modesTransport, params.mode === 'arrival' ? [params.date, params.arrive] : null])
    setRecherche({ ...RECHERCHE_VIDE, etat: 'chargement' })
    try {
      const rep = await api.itineraires(params, controle.signal)
      if (controle.signal.aborted) return null
      const trajets = etiqueter(rep.journeys.map(versTrajet))
      const touche = trajets.find((t) => t.perturbations.length)
      const p = touche?.perturbations[0]
      const resultat = {
        etat: 'ok', trajets, date: rep.date, cible: rep.targetAt, tempsReel: rep.realtime, realtimeAt: rep.realtimeAt,
        simulation: rep.simulated, presentation: rep.presentation, consulteA: new Date().toISOString(), parametres: { d, a, ...params },
        perturbation: p ? {
          ligne: p.title, cause: p.message, dureeMin: p.delayMin, simulee: p.simulated, habituel: touche,
          alternatives: trajets.filter((t) => t !== touche && t.disponible),
        } : null,
      }
      if (!rep.simulated) derniereRecherche.current = { cle, resultat }
      setRecherche(resultat)
      if (resultat.presentation) suivre('demo_started')
      else if (resultat.perturbation && !resultat.simulation) suivre('alternative_viewed')
      return resultat
    } catch (e) {
      if (!controle.signal.aborted) {
        const dernier = derniereRecherche.current
        const indisponible = e.status === undefined || [502, 503, 504].includes(e.status)
        if (indisponible && dernier?.cle === cle) {
          setRecherche({ ...dernier.resultat, ancien: true, erreur: e.message, perturbation: null })
        } else {
          const message = e.code === 'lieu_inconnu' && [d, a].some((lieu) => lieu.type === 'position')
            ? 'Aucun arrêt Ilévia accessible depuis cette position. Choisissez un arrêt ou une adresse.'
            : e.message
          setRecherche({ ...RECHERCHE_VIDE, etat: 'erreur', erreur: message })
        }
      }
      return null
    }
  }

  const aller = (nom) => {
    const url = new URL(location.href)
    url.searchParams.delete('favori')
    if (nom === 'accueil') url.searchParams.delete('ecran')
    else url.searchParams.set('ecran', nom)
    if (url.href !== location.href) history.pushState(null, '', url)
    if (ecran === nom) contenu.current?.scrollTo(0, 0)
    else {
      appliquerPositionAuDepart.current = false
      focusAuChangement.current = true
    }
    setEcran(nom)
    setFavoriLie(null)
    if (nom === 'itineraires' && recherche.perturbation && !recherche.simulation) suivre('alternative_viewed')
    if (nom === 'alertes' && user) api.alertes().then((a) => setAlertes(a.alerts)).catch((e) => toast(e.message))
  }

  const annulerDepartLocalise = () => { appliquerPositionAuDepart.current = false }

  const choisirDepart = (lieu) => {
    annulerDepartLocalise()
    setDepart(lieu)
    annulerRecherche()
  }

  const utiliserPositionDepart = ({ lat, lon }) => {
    choisirDepart({ id: `addr:${lon.toFixed(5)},${lat.toFixed(5)}`, label: 'Position actuelle', type: 'position', lat, lon })
  }

  const localiser = ({ pourDepart = false } = {}) => {
    if (position.etat === 'recherche') return
    const signaler = (erreur) => {
      annulerDepartLocalise()
      setPosition((avant) => ({ ...avant, etat: 'erreur', erreur, pourDepart }))
    }
    if (!window.isSecureContext) {
      signaler('Ouvrez TrajetIA en HTTPS pour utiliser la localisation.')
      return
    }
    if (!navigator.geolocation) {
      signaler('La localisation est indisponible dans ce navigateur.')
      return
    }

    appliquerPositionAuDepart.current = pourDepart
    setPosition((avant) => ({ ...avant, etat: 'recherche', pourDepart }))
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      const { latitude: lat, longitude: lon, accuracy: precision } = coords
      const point = { lat, lon, precision }
      const departRenseigne = appliquerPositionAuDepart.current
      if (departRenseigne) utiliserPositionDepart(point)
      setPosition({ etat: 'trouvee', point, departRenseigne })
    }, (erreur) => signaler(ERREURS_POSITION[erreur.code] || 'La position est indisponible.'), {
      enableHighAccuracy: true, maximumAge: 30_000, timeout: 10_000,
    })
  }

  const basculerTransport = (type) => {
    const nouveaux = type
      ? TOUS_TRANSPORTS.filter((id) => id === type ? !modesTransport.includes(id) : modesTransport.includes(id))
      : []
    setModesTransport(nouveaux.length === TOUS_TRANSPORTS.length ? [] : nouveaux)
    annulerRecherche()
  }

  const changerPref = async (cle, valeur) => {
    const nouvelles = { ...prefs, [cle]: valeur }
    if (user) {
      try { await api.majPrefs(nouvelles) } catch (e) { toast(e.message); return }
    }
    setPrefs(nouvelles)
  }

  const ouvrirTrajet = (t) => {
    const cible = jourVise(hhmmVersSecondes(t.arriveBy))
    if (!cible) { toast('Choisissez une autre heure d’arrivée.'); return }
    const jour = dateIso(cible.jourCivil)
    choisirDepart(t.from)
    setArrivee(t.to)
    setMode('arrival')
    setHoraire({ arriverPour: t.arriveBy, date: jour })
    aller('accueil')
    chercher(t.from, t.to, { mode: 'arrival', arrive: t.arriveBy, date: jour })
  }

  // Un favori = départ + arrivée + heure d'arrivée (celle affichée sur le trajet touché)
  const heureFavori = (t) => heureDate(t.arriveeAt, t.arrivee)

  // La position GPS varie de quelques mètres d'une recherche à l'autre : on la compare à 150 m près
  const memeLieu = (enregistre, lieu) => {
    if (enregistre.id === lieu.id) return true
    if (lieu.type !== 'position' || !enregistre.id.startsWith('addr:')) return false
    const [lon, lat] = enregistre.id.slice(5).split(',').map(Number)
    return Math.hypot((lat - lieu.lat) * 111_000, (lon - lieu.lon) * 71_000) < 150
  }

  const favoriDe = (trajet) => {
    const p = recherche.parametres
    if (!p) return null
    const heureVisee = heureFavori(trajet)
    return trajetsEnregistres.find((f) => f.arriveBy === heureVisee && memeLieu(f.from, p.d) && memeLieu(f.to, p.a)) || null
  }

  const basculerFavori = async (trajet) => {
    const p = recherche.parametres
    if (!p) return
    const existant = favoriDe(trajet)
    if (existant) {
      if (existant.alertsOn) { toast('Ce favori est surveillé : retirez-le depuis Mes favoris.'); return }
      try {
        await api.supprimerTrajet(existant.id)
        setTrajetsEnregistres((l) => l.filter((t) => t.id !== existant.id))
        toast('Retiré de vos favoris.')
      } catch (e) { toast(e.message) }
      return
    }
    // « Position actuelle » n'aurait plus de sens plus tard : on nomme le point d'après le premier arrêt
    const arret = trajet.etapes.find((e) => e.mode !== 'marche')?.de
    const depuis = p.d.type === 'position' ? { id: p.d.id, label: arret ? `Près de ${arret}`.slice(0, 120) : 'Point de départ enregistré' } : p.d
    const faire = async () => {
      try {
        const { trip } = await api.creerTrajet({ name: `${depuis.label} → ${p.a.label}`.slice(0, 60), from: depuis, to: p.a, arriveBy: heureFavori(trajet), alertsOn: false })
        setTrajetsEnregistres((l) => [...l, trip])
        suivre('trip_saved')
        toast('Trajet ajouté à vos favoris.')
      } catch (e) { toast(e.message) }
    }
    if (!user) setFeuille({ message: 'Connectez-vous pour enregistrer ce trajet.', apres: faire })
    else await faire()
  }

  const app = {
    peutEnregistrer: Boolean(recherche.parametres && !recherche.ancien),
    sante, user, prefs, depart, arrivee, date, mode, modesTransport, arriverPour, recherche, choix, audience, position,
    trajetsEnregistres, alertes, favoriLie,
    rechargerSante, chercher, aller, toast, changerPref, ouvrirTrajet, favoriDe, basculerFavori, basculerTransport, localiser,
    ouvrirCompte: () => setFeuille({}),
    setDepart: choisirDepart,
    annulerDepartLocalise,
    setArrivee: (lieu) => { setArrivee(lieu); annulerRecherche() },
    setArriverPour: (h) => { setHoraire((horaire) => ({ ...horaire, arriverPour: h })); annulerRecherche() },
    setDate: (d) => { setHoraire((horaire) => ({ ...horaire, date: d })); annulerRecherche() },
    setMode: (m) => { setMode(m); annulerRecherche() },
    basculerAudience: (actif) => { setAudience(mesurerAudience(actif)) },
    choisir: (trajet) => {
      if (!trajet.disponible || recherche.ancien) return
      setChoix({ trajet, depart, arrivee })
      aller('trajet')
    },
    recalculer: async (dep = choix?.depart) => {
      if (!dep || !choix?.arrivee) return
      choisirDepart(dep)
      setArrivee(choix.arrivee)
      setMode('departure')
      aller('accueil')
      await chercher(dep, choix.arrivee, { mode: 'departure' })
    },
    partager: async (trajet) => {
      try {
        if (!navigator.clipboard?.writeText || !trajet.arrivee) throw new Error()
        await navigator.clipboard.writeText(`Arrivée ${trajet.horaire === 'planned' ? 'prévue' : 'estimée'} à ${heureDate(trajet.arriveeAt, trajet.arrivee)} (TrajetIA)`)
        toast('Heure d’arrivée copiée.')
      } catch { toast('L’heure d’arrivée n’a pas pu être copiée.') }
    },
    modifierFavori: async (id, t) => {
      try {
        const { trip } = await api.majTrajet(id, t)
        setTrajetsEnregistres((l) => l.map((a) => a.id === trip.id ? trip : a))
        return true
      } catch (e) { toast(e.message); return false }
    },
    supprimerTrajet: async (id) => {
      try {
        await api.supprimerTrajet(id)
        setTrajetsEnregistres((l) => l.filter((t) => t.id !== id))
        toast('Favori supprimé.')
      } catch (e) { toast(e.message) }
    },
    deconnexion: async () => {
      try {
        await api.deconnexion()
        setUser(null); setTrajetsEnregistres([]); setAlertes([]); setPrefs(PREFS_PAR_DEFAUT)
        toast('Vous êtes déconnecté.')
      } catch (e) { toast(e.message) }
    },
    exporter: async () => {
      try {
        const donnees = await api.exporter()
        const lien = document.createElement('a')
        const url = URL.createObjectURL(new Blob([JSON.stringify(donnees, null, 2)], { type: 'application/json' }))
        lien.href = url
        lien.download = 'mes-donnees-trajetia.json'
        lien.click()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      } catch (e) { toast(e.message) }
    },
    supprimerCompte: async () => {
      const mdp = window.prompt('Saisissez votre mot de passe pour supprimer votre compte et vos favoris.')
      if (!mdp) return
      try {
        await api.supprimerCompte(mdp)
        setUser(null); setTrajetsEnregistres([]); setAlertes([]); setPrefs(PREFS_PAR_DEFAUT)
        toast('Votre compte a été supprimé.')
      } catch (e) { toast(e.message) }
    },
    testerNotification: async () => {
      try {
        const { envoyes } = await api.testerPush()
        toast(envoyes ? 'Notification de test envoyée.' : 'Aucun appareil n’a reçu la notification.')
      } catch (e) { toast(e.message) }
    },
    basculerNotifications: async (activer) => {
      if (!user) { setFeuille({ message: 'Connectez-vous pour gérer les notifications.' }); return }
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        toast('Les notifications sont indisponibles sur ce navigateur.')
        return
      }
      try {
        if (!activer) {
          const reg = await navigator.serviceWorker.getRegistration()
          const sub = await reg?.pushManager.getSubscription()
          if (sub) { await api.desabonnerPush(sub.endpoint); await sub.unsubscribe() }
          await changerPref('notifications', false)
          return
        }
        const { publicKey } = await api.cleePush()
        if (!publicKey) { toast('Les notifications sont indisponibles pour le moment.'); return }
        if (await Notification.requestPermission() !== 'granted') { toast('Votre navigateur n’autorise pas les notifications.'); return }
        await navigator.serviceWorker.register('/sw.js')
        const reg = await navigator.serviceWorker.ready
        const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64VersOctets(publicKey) })
        await api.abonnerPush(sub.toJSON())
        await changerPref('notifications', true)
        suivre('push_enabled')
      } catch (e) { toast(e.message) }
    },
  }

  const Ecran = ECRANS[ecran]
  return (
    <div className="page">
      <div className="application">
        <a className="saut-contenu" href="#contenu">Aller au contenu</a>
        <main className="contenu" id="contenu" ref={contenu} tabIndex={-1}>
          <BandeauSource sante={sante} reessayer={rechargerSante} />
          <Ecran key={ecran} app={app} />
        </main>
        {message && !feuille && <div className="toast" role="status">{message}</div>}
        {feuille && <FeuilleCompte
          message={feuille.message}
          onFermer={() => setFeuille(null)}
          onConnecte={async (u, nouveau) => {
            await chargerCompte(u)
            if (nouveau) suivre('signup')
            setFeuille(null)
            if (feuille.apres) await feuille.apres()
            else toast(nouveau ? 'Votre compte a été créé.' : 'Vous êtes connecté.')
          }}
        />}
        <BarreOnglets actif={ONGLET[ecran] || ecran} onChange={aller} />
      </div>
    </div>
  )
}
