// Find a ride, offer a ride, my rides, and the questions after a ride.
import { useEffect, useMemo, useState } from 'react';
import { GAP, company } from '../company';
import { contactVisible, match, minutes, nowUB, addDays, person, runsOn, seatsLeft, departed, waitingFor } from '../data/rules';
import * as store from '../data/store';
import type { Alt, Booking, Car, Ride } from '../data/types';
import { stopsOnTheWay } from '../lib/geo';
import { settings } from '../settings';
import { Seats, Segments, StopField, TimeField, YesNo, dayName, fill, go, joinFirst, setDir, setUi, stopName, useT, useUi } from '../ui/parts';

const DirAndDay = () => {
  const t = useT();
  const ui = useUi();
  const today = nowUB().date;
  return (
    <>
      <Segments label={t.direction} hide value={ui.dir} options={[['to', t.toWork], ['from', t.toHome]]} onChange={setDir} />
      <Segments label={t.day} hide value={ui.date} options={[[today, t.today], [addDays(today, 1), t.tomorrow]]} onChange={(date) => setUi({ date })} />
    </>
  );
};
const none = store.live ? '—' : GAP; // a person may leave phone or plate empty
const CarLine = ({ car }: { car?: Car }) => {
  const t = useT();
  return car ? <span>{car.model}, {t.colors[car.color] ?? car.color}</span> : null;
};

function RideCard({ ride, stopId, walk, waiting }: { ride: Ride; stopId: string; walk?: number; waiting?: Booking }) {
  const t = useT();
  const s = store.useApp();
  const ui = useUi();
  const [askWoman, setAskWoman] = useState(false);
  const driver = person(s, ride.driverId)!;
  const left = seatsLeft(s, ride, ui.date);
  const ask = () => {
    if (!s.me) return joinFirst('/find');
    const r = store.ask(ride.id, ui.date, stopId);
    if (!r.ok && r.error === 'askWoman') setAskWoman(true);
    else if (r.ok) setUi({ focus: ride.id });
  };
  return (
    <li className={'card ride' + (ui.focus === ride.id ? ' focus' : '')} id={'ride-' + ride.id}>
      <i className="lamp" style={{ opacity: left ? 0.35 + Math.min(4, left) * 0.16 : 0.12 }} aria-hidden="true" />
      <div className="top">
        <div>
          <span className="sr">{t.time} </span>
          <strong className="clock">{ride.time}</strong>
        </div>
        <Seats left={left} total={ride.seats} />
      </div>
      <p className="who">{driver.name}{ride.womenOnly && <em className="tag">{t.womenOnly}</em>}</p>
      <p>{ui.dir === 'to' ? t.pickup : t.dropoff}: <b>{stopName(stopId, ui.lang)}</b>{walk !== undefined && <span className="walk">{walk ? fill(t.walk, { n: walk }) : t.walk0}</span>}</p>
      <p><CarLine car={driver.car} /></p>
      <div className="row">
        {waiting ? (
          <span className={'state ' + waiting.status} role="status">{waiting.status === 'accepted' ? t.accepted : t.asked}</span>
        ) : (
          <button className="btn primary" disabled={!left} onClick={ask}>{left ? t.ask : t.fullCar}</button>
        )}
        <button className="btn quiet" onClick={() => {
          setUi({ focus: ui.focus === ride.id ? null : ride.id });
          if (ui.focus !== ride.id && innerWidth < 900) scrollTo({ top: 0, behavior: 'smooth' }); // the map is above the list on phones
        }} aria-pressed={ui.focus === ride.id}>{t.mapFocus}</button>
      </div>
      {askWoman && <YesNo text={t.womenAskRide} onYes={() => (store.patchMe({ woman: true }), setAskWoman(false), ask())} onNo={() => (store.patchMe({ woman: false }), setAskWoman(false), store.say('errWomen'))} />}
    </li>
  );
}

