// The background map: land, lakes, borders and town names, all from the site's own files.
const L = globalThis.L
const LAND = { stroke: false, fillColor: '#f4f1e8', fillOpacity: 1 }
const LAKE = { color: '#a9c5cf', weight: 0.6, fillColor: '#d5e3e8', fillOpacity: 1 }
const BORDER = { color: '#b3aea0', weight: 1, dashArray: '4 3', fill: false }
const LAYERS = [['world', LAND], ['land', LAND], ['det', LAND], ['worldLakes', LAKE], ['lakes', LAKE], ['worldBorders', BORDER], ['borders', BORDER]]
// [below this zoom, only towns with at least this many inhabitants]
const TOWN_SIZES = [[3.5, 3000000], [4.5, 1000000], [5.5, 400000], [6.5, 90000], [8, 35000], [9.5, 6000], [Infinity, 0]]

export const escape = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

export function createMap (element, base) {
  const map = L.map(element, { minZoom: 2, maxZoom: 14, zoomSnap: 0.5, maxBounds: [[-70, -200], [85, 200]] }).setView([60, 15], 5)
  map.attributionControl.setPrefix(false).addAttribution('© OpenStreetMap, GeoNames, Natural Earth')
  L.control.scale({ imperial: false }).addTo(map)
  map.createPane('towns').style.zIndex = 450
  const renderer = L.canvas({ padding: 0.4 })
  for (const [name, style] of LAYERS) L.geoJSON(base[name], { interactive: false, renderer, style }).addTo(map)

  const labels = L.layerGroup().addTo(map)
  const towns = base.towns.toSorted((a, b) => b[3] - a[3])
  function drawTowns () {
    labels.clearLayers()
    const zoom = map.getZoom()
    const smallest = TOWN_SIZES.find(([below]) => zoom < below)[1]
    const view = map.getBounds().pad(0.1)
    const taken = []
    for (const [name, lat, lon, population] of towns) {
      if (population < smallest) break
      if (!view.contains([lat, lon])) continue
      const { x, y } = map.latLngToContainerPoint([lat, lon])
      const w = name.length * 6.5
      if (taken.some(q => Math.abs(q.x - x) < (q.w + w) / 2 + 8 && Math.abs(q.y - y) < 17)) continue
      taken.push({ x, y, w })
      const html = `<span style="position:absolute;transform:translate(-50%,-50%)">${escape(name)}</span>`
      L.marker([lat, lon], { pane: 'towns', interactive: false, keyboard: false, icon: L.divIcon({ className: 'tl', html, iconSize: [0, 0] }) }).addTo(labels)
    }
  }
  map.on('moveend', drawTowns)
  drawTowns()
  return map
}
