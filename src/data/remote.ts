// Live storage: the same functions as store.ts, backed by Supabase. Used only by `npm run live` / `npm run build:live`.
// The screens keep calling these functions as before. A change shows at once on this phone, then the server checks it again;
// if the server says no (someone took the seat first, the ride was cancelled...), the screen is reloaded and a short message explains why.
import { useSyncExternalStore } from 'react';
import { createClient, type Session } from '@supabase/supabase-js';
import {
  acceptBooking, addDays, askForSeat, cancelBooking, cancelRide, declineBooking, departed, nowUB, person, postRide,
  type Result, type RuleError,
} from './rules';
import type { After, Booking, Car, Dir, OpenRequest, Person, Report, Ride, State, SurveyAnswer } from './types';

export const live: boolean = true;
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_KEY as string | undefined;
if (!url || !key) throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_KEY in .env.live');
export const db = createClient(url, key, { auth: { persistSession: true, detectSessionInUrl: false } });

const CODE = 'ub-carpool-code'; // the company code, kept on this phone after joining, for the survey
const empty = (): State => ({ v: 1, me: null, people: [], rides: [], bookings: [], open: [], blocked: [], reports: [], notices: [], survey: [], demo: { empty: false, full: false, mapFail: false } });

let state = empty();
let uid: string | null = null;
let companyId: string | null = null;
let ready = false;
let failed = false;
let pending = 0; // changes on their way to the server
let changes = 0;
const subs = new Set<() => void>();
const set = (s: State) => {
  state = s;
  subs.forEach((f) => f());
};
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));
export const getState = () => state;
export const useApp = () => useSyncExternalStore(subscribe, getState);
/** True once the first answer from the server has arrived. */
export const isReady = () => ready;
/** Signed in, but the server could not be reached yet. */
export const loadFailed = () => failed && uid !== null && !state.me;
export const retry = () => void load();

// ---- events ----
export type AppEvent = { type: 'toast'; key: string; name?: string } | { type: 'joined'; bookingId: string };
const hears = new Set<(e: AppEvent) => void>();
export const onEvent = (f: (e: AppEvent) => void) => (hears.add(f), () => void hears.delete(f));
export const say = (key: string, name?: string) => hears.forEach((f) => f({ type: 'toast', key, name }));
const joined = (bookingId: string) => hears.forEach((f) => f({ type: 'joined', bookingId }));
export const errorKey: Record<RuleError, string> = {
  full: 'nFull', outside: 'errOutside', womenOnly: 'errWomen', askWoman: 'errWomen', gone: 'errGone', twice: 'errTwice', own: 'errOwn',
};
export const messageFor = (e: unknown) => {
  const m = (e as { message?: string })?.message ?? '';
  if (m in errorKey) return errorKey[m as RuleError];
  if (m === 'code') return 'joinCodeBad';
  if (m === 'domain') return 'joinDomainBad';
  return 'netBad';
};

