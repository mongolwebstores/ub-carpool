import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { acceptBooking, addDays, askForSeat, cancelBooking, cancelRide, contactVisible, forgetOld, match, minutes, nowUB, postRide, seatsLeft, waitingFor } from './rules';
import { freshState, sampleTrips } from './sample';
import { companyTotals, csv, hideSmall, surveyTotals } from './stats';
import { drive, insideCity, metres, stopById, stops, stopsOnTheWay, toPath, useRoads } from '../lib/geo';
import { company } from '../company';
import { settings } from '../settings';
import type { State } from './types';

const day = addDays(nowUB().date, 1);
const me = { id: 'me', name: 'Туршилт', woman: false };
const start = (): State => ({ ...freshState(), me });
const get = (r: ReturnType<typeof askForSeat>) => { if (!r.ok) throw new Error(r.error); return r; };
beforeAll(() => useRoads(JSON.parse(fs.readFileSync('public/data/roads.json', 'utf8'))));

describe('city limits', () => {
  it('every pickup point and the site are inside Ulaanbaatar', () => {
    for (const s of stops) expect(insideCity(s.at), s.id).toBe(true);
    expect(insideCity(company.site.at)).toBe(true);
  });
  it('rejects points outside', () => {
    for (const p of [[107.33, 47.77], [106.8, 47.65], [116.4, 39.9], [105.0, 47.9], [106.82, 47.65]] as [number, number][]) expect(insideCity(p)).toBe(false);
    expect(askForSeat(start(), 'r1', day, 'beijing', 'me')).toEqual({ ok: false, error: 'outside' });
  });
});
describe('roads', () => {
  it('every start can drive to work without a wild detour, and stays in the city', () => {
    for (const s of stops) {
      const p = drive(s.at, company.site.at);
      expect(p.length, s.id).toBeGreaterThan(2);
      let len = 0;
      for (let i = 1; i < p.length; i++) len += metres(p[i - 1], p[i]);
      expect(len / Math.max(1500, metres(s.at, company.site.at)), s.id).toBeLessThan(2.6);
    }
  });
  it('sample pickups really are on the road the sample driver takes', () => {
    for (const r of freshState().rides) {
      const path = drive(stopById(r.start)!.at, company.site.at);
      for (const id of r.pickups) expect(toPath(stopById(id)!.at, path).m, `${r.id} ${id}`).toBeLessThan(settings.roadReachM + 1);
    }
    expect(stopsOnTheWay('ogooj').length).toBeGreaterThan(1);
  });
});
describe('matching', () => {
  it('only shows the same direction, close time, short walk and a free seat, sorted by walk', () => {
    const m = match(start(), { dir: 'to', time: '07:45', date: day, stopId: 's105' });
    expect(m.length).toBeGreaterThan(1);
    for (const x of m) {
      expect(x.ride.dir).toBe('to');
      expect(Math.abs(minutes(x.ride.time) - minutes('07:45'))).toBeLessThanOrEqual(20);
      expect(x.walk).toBeLessThanOrEqual(10);
      expect(x.left).toBeGreaterThan(0);
    }
    expect([...m].sort((a, b) => a.walk - b.walk || a.gap - b.gap)).toEqual(m);
    expect(match(start(), { dir: 'to', time: '12:00', date: day, stopId: 's67' })).toEqual([]);
  });
  it('hides women-only rides from men and refuses the request', () => {
    expect(match(start(), { dir: 'to', time: '08:00', date: day, stopId: 'yarmag' }).some((x) => x.ride.womenOnly)).toBe(false);
    expect(askForSeat(start(), 'r4', day, 'yarmag', 'me')).toEqual({ ok: false, error: 'womenOnly' });
    expect(askForSeat({ ...start(), me: { id: 'me', name: 'Т' } }, 'r4', day, 'yarmag', 'me')).toEqual({ ok: false, error: 'askWoman' });
    expect(askForSeat(start(), 'r4', day, 'yarmag', 'p12').ok).toBe(true);
  });
  it('waiting riders are offered to a driver on that road', () => {
    const w = waitingFor(start(), { dir: 'to', time: '07:40', pickups: ['ogooj', 's82'], driverId: 'me', womenOnly: false }, day);
    expect(w.map((x) => x.id)).toEqual(['o1']);
  });
});
describe('seats', () => {
  it('two people never get the same last seat', () => {
    let s = start(); // r6 has one seat
    const a = get(askForSeat(s, 'r6', day, 's44', 'me')); s = a.state;
    const b = get(askForSeat(s, 'r6', day, 's44', 'p11')); s = b.state;
    const first = acceptBooking(s, a.id!); expect(first.ok).toBe(true); if (first.ok) s = first.state;
    expect(acceptBooking(s, b.id!)).toEqual({ ok: false, error: 'full' });
    expect(askForSeat(s, 'r6', day, 's44', 'p13')).toEqual({ ok: false, error: 'full' });
    expect(seatsLeft(s, s.rides.find((r) => r.id === 'r6')!, day)).toBe(0);
    s = cancelBooking(s, a.id!, 'rider'); // seat comes back
    expect(acceptBooking(s, b.id!).ok).toBe(true);
  });
  it('a driver cancelling frees everyone and hides contact details', () => {
    let s = start();
    const a = get(askForSeat(s, 'r1', day, 's67', 'me')); s = a.state;
    const ok = acceptBooking(s, a.id!); if (ok.ok) s = ok.state;
    expect(contactVisible(s.bookings[0])).toBe(true);
    s = cancelRide(s, 'r1', day);
    expect(s.bookings[0]).toMatchObject({ status: 'cancelled', by: 'driver' });
    expect(contactVisible(s.bookings[0])).toBe(false);
    expect(match(s, { dir: 'to', time: '07:40', date: day, stopId: 'ogooj' }).some((m) => m.ride.id === 'r1')).toBe(false);
  });
  it('refuses the same request twice, and a women-only ride posted by a man', () => {
    const a = get(askForSeat(start(), 'r1', day, 's67', 'me'));
    expect(askForSeat(a.state, 'r1', day, 's67', 'me')).toEqual({ ok: false, error: 'twice' });
    expect(postRide(start(), { driverId: 'me', dir: 'to', time: '07:40', seats: 3, start: 'ogooj', pickups: ['ogooj'], womenOnly: true, days: null, date: day })).toEqual({ ok: false, error: 'womenOnly' });
  });
  it('forgets rides older than the limit', () => {
    const s = { ...start(), bookings: [{ id: 'b', rideId: 'r1', date: addDays(day, -120), riderId: 'me', stopId: 's67', status: 'done' as const, msgs: [] }] };
    expect(forgetOld(s).bookings).toHaveLength(0);
  });
});
describe('company view', () => {
  it('never shows a group under 5 people', () => {
    const t = companyTotals(sampleTrips());
    for (const r of t.routes.shown) expect(r.people).toBeGreaterThanOrEqual(5);
    expect(t.routes.hidden).not.toBe(1);
    const few = companyTotals(sampleTrips().filter((x) => ['x1', 'x2', 'x3'].includes(x.rider)));
    expect([few.riders, few.seats, few.rides, few.carsHome]).toEqual([null, null, null, null]);
    expect(hideSmall([{ people: 9 }, { people: 7 }, { people: 2 }])).toEqual({ shown: [{ people: 9 }], hidden: 2 });
    const sv = surveyTotals(freshState().survey);
    expect(sv.shown.every((r) => r.people >= 5)).toBe(true);
    expect(csv([['a', null]], '<5')).toBe('\ufeff"a","<5"');
  });
});
