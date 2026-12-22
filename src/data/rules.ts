// The rules of the service, with no screens and no storage. Build B moves these checks into the database.
import { insideCity, stopById, walkMinutes } from '../lib/geo';
import { settings } from '../settings';
import type { Booking, Dir, OpenRequest, Person, Ride, State } from './types';

export type RuleError = 'full' | 'outside' | 'womenOnly' | 'askWoman' | 'gone' | 'twice' | 'own';
export type Result = { ok: true; state: State; id?: string } | { ok: false; error: RuleError };
const no = (error: RuleError): Result => ({ ok: false, error });

export const minutes = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3);
export const clock = (m: number) => {
  const x = ((m % 1440) + 1440) % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
};
/** Date and time in Ulaanbaatar, whatever the phone is set to. */
export function nowUB(d = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ulaanbaatar', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(d).map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
export const addDays = (date: string, n: number) => new Date(Date.parse(date + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const weekday = (date: string) => new Date(date + 'T00:00:00Z').getUTCDay();

export const person = (s: State, id: string): Person | undefined => (s.me?.id === id ? s.me : s.people.find((p) => p.id === id));
export const runsOn = (r: Ride, date: string) =>
  !r.cancelled.includes(date) && (r.date ? r.date === date : !!r.days?.includes(weekday(date)));
export const seatsLeft = (s: State, r: Ride, date: string) =>
  Math.max(0, r.seats - s.bookings.filter((b) => b.rideId === r.id && b.date === date && (b.status === 'accepted' || b.status === 'done')).length);
export const departed = (date: string, time: string, now = nowUB()) =>
  date < now.date || (date === now.date && minutes(time) <= minutes(now.time));

export type Query = { dir: Dir; time: string; date: string; stopId: string };
export type Match = { ride: Ride; stopId: string; walk: number; gap: number; left: number };

/** Same direction, close in time, short walk, free seat. Shortest walk first, then closest time. */
export function match(s: State, q: Query, viewer = s.me): Match[] {
  const at = stopById(q.stopId)?.at;
  if (!at || !insideCity(at)) return [];
  const found: Match[] = [];
  for (const ride of s.rides) {
    if (ride.dir !== q.dir || !runsOn(ride, q.date) || ride.driverId === viewer?.id || s.blocked.includes(ride.driverId)) continue;
    if (departed(q.date, ride.time)) continue;
    if (ride.womenOnly && viewer?.woman === false) continue;
    const gap = Math.abs(minutes(ride.time) - minutes(q.time));
    if (gap > settings.timeWindowMin) continue;
    const left = seatsLeft(s, ride, q.date);
    if (left < 1) continue;
    let best: { id: string; walk: number } | null = null;
    for (const id of ride.pickups) {
      const p = stopById(id);
      if (!p) continue;
      const walk = id === q.stopId ? 0 : walkMinutes(at, p.at);
      if (walk <= settings.maxWalkMin && (!best || walk < best.walk)) best = { id, walk };
    }
    if (best) found.push({ ride, stopId: best.id, walk: best.walk, gap, left });
  }
  return found.sort((a, b) => a.walk - b.walk || a.gap - b.gap);
}

let n = 0;
// real ids, so the same id can be sent to the server
export const newId = (p: string) => globalThis.crypto?.randomUUID?.() ?? p + Date.now().toString(36) + (n++).toString(36);

export function askForSeat(s: State, rideId: string, date: string, stopId: string, riderId: string): Result {
  const ride = s.rides.find((r) => r.id === rideId);
  const rider = person(s, riderId);
  const stop = stopById(stopId);
  if (!ride || !rider || !runsOn(ride, date) || departed(date, ride.time)) return no('gone');
  if (!stop || !insideCity(stop.at)) return no('outside');
  if (ride.driverId === riderId) return no('own');
  if (ride.womenOnly && rider.woman === undefined) return no('askWoman');
  if (ride.womenOnly && !rider.woman) return no('womenOnly');
  if (s.bookings.some((b) => b.rideId === rideId && b.date === date && b.riderId === riderId && (b.status === 'requested' || b.status === 'accepted')))
    return no('twice');
  if (seatsLeft(s, ride, date) < 1) return no('full');
  const b: Booking = { id: newId('b'), rideId, date, riderId, stopId, status: 'requested', msgs: [] };
  return { ok: true, id: b.id, state: { ...s, bookings: [...s.bookings, b] } };
}

const setBooking = (s: State, id: string, patch: Partial<Booking>): State => ({
  ...s,
  bookings: s.bookings.map((b) => (b.id === id ? { ...b, ...patch } : b)),
});

/** The seat is counted again at this exact moment, so the last seat can only be given once. */
export function acceptBooking(s: State, id: string): Result {
  const b = s.bookings.find((x) => x.id === id);
  const ride = b && s.rides.find((r) => r.id === b.rideId);
  if (!b || !ride || b.status !== 'requested' || !runsOn(ride, b.date)) return no('gone');
  if (seatsLeft(s, ride, b.date) < 1) return no('full');
  return { ok: true, state: setBooking(s, id, { status: 'accepted' }) };
}
export const declineBooking = (s: State, id: string): State => setBooking(s, id, { status: 'declined' });
export const cancelBooking = (s: State, id: string, by: 'driver' | 'rider'): State => {
  const b = s.bookings.find((x) => x.id === id);
  return b && (b.status === 'requested' || b.status === 'accepted') ? setBooking(s, id, { status: 'cancelled', by }) : s;
};
/** The driver cancels a whole day: every rider on it is cancelled too. */
export const cancelRide = (s: State, rideId: string, date: string): State => ({
  ...s,
  rides: s.rides.map((r) => (r.id === rideId ? { ...r, cancelled: [...r.cancelled, date] } : r)),
  bookings: s.bookings.map((b) =>
    b.rideId === rideId && b.date === date && (b.status === 'requested' || b.status === 'accepted') ? { ...b, status: 'cancelled', by: 'driver' } : b,
  ),
});

export function postRide(s: State, ride: Omit<Ride, 'id' | 'cancelled'>): Result {
  const all = [ride.start, ...ride.pickups];
  if (all.some((id) => !stopById(id) || !insideCity(stopById(id)!.at))) return no('outside');
  const driver = person(s, ride.driverId);
  if (ride.womenOnly && driver?.woman === undefined) return no('askWoman');
  if (ride.womenOnly && !driver?.woman) return no('womenOnly');
  if (ride.date && departed(ride.date, ride.time)) return no('gone');
  const r: Ride = { ...ride, seats: Math.min(settings.maxSeats, Math.max(1, ride.seats)), id: newId('r'), cancelled: [] };
  return { ok: true, id: r.id, state: { ...s, rides: [...s.rides, r] } };
}

/** Waiting riders whose point is on this drive and whose time fits. */
export const waitingFor = (s: State, r: Pick<Ride, 'dir' | 'time' | 'pickups' | 'driverId' | 'womenOnly'>, date: string): OpenRequest[] =>
  s.open.filter(
    (o) =>
      o.dir === r.dir && (o.date === null || o.date === date) && o.riderId !== r.driverId && r.pickups.includes(o.stopId) &&
      Math.abs(minutes(o.time) - minutes(r.time)) <= settings.timeWindowMin && (!r.womenOnly || person(s, o.riderId)?.woman === true),
  );

/** Old ride details are removed. */
export const forgetOld = (s: State, today = nowUB().date): State => {
  const oldest = addDays(today, -settings.keepDays);
  return { ...s, bookings: s.bookings.filter((b) => b.date >= oldest), rides: s.rides.filter((r) => !r.date || r.date >= oldest) };
};
/** Phone and plate are visible only while a ride is accepted. */
export const contactVisible = (b: Booking | undefined) => b?.status === 'accepted';
