import { test } from 'node:test'
import assert from 'node:assert/strict'
import { creerInfosTrafic } from '../providers/infos-trafic.js'

test('lit le flux public paginé, regroupe une annonce multiligne et mutualise la consultation', async () => {
  const message = 'Arrêt non desservi.\u200bReportez-vous à l’arrêt suivant.'
  const urls = []
  const infosTrafic = creerInfosTrafic(async (url) => {
    urls.push(url)
    const debut = url.searchParams.get('startIndex') === '0'
    return Response.json({
      type: 'FeatureCollection',
      features: [{ id: debut ? '1' : '2', properties: {
        cible: debut ? 'ILEVIA:LineRef::ME2:LOC' : 'ILEVIA:LineRef::71:LOC',
        message, date_modification: debut ? '2026-11-03T08:00:00Z' : '2026-11-03T09:00:00Z',
      } }],
      links: debut ? [{ rel: 'next' }] : [],
    })
  })

  const [premier, second] = await Promise.all([infosTrafic(), infosTrafic()])
  assert.deepEqual(premier, second)
  assert.deepEqual(premier.annonces, [{
    id: '1', lignes: ['Métro 2', 'Tramway'], message: message.replace('\u200b', '\n'), publieA: '2026-11-03T09:00:00.000Z',
  }])
  await infosTrafic()
  assert.deepEqual(urls.map((url) => url.searchParams.get('startIndex')), ['0', '1'])
})
