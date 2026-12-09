import assert from 'node:assert/strict'
import fs from 'node:fs'
import { once } from 'node:events'
import puppeteer from 'puppeteer-core'
import { createServer } from 'vite'
import { creerApp } from '../server/app.js'
import { loadConfig } from '../server/config.js'
import { openDb } from '../server/db.js'

const chrome = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((fichier) => fichier && fs.existsSync(fichier))
if (!chrome) throw new Error('Chrome est requis. Indiquez son chemin via CHROME.')

const gares = [
  { id: 'station:920', label: 'Gare Lille Flandres', type: 'stop_area', detail: '59000 Lille' },
  { id: 'station:3941', label: 'Euratechnologies', type: 'stop_area', detail: '59000 Lille' },
  { id: 'station:3', label: 'Gare Lille Europe', type: 'stop_area', detail: '59800 Lille' },
]
const trajet = {
  id: 'trajet-test', operator: 'Ilévia', durationMin: 20, arrivalMin: 570, departureMin: 550,
  departureAt: '2026-11-03T08:10:00Z', arrivalAt: '2026-11-03T08:30:00Z',
  transfers: 0, walkMin: 0, reliability: 'unknown', timing: 'planned', availability: 'available', disruptions: [],
  legs: [{ mode: 'metro', label: 'M1', minutes: 20, text: 'Prendre le métro M1 direction Canteleu', direction: 'Canteleu',
    from: gares[0].label, fromId: gares[0].id, to: gares[1].label, departureAt: '2026-11-03T08:10:00Z', departureSource: 'planned' }],
}
const provider = {
  name: 'Ilévia', real: true, ready: true,
  places: async ({ q }) => gares.filter((g) => g.label.toLowerCase().includes(q.toLowerCase())),
  infosTrafic: async () => ({ consulteA: '2026-11-03T08:10:00Z', annonces: [
    { id: 'info-test', lignes: ['Métro 1'], message: '<b>Circulation ralentie</b> sur la ligne 1.<br/>Reportez-vous à l’arrêt A &amp; B. <a href="https://www.ilevia.fr/cms/actualite/travaux-metro-m1">Détails</a> <a href="https://example.invalid/">Autre lien</a>', publieA: '2026-11-03T08:00:00Z' },
  ] }),
  journeys: async ({ fromId, toId }) => {
    if (fromId === gares[0].id && toId === gares[2].id) return {
      date: '2026-11-03', targetAt: '2026-11-03T23:00:00Z', realtime: false, simulated: false,
      journeys: [
        { ...trajet, id: 'soir-minuit', departureAt: '2026-11-03T22:40:00Z', arrivalAt: '2026-11-03T23:00:35Z',
          departureMin: 1420, arrivalMin: 1441 },
        { ...trajet, id: 'service-suivant', departureAt: '2026-11-03T23:00:00Z', arrivalAt: '2026-11-03T23:02:05Z',
          departureMin: 0, arrivalMin: 2, durationMin: 2 },
      ],
    }
    return {
      journeys: fromId === gares[1].id ? [
        trajet,
        { ...trajet, id: 'alternative-rapide', durationMin: 25, arrivalMin: 565, departureMin: 540,
          departureAt: '2026-11-03T08:00:00Z', arrivalAt: '2026-11-03T08:25:00Z', walkMin: 4, transfers: 1 },
      ] : fromId === gares[2].id && toId === gares[1].id ? [
        { ...trajet, id: 'trajet-supprime', availability: 'unavailable', arrivalMin: null, arrivalAt: null,
          disruptions: [{ title: 'Course supprimée', effect: 'NO_SERVICE', delayMin: null }] },
        trajet,
      ] : fromId === gares[2].id ? [
        { ...trajet, timing: 'estimated', disruptions: [{ title: 'Retard sur le métro M1', delayMin: 8 }] },
        { ...trajet, id: 'alternative-plus-lente', durationMin: 27, arrivalMin: 577, arrivalAt: '2026-11-03T08:37:00Z' },
      ] : [trajet],
      simulated: false, realtime: false, date: '2026-11-03',
    }
  },
  departures: async ({ stationId }) => ({
    station: gares.find((g) => g.id === stationId),
    departures: [
      { id: 'prevu', line: 'M1', direction: 'Canteleu', status: 'planned', plannedAt: '2026-11-03T08:10:00Z' },
      { id: 'supprime', line: 'Bus 18', direction: 'Lomme', status: 'cancelled', plannedAt: '2026-11-03T08:15:00Z' },
      { id: 'estime', line: 'Bus 19', direction: 'Lomme', status: 'estimated', plannedAt: '2026-11-03T08:12:00Z', estimatedAt: '2026-11-03T08:20:00Z' },
    ],
  }),
}

