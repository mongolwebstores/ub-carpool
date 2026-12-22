// How the base map looks at night and by day. Only Ulaanbaatar is drawn; the rest is the page colour.
import type { StyleSpecification } from 'maplibre-gl';
import { cityRing, stops } from '../lib/geo';

export type Theme = 'night' | 'day';
export const mapColors = {
  night: {
    page: '#0e1012', land: '#16191e', green: '#181d20', water: '#0a0c0f', building: '#1c2026', minor: '#23272f', mid: '#2e343d', major: '#3d4551', rail: '#22262d',
    label: '#a0aaba', road: '#717c8d', halo: '#0e1012', trail: [255, 241, 214], mine: [82, 164, 255], stop: '#8b96aa', edge: '#2a3039',
  },
  day: {
    page: '#f2f4f7', land: '#ffffff', green: '#edf3ec', water: '#dbe7f2', building: '#eceff3', minor: '#e6e9ee', mid: '#dadfe6', major: '#c6cdd7', rail: '#e0e4ea',
    label: '#3f4856', road: '#626d7d', halo: '#ffffff', trail: [21, 23, 27], mine: [0, 98, 202], stop: '#566171', edge: '#ccd3dc',
  },
} as const;

const WORLD: [number, number][] = [[-179, -84], [179, -84], [179, 84], [-179, 84], [-179, -84]];
// district names come from the pickup points, because the map file has none at city zoom
const areas = Object.values(Object.groupBy(stops, (s) => s.area.mn)).map((g) => ({
  type: 'Feature' as const,
  properties: { name: g![0].area.mn, rank: -g!.length },
  geometry: { type: 'Point' as const, coordinates: [g!.reduce((n, s) => n + s.at[0], 0) / g!.length, g!.reduce((n, s) => n + s.at[1], 0) / g!.length] },
}));
export const FONT = ['Onest Variable', 'sans-serif'];

export function mapStyle(theme: Theme): StyleSpecification {
  const c = mapColors[theme];
  const src = { source: 'city', 'source-layer': 'roads' } as const;
  const width = (a: number, b: number, d: number) => ['interpolate', ['exponential', 1.5], ['zoom'], 10, a, 13, b, 16, d] as never;
  return {
    version: 8,
    sources: {
      city: { type: 'vector', url: 'pmtiles://city' },
      outline: { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [cityRing] } } },
      mask: { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [WORLD, cityRing] } } },
      areas: { type: 'geojson', data: { type: 'FeatureCollection', features: areas } },
      stops: {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: stops.map((s) => ({ type: 'Feature', properties: { id: s.id }, geometry: { type: 'Point', coordinates: s.at } })) },
      },
    },
    layers: [
      { id: 'page', type: 'background', paint: { 'background-color': c.page } },
      { id: 'land', type: 'fill', source: 'outline', paint: { 'fill-color': c.land } },
      { id: 'green', type: 'fill', source: 'city', 'source-layer': 'landuse', filter: ['in', ['get', 'kind'], ['literal', ['park', 'wood', 'forest', 'grass', 'garden', 'golf_course', 'cemetery', 'recreation_ground']]], paint: { 'fill-color': c.green } },
      { id: 'water', type: 'fill', source: 'city', 'source-layer': 'water', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': c.water } },
      { id: 'river', type: 'line', source: 'city', 'source-layer': 'water', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': c.water, 'line-width': width(0.6, 1.6, 4) } },
      { id: 'buildings', type: 'fill', source: 'city', 'source-layer': 'buildings', minzoom: 13, paint: { 'fill-color': c.building, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0, 14, 1] } },
      { id: 'rail', type: 'line', ...src, filter: ['==', ['get', 'kind'], 'rail'], paint: { 'line-color': c.rail, 'line-width': 1 } },
      { id: 'minor', type: 'line', ...src, minzoom: 11.5, filter: ['==', ['get', 'kind'], 'minor_road'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.minor, 'line-width': width(0.2, 1, 7) } },
      { id: 'mid', type: 'line', ...src, filter: ['all', ['==', ['get', 'kind'], 'major_road'], ['in', ['get', 'kind_detail'], ['literal', ['tertiary', 'tertiary_link', 'secondary', 'secondary_link']]]], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.mid, 'line-width': width(0.8, 2.2, 12) } },
      { id: 'major', type: 'line', ...src, filter: ['any', ['==', ['get', 'kind'], 'highway'], ['all', ['==', ['get', 'kind'], 'major_road'], ['in', ['get', 'kind_detail'], ['literal', ['primary', 'primary_link', 'trunk', 'trunk_link']]]]], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.major, 'line-width': width(1.4, 3.6, 18) } },
      { id: 'road-names', type: 'symbol', ...src, minzoom: 13, filter: ['all', ['==', ['get', 'kind'], 'major_road'], ['==', ['get', 'script'], 'Cyrillic']], layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 11, 'symbol-spacing': 320 }, paint: { 'text-color': c.road, 'text-halo-color': c.halo, 'text-halo-width': 1.4 } },
      // everything outside the city takes the page colour, with a soft edge
      { id: 'mask', type: 'fill', source: 'mask', paint: { 'fill-color': c.page, 'fill-antialias': false } },
      { id: 'edge-soft', type: 'line', source: 'outline', layout: { 'line-join': 'round' }, paint: { 'line-color': c.page, 'line-width': width(26, 60, 160), 'line-blur': width(24, 56, 150) } },
      { id: 'stops', type: 'circle', source: 'stops', layout: { visibility: 'none' }, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 4, 14, 8], 'circle-color': c.page, 'circle-stroke-color': c.stop, 'circle-stroke-width': 2 } },
      { id: 'places', type: 'symbol', source: 'areas', maxzoom: 15, layout: { 'symbol-sort-key': ['get', 'rank'], 'text-variable-anchor': ['bottom', 'top', 'right', 'left'], 'text-radial-offset': 0.9, 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': ['interpolate', ['linear'], ['zoom'], 10, 11, 14, 14], 'text-padding': 10 }, paint: { 'text-color': c.label, 'text-halo-color': c.halo, 'text-halo-width': 1.6 } },
    ],
  };
}
