// Demo storage: everything lives in this browser. Build B replaces this file with Supabase calls;
// the screens only use the functions exported here.
import { useSyncExternalStore } from 'react';
import { company } from '../company';
import { settings } from '../settings';
import { freshState } from './sample';
import {
  acceptBooking, addDays, askForSeat, cancelBooking, cancelRide, declineBooking, departed, forgetOld, newId, nowUB, person, postRide, waitingFor,
  type Result, type RuleError,
} from './rules';
import type { After, Car, Dir, Person, Report, Ride, State, SurveyAnswer } from './types';

const KEY = 'ub-carpool-demo';
function load(): State {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as State | null;
    const f = freshState();
    if (s && s.v === f.v) return forgetOld(s);
    return f;
  } catch {
    return freshState();
  }
}
export const live: boolean = false;
let state = load();
const subs = new Set<() => void>();
const set = (s: State) => {
  state = s;
  shown = null;
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode: the demo still works until the page closes */
  }
  subs.forEach((f) => f());
};
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));
export const getState = () => state;

/** What the screens see: the stored data, with the demo switches applied. */
let shown: State | null = null;
const view = (): State => {
  if (shown) return shown;
  const mine = (r: Ride) => r.driverId === 'me';
  let rides = state.rides;
  if (state.demo.empty) rides = rides.filter(mine);
  if (state.demo.full) rides = rides.map((r) => (mine(r) ? r : { ...r, seats: 0 }));
  return (shown = { ...state, rides });
};
export const useApp = () => useSyncExternalStore(subscribe, view);
export const isReady = () => true;
export const loadFailed = () => false;
export const retry = () => undefined;

// ---- events: short messages and the moment two lights join ----
export type AppEvent = { type: 'toast'; key: string; name?: string } | { type: 'joined'; bookingId: string };
const hears = new Set<(e: AppEvent) => void>();
export const onEvent = (f: (e: AppEvent) => void) => (hears.add(f), () => void hears.delete(f));
export const say = (key: string, name?: string) => hears.forEach((f) => f({ type: 'toast', key, name }));
const joined = (bookingId: string) => hears.forEach((f) => f({ type: 'joined', bookingId }));
export const errorKey: Record<RuleError, string> = {
  full: 'nFull', outside: 'errOutside', womenOnly: 'errWomen', askWoman: 'errWomen', gone: 'errGone', twice: 'errTwice', own: 'errOwn',
};
const apply = (r: Result): Result => {
  if (r.ok) set(r.state);
  else if (r.error !== 'askWoman') say(errorKey[r.error]);
  return r;
};

// ---- account ----
// The demo accepts its printed sample codes; the live version sends a real code by email.
export const checkCode = async (code: string) => code.trim().toUpperCase() === company.inviteCode;
export const sendCode = async (_email: string): Promise<string | null> => null;
export const verifyCode = async (_email: string, token: string) => token.trim() === '0000';
export const join = async (name: string, _code = '', _phone = '') => set({ ...state, me: { id: 'me', name: name.trim() } });
export const signOut = async (): Promise<void> => undefined;
export const savedCode = () => company.inviteCode;
export const patchMe = (p: Partial<Person>) => state.me && set({ ...state, me: { ...state.me, ...p } });
export const saveCar = (car: Car) => patchMe({ car });
export const deleteMe = () => {
  const { demo, survey } = state;
  set({ ...freshState(), demo, survey });
};
export const resetAll = () => {
  localStorage.removeItem(KEY);
  set(freshState());
};
export const setDemo = (d: Partial<State['demo']>) => set({ ...state, demo: { ...state.demo, ...d } });

// ---- riding ----
/** Demo only: a sample driver answers by themselves after a few seconds. */
function sampleDriverAnswers(id: string) {
  setTimeout(() => {
    const b = state.bookings.find((x) => x.id === id);
    const ride = b && state.rides.find((r) => r.id === b.rideId);
    if (!b || b.status !== 'requested' || !ride || ride.driverId === 'me') return;
    const r = acceptBooking(state, id);
    if (!r.ok) {
      set(declineBooking(state, id));
      return say(errorKey[r.error]);
    }
    set(r.state);
    say('nAccepted', person(state, ride.driverId)?.name);
    joined(id);
  }, settings.demoAnswerMs);
}
state.bookings.filter((b) => b.status === 'requested' && b.riderId === 'me').forEach((b) => sampleDriverAnswers(b.id));

