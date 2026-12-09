import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scenarioPresentation } from '../presentation.js'

const DEMANDE = {
  from: 'station:920',
  to: 'station:3941',
  mode: 'departure',
  maintenant: new Date('2026-12-09T07:30:00Z'),
}

test('la perturbation de présentation concerne uniquement Lille Flandres vers Euratechnologies', () => {
  assert.equal(scenarioPresentation({ ...DEMANDE, from: DEMANDE.to, to: DEMANDE.from }), null)
  assert.equal(scenarioPresentation({ ...DEMANDE, to: 'station:9195' }), null)
  assert.equal(scenarioPresentation({ ...DEMANDE, modesTransport: ['bus'] }), null)

  const rep = scenarioPresentation(DEMANDE)
  assert.equal(rep.simulated, true)
  assert.equal(rep.realtime, false)
  assert.equal(rep.targetAt, '2026-12-09T08:06:00.000Z')
  assert.equal(rep.presentation.arriveeInitiale, '2026-12-09T07:54:00.000Z')
  const [retarde, rapide, moinsMarche] = rep.journeys
  assert.equal(retarde.disruptions[0].delayMin, 31)
  assert.equal(retarde.arrivalMin - rapide.arrivalMin, 24)
  assert.equal(rapide.walkMin - moinsMarche.walkMin, 2)
  assert.ok(rapide.legs.some((e) => e.mode === 'metro' && e.path.length > 1))
})

test('les marches, montées et arrivées restent dans l’ordre quand le scénario franchit minuit', () => {
  const maintenant = new Date('2026-12-09T22:51:40Z')
  const rep = scenarioPresentation({ ...DEMANDE, maintenant })
  for (const trajet of rep.journeys) {
    let instant = Date.parse(trajet.departureAt)
    assert.ok(instant >= maintenant.getTime())
    assert.equal(trajet.legs[0].departureAt, trajet.departureAt)
    for (const etape of trajet.legs) {
      assert.ok(Date.parse(etape.departureAt) >= instant)
      instant = Date.parse(etape.arrivalAt)
      assert.equal(instant - Date.parse(etape.departureAt), etape.minutes * 60_000)
    }
    assert.equal(instant, Date.parse(trajet.arrivalAt))
    assert.equal(instant - Date.parse(trajet.departureAt), trajet.durationMin * 60_000)
  }
})

test('la perturbation conserve l’objectif d’arrivée saisi', () => {
  const rep = scenarioPresentation({ ...DEMANDE, mode: 'arrival', arrive: '10:00', date: '2026-12-09' })
  assert.equal(rep.targetAt, '2026-12-09T09:00:00.000Z')
  assert.equal(rep.journeys[1].arrivalAt, '2026-12-09T08:55:00.000Z')
  assert.equal(scenarioPresentation({ ...DEMANDE, mode: 'arrival', arrive: '07:30', date: '2026-12-09' }), null)
})
