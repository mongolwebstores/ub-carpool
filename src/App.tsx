import { useEffect, useMemo, useRef, useState } from 'react';
import { GAP, company } from './company';
import { person, runsOn, seatsLeft, departed, match, contactVisible } from './data/rules';
import * as store from './data/store';
import type { Ride } from './data/types';
import { drive, loadRoads, stopById, type LngLat } from './lib/geo';
import type { LivingMap, Trail } from './map/LivingMap';
import { After, Find, Offer, Rides } from './screens/riding';
import { Company, Join, Landing, Privacy, Share, Survey, readShared } from './screens/other';
import { Dialog, fill, go, setUi, usePath, useT, useUi } from './ui/parts';

const roadOf = (r: Pick<Ride, 'start' | 'dir'>): LngLat[] => {
  const p = drive(stopById(r.start)!.at, company.site.at);
  return r.dir === 'to' ? p : [...p].reverse();
};

function MapPane({ path, roads }: { path: string; roads: boolean }) {
  const t = useT();
  const s = store.useApp();
  const ui = useUi();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LivingMap | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  const fail = s.demo.mapFail;

  // the map loads after the text and buttons are on screen
  useEffect(() => {
    let gone = false;
    let made: LivingMap | null = null;
    setStatus('loading');
    if (fail) return setStatus('failed');
    const run = async () => {
      try {
        const m = await import('./map/LivingMap');
        if (gone || !box.current) return;
        made = new m.LivingMap(box.current, ui.theme, company.site.at, { work: t.work, me: t.me });
        await made.start();
        if (gone) return;
        map.current = made;
        if (import.meta.env.DEV) (window as unknown as { livingMap: LivingMap }).livingMap = made;
        setStatus('ready');
      } catch (e) {
        console.warn('Map did not load:', e);
        made?.destroy();
        if (!gone) setStatus('failed');
      }
    };
    const wait = 'requestIdleCallback' in window ? requestIdleCallback(run, { timeout: 1200 }) : setTimeout(run, 300);
    return () => {
      gone = true;
      if ('cancelIdleCallback' in window) cancelIdleCallback(wait as number);
      else clearTimeout(wait as number);
      if (map.current) map.current.destroy(), (map.current = null);
    };
    // eslint-disable-next-line
  }, [attempt, fail]);

  const confirmed = path === '/rides' ? s.bookings.filter((b) => b.status === 'accepted') : [];
  // the ride that was just accepted, or any confirmed ride when I come back later
  const joining = confirmed.find((b) => b.id === ui.showJoin) ?? confirmed.at(-1);
  const trails = useMemo<Trail[]>(() => {
    if (!roads) return [];
    const all = store.getState();
    const shared = path.startsWith('/share/') ? readShared(path.slice(7)) : null;
    if (path.startsWith('/share/')) {
      const id = shared?.r.find((x) => x !== 'site');
      return id && stopById(id) ? [{ id: 'shared', path: roadOf({ start: id, dir: shared!.r[0] === 'site' ? 'from' : 'to' }), left: 3, state: 'mine' }] : [];
    }
    if (path === '/rides') {
      const mine = s.bookings.filter((b) => b.riderId === 'me' && (b.status === 'accepted' || b.status === 'requested')).map((b) => b.rideId);
      if (joining) mine.push(joining.rideId);
      return all.rides
        .filter((r) => mine.includes(r.id) || r.driverId === 'me' || (r.dir === ui.dir && s.rides.some((x) => x.id === r.id)))
        .map((r) => {
          const on = mine.includes(r.id) || r.driverId === 'me';
          const b = joining?.rideId === r.id ? joining : undefined;
          const at = b && stopById(b.stopId)?.at;
          return { id: r.id, path: roadOf(r), left: Math.max(1, seatsLeft(all, r, ui.date)), state: on ? 'mine' : 'dim', ...(at ? (r.dir === 'to' ? { from: at, to: company.site.at } : { from: company.site.at, to: at }) : {}) } as Trail;
        });
    }
    const hits = path === '/find' && ui.stopId ? new Set(match(s, { dir: ui.dir, time: ui.time, date: ui.date, stopId: ui.stopId }).map((m) => m.ride.id)) : null;
    const list = s.rides
      .filter((r) => r.dir === ui.dir && runsOn(r, ui.date) && !departed(ui.date, r.time) && !s.blocked.includes(r.driverId))
      .map<Trail>((r) => {
        const on = path === '/offer' ? false : ui.focus ? r.id === ui.focus : hits ? hits.has(r.id) : true;
        return { id: r.id, path: roadOf(r), left: seatsLeft(s, r, ui.date), state: ui.focus === r.id ? 'mine' : on ? 'on' : 'dim' };
      });
    if (ui.draft?.start) list.push({ id: 'draft', path: roadOf({ start: ui.draft.start, dir: ui.dir }), left: 4, state: 'mine' });
    return list;
  }, [s, ui, path, roads, joining]);

  const ready = status === 'ready';
  useEffect(() => { if (ready) map.current?.setTrails(trails); }, [ready, trails]);
  useEffect(() => { if (ready) map.current?.setTheme(ui.theme); }, [ready, ui.theme]);
  // when I drive, the blue point is my rider's, so it carries their name
  const pointName = joining && joining.riderId !== 'me' ? person(s, joining.riderId)?.name ?? t.me : t.me;
  useEffect(() => { if (ready) map.current?.setLabels({ work: t.work, me: pointName }); }, [ready, t, pointName]);
  useEffect(() => { if (ready) map.current?.pick(ui.picking); }, [ready, ui.picking]);

  // whose point to mark: the rider in the confirmed ride, otherwise the place I chose
  const waitingAt = s.open.find((o) => o.riderId === 'me')?.stopId;
  const meId = path === '/rides' ? joining?.stopId ?? null : path === '/find' ? ui.stopId ?? waitingAt ?? null : null;
  const lastPick = path === '/rides' && joining?.riderId === 'me' && ui.stopId ? ui.stopId : meId;
  useEffect(() => { if (ready) map.current?.setMe(lastPick ? stopById(lastPick)!.at : null); }, [ready, lastPick]);

  useEffect(() => {
    if (!ready || !map.current) return;
    if (joining) {
      const r = store.getState().rides.find((x) => x.id === joining.rideId);
      const at = stopById(joining.stopId)?.at;
      if (r && at) map.current.show([at, company.site.at, ...(lastPick ? [stopById(lastPick)!.at] : [])]);
      const m = map.current;
      const fresh = joining.id === ui.showJoin;
      const wait = setTimeout(() => m.joinTo(joining.rideId, fresh), fresh ? 700 : 0); // let the camera arrive first
      return () => clearTimeout(wait);
    }
    map.current.joinTo(null);
    // eslint-disable-next-line
  }, [ready, joining?.id]);
  useEffect(() => {
    if (!ready || joining) return;
    const r = ui.focus && s.rides.find((x) => x.id === ui.focus);
    if (r) map.current?.show(roadOf(r));
    else if (path === '/offer' && ui.draft?.start) map.current?.show(roadOf({ start: ui.draft.start, dir: 'to' }));
    else if (path === '/find' && ui.stopId) map.current?.show([stopById(ui.stopId)!.at, company.site.at]);
    else map.current?.overview();
    // eslint-disable-next-line
  }, [ready, ui.focus, ui.stopId, ui.draft?.start, path, !!joining]);
  useEffect(() => {
    if (!ready || !map.current) return;
    map.current.onStop = (stopId) => setUi({ stopId, focus: null });
    map.current.onRide = (id) => id !== 'draft' && path !== '/rides' && (setUi({ focus: id }), path === '/' && go('/find'), setTimeout(() => document.getElementById('ride-' + id)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 700));
  }, [ready, path]);

  const none = roads && (!store.live || !!s.me) && !trails.length && !path.startsWith('/share') && path !== '/rides';
  useEffect(() => { if (ready) map.current?.hush(none); }, [ready, none]);
  return (
    <div className={'map-pane ' + status + (none ? ' none' : '')}>
      <div className="map" ref={box} role="region" aria-label={t.mapLabel} />
      {status === 'loading' && <p className="map-note mid">{t.mapLoading}</p>}
      {status === 'failed' && <div className="map-note mid" role="status"><p>{t.mapFail}</p><button className="tool" onClick={() => (store.setDemo({ mapFail: false }), setAttempt(attempt + 1))}>{t.retry}</button></div>}
      {ready && none && <div className="map-note mid first-light"><p>{t.emptyCity}</p>{path !== '/offer' && <button className="btn primary" onClick={() => go('/offer')}>{t.driving}</button>}</div>}
      {ready && (
        <>
          <div className="zoom"><button className="tool" aria-label={t.zoomIn} onClick={() => map.current?.zoom(1)}>+</button><button className="tool" aria-label={t.zoomOut} onClick={() => map.current?.zoom(-1)}>−</button></div>
          <p className="planned">{!store.live && <b>{t.sample}</b>} {t.planned}</p>
        </>
      )}
    </div>
  );
}

