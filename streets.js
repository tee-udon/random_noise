/* How the dark street map looks: the ground, the streets and the names. The diary draws it, and so does an album for a friend. */
const FONT = ['Avenir Next Medium', 'Avenir Next'], BOLD = ['Avenir Next DemiBold', 'Avenir Next'];      // the first name also sets the weight
export const LAND = '#171614';

/** A style for MapLibre. pieces: the address of the map pieces, sources and between: what else to draw, above the streets and below the names. */
export function streets(pieces, sources = {}, between = []) {
  const get = k => ['get', k], is = (...c) => ['in', get('class'), ['literal', c]], by = (...stops) => ['interpolate', ['exponential', 1.6], ['zoom'], ...stops];
  const road = (id, classes, color, widths, from = 0) => ({ id, type: 'line', source: 'streets', 'source-layer': 'transportation', minzoom: from, filter: is(...classes),
    layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': by(...widths) } });
  const area = (id, layer, color, filter) => ({ id, type: 'fill', source: 'streets', 'source-layer': layer, ...(filter ? { filter } : {}), paint: { 'fill-color': color } });
  const words = (id, layer, filter, size, color, more = {}, from = 0, to = 24) => ({ id, type: 'symbol', source: 'streets', 'source-layer': layer, minzoom: from, maxzoom: to, ...(filter ? { filter } : {}),
    layout: { 'text-field': get('name'), 'text-font': FONT, 'text-size': size, 'text-max-width': 8, 'text-padding': 6, ...more }, paint: { 'text-color': color, 'text-halo-color': LAND, 'text-halo-width': 1.4 } });
  return { version: 8, sources: { streets: { type: 'vector', tiles: [pieces], minzoom: 0, maxzoom: 14, sparse: true }, ...sources },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': LAND } },
      area('green', 'landcover', '#1b2019', ['==', get('kind'), 'green']), area('sand', 'landcover', '#24211a', ['==', get('kind'), 'sand']),
      { ...area('park', 'park', '#1b2119'), paint: { 'fill-color': '#1c231b', 'fill-opacity': 0.8 } },
      area('water', 'water', '#0a1014'),
      { id: 'river', type: 'line', source: 'streets', 'source-layer': 'waterway', paint: { 'line-color': '#0a1014', 'line-width': by(6, 0.6, 14, 4) } },
      { id: 'runway', type: 'line', source: 'streets', 'source-layer': 'aeroway', paint: { 'line-color': '#262421', 'line-width': ['match', get('class'), 'runway', 8, 2] } },
      road('pier', ['pier'], '#24211e', [12, 1, 16, 9], 12), road('path', ['path'], '#2a2724', [13, 0.6, 17, 5], 13),
      road('minor', ['minor'], '#282623', [11, 0.2, 13, 0.9, 16, 7, 18, 20], 11), road('tertiary', ['tertiary'], '#2e2b28', [9, 0.3, 13, 1.6, 16, 9, 18, 24], 9),
      road('secondary', ['secondary'], '#322f2b', [8, 0.4, 13, 2.2, 16, 11, 18, 28], 8), road('primary', ['primary'], '#38342f', [6, 0.5, 13, 2.8, 16, 13, 18, 32], 6),
      road('highway', ['trunk', 'motorway'], '#423d37', [4, 0.6, 10, 1.8, 13, 3.6, 16, 14, 18, 34], 4),
      { ...road('rail', ['rail'], '#3a3632', [10, 0.4, 14, 1.2, 17, 2], 11), paint: { 'line-color': '#3a3632', 'line-width': 1, 'line-dasharray': [4, 3] } },
      { id: 'border', type: 'line', source: 'streets', 'source-layer': 'boundary', paint: { 'line-color': '#4a453e', 'line-width': ['case', ['<=', ['coalesce', get('level'), 9], 2], 1.2, 0.6], 'line-dasharray': [3, 2] } },
      ...between,
      words('streetname', 'transportation_name', null, by(12, 9.5, 17, 13), '#8d857a', { 'symbol-placement': 'line', 'text-letter-spacing': 0.03, 'symbol-spacing': 320 }, 13.2),
      words('waters', 'water_name', null, 11, '#4d6877', { 'text-letter-spacing': 0.08 }, 8), words('sights', 'poi', ['!', ['in', ' & ', get('name')]], 11, '#9c9384', { 'symbol-sort-key': get('rank') }, 14.2),
      words('hood', 'place', is('suburb', 'neighbourhood', 'quarter'), by(11, 10, 15, 13), '#a69d8e', { 'text-transform': 'uppercase', 'text-letter-spacing': 0.1, 'symbol-sort-key': get('rank') }, 11.5, 16),
      words('town', 'place', is('town', 'village'), by(8, 10.5, 13, 15), '#b7ae9f', { 'symbol-sort-key': get('rank') }, 8.5, 15),
      words('city', 'place', is('city'), by(4, 11, 12, 19), '#d0c7b7', { 'text-font': BOLD, 'symbol-sort-key': get('rank') }, 3.4, 13.5),
      words('state', 'place', is('state'), by(3, 9.5, 7, 13), '#6f685e', { 'text-transform': 'uppercase', 'text-letter-spacing': 0.14 }, 3.6, 8), words('country', 'place', is('country'), by(1, 10, 6, 15), '#8f877a', { 'text-transform': 'uppercase', 'text-letter-spacing': 0.12, 'symbol-sort-key': get('rank') }, 0, 7)
    ] };
}