export function Find() {
  const t = useT();
  const s = store.useApp();
  const ui = useUi();
  useEffect(() => {
    setUi({ picking: true });
    return () => setUi({ picking: false, focus: null });
  }, []);
  const mine = (r: Ride) => s.bookings.find((b) => b.rideId === r.id && b.date === ui.date && b.riderId === 'me' && (b.status === 'requested' || b.status === 'accepted'));
  const all = s.rides
    .filter((r) => r.dir === ui.dir && r.driverId !== 'me' && runsOn(r, ui.date) && !departed(ui.date, r.time) && !s.blocked.includes(r.driverId) && !(r.womenOnly && s.me?.woman === false))
    .sort((a, b) => minutes(a.time) - minutes(b.time));
  const hits = ui.stopId ? match(s, { dir: ui.dir, time: ui.time, date: ui.date, stopId: ui.stopId }) : [];
  // a car I already asked stays in my list even when I took its last seat
  const asked = ui.stopId ? all.filter((r) => mine(r) && !hits.some((h) => h.ride.id === r.id)) : [];
  const myRequest = s.open.find((o) => o.riderId === 'me');
  return (
    <>
      <h1 className="small">{t.findTitle}</h1>
      <div className="form">
        <DirAndDay />
        <StopField label={ui.dir === 'to' ? t.pickup : t.dropoff} value={ui.stopId} onChange={(stopId) => setUi({ stopId, focus: null })} />
        <TimeField value={ui.time} onChange={(time) => setUi({ time, focus: null })} />
      </div>
      {!all.length && !hits.length ? (
        <div className="empty">
          <h2>{t.emptyCityText}</h2>
          <button className="btn" onClick={() => go('/offer')}>{t.driving}</button>
        </div>
      ) : (
        <>
          <div className="list-head">
            <h2>{ui.stopId ? t.yourRides : fill(t.allRides, { day: dayName(t, ui.date) })}</h2>
            <span className="sample">{t.sample}</span>
          </div>
          {ui.stopId ? (
            <>
              <ul className="rides">
                {asked.map((r) => <RideCard key={r.id} ride={r} stopId={mine(r)!.stopId} waiting={mine(r)} />)}
                {hits.map((h) => <RideCard key={h.ride.id} ride={h.ride} stopId={h.stopId} walk={h.walk} waiting={mine(h.ride)} />)}
              </ul>
              {!hits.length && !asked.length && (
                <div className="empty">
                  <h3>{myRequest ? t.requestLeft : t.noMatch}</h3>
                  {!myRequest && <p>{t.noMatchText}</p>}
                  {myRequest ? (
                    <button className="btn" onClick={store.dropRequest}>{t.removeRequest}</button>
                  ) : (
                    <button className="btn primary" onClick={() => (s.me ? store.leaveRequest(ui.dir, ui.time, ui.stopId!, ui.date) : joinFirst('/find'))}>{t.leaveRequest}</button>
                  )}
                </div>
              )}
            </>
          ) : (
            <ul className="rides">{all.map((r) => <RideCard key={r.id} ride={r} stopId={r.start} waiting={mine(r)} />)}</ul>
          )}
          <p className="hint">{t.plateLater}</p>
        </>
      )}
    </>
  );
}

