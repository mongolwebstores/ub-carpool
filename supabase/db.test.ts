// Checks the database rules on this computer, with a small Postgres that runs inside Node (no account needed).
// Supabase's login parts are imitated: auth.uid() reads the id of the person "signed in" for each query.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

const db = new PGlite();
const A = '00000000-0000-4000-8000-00000000000a'; // driver, company 1, man
const W = '00000000-0000-4000-8000-00000000000b'; // rider, company 1, woman
const M = '00000000-0000-4000-8000-00000000000c'; // rider, company 1, man
const X = '00000000-0000-4000-8000-00000000000d'; // other company
const T = '00000000-0000-4000-8000-0000000000f1'; // works at a company that checks the email
const OUT = '00000000-0000-4000-8000-0000000000f2'; // signed in, no company
const ADMIN = '00000000-0000-4000-8000-00000000000e';
const uuid = () => crypto.randomUUID();

/** Runs SQL as a signed-in person, with the same limits as the real app. */
async function as<T = Record<string, unknown>>(who: string | null, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; select set_config('test.uid', '${who ?? ''}', false); set role ${who ? 'authenticated' : 'anon'};`);
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.exec('reset role;');
  }
}
const fails = async (who: string, sql: string, params: unknown[] = []) => {
  try {
    await as(who, sql, params);
  } catch (e) {
    return (e as Error).message;
  }
  return 'no error';
};

let day = ''; // a day the test ride runs
let ride = '';

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated;
    -- Supabase gives these roles table rights by default; the migration then takes away what it must
    grant usage on schema public to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
  `);
  await db.exec(readFileSync(new URL('./migrations/001_init.sql', import.meta.url), 'utf8'));
  // running it twice must be safe
  await db.exec(readFileSync(new URL('./migrations/001_init.sql', import.meta.url), 'utf8'));
  await db.exec(`
    insert into companies (name, invite_code) values ('One', 'ONE-CODE'), ('Two', 'TWO-CODE');
    insert into auth.users values ('${A}','a@x'),('${W}','w@x'),('${M}','m@x'),('${X}','x@x'),('${ADMIN}','boss@x'),('${OUT}','out@gmail.com');
  `);
  day = (await db.query<{ d: string }>(`select to_char(ub_now()::date + 1, 'YYYY-MM-DD') d`)).rows[0].d;
});

describe('joining', () => {
  it('needs the right company code', async () => {
    expect(await fails(A, `select join_company('WRONG', 'Bold')`)).toBe('code');
    expect((await as(null, `select check_invite('one-code') ok`))[0].ok).toBe(true);
    await as(A, `select join_company('one-code', 'Bold', false)`);
    await as(W, `select join_company('ONE-CODE', 'Saraa', true)`);
    await as(M, `select join_company('ONE-CODE', 'Bat', false)`);
    await as(X, `select join_company('TWO-CODE', 'Other', null)`);
    await as(ADMIN, `select join_company('ONE-CODE', 'Boss', null)`);
    await db.exec(`update profiles set is_admin = true where id = '${ADMIN}'`);
    await as(A, `update contacts set phone = '9911-0000', plate = '1234УБА' where id = auth.uid()`);
    expect((await as(A, `select phone from contacts`))[0].phone).toBe('9911-0000');
  });
  it('needs a work email when the company asks for one', async () => {
    await db.exec(`insert into companies (name, invite_code, email_domain) values ('Three', 'THREE-CODE', 'three.mn'); insert into auth.users values ('${T}', 'someone@THREE.mn')`);
    expect(await fails(OUT, `select join_company('THREE-CODE', 'No')`)).toBe('domain');
    await as(T, `select join_company('THREE-CODE', 'Yes')`);
  });
  it('keeps "woman" private from coworkers', async () => {
    expect(await fails(M, `select woman from profiles`)).toMatch(/permission denied/);
    expect((await as(W, `select woman from my_details()`))[0].woman).toBe(true);
  });
  it('cannot make yourself the company contact, or run the cleanup', async () => {
    expect(await fails(M, `update profiles set is_admin = true where id = auth.uid()`)).toMatch(/permission denied/);
    expect(await fails(M, `select forget_old()`)).toMatch(/permission denied/);
    expect((await db.query<{ a: boolean }>(`select is_admin a from profiles where id = '${M}'`)).rows[0].a).toBe(false);
  });
});