const db = await openDb('memory://')
const config = loadConfig({ bcryptCost: 4, simulationEnabled: true, aiEnabled: false, aiBaseUrl: '', aiModel: '', aiAppleExecutable: '' })
const { app } = creerApp({ db, config, provider })
const http = app.listen(0, '127.0.0.1')
let navigateur
let vite
try {
  await once(http, 'listening')
  let base = 'http://127.0.0.1:' + http.address().port
  if (process.argv.includes('--vite')) {
    process.env.API_URL = base
    vite = await createServer({ server: { host: '127.0.0.1', port: 0 } })
    await vite.listen()
    base = 'http://127.0.0.1:' + vite.httpServer.address().port
  }
  navigateur = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--disable-background-networking'] })
  const page = await navigateur.newPage()
  const erreurs = []
  page.on('pageerror', (e) => erreurs.push(e.message))
  await page.setRequestInterception(true)
  page.on('request', (r) => {
    const url = new URL(r.url())
    if (url.origin === base || ['data:', 'blob:'].includes(url.protocol)) r.continue()
    else r.abort()
  })
  await page.setViewport({ width: 320, height: 568 })
  await page.goto(base)
  const texte = (t) => page.waitForFunction((v) => document.body.innerText.includes(v), { timeout: 8000 }, t)
  const bouton = (s) => page.locator('::-p-aria([name="' + s + '"][role="button"])').click()
  const champ = (n) => page.locator('::-p-aria([name="' + n + '"][role="combobox"])')
  const saisir = async (label, query, choix) => {
    await champ(label).fill(query)
    await page.waitForSelector('[role=option]', { timeout: 8000 })
    if (choix) await page.keyboard.press('ArrowDown').then(() => page.keyboard.press('Enter'))
  }

  await texte('Où allez-vous ?')
  assert.equal(await page.$eval('.recherche-actions button[type=submit]', (b) => b.getBoundingClientRect().bottom <= innerHeight - 55), true)
  for (const [width, height] of [[320, 568], [390, 844], [430, 932], [768, 1024], [1366, 768], [1920, 1080]]) {
    await page.setViewport({ width, height })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), true, `Débordement à ${width} px`)
  }
  await page.setViewport({ width: 320, height: 568 })
  await page.waitForSelector('.carte-accueil .carte-leaflet', { visible: true })
  assert.ok(await page.$eval('.carte-accueil', (carte) => carte.compareDocumentPosition(document.querySelector('.raccourcis')) & Node.DOCUMENT_POSITION_FOLLOWING))
  const permissionPosition = (state) => page.browserContext().setPermission(base, { permission: { name: 'geolocation' }, state })
  await permissionPosition('denied')
  await bouton('Utiliser ma position comme départ')
  await page.waitForSelector('.recherche-form [role=alert]', { visible: true })
  await permissionPosition('granted')
  await page.setGeolocation({ latitude: 50.636, longitude: 3.068, accuracy: 18 })
  await bouton('Utiliser ma position comme départ')
  await page.waitForFunction(() => document.querySelector('.champs input').value === 'Position actuelle', { timeout: 8000 })
  await page.waitForSelector('.carte-accueil .repere.moi', { visible: true, timeout: 8000 })
  assert.deepEqual(await page.$$eval('.carte-accueil button', (boutons) => boutons.map((b) => b.innerText)), ['Me localiser'])
  await saisir('Arrivée', 'Euratechnologies', true)
  const [demandePosition] = await Promise.all([
    page.waitForRequest((r) => new URL(r.url()).pathname === '/api/journeys'),
    bouton('Rechercher'),
  ])
  assert.equal(new URL(demandePosition.url()).searchParams.get('from'), 'addr:3.06800,50.63600')
  await texte('Trajets proposés')
  await page.reload()

  await saisir('Départ', 'Gare Lille', false)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Tab')
  assert.equal(await page.$eval('[role=combobox]', (e) => e.value), 'Gare Lille')
  await saisir('Départ', 'Gare Lille Flandres', true)
  await saisir('Arrivée', 'Euratechnologies', true)
  await bouton('Métro')
  const [demandeFiltree] = await Promise.all([
    page.waitForRequest((r) => new URL(r.url()).pathname === '/api/journeys'),
    bouton('Rechercher'),
  ])
  assert.equal(new URL(demandeFiltree.url()).searchParams.get('transports'), 'metro')
  await texte('Trajets proposés')
  await texte('Horaire prévu')
  await page.waitForSelector('.assistant-plan', { visible: true })
  await texte('Pourquoi ce trajet ?')
  assert.equal(await page.$('.assistant-incident'), null)
  assert.equal(await page.$('.assistant-alternative'), null)
  assert.equal(await page.$('.assistant-priorites'), null)
  await page.setOfflineMode(true)
  await bouton('Rechercher')
  await texte('Dernier résultat connu')
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('button')].some((b) =>
    ['Voir le détail', 'Voir les étapes'].includes(b.innerText.trim()))), false)
  await page.setOfflineMode(false)
  await bouton('Rechercher')
  await texte('Horaire prévu')
  await bouton('Carte')
  await page.waitForSelector('.carte-leaflet', { visible: true })
  assert.ok(await page.$('.carte-resultats .me-localiser'))
  await bouton('Masquer')
  await bouton('Voir les étapes')
  await texte('Détail du trajet')
  await texte('Prendre le métro M1 direction Canteleu')
  await bouton('Retour')
  await bouton('Tous')
  await bouton('Rechercher')
  await texte('Retard sur le métro M2')
  await texte('Assistant TrajetIA')
  await texte('Pourquoi ce trajet ?')
  assert.doesNotMatch(await page.$eval('.resultats', (el) => el.innerText), /simulation|Apple Intelligence/i)
  assert.equal(new URL(page.url()).searchParams.has('ecran'), false)
  await texte('24 min gagnées')
  await texte('5 min d’avance sur votre objectif')
  await texte('12 min plus tôt en acceptant 2 min de marche en plus')
  const prioritesPresentation = await page.$$eval('.assistant-priorites button', (boutons) =>
    boutons.map((b) => b.innerText.replace(/\s+/g, ' ').trim()))
  assert.deepEqual(prioritesPresentation, ['Arriver tôt Moins de changements', 'Moins de marche'])
  await page.waitForSelector('.assistant-alternative', { visible: true })
  const alternativePresentation = await page.$eval('.assistant-alternative', (el) => el.innerText)
  assert.match(alternativePresentation, /Bus L5/)
  assert.match(alternativePresentation, /12 min plus tard/)
  assert.match(alternativePresentation, /2 min de marche en moins/)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), true)
  await page.waitForSelector('.assistant-initial button', { visible: true })
  const heureInitialePerturbee = await page.$eval('.assistant-initial small', (el) => el.innerText.match(/\d{2}:\d{2}/)[0])
  await bouton('Choisir le trajet initial')
  await texte('Détail du trajet')
  await texte('Prendre le métro M2 direction Lomme Lomme-Lambersart')
  await texte('Retard sur le métro M2 · +31 min')
  assert.equal(await page.$eval('.resume-trajet .horaires-trajet > div:nth-of-type(2) b', (el) => el.innerText), heureInitialePerturbee)
  assert.doesNotMatch(await page.$eval('main', (el) => el.innerText), /simulation|Apple Intelligence/i)
  await bouton('Retour')

  await bouton('Moins de marche')
  await texte('12 min gagnées')
  await texte('7 min après votre objectif')
  await texte('Vous marchez 2 min de moins')
  assert.equal(await page.$('.assistant-options'), null)
  await page.locator('.assistant-alternative .assistant-choisir').click()
  await texte('Détail du trajet')
  await texte('Prendre le métro M1 direction Lille Chu - Eurasanté')
  assert.doesNotMatch(await page.$eval('main', (el) => el.innerText), /simulation|Apple Intelligence/i)

  await bouton('Accueil')
  await bouton('Inverser départ et arrivée')
  await bouton('Rechercher')
  await texte('Horaire prévu')
  await texte('4 min de marche en plus')
  await bouton('Moins de changements Moins de marche')
  await texte('Vous faites 1 correspondance de moins')
  assert.match(await page.$eval('.assistant-alternative', (el) => el.innerText), /5 min plus tôt/)
  assert.equal(await page.$('.assistant-options'), null)
  assert.equal(await page.$('.resultats .assistant-incident'), null)

  await page.reload()
  await saisir('Départ', 'Gare Lille Europe', true)
  await saisir('Arrivée', 'Gare Lille Flandres', true)
  await bouton('Rechercher')
  await texte('Retard sur le métro M1')
  await texte('Trajet initial conservé')
  await texte('Vous arrivez 7 min plus tôt')
  assert.equal(await page.$('.assistant-priorites'), null)
  assert.match(await page.$eval('.assistant-alternative', (el) => el.innerText), /7 min plus tard/)
  await bouton('Choisir le trajet initial')
  await texte('Retard sur le métro M1 · +8 min')
  await bouton('Retour')

  await page.reload()
  await saisir('Départ', 'Gare Lille Europe', true)
  await saisir('Arrivée', 'Euratechnologies', true)
  await bouton('Rechercher')
  await texte('Trajet initial indisponible')
  assert.doesNotMatch(await page.$eval('.resultats', (el) => el.innerText), /Choisir le trajet initial/)
  await bouton('Voir les étapes')
  await texte('Détail du trajet')
  await bouton('Retour')

  await page.reload()
  await saisir('Départ', 'Gare Lille Flandres', true)
  await saisir('Arrivée', 'Gare Lille Europe', true)
  await bouton('Rechercher')
  await texte('Arrivée recommandée · mercredi 4 novembre')
  await texte('Moins d’une minute après votre objectif de 00:00 · mercredi 4 novembre')
  assert.equal(await page.$eval('.assistant-horaire strong', (el) => el.innerText), '00:00')
  assert.match(await page.$eval('.assistant-alternative', (el) => el.innerText), /2 min plus tard/)

  await page.reload()
  await bouton('Info trafic Perturbations Ilévia')
  await page.waitForSelector('.annonce-apercu strong')
  assert.equal(await page.$('.annonce-apercu a'), null)
  await page.locator('.annonce-trafic summary').click()
  await page.waitForSelector('.annonce-trafic[open] .annonce-message', { visible: true })
  await texte('Circulation ralentie sur la ligne 1.')
  const annonce = await page.$eval('.annonce-message', (el) => ({
    message: el.innerText,
    liens: Array.from(el.querySelectorAll('a'), (lien) => lien.href),
  }))
  assert.match(annonce.message, /ligne 1\.\nReportez-vous à l’arrêt A & B\./)
  assert.deepEqual(annonce.liens, ['https://www.ilevia.fr/cms/actualite/travaux-metro-m1'])
  assert.equal(new URL(page.url()).origin, base)

  await bouton('Départs')
  await saisir('Arrêt', 'Gare Lille Flandres', true)
  await texte('Horaire prévu')
  await texte('Supprimé')
  await texte('Prévu à 09:12')
  await page.setOfflineMode(true)
  await bouton('Actualiser')
  await texte('Derniers horaires connus affichés.')
  await texte('Dernière estimation')
  await texte('Supprimé')
  assert.match(await page.$eval('.liste-departs li:last-child', (el) => el.innerText), /09:20/)
  await page.setOfflineMode(false)
  await bouton('Profil')
  await bouton('Créer un compte ou me connecter')
  await page.waitForSelector('dialog[open]')
  assert.equal(await page.evaluate(() => document.activeElement?.type), 'email')
  await page.keyboard.press('Escape')
  await page.waitForSelector('dialog[open]', { hidden: true })
  assert.match(await page.evaluate(() => document.activeElement?.innerText), /Créer un compte/)
  await bouton('Créer un compte ou me connecter')
  await page.locator('input[type=email]').fill('tests@example.invalid')
  await page.locator('input[type=password]').fill('mot-de-passe-de-test')
  await bouton('Créer mon compte')
  await texte('tests@example.invalid')
  await bouton('Me déconnecter')
  await texte('Vous êtes déconnecté')
  assert.deepEqual(erreurs, [])
  console.log('Parcours navigateur validés : recherche, modes de transport, carte, géolocalisation, perturbation ciblée, info trafic, départs et compte.')
} finally {
  await navigateur?.close()
  await vite?.close()
  http.closeAllConnections()
  await new Promise((resolve) => http.close(resolve))
  await db.close()
}
