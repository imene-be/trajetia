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
  { id: 'station:1', label: 'Gare Lille Flandres', type: 'stop_area', detail: '59000 Lille' },
  { id: 'station:2', label: 'Euratechnologies', type: 'stop_area', detail: '59000 Lille' },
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
  journeys: async ({ incident }) => ({
    journeys: incident ? [{
      ...trajet, timing: 'simulated', arrivalMin: null, arrivalAt: null, availability: 'unavailable', habitual: true,
      disruptions: [{ title: 'Course supprimée', message: 'Scénario de test', simulated: true, effect: 'NO_SERVICE' }],
    }] : [trajet],
    simulated: Boolean(incident), realtime: false, date: '2026-11-03',
  }),
  departures: async ({ stationId }) => ({
    station: gares.find((g) => g.id === stationId),
    departures: [
      { id: 'prevu', line: 'M1', direction: 'Canteleu', status: 'planned', plannedAt: '2026-11-03T08:10:00Z' },
      { id: 'supprime', line: 'Bus 18', direction: 'Lomme', status: 'cancelled', plannedAt: '2026-11-03T08:15:00Z' },
    ],
  }),
}

const db = await openDb('memory://')
const config = loadConfig({ bcryptCost: 4, simulationEnabled: true, aiEnabled: false, aiBaseUrl: '', aiModel: '' })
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
  assert.equal(await page.$('[aria-label="Utiliser ma position comme départ"]'), null)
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
  await page.setOfflineMode(true)
  await bouton('Rechercher')
  await texte('Dernier résultat connu')
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('button')].some((b) => b.innerText === 'Voir le détail')), false)
  await page.setOfflineMode(false)
  await bouton('Rechercher')
  await texte('Horaire prévu')
  await bouton('Voir sur la carte')
  await page.waitForSelector('.carte-leaflet', { visible: true })
  assert.equal(await page.$('.me-localiser'), null)
  await bouton('Masquer')
  await bouton('Voir le détail')
  await texte('Détail du trajet')
  await texte('Prendre le métro M1 direction Canteleu')
  await bouton('Retour')
  await bouton('Simuler un incident de test')
  await texte('Option initiale')
  await texte('Aucune alternative praticable')
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('button')].some((b) => /suivre|voir l’option initiale/i.test(b.innerText))), false)

  await bouton('Accueil')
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
  console.log('Parcours navigateur validés : recherche, modes de transport, carte, info trafic, départs et compte.')
} finally {
  await navigateur?.close()
  await vite?.close()
  http.closeAllConnections()
  await new Promise((resolve) => http.close(resolve))
  await db.close()
}
