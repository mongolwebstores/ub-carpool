// "The living road": a city-only base map with one moving light per planned ride drawn on top.
import * as gl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { PMTiles, Protocol, type RangeResponse, type Source } from 'pmtiles';
import { cityRing, metres, toPath, type LngLat } from '../lib/geo';
import { mapColors, mapStyle, type Theme } from './style';

export type Trail = { id: string; path: LngLat[]; left: number; state: 'on' | 'dim' | 'mine'; from?: LngLat; to?: LngLat };
export type Labels = { work: string; me: string };

/** Reads small pieces of the map file. If a host ignores that and sends the whole file, keep it and slice it here. */
class MapFile implements Source {
  whole: ArrayBuffer | null = null;
  constructor(readonly url: string) {}
  getKey = () => 'city';
  async getBytes(offset: number, length: number, signal?: AbortSignal): Promise<RangeResponse> {
    if (this.whole) return { data: this.whole.slice(offset, offset + length) };
    const r = await fetch(this.url, { headers: { Range: `bytes=${offset}-${offset + length - 1}` }, signal });
    if (r.status === 206) return { data: await r.arrayBuffer() };
    if (!r.ok || (r.headers.get('content-type') ?? '').includes('html')) throw new Error('map file ' + r.status);
    this.whole = await r.arrayBuffer();
    return { data: this.whole.slice(offset, offset + length) };
  }
}

