// The first view of the point form's map and the options it is made with (src/admin/mapView.js, read by src/admin/MapPicker.jsx).
// A new point's map opens on the building's points, not on a fixed centre, and the view never becomes a location: startView only
// says where to look. On a phone (a coarse pointer) one finger must scroll the form past the map, so the map does not pan by one
// finger there (Leaflet then sets `touch-action: pan-x pan-y` on it, not `none`); a mouse keeps dragging. The E2E side of both is in
// e2e/map-qr.spec.js. The coordinates are fake (around the dev seed's sample point).
import { describe, it, expect } from 'vitest'
import { startView, mapOptions, FALLBACK_CENTER, PIN_ZOOM } from '../src/admin/mapView.js'

const NONE = { lat: null, lng: null }
const A = { lat: 34.1234, lng: 31.5678 }
const B = { lat: 34.1251, lng: 31.5702 }
const C = { lat: 34.1229, lng: 31.5661 }

describe('the first view of the map', () => {
  it('opens on the fallback centre, a city wide, when no point of the building has a pin', () => {
    expect(startView(NONE)).toEqual({ center: FALLBACK_CENTER, zoom: 13 })
    expect(startView(NONE, [])).toEqual({ center: FALLBACK_CENTER, zoom: 13 })
    expect(startView(NONE, [{ lat: null, lng: null }, { lat: 34.1, lng: null }, {}])).toEqual({ center: FALLBACK_CENTER, zoom: 13 })
  })

  it('opens close up on the one point of the building that has a pin', () => {
    expect(startView(NONE, [A, { lat: null, lng: null }])).toEqual({ center: [A.lat, A.lng], zoom: PIN_ZOOM })
    // several points in one place are one place: a centre, not bounds of no size
    expect(startView(NONE, [A, { ...A }, { ...A }])).toEqual({ center: [A.lat, A.lng], zoom: PIN_ZOOM })
  })

  it('opens on the bounds of several points, south-west to north-east', () => {
    expect(startView(NONE, [A, B, C, { lat: null, lng: null }])).toEqual({ bounds: [[C.lat, C.lng], [B.lat, B.lng]] })
  })

  it('opens on the point\'s own pin when it has one, whatever the other points are', () => {
    expect(startView(B, [A, C])).toEqual({ center: [B.lat, B.lng], zoom: PIN_ZOOM })
    expect(startView(B)).toEqual({ center: [B.lat, B.lng], zoom: PIN_ZOOM })
  })

  it('takes half a pin or a coordinate that is not a number as no pin', () => {
    expect(startView({ lat: A.lat, lng: null }, [B])).toEqual({ center: [B.lat, B.lng], zoom: PIN_ZOOM })
    expect(startView({ lat: Number.NaN, lng: A.lng }, [B])).toEqual({ center: [B.lat, B.lng], zoom: PIN_ZOOM })
  })

  it('zooms the view of the building in to a building at most', () => {
    expect(PIN_ZOOM).toBe(18)
  })
})

describe('the options of the map', () => {
  it('a coarse pointer (a finger) does not pan the map with one finger, so the form scrolls; pinch stays Leaflet\'s default', () => {
    const options = mapOptions(true)
    expect(options.dragging).toBe(false)
    expect(options).not.toHaveProperty('touchZoom') // Leaflet's default: on wherever the browser has touch
  })

  it('a fine pointer (a mouse) keeps dragging the map', () => {
    expect(mapOptions(false).dragging).toBe(true)
  })

  it('a wheel never zooms the map, with either pointer, and the credit is the map\'s own control', () => {
    for (const coarse of [true, false]) expect(mapOptions(coarse)).toMatchObject({ scrollWheelZoom: false, attributionControl: false })
  })
})