// ---- reading everything this person may see ----
const me = (id: string) => (id === uid ? 'me' : id);
const them = (id: string) => (id === 'me' ? uid! : id);
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function fetchAll(): Promise<State> {
  const today = nowUB().date;
  const must = <T,>(r: { data: T | null; error: unknown }) => {
    if (r.error) throw r.error;
    return r.data as T;
  };
  const [profiles, contacts, rides, bookings, seats, open, blocks, details, waiting, answers] = await Promise.all([
    db.from('profiles').select('id,company_id,name,car_model,car_color').then(must<Row[]>),
    db.from('contacts').select('id,phone,plate').then(must<Row[]>),
    db.from('rides').select('*').or(`date.is.null,date.gte.${addDays(today, -1)}`).then(must<Row[]>),
    db.from('bookings').select('*').gte('date', addDays(today, -14)).then(must<Row[]>),
    db.rpc('free_seats').then(must<Row[]>),
    db.from('open_requests').select('*').then(must<Row[]>),
    db.from('blocks').select('blocked').then(must<Row[]>),
    db.rpc('my_details').then(must<Row[]>),
    db.rpc('waiting_requests').then(must<Row[]>),
    db.from('feedback').select('booking_id,answers').then(must<Row[]>),
  ]);
  const contact = new Map(contacts.map((c) => [c.id as string, c]));
  const toPerson = (p: Row): Person => {
    const c = contact.get(p.id);
    return {
      id: me(p.id), name: p.name, woman: p.id === uid ? details[0]?.woman ?? undefined : undefined, phone: c?.phone ?? undefined,
      car: p.car_model ? { model: p.car_model, color: p.car_color ?? 'other', plate: c?.plate ?? '' } : undefined,
    };
  };
  const mine = profiles.find((p) => p.id === uid);
  companyId = mine?.company_id ?? null;
  const ridesOut: Ride[] = rides.map((r) => ({
    id: r.id, driverId: me(r.driver_id), dir: r.dir, time: r.time, seats: r.seats, start: r.start, pickups: r.pickups,
    womenOnly: r.women_only, days: r.ended ? [] : r.days, date: r.date, cancelled: r.cancelled ?? [],
  }));
  const real: Booking[] = bookings.map((b) => ({
    id: b.id, rideId: b.ride_id, date: b.date, riderId: me(b.rider_id), stopId: b.stop_id, status: b.status, by: b.cancelled_by ?? undefined,
    msgs: (b.msgs ?? []).map((m: Row) => ({ from: me(m.from), key: m.key })), after: answers.find((a) => a.booking_id === b.id)?.answers,
  }));
  // Other people's seats are only counted, never shown: placeholders let the map and "seats left" stay right.
  const placeholders: Booking[] = [];
  for (const s of seats) {
    const ride = ridesOut.find((r) => r.id === s.ride_id);
    if (!ride || ride.driverId === 'me') continue;
    const seen = real.filter((b) => b.rideId === s.ride_id && b.date === s.date && (b.status === 'accepted' || b.status === 'done')).length;
    for (let i = seen; i < s.taken; i++) placeholders.push({ id: `seat:${s.ride_id}:${s.date}:${i}`, rideId: s.ride_id, date: s.date, riderId: 'someone', stopId: '', status: 'accepted', msgs: [] });
  }
  return {
    ...empty(),
    me: mine ? toPerson(mine) : null,
    people: profiles.filter((p) => p.id !== uid).map(toPerson),
    rides: ridesOut,
    bookings: [...real, ...placeholders],
    open: [
      ...open.filter((o) => !o.date || o.date >= today).map((o): OpenRequest => ({ id: o.id, riderId: 'me', dir: o.dir, time: o.time, stopId: o.stop_id, date: o.date })),
      ...waiting.map((o, i): OpenRequest => ({ id: `wait:${i}`, riderId: 'someone', dir: o.dir, time: o.time, stopId: o.stop_id, date: o.date })),
    ],
    blocked: blocks.map((b) => b.blocked),
  };
}

/** Short messages for what other people did since the last look. */
function tellChanges(before: State, after: State) {
  const old = new Map(before.bookings.map((b) => [b.id, b]));
  for (const b of after.bookings) {
    if (b.id.startsWith('seat:')) continue;
    const was = old.get(b.id);
    const ride = after.rides.find((r) => r.id === b.rideId);
    if (!ride) continue;
    const driver = person(after, ride.driverId)?.name;
    const rider = person(after, b.riderId)?.name;
    if (b.riderId === 'me' && was) {
      if (was.status === 'requested' && b.status === 'accepted') say('nAccepted', driver), joined(b.id);
      else if (was.status === 'requested' && b.status === 'declined') say('nDeclined', driver);
      else if (was.status !== 'cancelled' && b.status === 'cancelled' && b.by === 'driver') say('nDriverCancelled', driver);
    }
    if (ride.driverId === 'me') {
      if (!was && b.status === 'requested') say('nAsked', rider);
      else if (was && was.status !== 'cancelled' && b.status === 'cancelled' && b.by === 'rider') say('nRiderCancelled', rider);
    }
  }
}

let loading: Promise<void> | null = null;
let again = false;
function load(quiet = false): Promise<void> {
  if (loading) {
    again = true;
    return loading;
  }
  const who = uid;
  const seen = changes;
  loading = (async () => {
    await null; // signed out there is nothing to wait for; without this, `loading` would be set after it was cleared
    let next = state;
    let ok = true;
    try {
      next = who ? await fetchAll() : empty();
    } catch {
      ok = false;
    }
    loading = null;
    // An answer read before my newest tap would briefly undo it on screen, so read again instead.
    if (who !== uid || seen !== changes || pending) {
      again = false;
      return pending && who === uid ? undefined : load(quiet);
    }
    const before = state;
    const tell = ok && ready && !quiet;
    if (!ok && ready && !failed) say('netBad');
    failed = !ok;
    ready = true;
    set({ ...next });
    if (tell) tellChanges(before, next);
    if (again) {
      again = false;
      return load();
    }
  })();
  return loading;
}