type Toast = { id: number; text: string };
/** Live only: wait for the server's first answer before deciding whether this person still has to join. */
function Door() {
  const t = useT();
  if (!store.isReady()) return <p role="status">{t.loading}</p>;
  if (store.loadFailed()) return <div className="empty first" role="status"><p>{t.netBad}</p><div className="row"><button className="btn primary" onClick={store.retry}>{t.retry}</button></div></div>;
  return <Join />;
}

export default function App() {
  const t = useT();
  const s = store.useApp();
  const ui = useUi();
  const path = usePath();
  const [roads, setRoads] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [demo, setDemoOpen] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const main = useRef<HTMLElement>(null);
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    loadRoads().then(setRoads);
    const net = () => {
      setOnline(navigator.onLine);
      if (navigator.onLine) loadRoads().then(setRoads);
    };
    addEventListener('online', net);
    addEventListener('offline', net);
    let n = 0;
    const off = store.onEvent((e) => {
      if (e.type === 'joined') {
        const b = store.getState().bookings.find((x) => x.id === e.bookingId);
        const r = b && store.getState().rides.find((x) => x.id === b.rideId);
        if (!b || !r) return;
        setUi({ showJoin: b.id, focus: null, dir: r.dir, date: b.date });
        go('/rides');
        scrollTo({ top: 0, behavior: 'smooth' });
        navigator.vibrate?.(40);
        return;
      }
      const id = ++n;
      const text = fill((tRef.current as unknown as Record<string, string>)[e.key] ?? e.key, { name: e.name ?? '' });
      setToasts((x) => [...x.slice(-1), { id, text }]);
      setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), 6000);
    });
    return () => (off(), removeEventListener('online', net), removeEventListener('offline', net));
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = ui.theme;
    document.documentElement.lang = ui.lang;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', ui.theme === 'night' ? '#0e1012' : '#f2f4f7');
  }, [ui.theme, ui.lang]);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [path]);
  useEffect(() => {
    if (path !== '/rides' && ui.showJoin) setUi({ showJoin: null });
  }, [path]);

  // the real service shows rides only to people who have joined
  const closed = store.live && !s.me && (['/find', '/offer', '/rides'].includes(path) || path.startsWith('/after'));
  const plain = closed || ['/company', '/survey', '/privacy', '/join'].includes(path) || path.startsWith('/after');
  const waiting = s.bookings.filter((b) => b.status === 'requested' && s.rides.find((r) => r.id === b.rideId)?.driverId === 'me').length;
  const nav: [string, string, string][] = [
    ['/find', t.navFind, 'M10 3a5.5 5.5 0 0 1 5.5 5.5c0 4-5.5 8.5-5.5 8.5S4.5 12.5 4.5 8.5A5.5 5.5 0 0 1 10 3zM10 7v3M8.5 8.5h3'],
    ['/offer', t.navOffer, 'M3 13v-3l2-4.5h10l2 4.5v3zM3 10h14M5.5 13v2M14.5 13v2'],
    ['/rides', t.navRides, 'M4 16c5 0 1-7 6-7s1-5 6-5'],
  ];
  const Nav = ({ where }: { where: string }) => (
    <nav className={where} aria-label={t.menu}>
      {nav.map(([to, text, d]) => (
        <a key={to} href={'#' + to} aria-current={path === to ? 'page' : undefined}>
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d={d} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
          <span>{text}</span>
          {to === '/rides' && waiting > 0 && <b>{waiting}</b>}
        </a>
      ))}
    </nav>
  );
  const flip = (k: 'empty' | 'full' | 'mapFail') => <input type="checkbox" checked={s.demo[k]} onChange={(e) => store.setDemo({ [k]: e.target.checked })} />;
  const hasSeat = s.bookings.some((b) => b.riderId === 'me' && contactVisible(b) && person(s, 'me'));

  return (
    <div className={'app ' + (plain ? 'plain' : 'with-map') + (path === '/' ? ' home' : '')}>
      <a className="skip" href="#main" onClick={(e) => (e.preventDefault(), main.current?.focus())}>{t.skip}</a>
      <header>
        <a className="brand" href="#/" aria-label={t.navHome}>
          <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true"><path d="M3 22c8 0 2-9 10-9s2-9 10-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /><circle cx="23" cy="4" r="3" fill="#007afc" /></svg>
          <span>{company.productName === GAP ? GAP : company.productName}</span>
        </a>
        <Nav where="top" />
        <div className="tools">
          <button className="tool" aria-label={t.langAria} onClick={() => setUi({ lang: ui.lang === 'mn' ? 'en' : 'mn' })}>{ui.lang === 'mn' ? 'EN' : 'МН'}</button>
          <button className="tool icon" aria-label={ui.theme === 'night' ? t.themeDay : t.themeNight} onClick={() => setUi({ theme: ui.theme === 'night' ? 'day' : 'night' })}>
            <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">{ui.theme === 'night' ? <path d="M10 6.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM10 2v1.5M10 16.5V18M2 10h1.5M16.5 10H18M4.5 4.5l1 1M14.5 14.5l1 1M4.5 15.5l1-1M14.5 5.5l1-1" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /> : <path d="M16.5 12A7 7 0 0 1 8 3.5 7 7 0 1 0 16.5 12z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />}</svg>
          </button>
          {store.live ? <a className="tool" href={s.me ? '#/privacy' : '#/join'}>{s.me ? s.me.name : t.joinDone}</a> : <button className="tool" onClick={() => setDemoOpen(true)}>{t.sample}</button>}
        </div>
      </header>
      {!online && <p className="offline" role="status">{t.offline}</p>}
      {!plain && <MapPane path={path} roads={roads} />}
      <main id="main" ref={main} tabIndex={-1}>
        {closed || (store.live && path === '/join') ? <Door /> : path === '/find' ? <Find /> : path === '/offer' ? <Offer roads={roads} /> : path === '/rides' ? <Rides /> : path.startsWith('/after/') ? <After id={path.slice(7)} /> : path === '/join' ? <Join /> : path === '/company' ? <Company /> : path === '/survey' ? <Survey /> : path === '/privacy' ? <Privacy /> : path.startsWith('/share/') ? <Share code={path.slice(7)} /> : <Landing />}
      </main>
      <Nav where="bottom" />
      <div className="toasts" role="status" aria-live="polite">{toasts.map((x) => <p key={x.id}>{x.text}</p>)}</div>
      <Dialog open={demo} onClose={() => setDemoOpen(false)} title={t.demoOpen}>
        <p>{t.sampleLong}</p>
        <div className="form">
          <label className="switch">{flip('empty')}<span>{t.demoEmpty}</span></label>
          <label className="switch">{flip('full')}<span>{t.demoFull}</span></label>
          <label className="switch">{flip('mapFail')}<span>{t.demoMapFail}</span></label>
          <button className="btn" disabled={!hasSeat} onClick={() => (store.demoDriverCancels(), setUi({ showJoin: null }), setDemoOpen(false), go('/rides'))}>{t.demoDriverCancels}</button>
          {!hasSeat && <p className="hint">{t.demoDriverCancelsHint}</p>}
          <a className="btn" href="#/company" onClick={() => setDemoOpen(false)}>{t.seeCompany}</a>
          <button className="btn quiet" onClick={() => (store.resetAll(), setUi({ stopId: null, focus: null, showJoin: null }), setDemoOpen(false), go('/'))}>{t.demoReset}</button>
        </div>
      </Dialog>
    </div>
  );
}
