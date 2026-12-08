import GtfsRt from 'gtfs-realtime-bindings'

const { TripDescriptor, TripUpdate } = GtfsRt.transit_realtime
const COURSE = TripDescriptor.ScheduleRelationship
const ARRET = TripUpdate.StopTimeUpdate.ScheduleRelationship

export const AGE_MAX_RT_MS = 90_000

export function horodatageFlux(flux) {
  const ms = Number(flux?.header?.timestamp) * 1000
  return Number.isFinite(ms) && ms > 0 ? ms : null
}

export function frais(flux, maintenantMs) {
  const ms = horodatageFlux(flux)
  return ms !== null && ms <= maintenantMs + 5000 && maintenantMs - ms <= AGE_MAX_RT_MS
}

function heureEstimee(event, prevu, origineMs) {
  if (event && Object.hasOwn(event, 'time')) {
    const absolu = Number(event.time)
    if (Number.isFinite(absolu) && absolu > 0) return Math.round(absolu - origineMs / 1000)
  }
  if (event && Object.hasOwn(event, 'delay') && Number.isInteger(event.delay)) return prevu + event.delay
  return null
}

export function appliquerTempsReel(j, flux, origineMs, arrets, idCourse, vueTheorique) {
  const dep = Int32Array.from(j.depS)
  const arr = Int32Array.from(j.arrS)
  const embarquement = Uint8Array.from(j.embarquement)
  const descente = Uint8Array.from(j.descente)
  const depEstime = new Uint8Array(j.total)
  const arrEstime = new Uint8Array(j.total)
  const annulees = new Set()
  const sautees = new Set()
  let misesAJour = 0

  for (const entity of flux.entity || []) {
    const maj = entity.tripUpdate
    const trip = maj?.trip
    const course = idCourse.get(trip?.tripId)
    if (course === undefined || j.premiere[course] < 0 || (trip.startDate && trip.startDate !== j.jour)) continue
    if (trip.scheduleRelationship === COURSE.CANCELED || trip.scheduleRelationship === COURSE.DELETED) {
      annulees.add(course)
      misesAJour++
      continue
    }
    if ((trip.scheduleRelationship ?? COURSE.SCHEDULED) !== COURSE.SCHEDULED) continue

    const premier = j.premiere[course]
    const n = j.nbConn[course]
    if (n === 0) continue
    const seq = new Map()
    const ids = new Map()
    for (let i = 0; i <= n; i++) {
      const c = premier + i
      const sequence = i < n ? j.seqDep[c] : j.seqArr[c - 1]
      const id = arrets[i < n ? j.dStop[c] : j.aStop[c - 1]].id
      seq.set(sequence, i)
      // Sans séquence, un arrêt visité plusieurs fois ne peut pas être associé sans ambiguïté.
      ids.set(id, ids.has(id) ? null : i)
    }
    const passages = new Map()
    for (const point of maj.stopTimeUpdate || []) {
      const i = Object.hasOwn(point, 'stopSequence') ? seq.get(point.stopSequence) : ids.get(point.stopId)
      if (i != null) passages.set(i, point)
    }
    let retard = Object.hasOwn(maj, 'delay') && Number.isInteger(maj.delay) ? maj.delay : null
    if (!passages.size && retard === null) continue
    let precedent = -Infinity
    let valide = true
    let estime = false

    for (let i = 0; i <= n; i++) {
      const c = premier + i
      const prevueArr = i === 0 ? j.depS[c] : j.arrS[c - 1]
      const prevuDep = i === n ? prevueArr : j.depS[c]
      const point = passages.get(i)
      const statut = point?.scheduleRelationship
      if (statut === ARRET.NO_DATA) retard = null
      if (statut === ARRET.SKIPPED) {
        sautees.add(course)
        if (i < n) embarquement[c] = 0
        if (i > 0) descente[c - 1] = 0
      }

      const utiliseHoraires = statut !== ARRET.NO_DATA && statut !== ARRET.SKIPPED
      const arrivee = utiliseHoraires ? heureEstimee(point?.arrival, prevueArr, origineMs) : null
      const depart = utiliseHoraires ? heureEstimee(point?.departure, prevuDep, origineMs) : null
      // Un départ au terminus n'est pas une prédiction d'arrivée au terminus.
      const decalageArret = depart !== null && i < n ? depart - prevuDep : retard
      const predictionArr = arrivee ?? (decalageArret !== null ? prevueArr + decalageArret : null)
      if (arrivee !== null) retard = arrivee - prevueArr
      const predictionDep = depart ?? (retard !== null ? prevuDep + retard : null)
      if (depart !== null) retard = depart - prevuDep
      if (i > 0) {
        arr[c - 1] = predictionArr ?? prevueArr
        arrEstime[c - 1] = Number(predictionArr !== null)
        if (arr[c - 1] < precedent) valide = false
        precedent = arr[c - 1]
      }
      if (i < n) {
        dep[c] = predictionDep ?? prevuDep
        depEstime[c] = Number(predictionDep !== null)
        if (dep[c] < precedent) valide = false
        precedent = dep[c]
      }
      estime ||= (i > 0 && predictionArr !== null) || (i < n && predictionDep !== null)
    }

    if (!valide) {
      const fin = premier + n
      dep.set(j.depS.subarray(premier, fin), premier)
      arr.set(j.arrS.subarray(premier, fin), premier)
      depEstime.fill(0, premier, fin)
      arrEstime.fill(0, premier, fin)
    }
    if ((valide && estime) || sautees.has(course)) misesAJour++
  }
  if (!misesAJour) return vueTheorique(j)
  return {
    dep, arr, ord: j.ordre(dep), annulees, sautees, embarquement, descente, depEstime, arrEstime,
    misesAJour, horodatageMs: horodatageFlux(flux),
  }
}
