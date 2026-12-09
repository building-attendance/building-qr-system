// The map of the point form. Leaflet is about half of the committee app's code and only this form uses it, so this file is
// never imported as it is: PointsView loads it with React.lazy the first time the form opens, and Vite makes it a file of
// its own (with Leaflet and its stylesheet). Importing it statically anywhere would put Leaflet back into the code of every
// committee screen (`npm run size` measures both files).
import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css' // comes with this file's own chunk (the provider app never loads it)
import { POINT_RADIUS_DEFAULT_M } from '../../shared/contract.js'
import { mapOptions, startView, PIN_ZOOM } from './mapView.js'

// The app's own pin, drawn by the page (no picture to fetch or bundle): its colours come from the theme by class (.a-map-pin in
// admin.css), because the Content-Security-Policy refuses a style attribute in HTML text. The box is a 44 px touch target (T1 of
// docs/design.md) with the tip of the pin at the point.
const PIN = L.divIcon({
  className: 'a-map-pin',
  html: '<svg viewBox="0 0 44 44" aria-hidden="true" focusable="false"><path d="M22 42S10 28 10 16a12 12 0 0 1 24 0c0 12-12 26-12 26z"/><circle cx="22" cy="16" r="4.5"/></svg>',
  iconSize: [44, 44],
  iconAnchor: [22, 42],
})

/**
 * The map of the point form, with the pin and the check-in radius as a circle, since that is what the coordinates are for. The
 * pin decides where visits are accepted, so it moves only on purpose (D13 of the design loop): a click on the map places it
 * only when the point has none; once there is a pin, it moves by a drag of the pin itself, or by the coordinates and "my
 * location now" above the map. The map is created once and updated in place: typing in a coordinate field does not snap the view
 * back or cancel the person's panning. `points` are the building's points, for the first view of a point with no pin.
 * "My location now" lives here and not in the form, so that its code travels in this lazy file and not in the committee chunk. The
 * form hands it the toasts and the icon: this file imports nothing of the committee chunk, because a module of that chunk imported
 * here makes the build wrap the committee app's namespace, which costs the provider app's entry about 200 bytes (measured).
 */
export default function MapPicker({ lat, lng, radius, onPick, points, toast, icon: Icon }) {
  const box = useRef(null)
  const state = useRef({})
  const pick = useRef(onPick)
  pick.current = onPick

  const locate = () => {
    if (!navigator.geolocation) return toast.error('הדפדפן לא תומך במיקום.')
    navigator.geolocation.getCurrentPosition(
      (p) => pick.current({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => toast.error('לא הצלחנו לקבל את המיקום שלכם. אשרו גישה למיקום או סמנו במפה.'),
      { enableHighAccuracy: true, timeout: 10_000 },
    )
  }

  useEffect(() => {
    const map = L.map(box.current, mapOptions(matchMedia('(pointer: coarse)').matches))
    const view = startView({ lat, lng }, points)
    const fit = () => map.fitBounds(view.bounds, { maxZoom: PIN_ZOOM, padding: [24, 24] })
    if (view.bounds) fit()
    else map.setView(view.center, view.zoom)
    // No "Leaflet" prefix link, and the OSM credit opens in a new tab: a mis-tap on a phone must not leave the
    // page and throw away a half-filled form.
    L.control.attribution({ prefix: false }).addTo(map)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
    }).addTo(map)
    map.on('click', (e) => { if (!state.current.marker) pick.current(e.latlng) })
    state.current = { map, marker: null, circle: null }
    // The dialog is still animating in when this runs: recompute the map size afterwards, and fit the building's points to that
    // size again (the zoom of bounds depends on it).
    const t = setTimeout(() => {
      map.invalidateSize()
      if (view.bounds) fit()
    }, 120)
    return () => {
      clearTimeout(t)
      map.remove()
      state.current = {}
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the map is made once: lat, lng and points only set its first view, the next effect follows lat and lng
  }, [])

  useEffect(() => {
    const s = state.current
    if (!s.map) return
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      s.marker?.remove()
      s.circle?.remove()
      s.marker = s.circle = null
      return
    }
    const at = [lat, lng]
    const r = Number.isFinite(radius) ? radius : POINT_RADIUS_DEFAULT_M
    // The circle takes its colour from the theme by class (.a-map-ring in admin.css): a CSS stroke and fill outrank Leaflet's attributes.
    if (s.circle) s.circle.setLatLng(at).setRadius(r)
    else s.circle = L.circle(at, { radius: r, className: 'a-map-ring', weight: 2, fillOpacity: 0.12 }).addTo(s.map)
    if (s.marker) s.marker.setLatLng(at)
    else {
      s.marker = L.marker(at, { icon: PIN, draggable: true, title: 'סיכת הנקודה' }).addTo(s.map)
      s.marker.on('drag', (e) => s.circle?.setLatLng(e.latlng)) // the circle follows the finger; the form follows at the end
      s.marker.on('dragend', () => pick.current(s.marker.getLatLng()))
    }
    if (!s.map.getBounds().contains(at)) s.map.setView(at) // only recentre when the point left the view
  }, [lat, lng, radius])

  return (
    <>
      <button type="button" className="w-btn w-btn--quiet w-btn--small" onClick={locate}><Icon size={20} />המיקום שלי כעת</button>
      <div className="a-map" ref={box} role="application" aria-label="מפה לסימון מיקום הנקודה" />
    </>
  )
}