describe('companies stay apart', () => {
  it('shows only coworkers and their rides', async () => {
    ride = uuid();
    await as(A, `insert into rides (id, company_id, driver_id, dir, time, seats, start, pickups, date) values ($1, my_company(), auth.uid(), 'to', '12:00', 1, 's105', '{s105,ogooj}', $2)`, [ride, day]);
    expect(await as(X, `select * from rides`)).toHaveLength(0);
    expect(await as(X, `select id from profiles`)).toHaveLength(1);
    expect(await as(W, `select * from rides`)).toHaveLength(1);
  });
  it('a man cannot post a women-only ride', async () => {
    expect(await fails(A, `insert into rides (id, company_id, driver_id, dir, time, seats, start, pickups, women_only, date) values ($1, my_company(), auth.uid(), 'to', '12:00', 1, 's105', '{s105}', true, $2)`, [uuid(), day])).toMatch(/row-level security/);
  });
  it('cannot post a ride for someone else or another company', async () => {
    expect(await fails(W, `insert into rides (id, company_id, driver_id, dir, time, seats, start, pickups, date) values ($1, my_company(), '${A}', 'to', '12:00', 1, 's105', '{s105}', $2)`, [uuid(), day])).toMatch(/row-level security/);
  });
});

describe('seats and privacy', () => {
  const bw = uuid();
  const bm = uuid();
  it('hides phone and plate before acceptance', async () => {
    expect(await fails(X, `select ask_seat($1, $2, $3, 's105')`, [uuid(), ride, day])).toBe('login'.replace('login', 'gone')); // other company: ride not found
    await as(W, `select ask_seat($1, $2, $3, 's105')`, [bw, ride, day]);
    await as(M, `select ask_seat($1, $2, $3, 'ogooj')`, [bm, ride, day]);
    expect(await fails(W, `select ask_seat($1, $2, $3, 's105')`, [uuid(), ride, day])).toBe('twice');
    expect(await as(W, `select * from contacts where id = '${A}'`)).toHaveLength(0);
  });
  it('lets riders see only their own booking, and others only the seat count', async () => {
    expect(await as(W, `select * from bookings`)).toHaveLength(1);
    expect(await as(A, `select * from bookings`)).toHaveLength(2);
    expect(await fails(W, `insert into bookings (id, company_id, ride_id, date, rider_id, stop_id, status) values ($1, my_company(), $2, $3, auth.uid(), 's105', 'accepted')`, [uuid(), ride, day])).toMatch(/row-level security|permission denied/);
  });
  it('gives the last seat only once', async () => {
    expect(await fails(W, `select accept_booking($1)`, [bw])).toBe('gone'); // only the driver accepts
    await as(A, `select accept_booking($1)`, [bw]);
    expect(await fails(A, `select accept_booking($1)`, [bm])).toBe('full');
    expect((await as(M, `select taken from free_seats() where ride_id = $1`, [ride]))[0].taken).toBe(1);
    expect(await fails(M, `select ask_seat($1, $2, $3, 'ogooj')`, [uuid(), ride, day])).toBe('twice');
  });
  it('shows phone and plate to the two people only, and hides them after the ride', async () => {
    expect((await as(W, `select plate from contacts where id = '${A}'`))[0].plate).toBe('1234УБА');
    expect(await as(M, `select * from contacts where id = '${A}'`)).toHaveLength(0);
    expect(await as(A, `select * from contacts where id = '${W}'`)).toHaveLength(1);
    await as(W, `select send_message($1, 'here')`, [bw]);
    await as(M, `select send_message($1, 'here')`, [bw]); // not theirs: ignored
    expect((await as(A, `select msgs from bookings where id = $1`, [bw]))[0].msgs).toHaveLength(1);
    await as(W, `select finish_booking($1, '{"happened":true,"alt":"car","thumbs":"up","junk":1}')`, [bw]);
    expect(await as(W, `select * from contacts where id = '${A}'`)).toHaveLength(0);
    expect((await as(W, `select answers from feedback where booking_id = $1`, [bw]))[0].answers).toEqual({ happened: true, alt: 'car', thumbs: 'up' });
    expect(await as(A, `select * from feedback`)).toHaveLength(0); // the driver never sees the rider's answers
  });
});

