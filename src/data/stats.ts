// Company totals. Nothing leaves this file unless at least `smallestGroup` people are behind it.
import { settings } from '../settings';
import type { SurveyAnswer } from './types';
import type { Trip } from './sample';

const K = settings.smallestGroup;
export type Total = number | null; // null = hidden, too few people
const total = (value: number, people: Set<string>): Total => (people.size >= K ? value : null);
const who = (t: Trip[], f: (x: Trip) => string = (x) => x.rider) => new Set(t.map(f));

/** Hides small groups. If only one group is hidden, the next smallest is hidden too, so it can't be worked out from the total. */
export function hideSmall<T extends { people: number }>(rows: T[]): { shown: T[]; hidden: number } {
  const sorted = [...rows].sort((a, b) => b.people - a.people);
  const shown = sorted.filter((r) => r.people >= K);
  let hidden = sorted.length - shown.length;
  if (hidden === 1 && shown.length) shown.pop(), hidden++;
  return { shown, hidden };
}
export function companyTotals(trips: Trip[]) {
  const done = trips.filter((t) => t.status === 'done');
  const cancelled = trips.filter((t) => t.status === 'cancelled');
  const noseat = trips.filter((t) => t.status === 'noseat');
  const byCar = done.filter((t) => t.alt === 'car');
  const drivers = who(done, (t) => t.driver);
  const areas = [...new Set(done.map((t) => t.area))].map((area) => {
    const t = done.filter((x) => x.area === area);
    return { area, trips: t.length, people: who(t).size };
  });
  const weeks = [...new Set(trips.map((t) => t.week))].sort().map((week) => {
    const t = done.filter((x) => x.week === week);
    return { week, seats: total(t.length, who(t)) };
  });
  return {
    riders: total(who(done).size, who(done)),
    drivers: total(drivers.size, drivers),
    rides: total(new Set(done.map((t) => t.ride)).size, who(done)),
    seats: total(done.length, who(done)),
    noseat: total(noseat.length, who(noseat)),
    cancelled: total(cancelled.length, who(cancelled)),
    carsHome: total(byCar.length, who(byCar)),
    routes: hideSmall(areas),
    weeks,
  };
}
export function surveyTotals(a: SurveyAnswer[]) {
  const small = (n: number): Total => (n >= K ? n : null);
  const rows = [...new Set(a.map((x) => x.district))].map((district) => {
    const d = a.filter((x) => x.district === district);
    return { district, people: d.length, car: small(d.filter((x) => x.car).length), drive: small(d.filter((x) => x.drive).length), ride: small(d.filter((x) => x.ride).length) };
  });
  return { all: small(a.length), drive: small(a.filter((x) => x.drive).length), ride: small(a.filter((x) => x.ride).length), ...hideSmall(rows) };
}
export const csv = (rows: (string | number | null)[][], hiddenWord: string) =>
  '\ufeff' + rows.map((r) => r.map((c) => `"${String(c ?? hiddenWord).replace(/"/g, '""')}"`).join(',')).join('\r\n');