const xs = cityRing.map((p) => p[0]);
const ys = cityRing.map((p) => p[1]);
const B = { w: Math.min(...xs), e: Math.max(...xs), s: Math.min(...ys), n: Math.max(...ys) };
const mercY = (lat: number) => (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;

type Drawn = Trail & { pts: [number, number][]; cum: number[]; len: number; glow: number; seed: number };

export class LivingMap {
  private map!: gl.Map;
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d')!;
  private trails: Drawn[] = [];
  private me: LngLat | null = null;
  private join: { id: string; t0: number } | null = null;
  private frame = 0;
  private last = 0;
  private onScreen = true;
  private still = matchMedia('(prefers-reduced-motion: reduce)');
  private marks: { work?: gl.Marker; me?: gl.Marker } = {};
  private watchers: (() => void)[] = [];
  private seeds = new Map<string, number>();
  onRide: (id: string) => void = () => {};
  onStop: (id: string) => void = () => {};
  private picking = false;
  private quiet = false;

  constructor(private box: HTMLElement, private theme: Theme, private work: LngLat, private labels: Labels) {}

  async start() {
    const file = new PMTiles(new MapFile(new URL('map/ulaanbaatar.pmtiles', document.baseURI).href));
    await file.getHeader(); // fails early if the map can't be reached
    await Promise.all(['400 16px "Onest Variable"', '600 16px "Onest Variable"'].map((f) => document.fonts.load(f, 'ӨҮөүАбAb')));
    gl.setWorkerUrl(new URL(workerUrl, document.baseURI).href);
    const protocol = new Protocol();
    protocol.add(file);
    (protocol.tiles as Map<string, PMTiles>).set('city', file);
    gl.addProtocol('pmtiles', protocol.tile);

    this.map = new gl.Map({
      container: this.box,
      style: mapStyle(this.theme),
      center: this.work,
      zoom: this.coverZoom(),
      minZoom: this.coverZoom(),
      maxZoom: 16.5,
      maxBounds: [[B.w, B.s], [B.e, B.n]],
      renderWorldCopies: false,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      maxPitch: 0,
      attributionControl: false,
      fadeDuration: this.still.matches ? 0 : 200,
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.keyboard.disableRotation();
    this.map.addControl(new gl.AttributionControl({ compact: false, customAttribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> · <a href="https://protomaps.com" target="_blank" rel="noopener">Protomaps</a>' }), 'bottom-right');

    this.canvas.className = 'lights';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.map.getCanvasContainer().appendChild(this.canvas);
    this.marks.work = this.mark('pin work', this.labels.work).setLngLat(this.work).addTo(this.map);
    if (this.me) this.setMe(this.me);

    this.fit();
    this.map.on('move', () => (this.project(), this.kick()));
    this.map.on('click', (e) => this.click(e.point.x, e.point.y));
    const size = new ResizeObserver(() => this.fit());
    size.observe(this.box);
    const seen = new IntersectionObserver((e) => ((this.onScreen = e[0].isIntersecting), this.kick()));
    seen.observe(this.box);
    const wake = () => this.kick();
    document.addEventListener('visibilitychange', wake);
    this.still.addEventListener('change', wake);
    this.watchers.push(() => size.disconnect(), () => seen.disconnect(), () => document.removeEventListener('visibilitychange', wake), () => this.still.removeEventListener('change', wake));

    await new Promise<void>((ok, bad) => {
      // give up after 25 seconds, counted only while the page is on screen: browsers pause hidden pages
      let waited = 0;
      const t = setInterval(() => !document.hidden && ++waited > 25 && (clearInterval(t), bad(new Error('map too slow'))), 1000);
      this.map.once('load', () => (clearInterval(t), ok()));
    });
    this.project();
    this.kick();
  }

  private mark(cls: string, text: string) {
    const el = document.createElement('div');
    el.className = cls;
    el.innerHTML = '<i></i><span></span>';
    el.querySelector('span')!.textContent = text;
    return new gl.Marker({ element: el, anchor: 'left', offset: [-7, 0] });
  }

  /** The smallest zoom at which the city still fills the whole frame. */
  private coverZoom() {
    const w = this.box.clientWidth || 360;
    const h = this.box.clientHeight || 320;
    const dx = (B.e - B.w) / 360;
    const dy = mercY(B.s) - mercY(B.n);
    return Math.max(Math.log2(w / (512 * dx)), Math.log2(h / (512 * dy))) + 0.01;
  }
  private fit() {
    if (!this.map || !this.box.clientWidth) return;
    const z = this.coverZoom();
    const wasWide = this.map.getZoom() <= this.map.getMinZoom() + 0.05;
    this.map.setMinZoom(Math.min(z, 16));
    this.map.resize();
    if (wasWide) this.map.jumpTo({ zoom: z });
    const d = Math.min(devicePixelRatio || 1, 1.75);
    this.canvas.width = this.box.clientWidth * d;
    this.canvas.height = this.box.clientHeight * d;
    this.ctx.setTransform(d, 0, 0, d, 0, 0);
    this.project();
    this.kick();
  }

  // ---- what to show ----
  setTheme(t: Theme) {
    if (t === this.theme) return;
    this.theme = t;
    this.map.setStyle(mapStyle(t), { diff: false });
    this.map.once('styledata', () => (this.pick(this.picking), this.hush(this.quiet)));
    this.kick();
  }
  setLabels(l: Labels) {
    this.labels = l;
    for (const k of ['work', 'me'] as const) {
      const s = this.marks[k]?.getElement().querySelector('span');
      if (s) s.textContent = l[k];
    }
  }
  setTrails(list: Trail[]) {
    const old = new Map(this.trails.map((t) => [t.id, t]));
    this.trails = list.map((t) => {
      if (!this.seeds.has(t.id)) this.seeds.set(t.id, this.seeds.size);
      return { ...t, pts: [], cum: [], len: 0, glow: old.get(t.id)?.glow ?? 0, seed: this.seeds.get(t.id)! };
    });
    this.project();
    this.kick();
  }
  setMe(p: LngLat | null) {
    this.me = p;
    this.marks.me?.remove();
    this.marks.me = undefined;
    if (p && this.map) this.marks.me = this.mark('pin me', this.labels.me).setLngLat(p).addTo(this.map);
  }
  /** The signature moment: my point and the driver's light become one line. */
  joinTo(id: string | null, animate = true) {
    this.join = id ? { id, t0: animate && !this.still.matches ? performance.now() : -1e9 } : null;
    this.kick();
  }
  pick(on: boolean) {
    this.picking = on;
    if (this.map?.getLayer('stops')) this.map.setLayoutProperty('stops', 'visibility', on ? 'visible' : 'none');
  }
  /** An empty city stays quiet: no names behind the invitation. */
  hush(on: boolean) {
    this.quiet = on;
    if (this.map?.getLayer('places')) this.map.setLayoutProperty('places', 'visibility', on ? 'none' : 'visible');
  }
  show(points: LngLat[]) {
    if (!this.map || !points.length) return;
    const b = new gl.LngLatBounds();
    points.forEach((p) => b.extend(p));
    const wide = this.box.clientWidth > 600;
    const pad = wide ? 90 : Math.min(56, this.box.clientHeight / 6);
    this.map.fitBounds(b, { padding: { top: pad, bottom: pad + 24, left: wide ? 130 : pad, right: pad + 48 }, maxZoom: 14, duration: this.still.matches ? 0 : 900 });
  }
  overview() {
    this.map?.easeTo({ center: this.work, zoom: this.coverZoom(), duration: this.still.matches ? 0 : 900 });
  }
  zoom(by: number) {
    this.map?.easeTo({ zoom: this.map.getZoom() + by, duration: this.still.matches ? 0 : 250 });
  }
  destroy() {
    cancelAnimationFrame(this.frame);
    this.watchers.forEach((f) => f());
    this.map?.remove();
  }

  private click(x: number, y: number) {
    if (this.picking) {
      const f = this.map.queryRenderedFeatures([[x - 18, y - 18], [x + 18, y + 18]], { layers: ['stops'] });
      if (f.length) {
        const p = this.map.unproject([x, y]);
        const near = f.map((q) => ({ id: q.properties.id as string, d: metres((q.geometry as unknown as { coordinates: LngLat }).coordinates, [p.lng, p.lat]) })).sort((a, b) => a.d - b.d)[0];
        return this.onStop(near.id);
      }
    }
    let best = { id: '', d: 18 };
    for (const t of this.trails) for (const p of t.pts) {
      const d = Math.hypot(p[0] - x, p[1] - y) + (t.state === 'dim' ? 6 : 0);
      if (d < best.d) best = { id: t.id, d };
    }
    if (best.id) this.onRide(best.id);
  }

  // ---- drawing ----
  /** Turns road coordinates into screen points, nudged sideways so shared roads show separate lights. */
  private project() {
    if (!this.map) return;
    for (const t of this.trails) {
      const raw = t.path.map((p) => this.map.project(p));
      const off = ((t.seed % 5) - 2) * 2.4;
      const pts: [number, number][] = [];
      raw.forEach((p, i) => {
        const a = raw[Math.max(0, i - 1)];
        const b = raw[Math.min(raw.length - 1, i + 1)];
        const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const q: [number, number] = [p.x - ((b.y - a.y) / l) * off, p.y + ((b.x - a.x) / l) * off];
        const z = pts[pts.length - 1];
        if (!z || i === raw.length - 1 || Math.hypot(z[0] - q[0], z[1] - q[1]) > 3) pts.push(q);
      });
      t.pts = pts;
      t.cum = [0];
      for (let i = 1; i < pts.length; i++) t.cum.push(t.cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      t.len = t.cum[t.cum.length - 1] || 0;
    }
  }
  private at(t: Drawn, d: number): [number, number, number] {
    let lo = 1;
    let hi = t.cum.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (t.cum[m] < d) lo = m + 1;
      else hi = m;
    }
    const [a, b] = [t.pts[lo - 1], t.pts[lo]];
    const k = Math.max(0, Math.min(1, (d - t.cum[lo - 1]) / (t.cum[lo] - t.cum[lo - 1] || 1)));
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, Math.atan2(b[1] - a[1], b[0] - a[0])];
  }
  private stroke(t: Drawn, from: number, to: number) {
    const c = this.ctx;
    c.beginPath();
    c.moveTo(...(this.at(t, from).slice(0, 2) as [number, number]));
    for (let i = 1; i < t.cum.length; i++) if (t.cum[i] > from && t.cum[i] < to) c.lineTo(...t.pts[i]);
    c.lineTo(...(this.at(t, to).slice(0, 2) as [number, number]));
    c.stroke();
  }
  private kick() {
    if (!this.frame) this.frame = requestAnimationFrame(this.tick);
  }
  private tick = (now: number) => {
    this.frame = 0;
    if (document.hidden || !this.onScreen || !this.map) return;
    const calm = this.still.matches;
    if (calm || now - this.last > 30) {
      const settled = this.draw(now, Math.min(100, now - this.last), calm);
      this.last = now;
      if (calm && settled) return; // still picture: nothing more to do
    }
    if (this.trails.length) this.frame = requestAnimationFrame(this.tick);
  };
  /** Paints one picture. Returns true when nothing is still fading. */
  private draw(now: number, dt: number, calm: boolean) {
    const c = this.ctx;
    const col = mapColors[this.theme];
    const night = this.theme === 'night';
    c.clearRect(0, 0, this.box.clientWidth, this.box.clientHeight);
    c.lineCap = c.lineJoin = 'round';
    let settled = true;
    for (const t of [...this.trails].sort((a, b) => +(a.state === 'mine') - +(b.state === 'mine'))) {
      const full = t.left < 1 && t.state !== 'mine';
      const want = t.state === 'dim' ? 0.09 : full ? 0.42 : t.state === 'mine' ? 1 : Math.min(1, 0.5 + t.left * 0.14);
      t.glow += (want - t.glow) * (calm ? 1 : Math.min(1, dt / 260));
      if (Math.abs(want - t.glow) > 0.01) settled = false;
      if (t.len < 4 || t.glow < 0.01) continue;
      const rgb = (a: number, k: readonly number[] = col.trail) => `rgba(${k[0]},${k[1]},${k[2]},${a})`;
      const g = t.glow;
      const base = 1.4 + Math.min(t.left, 4) * 0.35;
      if (night && !full && t.state !== 'dim') (c.lineWidth = 12), (c.strokeStyle = rgb(0.08 * g)), this.stroke(t, 0, t.len);
      c.lineWidth = base;
      c.strokeStyle = rgb((night ? 0.46 : 0.42) * g);
      this.stroke(t, 0, t.len);

      // the part of the drive that I'm on turns blue
      let lit: [number, number] | null = null;
      if (this.join?.id === t.id && t.from && t.to) {
        const a = this.along(t, t.from);
        const b = this.along(t, t.to);
        const k = Math.min(1, (now - this.join.t0) / 2000);
        if (k < 1) settled = false;
        const walk = Math.min(1, k / 0.3);
        const ride = ease(Math.max(0, (k - 0.25) / 0.75));
        lit = [a, a + (b - a) * ride];
        const meet = this.at(t, a === 0 ? 0.01 : a);
        if (this.me) {
          const m = this.map.project(this.me);
          c.strokeStyle = rgb(1, col.mine);
          c.lineWidth = 3;
          c.beginPath();
          c.moveTo(m.x, m.y);
          c.lineTo(m.x + (meet[0] - m.x) * ease(walk), m.y + (meet[1] - m.y) * ease(walk));
          c.stroke();
        }
        if (ride > 0) {
          (c.lineWidth = 13), (c.strokeStyle = rgb(0.2, col.mine)), this.stroke(t, ...lit);
          (c.lineWidth = 4), (c.strokeStyle = rgb(1, col.mine)), this.stroke(t, ...lit);
        }
        if (k < 1) {
          for (const lag of [0, 0.16]) {
            const r = Math.max(0, Math.min(1, (k - 0.25 - lag) / 0.55));
            if (r > 0 && r < 1) {
              c.beginPath();
              c.arc(meet[0], meet[1], 6 + r * 54, 0, 7);
              (c.lineWidth = 2.5 * (1 - r)), (c.strokeStyle = rgb(1 - r, col.mine)), c.stroke();
            }
          }
          const tip = this.at(t, Math.max(0.01, lit[1]));
          c.beginPath();
          c.arc(tip[0], tip[1], 7, 0, 7);
          (c.fillStyle = rgb(1, night ? [255, 255, 255] : col.mine)), c.fill();
        }
      }

      const spacing = Math.max(130, t.len / 4);
      const count = Math.max(1, Math.round(t.len / spacing));
      if (calm) {
        // reduced motion: arrows instead of moving lights
        for (let i = 0; i < count * 2; i++) {
          const d = ((i + 0.6) / (count * 2)) * t.len;
          const [x, y, r] = this.at(t, d);
          const mine = lit && d >= lit[0] && d <= lit[1];
          c.save();
          c.translate(x, y);
          c.rotate(r);
          c.beginPath();
          c.moveTo(-5, -5), c.lineTo(3, 0), c.lineTo(-5, 5);
          (c.lineWidth = 2.4), (c.strokeStyle = rgb(Math.max(0.25, g), mine ? col.mine : col.trail)), c.stroke();
          c.restore();
        }
        continue;
      }
      if (full) continue;
      const tail = Math.min(this.box.clientWidth < 600 ? 60 : 96, t.len * 0.45);
      for (let i = 0; i < count; i++) {
        const d = (((now * 0.042 + t.seed * 61) / t.len + i / count) % 1) * (t.len + tail);
        const mine = lit && d >= lit[0] && d <= lit[1] + tail;
        const k = mine ? (night ? [225, 240, 255] : col.mine) : col.trail;
        const N = 8;
        for (let j = 0; j < N; j++) {
          const h = d - (j * tail) / N;
          const e = Math.max(0, h - tail / N);
          if (h <= 0 || e >= t.len) continue;
          c.lineWidth = (2.2 + Math.min(4, t.left) * 0.5 + (mine ? 1.5 : 0)) * (1 - j / (N * 1.3));
          c.strokeStyle = rgb(g * (1 - j / N) ** 1.5, k);
          this.stroke(t, e, Math.min(t.len, h));
        }
        if (d < t.len) {
          const [x, y] = this.at(t, d);
          if (night) (c.fillStyle = rgb(0.16 * g, k)), c.beginPath(), c.arc(x, y, 11, 0, 7), c.fill();
          (c.fillStyle = rgb(g, k)), c.beginPath(), c.arc(x, y, 2.2 + Math.min(4, t.left) * 0.35, 0, 7), c.fill();
        }
      }
    }
    return settled;
  }
  /** Distance on screen along a trail to the spot nearest a place. */
  private along(t: Drawn, p: LngLat) {
    let whole = 0;
    for (let i = 1; i < t.path.length; i++) whole += metres(t.path[i - 1], t.path[i]);
    return (toPath(p, t.path).along / (whole || 1)) * t.len;
  }
}
const ease = (x: number) => 1 - (1 - Math.max(0, Math.min(1, x))) ** 3;