export function ask(rideId: string, date: string, stopId: string): Result {
  const r = apply(state.demo.full ? { ok: false, error: 'full' } : askForSeat(state, rideId, date, stopId, 'me'));
  if (r.ok && r.id) sampleDriverAnswers(r.id);
  return r;
}
export const cancelMine = (id: string) => {
  set(cancelBooking(state, id, 'rider'));
  say('nCancelled');
};
export function leaveRequest(dir: Dir, time: string, stopId: string, date: string) {
  set({ ...state, open: [...state.open.filter((o) => o.riderId !== 'me'), { id: newId('o'), riderId: 'me', dir, time, stopId, date }] });
}
export const dropRequest = () => set({ ...state, open: state.open.filter((o) => o.riderId !== 'me') });
export const message = (id: string, key: 'here' | 'late') =>
  set({ ...state, bookings: state.bookings.map((b) => (b.id === id ? { ...b, msgs: [...b.msgs, { from: 'me', key }] } : b)) });

// ---- driving ----
export function post(ride: Omit<Ride, 'id' | 'cancelled'>, date: string): Result {
  const r = apply(postRide(state, ride));
  if (!r.ok || !r.id) return r;
  // people already waiting on this road ask for a seat straight away
  const id = r.id;
  const waiting = waitingFor(state, ride, date);
  if (waiting.length) {
    setTimeout(() => {
      for (const o of waiting.slice(0, ride.seats)) {
        const a = askForSeat(state, id, date, o.stopId, o.riderId);
        if (a.ok) {
          set({ ...a.state, open: a.state.open.filter((x) => x.id !== o.id) });
          say('nAsked', person(state, o.riderId)?.name);
        }
      }
    }, 1400);
  } else {
    // demo only: someone always turns up, so the owner can show the accept step
    setTimeout(() => {
      const free = state.people.find((p) => !p.car && (!ride.womenOnly || p.woman) && !state.bookings.some((b) => b.riderId === p.id));
      if (!free) return;
      const a = askForSeat(state, id, date, ride.pickups[Math.min(1, ride.pickups.length - 1)], free.id);
      if (a.ok) set(a.state), say('nAsked', free.name);
    }, settings.demoAnswerMs);
  }
  return r;
}
export function accept(id: string) {
  const r = apply(acceptBooking(state, id));
  if (r.ok) joined(id);
}
export const decline = (id: string) => set(declineBooking(state, id));
export const cancelMyRide = (rideId: string, date: string) => {
  set(cancelRide(state, rideId, date));
  say('nCancelled');
};

/** Stops a repeating ride for good. */
export const endRide = (rideId: string) => {
  const today = nowUB().date;
  set({
    ...state,
    rides: state.rides.map((r) => (r.id === rideId ? { ...r, days: [] } : r)),
    bookings: state.bookings.map((b) => (b.rideId === rideId && b.date >= today && (b.status === 'requested' || b.status === 'accepted') ? { ...b, status: 'cancelled' as const, by: 'driver' as const } : b)),
  });
  say('nCancelled');
};

/** Demo switch: the sample driver of my confirmed ride cancels. */
export function demoDriverCancels(): boolean {
  const b = [...state.bookings].reverse().find((x) => x.riderId === 'me' && x.status === 'accepted');
  const ride = b && state.rides.find((r) => r.id === b.rideId);
  if (!b || !ride) return false;
  const name = person(state, ride.driverId)?.name;
  set(cancelRide(state, ride.id, b.date));
  say('nDriverCancelled', name);
  return true;
}

// ---- afterwards ----
export const finish = (id: string, after?: After) =>
  set({ ...state, bookings: state.bookings.map((b) => (b.id === id ? { ...b, status: 'done' as const, after: { ...b.after, ...after } } : b)) });
export const report = (r: Report) => set({ ...state, reports: [...state.reports, r] });
export const block = (id: string) => set({ ...state, blocked: [...new Set([...state.blocked, id])] });
export const answerSurvey = async (a: SurveyAnswer, _code = '') => set({ ...state, survey: [...state.survey, a] });
/** Live only: the company totals come from the server. The demo computes them from sample data on the company page. */
export const companyReport = async (): Promise<Record<string, any>> => ({}); // eslint-disable-line @typescript-eslint/no-explicit-any

/** The next day this service can help with: today until the usual hour has passed, then tomorrow. */
export function nextDay(dir: Dir, time: string): string {
  const n = nowUB();
  return departed(n.date, time, n) ? addDays(n.date, 1) : n.date;
}