describe('women-only rides, blocking, cancelling', () => {
  const wr = uuid();
  it('refuses men on a women-only ride', async () => {
    await as(W, `insert into rides (id, company_id, driver_id, dir, time, seats, start, pickups, women_only, days) values ($1, my_company(), auth.uid(), 'from', '18:00', 3, 's105', '{s105}', true, '{0,1,2,3,4,5,6}')`, [wr]);
    expect(await fails(M, `select ask_seat($1, $2, $3, 's105')`, [uuid(), wr, day])).toBe('womenOnly');
    expect(await fails(ADMIN, `select ask_seat($1, $2, $3, 's105')`, [uuid(), wr, day])).toBe('askWoman');
  });
  it('a blocked person cannot ask again', async () => {
    const r2 = uuid();
    await as(A, `insert into rides (id, company_id, driver_id, dir, time, seats, start, pickups, days) values ($1, my_company(), auth.uid(), 'from', '18:30', 3, 's105', '{s105}', '{0,1,2,3,4,5,6}')`, [r2]);
    await as(A, `insert into blocks values (auth.uid(), '${M}')`);
    expect(await fails(M, `select ask_seat($1, $2, $3, 's105')`, [uuid(), r2, day])).toBe('gone');
    expect(await as(M, `select * from blocks`)).toHaveLength(0); // M never learns who blocked them
  });
  it('the driver cancelling a day cancels its riders', async () => {
    const r3 = uuid();
    const b = uuid();
    await as(A, `insert into rides (id, company_id, driver_id, dir, time, seats, start, pickups, days) values ($1, my_company(), auth.uid(), 'to', '08:00', 2, 's105', '{s105}', '{0,1,2,3,4,5,6}')`, [r3]);
    await as(W, `select ask_seat($1, $2, $3, 's105')`, [b, r3, day]);
    await as(W, `select cancel_ride($1, $2)`, [r3, day]); // not her ride: nothing happens
    expect((await as(W, `select status from bookings where id = $1`, [b]))[0].status).toBe('requested');
    await as(A, `select cancel_ride($1, $2)`, [r3, day]);
    expect((await as(W, `select status, cancelled_by from bookings where id = $1`, [b]))[0]).toEqual({ status: 'cancelled', cancelled_by: 'driver' });
    expect(await fails(W, `select ask_seat($1, $2, $3, 's105')`, [uuid(), r3, day])).toBe('gone');
  });
  it('a cancelled request can no longer be accepted', async () => {
    const [r4, b4] = [uuid(), uuid()];
    await as(A, `insert into rides (id, company_id, driver_id, dir, time, seats, start, pickups, days) values ($1, my_company(), auth.uid(), 'to', '09:00', 2, 's105', '{s105}', '{0,1,2,3,4,5,6}')`, [r4]);
    await as(W, `select ask_seat($1, $2, $3, 's105')`, [b4, r4, day]);
    await as(W, `select cancel_booking($1)`, [b4]);
    expect(await fails(A, `select accept_booking($1)`, [b4])).toBe('gone');
    const b5 = uuid();
    await as(W, `select ask_seat($1, $2, $3, 's105')`, [b5, r4, day]);
    await as(A, `select end_ride($1)`, [r4]); // the driver stops repeating
    expect((await as(W, `select status from bookings where id = $1`, [b5]))[0].status).toBe('cancelled');
    expect(await fails(W, `select ask_seat($1, $2, $3, 's105')`, [uuid(), r4, day])).toBe('gone');
  });
  it('drivers see waiting places without names', async () => {
    await as(M, `insert into open_requests (id, company_id, rider_id, dir, time, stop_id, date) values ($1, my_company(), auth.uid(), 'to', '08:00', 's105', $2)`, [uuid(), day]);
    expect(await as(W, `select * from open_requests`)).toHaveLength(0);
    expect(Object.keys((await as(W, `select * from waiting_requests()`))[0]).sort()).toEqual(['date', 'dir', 'stop_id', 'time']);
    expect(await as(X, `select * from waiting_requests()`)).toHaveLength(0);
  });
  it('a ride that already left cannot be asked for', async () => {
    const old = uuid();
    await as(A, `insert into rides (id, company_id, driver_id, dir, time, seats, start, pickups, date) values ($1, my_company(), auth.uid(), 'to', '00:00', 2, 's105', '{s105}', ub_now()::date)`, [old]);
    expect(await fails(W, `select ask_seat($1, $2, ub_now()::date, 's105')`, [uuid(), old])).toBe('gone');
  });
});

describe('company totals and survey', () => {
  it('only the company contact sees totals, and small groups are empty', async () => {
    expect(await fails(A, `select company_report()`)).toBe('admin');
    const rep = (await as(ADMIN, `select company_report() r`))[0].r as Record<string, unknown>;
    expect(rep.riders).toBeNull(); // one rider is fewer than five
    expect(rep.routes).toEqual([]);
    expect(rep.routesHidden).toBe(1);
  });
  it('the survey works before joining, with the code', async () => {
    expect(await fails(null as unknown as string, `select submit_survey('nope', 'Баянгол', '08:00', true, true, false, null)`)).toBe('code');
    for (let i = 0; i < 6; i++) await as(null, `select submit_survey('one-code', 'Баянгол', '08:00', true, $1, true, null)`, [i < 2]);
    expect(await fails(A, `select * from survey_answers`)).toMatch(/permission denied/); // nobody can read answers directly
    const s = ((await as(ADMIN, `select company_report() r`))[0].r as { survey: { all: number; drive: number | null; ride: number } }).survey;
    expect(s.all).toBe(6);
    expect(s.drive).toBeNull(); // only two would drive
    expect(s.ride).toBe(6);
  });
});

describe('leaving', () => {
  it('deleting an account removes the person and their rides', async () => {
    await as(A, `select delete_me()`);
    expect((await db.query(`select * from profiles where id = '${A}'`)).rows).toHaveLength(0);
    expect((await db.query(`select * from rides where driver_id = '${A}'`)).rows).toHaveLength(0);
    expect((await db.query(`select * from contacts where id = '${A}'`)).rows).toHaveLength(0);
  });
});
