// The first view of the point form's map and the options it is made with, apart from src/admin/MapPicker.jsx so that a unit
// test reads them without Leaflet (tests/map-view.test.js). Only MapPicker.jsx imports this file, so it travels in the map's
// own lazy file, never in the committee chunk.

/** Where a map with nothing to show opens: central Tel Aviv, a city wide. */
export const FALLBACK_CENTER = [32.0853, 34.7818]
const CITY_ZOOM = 13
/** A building close up: the zoom of a pin, and the most that the view of the building's points zooms in. */
export const PIN_ZOOM = 18

const pinned = (p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng)

/**
 * The view the map opens on: the point's own pin; else the building's other points (their bounds, or a centre when they stand
 * in one place); else FALLBACK_CENTER. It is only a view: the form's coordinates change only when someone places the pin, so a
 * new point saved without one still gets the form's location error.
 * @param {{ lat: number | null, lng: number | null }} own the coordinates in the form
 * @param {{ lat?: number | null, lng?: number | null }[]} [others] the building's points, as the Points screen loaded them
 * @returns {{ center: [number, number], zoom: number } | { bounds: [[number, number], [number, number]] }}
 */
export function startView(own, others = []) {
  if (pinned(own)) return { center: [own.lat, own.lng], zoom: PIN_ZOOM }
  const pins = others.filter(pinned)
  if (!pins.length) return { center: FALLBACK_CENTER, zoom: CITY_ZOOM }
  const lats = pins.map((p) => p.lat)
  const lngs = pins.map((p) => p.lng)
  const [south, north, west, east] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)]
  return south === north && west === east ? { center: [south, west], zoom: PIN_ZOOM } : { bounds: [[south, west], [north, east]] }
}

/**
 * The options of the map. With a coarse pointer (a finger) the map does not pan with one finger, so that a finger that starts on the
 * map scrolls the form: Leaflet then marks the map with its touch-zoom class alone, whose `touch-action` is `pan-x pan-y` instead of
 * `none`, and its pinch (on by default on a touch screen) follows two fingers, so two fingers pan and zoom. A mouse keeps dragging.
 * A wheel never zooms: it scrolls the form.
 * @param {boolean} coarse whether the primary pointer is coarse (`matchMedia('(pointer: coarse)')`)
 */
export const mapOptions = (coarse) => ({ scrollWheelZoom: false, attributionControl: false, dragging: !coarse })