let soon: ReturnType<typeof setTimeout> | undefined;
const refresh = () => (clearTimeout(soon), (soon = setTimeout(() => void load(), 400)));
setInterval(() => document.visibilityState === 'visible' && refresh(), 60_000);
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && refresh());
addEventListener('online', refresh);

let channel: ReturnType<typeof db.channel> | null = null;
function followSession(s: Session | null): Promise<void> {
  const next = s?.user.id ?? null;
  if (next === uid && ready) return Promise.resolve();
  if (next !== uid && channel) void db.removeChannel(channel), (channel = null);
  uid = next;
  // the server only sends changes this person may see
  if (uid && !channel)
    channel = db.channel('changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rides' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, refresh)
      .subscribe();
  return load(true);
}
db.auth.getSession().then(({ data }) => followSession(data.session));
db.auth.onAuthStateChange((_e, s) => setTimeout(() => void followSession(s))); // outside the auth callback, as Supabase advises

// ---- writing: one at a time, in order; a refusal reloads and explains ----
let queue: Promise<unknown> = Promise.resolve();
function send(work: () => PromiseLike<{ error: unknown }>, after?: () => void) {
  pending++;
  changes++;
  queue = queue.then(async () => {
    try {
      const { error } = await work();
      if (error) throw error;
      after?.();
    } catch (e) {
      say(messageFor(e));
    }
    pending--;
    if (!pending) await load();
  });
  return queue;
}
const local = (r: Result): Result => {
  if (r.ok) set(r.state);
  else if (r.error !== 'askWoman') say(errorKey[r.error]);
  return r;
};

// ---- account ----
export async function checkCode(code: string) {
  const { data, error } = await db.rpc('check_invite', { code });
  if (error) throw error;
  return data === true;
}
/** Sends a 6-digit code to the email. Returns what went wrong, or null. */
export async function sendCode(email: string): Promise<string | null> {
  const { error } = await db.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: true } });
  if (error && !error.status) throw error; // no connection
  return error ? 'joinEmailBad' : null; // wrong address, or asked again too soon
}
export async function verifyCode(email: string, token: string) {
  const { data, error } = await db.auth.verifyOtp({ email: email.trim(), token: token.trim(), type: 'email' });
  if (error || !data.session) return false;
  await followSession(data.session);
  return true;
}
export async function join(name: string, code = '', phone = '') {
  const { error } = await db.rpc('join_company', { code, display_name: name.trim() });
  if (error) throw error;
  localStorage.setItem(CODE, code.trim().toUpperCase());
  if (phone.trim()) await db.from('contacts').update({ phone: phone.trim() }).eq('id', uid!);
  await load(true);
}
export function patchMe(p: Partial<Person>) {
  if (!state.me) return;
  set({ ...state, me: { ...state.me, ...p } });
  const row: Row = {};
  if ('name' in p) row.name = p.name;
  if ('woman' in p) row.woman = p.woman ?? null;
  if (p.car) (row.car_model = p.car.model), (row.car_color = p.car.color);
  const contact: Row = {};
  if ('phone' in p) contact.phone = p.phone ?? null;
  if (p.car) contact.plate = p.car.plate && p.car.plate !== '[gap]' ? p.car.plate : null;
  if (Object.keys(row).length) void send(() => db.from('profiles').update(row).eq('id', uid!));
  if (Object.keys(contact).length) void send(() => db.from('contacts').update(contact).eq('id', uid!));
}
export const saveCar = (car: Car) => patchMe({ car });
export async function deleteMe() {
  await queue;
  const { error } = await db.rpc('delete_me');
  if (error) return say('netBad');
  localStorage.removeItem(CODE);
  await db.auth.signOut();
  await followSession(null);
}
export async function signOut() {
  await db.auth.signOut();
  await followSession(null);
}
// The demo switches do nothing on the real service.
export const resetAll = () => undefined;
export const setDemo = (_d: Partial<State['demo']>) => undefined;
export const demoDriverCancels = () => false;

