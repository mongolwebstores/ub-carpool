// SAMPLE DATA. Every person, car and ride here is made up for the demo.
import type { Person, Ride, State, SurveyAnswer } from './types';
import { stops } from '../lib/geo';

const P = (id: string, name: string, woman: boolean, car?: [string, string]): Person => ({
  id, name, woman, sample: true, phone: `0000-00${id.slice(1).padStart(2, '0')}`,
  ...(car ? { car: { model: car[0], color: car[1], plate: `ЖИШЭЭ-${id.slice(1).padStart(2, '0')}` } } : {}),
});
// colours are keys in the language files
const people: Person[] = [
  P('p1', 'Болд', false, ['Toyota Prius', 'white']),
  P('p2', 'Сараа', true, ['Toyota Aqua', 'blue']),
  P('p3', 'Тэмүүлэн', false, ['Hyundai Sonata', 'silver']),
  P('p4', 'Оюунаа', true, ['Honda Fit', 'red']),
  P('p5', 'Ганаа', false, ['Toyota Land Cruiser', 'black']),
  P('p6', 'Номин', true, ['Toyota Prius', 'silver']),
  P('p7', 'Энхээ', false, ['Kia Sportage', 'white']),
  P('p8', 'Мөнхөө', false, ['Toyota Prius', 'black']),
  P('p9', 'Анужин', true, ['Nissan Leaf', 'white']),
  P('p10', 'Дөлгөөн', false, ['Lexus RX', 'gray']),
  P('p11', 'Билгүүн', false), P('p12', 'Хулан', true), P('p13', 'Тэмүүжин', false),
  P('p14', 'Золзаяа', true), P('p15', 'Өлзий', false), P('p16', 'Уянга', true),
];
const every = [0, 1, 2, 3, 4, 5, 6];
const R = (id: string, d: string, dir: 'to' | 'from', time: string, seats: number, start: string, pickups: string[], womenOnly = false): Ride => ({
  id, driverId: d, dir, time, seats, start, pickups: [start, ...pickups], womenOnly, days: every, date: null, cancelled: [],
});
const rides: Ride[] = [
  R('r1', 'p1', 'to', '07:40', 3, 'ogooj', ['s105', 'bumbugur']),
  R('r2', 'p2', 'to', '07:50', 2, 's67', ['s105']),
  R('r3', 'p3', 'to', '07:30', 4, 'monopol', ['yarmag', 'hunnu']),
  R('r4', 'p4', 'to', '08:00', 2, 'yarmag', ['ynomin', 'hunnu'], true),
  R('r5', 'p5', 'to', '07:45', 4, 'uliastai', ['amgalan', 'officer']),
  R('r6', 'p6', 'to', '08:05', 1, 's79', ['s44', 'officer']),
  R('r7', 'p7', 'to', '07:35', 3, 'haliun', ['emart']),
  R('r8', 'p8', 'to', '07:20', 3, 'orbit', ['s19', 'dragon', 's82']),
  R('r9', 'p9', 'to', '08:10', 3, 'humuun', ['buddha', 'stadium']),
  R('r10', 'p10', 'to', '07:55', 2, 'husel', ['ergune']),
  R('r11', 'p1', 'from', '18:10', 3, 'ogooj', ['s105', 'bumbugur']),
  R('r12', 'p3', 'from', '18:00', 4, 'monopol', ['hunnu', 'yarmag']),
  R('r13', 'p5', 'from', '18:20', 4, 'uliastai', ['officer', 'amgalan']),
  R('r14', 'p7', 'from', '18:05', 2, 'haliun', ['emart']),
  R('r15', 'p2', 'from', '17:50', 2, 's67', ['s105']),
  R('r16', 'p9', 'from', '18:15', 3, 'humuun', ['stadium', 'buddha']),
  R('r17', 'p8', 'from', '18:30', 3, 'orbit', ['s82', 'dragon', 's19']),
  R('r18', 'p10', 'from', '18:10', 2, 'husel', ['ergune']),
];

const seeded = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

export const districts = ['bayanzurkh', 'bayangol', 'sukhbaatar', 'chingeltei', 'songino', 'khanuul', 'other'] as const;
function sampleSurvey(): SurveyAnswer[] {
  const r = seeded(41);
  const counts = [31, 22, 14, 17, 38, 25, 3];
  const starts = ['08:00', '08:30', '09:00'];
  return districts.flatMap((district, i) =>
    Array.from({ length: counts[i] }, () => {
      const car = r() < 0.42;
      return { district, car, start: starts[Math.floor(r() * 3)], drive: car && r() < 0.6, ride: r() < (car ? 0.45 : 0.85) };
    }),
  );
}

export type Trip = { week: number; area: string; rider: string; driver: string; ride: string; status: 'done' | 'cancelled' | 'noseat'; alt?: 'car' | 'bus' | 'taxi' | 'walk' };
/** Four made-up weeks, so the company view has something to count. */
export function sampleTrips(): Trip[] {
  const r = seeded(977);
  const areas = [...new Set(stops.map((s) => s.area.mn))];
  const weight: Record<string, number> = { Баянхошуу: 6, Яармаг: 5, 'Хойд тал': 4, 'Зүүн тал': 3, Улаанхуаран: 2, Зайсан: 1.4, Шархад: 1.2 };
  const pool = areas.flatMap((a) => Array(Math.round((weight[a] ?? 0.4) * 5)).fill(a) as string[]);
  const riders = Array.from({ length: 58 }, (_, i) => ({ id: 'x' + i, area: pool[Math.floor(r() * pool.length)] }));
  const alts = ['bus', 'bus', 'bus', 'car', 'car', 'taxi', 'walk'] as const;
  const out: Trip[] = [];
  for (let week = 0; week < 4; week++)
    for (let day = 0; day < 5; day++)
      for (const x of riders) {
        if (r() > 0.22 + week * 0.09) continue;
        const q = r();
        const driver = `${x.area}-${Math.floor(r() * 2)}`;
        out.push({
          week, area: x.area, rider: x.id, driver, ride: `${driver}-${week}-${day}`,
          status: q < 0.8 ? 'done' : q < 0.88 ? 'cancelled' : 'noseat', alt: alts[Math.floor(r() * alts.length)],
        });
      }
  return out;
}

export const freshState = (): State => ({
  v: 3,
  me: null,
  people,
  rides,
  bookings: [],
  open: [
    { id: 'o1', riderId: 'p11', dir: 'to', time: '07:45', stopId: 's82', date: null },
    { id: 'o2', riderId: 'p12', dir: 'to', time: '07:40', stopId: 'yarmag', date: null },
    { id: 'o3', riderId: 'p13', dir: 'to', time: '07:50', stopId: 'officer', date: null },
    { id: 'o4', riderId: 'p14', dir: 'to', time: '07:45', stopId: 's105', date: null },
    { id: 'o5', riderId: 'p15', dir: 'to', time: '07:40', stopId: 'ergune', date: null },
    { id: 'o6', riderId: 'p16', dir: 'from', time: '18:10', stopId: 'hunnu', date: null },
  ],
  blocked: [],
  reports: [],
  notices: [],
  survey: sampleSurvey(),
  demo: { empty: false, full: false, mapFail: false },
});
