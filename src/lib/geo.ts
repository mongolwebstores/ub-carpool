import city from '../data/city.json';
import stopsJson from '../data/stops.json';
import { settings } from '../settings';
import { company } from '../company';

export type LngLat = [number, number];
export type Stop = { id: string; mn: string; en: string; area: { mn: string; en: string }; at: LngLat };
export const stops = stopsJson as unknown as Stop[];
const byId = new Map(stops.map((s) => [s.id, s]));
export const stopById = (id: string) => byId.get(id);
export const cityRing = city.features[0].geometry.coordinates[0] as LngLat[];

const KX = 111320 * Math.cos((47.92 * Math.PI) / 180);
const KY = 111195;
export const metres = (a: LngLat, b: LngLat) => Math.hypot((a[0] - b[0]) * KX, (a[1] - b[1]) * KY);

/** Hard rule: every point must be inside Ulaanbaatar. Build B repeats this check on the server. */
export function insideCity(p: LngLat): boolean {
  let inside = false;
  for (let i = 0, j = cityRing.length - 1; i < cityRing.length; j = i++) {
    const [xi, yi] = cityRing[i];
    const [xj, yj] = cityRing[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export const walkMinutes = (a: LngLat, b: LngLat) =>
  Math.ceil((metres(a, b) * settings.walkDetour) / settings.walkMetresPerMin);

// ---- roads: a small network used only to draw where a car will drive ----
type Roads = { n: LngLat[]; e: [number, number, number, number, number, number[]][] };
type Edge = { to: number; w: number; shape: LngLat[] };
const PREFER = [0, 1, 1.15, 1.35, 1.8]; // main roads first, small roads last
let net: { n: LngLat[]; out: Edge[][] } | null = null;
let loading: Promise<boolean> | null = null;

export function useRoads(r: Roads) {
  const out: Edge[][] = r.n.map(() => []);
  for (const [a, b, m, c, two, flat] of r.e) {
    const mid: LngLat[] = [];
    for (let i = 0; i < flat.length; i += 2) mid.push([flat[i], flat[i + 1]]);
    out[a].push({ to: b, w: m * PREFER[c], shape: [...mid, r.n[b]] });
    if (two) out[b].push({ to: a, w: m * PREFER[c], shape: [...mid.reverse(), r.n[a]] });
  }
  net = { n: r.n, out };
  cache.clear();
}
export function loadRoads(): Promise<boolean> {
  loading ??= fetch('data/roads.json')
    .then((r) => (r.ok ? r.json() : Promise.reject()))
    .then((r) => (useRoads(r), true))
    .catch(() => ((loading = null), false));
  return loading;
}
const cache = new Map<string, LngLat[]>();
// Junctions near a point, with the extra cost of reaching them. Several are kept so that
// one-way roads next to the point don't force a long loop.
const near = (p: LngLat): [number, number][] => {
  const d = net!.n.map((q) => metres(p, q));
  const min = Math.min(...d);
  return d.flatMap((m, i) => (m <= min + 300 ? [[i, m * 2.2] as [number, number]] : []));
};

/** Shortest sensible drive between two points. Falls back to a straight line if roads did not load. */
export function drive(a: LngLat, b: LngLat): LngLat[] {
  if (!net) return [a, b];
  const key = a.join() + '|' + b.join();
  const hit = cache.get(key);
  if (hit) return hit;
  const goals = new Map(near(b));
  const dist = new Float64Array(net.n.length).fill(Infinity);
  const from: ({ i: number; e: Edge } | null)[] = net.n.map(() => null);
  const done = new Uint8Array(net.n.length);
  const heap: [number, number][] = near(a).map(([i, d]) => ((dist[i] = d), [d, i]));
  let end = -1;
  let endCost = Infinity;
  while (heap.length) {
    // the network has under 1,000 junctions, so a plain search is fast enough
    let k = 0;
    for (let i = 1; i < heap.length; i++) if (heap[i][0] < heap[k][0]) k = i;
    const [d, i] = heap[k];
    heap[k] = heap[heap.length - 1];
    heap.pop();
    if (done[i]) continue;
    done[i] = 1;
    if (d >= endCost) break;
    if (goals.has(i) && d + goals.get(i)! < endCost) (end = i), (endCost = d + goals.get(i)!);
    for (const e of net.out[i])
      if (d + e.w < dist[e.to]) {
        dist[e.to] = d + e.w;
        from[e.to] = { i, e };
        heap.push([dist[e.to], e.to]);
      }
  }
  const legs: LngLat[][] = [];
  if (end < 0) return [a, b];
  let first = end;
  for (let f = from[end]; f; f = from[first]) {
    legs.push(f.e.shape);
    first = f.i;
  }
  const path: LngLat[] = [a, net.n[first], ...legs.reverse().flat(), b];
  cache.set(key, path);
  return path;
}

/** Shortest distance in metres from a point to a drawn route. */
export function toPath(p: LngLat, path: LngLat[]): { m: number; along: number } {
  let best = Infinity;
  let at = 0;
  let run = 0;
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]];
    const vx = (b[0] - a[0]) * KX;
    const vy = (b[1] - a[1]) * KY;
    const wx = (p[0] - a[0]) * KX;
    const wy = (p[1] - a[1]) * KY;
    const L = vx * vx + vy * vy;
    const t = L ? Math.max(0, Math.min(1, (wx * vx + wy * vy) / L)) : 0;
    const d = Math.hypot(wx - t * vx, wy - t * vy);
    if (d < best) (best = d), (at = run + t * Math.sqrt(L));
    run += Math.sqrt(L);
  }
  return { m: best, along: at };
}

/** Public places the driver passes, in driving order. */
export function stopsOnTheWay(startId: string): Stop[] {
  const start = stopById(startId);
  if (!start) return [];
  const path = drive(start.at, company.site.at);
  return stops
    .filter((s) => s.id !== startId && metres(s.at, company.site.at) > 700)
    .map((s) => ({ s, ...toPath(s.at, path) }))
    .filter((x) => x.m <= settings.roadReachM)
    .sort((a, b) => a.along - b.along)
    .map((x) => x.s);
}