const COLORS = ['white', 'black', 'silver', 'gray', 'blue', 'red', 'green', 'other'];
export function Offer({ roads }: { roads: boolean }) {
  const t = useT();
  const s = store.useApp();
  const ui = useUi();
  const [seats, setSeats] = useState(3);
  const [days, setDays] = useState<number[]>([]);
  const [women, setWomen] = useState(false);
  const [askWoman, setAskWoman] = useState(false);
  const [car, setCar] = useState<Car>(s.me?.car ?? { model: '', color: 'white', plate: '' });
  const [bad, setBad] = useState(false);
  const [start, setStart] = useState<string | null>(ui.stopId ?? s.rides.filter((r) => r.driverId === 'me').at(-1)?.start ?? null);
  const near = useMemo(() => (start && roads ? stopsOnTheWay(start) : []), [start, roads]);
  const [chosen, setChosen] = useState<string[]>([]);
  const waiting = (id: string) => waitingFor(s, { dir: ui.dir, time: ui.time, pickups: [id], driverId: 'me', womenOnly: women }, ui.date).length;

  // suggest stops: people waiting first, then evenly along the road
  useEffect(() => {
    const best = [...near].sort((a, b) => waiting(b.id) - waiting(a.id)).slice(0, settings.maxPickups - 1).map((x) => x.id);
    setChosen(near.filter((x) => best.includes(x.id)).map((x) => x.id));
    // eslint-disable-next-line
  }, [near, ui.dir, ui.time]);
  useEffect(() => {
    setUi({ picking: true, draft: { start, pickups: chosen } });
  }, [start, chosen]);
  useEffect(() => () => setUi({ picking: false, draft: null }), []);
  // a point tapped on the map becomes the start
  useEffect(() => {
    if (ui.stopId && ui.stopId !== start) setStart(ui.stopId);
    // eslint-disable-next-line
  }, [ui.stopId]);

  const send = () => {
    if (!s.me) return joinFirst('/offer');
    if (!s.me.car && !car.model.trim()) {
      setBad(true);
      return document.getElementById('car-model')?.focus();
    }
    if (!start) return;
    if (!s.me.car) store.saveCar({ ...car, model: car.model.trim(), plate: car.plate.trim() || GAP });
    const r = store.post({ driverId: 'me', dir: ui.dir, time: ui.time, seats, start, pickups: [start, ...chosen], womenOnly: women, days: days.length ? days : null, date: days.length ? null : ui.date }, ui.date);
    if (r.ok) {
      store.say('posted');
      go('/rides');
    }
  };
  return (
    <>
      <h1 className="small">{t.offerTitle}</h1>
      <div className="form">
        <DirAndDay />
        <StopField label={ui.dir === 'to' ? t.startArea : t.endArea} value={start} onChange={(id) => (setStart(id), setUi({ stopId: id }))} />
        <div className="two">
          <TimeField value={ui.time} onChange={(time) => setUi({ time })} />
          <div className="field">
            <span className="label" id="seat-l">{t.freeSeats}</span>
            <div className="time" role="group" aria-labelledby="seat-l">
              <button type="button" aria-label={t.fewer} onClick={() => setSeats(Math.max(1, seats - 1))}>−</button>
              <output aria-live="polite">{seats}</output>
              <button type="button" aria-label={t.more} onClick={() => setSeats(Math.min(settings.maxSeats, seats + 1))}>+</button>
            </div>
          </div>
        </div>
        {near.length > 0 && (
          <fieldset className="field">
            <legend>{t.pickups}</legend>
            <p className="hint">{t.pickupsHint}</p>
            <div className="checks">
              {near.map((x) => {
                const on = chosen.includes(x.id);
                const n = waiting(x.id);
                return (
                  <label key={x.id}>
                    <input type="checkbox" checked={on} disabled={!on && chosen.length >= settings.maxPickups - 1}
                      onChange={() => setChosen(near.filter((y) => (y.id === x.id ? !on : chosen.includes(y.id))).map((y) => y.id))} />
                    <span>{x[ui.lang]}{n > 0 && <b>{fill(t.waitingHere, { n })}</b>}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}
        {s.me && !s.me.car && (
          <fieldset className="field car">
            <legend>{t.carTitle}</legend>
            <label>{t.carModel}<input id="car-model" value={car.model} maxLength={30} placeholder="Prius" aria-invalid={bad} onChange={(e) => (setCar({ ...car, model: e.target.value }), setBad(false))} /></label>
            <label>{t.carColor}
              <select value={car.color} onChange={(e) => setCar({ ...car, color: e.target.value })}>{COLORS.map((c) => <option key={c} value={c}>{t.colors[c]}</option>)}</select>
            </label>
            <label className="wide">{t.carPlate}<input value={car.plate} maxLength={12} onChange={(e) => setCar({ ...car, plate: e.target.value })} /></label>
            {bad && <p className="error" role="alert">{t.carBad}</p>}
            <p className="hint wide">{t.carPlateHint}</p>
          </fieldset>
        )}
        <fieldset className="field">
          <legend>{t.repeat}</legend>
          <div className="days">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => (
              <label key={d}><input type="checkbox" aria-label={t.daysLong[d]} checked={days.includes(d)} onChange={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d])} /><span>{t.days[d]}</span></label>
            ))}
          </div>
          {!days.length && <p className="hint">{fill(t.repeatHint, { day: dayName(t, ui.date).toLowerCase() })}</p>}
        </fieldset>
        {s.me?.woman !== false && (
          <label className="switch"><input type="checkbox" checked={women} onChange={(e) => (e.target.checked && s.me && s.me.woman === undefined ? setAskWoman(true) : setWomen(e.target.checked))} /><span>{t.womenOnly}</span></label>
        )}
        {askWoman && <YesNo text={t.womenAskPost} onYes={() => (store.patchMe({ woman: true }), setWomen(true), setAskWoman(false))} onNo={() => (store.patchMe({ woman: false }), setAskWoman(false))} />}
        <button className="btn primary big" disabled={!start} onClick={send}>{t.post}</button>
        <p className="hint">{t.freeOnly}</p>
      </div>
    </>
  );
}

const leaves = (b: { date: string }, r: Ride) => Date.parse(`${b.date}T${r.time}:00+08:00`);
async function shareRide(b: Booking, r: Ride, name: string, car: Car | undefined, done: (link: string, copied: boolean) => void) {
  const stopsIn = r.dir === 'to' ? [b.stopId, 'site'] : ['site', b.stopId];
  const data = { n: name, c: car?.model, k: car?.color, p: car?.plate, t: r.time, d: b.date, r: stopsIn, x: leaves(b, r) + settings.shareHoursAfter * 36e5 };
  const code = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(data)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
  const link = location.href.split('#')[0] + '#/share/' + code;
  try {
    await navigator.clipboard.writeText(link);
    done(link, true);
  } catch {
    done(link, false);
  }
}

/** Two ready-made messages, so nobody has to type while walking or driving. */
function Messages({ b }: { b: Booking }) {
  const t = useT();
  return (
    <>
      <div className="row">
        <button className="btn primary" onClick={() => store.message(b.id, 'here')}>{t.hereMsg}</button>
        <button className="btn" onClick={() => store.message(b.id, 'late')}>{t.lateMsg}</button>
      </div>
      {b.msgs.length > 0 && <p className="sent" role="status">{fill(t.sent, { text: b.msgs.at(-1)!.key === 'here' ? t.hereMsg : t.lateMsg })}</p>}
    </>
  );
}

function RiderBooking({ b }: { b: Booking }) {
  const t = useT();
  const s = store.useApp();
  const { lang } = useUi();
  const [sure, setSure] = useState(false);
  const [link, setLink] = useState<{ link: string; copied: boolean } | null>(null);
  const r = store.getState().rides.find((x) => x.id === b.rideId);
  const d = r && person(s, r.driverId);
  if (!r || !d) return null;
  const until = new Date(leaves(b, r) + settings.shareHoursAfter * 36e5);
  const status = { requested: t.stRequested, accepted: t.stAccepted, declined: t.stDeclined, cancelled: t.stCancelled, done: t.stDone }[b.status];
  return (
    <li className={'card ' + b.status}>
      <div className="top">
        <strong className="clock">{r.time}</strong>
        <span className={'state ' + b.status}>{status}</span>
      </div>
      <p className="who">{b.status === 'accepted' ? t.joinedTitle + ': ' : ''}{d.name}</p>
      <p>{dayName(t, b.date)}. {fill(r.dir === 'to' ? t.joinedText : t.joinedHome, { stop: stopName(b.stopId, lang), time: r.time })}</p>
      {contactVisible(b) && (
        <>
          <dl className="facts">
            <div><dt>{t.carModel}</dt><dd><CarLine car={d.car} /></dd></div>
            <div><dt>{t.plate}</dt><dd>{d.car?.plate || none}</dd></div>
            <div><dt>{t.phone}</dt><dd>{d.phone || none}</dd></div>
          </dl>
          <Messages b={b} />
          <div className="row quietly">
            <button className="btn quiet" onClick={() => shareRide(b, r, d.name, d.car, (l, copied) => setLink({ link: l, copied }))}>{t.share}</button>
            <button className="btn quiet" onClick={() => (setUi({ showJoin: null }), store.finish(b.id), go('/after/' + b.id))}>{t.finished}</button>
            <button className="btn quiet" onClick={() => setSure(true)}>{t.cancel}</button>
          </div>
          {link && (
            <div role="status">
              <p className="hint">{link.copied ? fill(t.shareCopied, { time: until.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ulaanbaatar' }) }) : t.shareManual}</p>
              <input className="linkbox" readOnly value={link.link} aria-label={t.share} onFocus={(e) => e.target.select()} />
            </div>
          )}
          <p className="hint">{t.finishedHint}</p>
        </>
      )}
      {b.status === 'requested' && <button className="btn quiet" onClick={() => setSure(true)}>{t.cancel}</button>}
      {sure && (b.status === 'accepted' || b.status === 'requested') && (
        <div className="ask" role="group" aria-label={t.cancel}>
          <p>{t.cancelSure}</p>
          <div className="row">
            <button className="btn" onClick={() => (setUi({ showJoin: null }), store.cancelMine(b.id))}>{t.cancel}</button>
            <button className="btn quiet" onClick={() => setSure(false)}>{t.keep}</button>
          </div>
        </div>
      )}
      {(b.status === 'cancelled' || b.status === 'declined') && <button className="btn" onClick={() => (setUi({ dir: r.dir, date: b.date, time: r.time, stopId: b.stopId, showJoin: null }), go('/find'))}>{t.findAgain}</button>}
    </li>
  );
}

function DriverRide({ r, date }: { r: Ride; date: string }) {
  const t = useT();
  const s = store.useApp();
  const { lang } = useUi();
  const [sure, setSure] = useState(false);
  const all = s.bookings.filter((b) => b.rideId === r.id && b.date === date);
  const ask = all.filter((b) => b.status === 'requested');
  const riding = all.filter((b) => b.status === 'accepted');
  return (
    <li className="card">
      <div className="top"><strong className="clock">{r.time}</strong><Seats left={seatsLeft(s, r, date)} total={r.seats} /></div>
      <p className="who">{r.dir === 'to' ? t.toWork : t.toHome}{r.womenOnly && <em className="tag">{t.womenOnly}</em>}</p>
      <p>{r.days ? r.days.map((d) => t.days[d]).join(', ') : dayName(t, date)}. {r.pickups.map((id) => stopName(id, lang)).join(', ')}</p>
      {ask.map((b) => (
        <div className="ask" key={b.id} role="group" aria-label={fill(t.wantsSeat, { name: person(s, b.riderId)?.name ?? '' })}>
          <p><b>{fill(t.wantsSeat, { name: person(s, b.riderId)?.name ?? '' })}</b><br />{stopName(b.stopId, lang)}</p>
          <div className="row">
            <button className="btn primary" onClick={() => store.accept(b.id)}>{t.accept}</button>
            <button className="btn" onClick={() => store.decline(b.id)}>{t.decline}</button>
          </div>
        </div>
      ))}
      {riding.map((b) => {
        const p = person(s, b.riderId);
        return (
          <div className="ask" key={b.id}>
            <p className="joined"><b>{fill(t.riding, { name: p?.name ?? '' })}</b><span>{stopName(b.stopId, lang)}. {t.phone}: {p?.phone || none}</span></p>
            <Messages b={b} />
            <button className="btn quiet" onClick={() => (setUi({ showJoin: null }), store.finish(b.id), go('/after/' + b.id))}>{t.finished}</button>
          </div>
        );
      })}
      {!ask.length && !riding.length && <p className="hint" role="status">{t.noRidersYet}</p>}
      {sure ? (
        <div className="ask">
          <p>{t.cancelSure}</p>
          <div className="row"><button className="btn" onClick={() => (setUi({ showJoin: null }), store.cancelMyRide(r.id, date))}>{t.cancelDay}</button><button className="btn quiet" onClick={() => setSure(false)}>{t.keep}</button></div>
        </div>
      ) : (
        <button className="btn quiet" onClick={() => setSure(true)}>{t.cancelDay}</button>
      )}
      {r.days && sure && <button className="btn quiet" onClick={() => (setUi({ showJoin: null }), store.endRide(r.id))}>{t.endRide}</button>}
    </li>
  );
}

export function Rides() {
  const t = useT();
  const s = store.useApp();
  const today = nowUB().date;
  const mine = s.bookings.filter((b) => b.riderId === 'me').reverse();
  const live = mine.filter((b) => b.status === 'requested' || b.status === 'accepted');
  const old = mine.filter((b) => !live.includes(b)).slice(0, 8);
  const drives = s.rides
    .filter((r) => r.driverId === 'me')
    .reverse()
    .flatMap((r) => {
      const next = r.date ? [r.date] : Array.from({ length: 8 }, (_, i) => addDays(today, i));
      const date = next.find((d) => runsOn(r, d) && !departed(d, r.time));
      return date ? [{ r, date }] : [];
    });
  if (!mine.length && !drives.length)
    return (
      <div className="empty first">
        <h1 className="small">{t.ridesNone}</h1>
        <p>{t.ridesNoneText}</p>
        <div className="row"><button className="btn primary" onClick={() => go('/find')}>{t.needRide}</button><button className="btn" onClick={() => go('/offer')}>{t.driving}</button></div>
      </div>
    );
  return (
    <>
      <h1 className="small">{t.ridesTitle}</h1>
      {live.length > 0 && <section><div className="list-head"><h2>{t.asRider}</h2><span className="sample">{t.sample}</span></div><ul className="rides">{live.map((b) => <RiderBooking key={b.id} b={b} />)}</ul></section>}
      {drives.length > 0 && <section><div className="list-head"><h2>{t.asDriver}</h2><span className="sample">{t.sample}</span></div><ul className="rides">{drives.map(({ r, date }) => <DriverRide key={r.id} r={r} date={date} />)}</ul></section>}
      {old.length > 0 && <section><h2>{t.past}</h2><ul className="rides past">{old.map((b) => <RiderBooking key={b.id} b={b} />)}</ul></section>}
    </>
  );
}

export function After({ id }: { id: string }) {
  const t = useT();
  const s = store.useApp();
  const b = s.bookings.find((x) => x.id === id);
  const r = b && store.getState().rides.find((x) => x.id === b.rideId);
  const rode = b?.riderId === 'me';
  const d = b && r && person(s, rode ? r.driverId : b.riderId); // the other person in the car
  const [form, setForm] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  const [sent, setSent] = useState(false);
  if (!b || !d) return <Rides />;
  const a = b.after ?? {};
  const finished = a.happened === false || (a.thumbs && (a.alt || !rode));
  return (
    <div className="form">
      <h1 className="small">{t.afterTitle}</h1>
      <p>{d.name}, {r!.time}</p>
      <Segments label={t.happened} value={a.happened === undefined ? null : a.happened ? 'y' : 'n'} options={[['y', t.yes], ['n', t.no]]} onChange={(v) => store.finish(id, { happened: v === 'y' })} />
      {a.happened && (
        <>
          <Segments label={t.howWas} value={a.thumbs ?? null} options={[['up', t.thumbsUp], ['down', t.thumbsDown]]} onChange={(thumbs) => store.finish(id, { thumbs })} />
          {rode && <Segments<Alt> label={t.altQ} value={a.alt ?? null} options={[['bus', t.altBus], ['car', t.altCar], ['taxi', t.altTaxi], ['walk', t.altWalk]]} onChange={(alt) => store.finish(id, { alt })} />}
        </>
      )}
      {finished && <div className="ask" role="status"><h2>{t.thanks}</h2><p>{t.thanksText}</p></div>}
      <div className="row">
        <button className="btn" aria-expanded={form} onClick={() => setForm(!form)}>{t.report}</button>
        {!s.blocked.includes(d.id) && <button className="btn quiet" onClick={() => (store.block(d.id), store.say('blocked', d.name))}>{fill(t.block, { name: d.name })}</button>}
      </div>
      {form && (sent ? <p className="ask" role="status">{t.reportSent}</p> : (
        <div className="ask">
          <Segments label={t.reportTitle} value={reason} options={[['unsafe', t.rUnsafe], ['rude', t.rRude], ['noshow', t.rNoShow], ['other', t.rOther]]} onChange={(v) => (setReason(v), setBad(false))} />
          <label className="field">{t.reportText}<textarea rows={3} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} /></label>
          {bad && <p className="error" role="alert">{t.reportBad}</p>}
          <p className="hint">{fill(t.reportWho, { who: company.reportPerson })}</p>
          <button className="btn primary" onClick={() => (reason ? (store.report({ about: d.id, reason, text, date: b.date }), setSent(true)) : setBad(true))}>{t.reportSend}</button>
        </div>
      ))}
      <button className="btn quiet" onClick={() => go('/rides')}>{t.back}</button>
    </div>
  );
}