// ---- riding ----
export function ask(rideId: string, date: string, stopId: string): Result {
  const r = local(askForSeat(state, rideId, date, stopId, 'me'));
  if (r.ok && r.id) void send(() => db.rpc('ask_seat', { booking: r.id, ride: rideId, d: date, stop: stopId }));
  return r;
}
export function cancelMine(id: string) {
  set(cancelBooking(state, id, 'rider'));
  say('nCancelled');
  void send(() => db.rpc('cancel_booking', { booking: id }));
}
export function leaveRequest(dir: Dir, time: string, stopId: string, date: string) {
  const id = crypto.randomUUID();
  set({ ...state, open: [...state.open.filter((o) => o.riderId !== 'me'), { id, riderId: 'me', dir, time, stopId, date }] });
  void send(() => db.from('open_requests').delete().eq('rider_id', uid!));
  void send(() => db.from('open_requests').insert({ id, company_id: companyId, rider_id: uid, dir, time, stop_id: stopId, date }));
}
export function dropRequest() {
  set({ ...state, open: state.open.filter((o) => o.riderId !== 'me') });
  void send(() => db.from('open_requests').delete().eq('rider_id', uid!));
}
export function message(id: string, key: 'here' | 'late') {
  set({ ...state, bookings: state.bookings.map((b) => (b.id === id ? { ...b, msgs: [...b.msgs, { from: 'me', key }] } : b)) });
  void send(() => db.rpc('send_message', { booking: id, msg: key }));
}

// ---- driving ----
export function post(ride: Omit<Ride, 'id' | 'cancelled'>, _date: string): Result {
  const r = local(postRide(state, ride));
  if (r.ok && r.id) {
    const row = r.state.rides.find((x) => x.id === r.id)!;
    void send(() => db.from('rides').insert({
      id: row.id, company_id: companyId, driver_id: them(row.driverId), dir: row.dir, time: row.time, seats: row.seats, start: row.start,
      pickups: row.pickups, women_only: row.womenOnly, days: row.days, date: row.date,
    }));
  }
  return r;
}
export function accept(id: string) {
  const r = local(acceptBooking(state, id));
  if (r.ok) void send(() => db.rpc('accept_booking', { booking: id }), () => joined(id));
}
export function decline(id: string) {
  set(declineBooking(state, id));
  void send(() => db.rpc('decline_booking', { booking: id }));
}
/** Stops a repeating ride for good. */
export function endRide(rideId: string) {
  const today = nowUB().date;
  set({
    ...state,
    rides: state.rides.map((r) => (r.id === rideId ? { ...r, days: [] } : r)),
    bookings: state.bookings.map((b) => (b.rideId === rideId && b.date >= today && (b.status === 'requested' || b.status === 'accepted') ? { ...b, status: 'cancelled' as const, by: 'driver' as const } : b)),
  });
  say('nCancelled');
  void send(() => db.rpc('end_ride', { ride: rideId }));
}
export function cancelMyRide(rideId: string, date: string) {
  set(cancelRide(state, rideId, date));
  say('nCancelled');
  void send(() => db.rpc('cancel_ride', { ride: rideId, d: date }));
}

// ---- afterwards ----
export function finish(id: string, after?: After) {
  set({ ...state, bookings: state.bookings.map((b) => (b.id === id ? { ...b, status: 'done' as const, after: { ...b.after, ...after } } : b)) });
  void send(() => db.rpc('finish_booking', { booking: id, answers: after ?? {} }));
}
export function report(r: Report) {
  void send(() => db.rpc('report_person', { about_person: them(r.about), why: r.reason, details: r.text }));
}
export function block(id: string) {
  set({ ...state, blocked: [...new Set([...state.blocked, id])] });
  void send(() => db.from('blocks').insert({ blocker: uid, blocked: them(id) }));
}
export const savedCode = () => localStorage.getItem(CODE) ?? '';
export async function answerSurvey(a: SurveyAnswer, code = savedCode()) {
  const { error } = await db.rpc('submit_survey', { code, district: a.district, start: a.start, car: a.car, drive: a.drive, ride: a.ride, why: a.why ?? null });
  if (error) throw error;
  localStorage.setItem(CODE, code.trim().toUpperCase());
}
/** Company totals, for the company contact only. Small groups come back empty. */
export async function companyReport() {
  const { data, error } = await db.rpc('company_report');
  if (error) throw error;
  return data as Row;
}

export function nextDay(_dir: Dir, time: string): string {
  const n = nowUB();
  return departed(n.date, time, n) ? addDays(n.date, 1) : n.date;
}
