// TEST ONLY. A stand-in for Supabase on this computer, so two browser windows can share rides without an account.
// It runs the real tables and rules (migrations/001_init.sql) in a small Postgres inside Node. Nothing is saved:
// closing it forgets everything. It sends no email; the code is always 123456. It answers only this computer.
// Not imitated: real emails, instant updates (the page looks again every minute, or when you come back to it).
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const API = 5201;
const SITE = 5200;
const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create schema auth;
  create table auth.users (id uuid primary key, email text unique);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;`);
await db.exec(readFileSync(new URL('./migrations/001_init.sql', import.meta.url), 'utf8'));
await db.exec(`insert into companies (name, invite_code) values ('Test company', 'TEST-CODE')`);

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const session = (user) => {
  const exp = Math.floor(Date.now() / 1000) + 86400;
  return {
    access_token: `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: user.id, email: user.email, role: 'authenticated', exp })}.x`,
    token_type: 'bearer', expires_in: 86400, expires_at: exp, refresh_token: user.id,
    user: { ...user, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
  };
};
const whoIs = (req) => {
  try {
    return JSON.parse(Buffer.from(req.headers.authorization.split('.')[1], 'base64url')).sub ?? null;
  } catch {
    return null;
  }
};
const name = (s) => {
  if (!/^[a-z_]+$/.test(s)) throw new Error('bad name');
  return `"${s}"`;
};
const ops = { eq: '=', gte: '>=' };
function where(q) {
  const args = [];
  const one = (col, rule) => {
    const [op, ...rest] = rule.split('.');
    if (op === 'is') return `${name(col)} is null`;
    args.push(rest.join('.'));
    return `${name(col)}::text ${ops[op]} $${args.length}`;
  };
  const parts = [];
  for (const [k, v] of q) {
    if (k === 'select' || k === 'columns') continue;
    if (k === 'or') parts.push('(' + v.slice(1, -1).split(',').map((x) => one(x.slice(0, x.indexOf('.')), x.slice(x.indexOf('.') + 1))).join(' or ') + ')');
    else parts.push(one(k, v));
  }
  return { sql: parts.length ? ' where ' + parts.join(' and ') : '', args };
}
async function rest(req, path, q, body, uid) {
  const query = async (sql, args = []) => (await db.query(sql, args)).rows;
  const role = uid ? 'authenticated' : 'anon';
  await db.exec('reset role');
  await query(`select set_config('test.uid', $1, false)`, [uid ?? '']);
  if (path[0] === 'rpc') {
    const [info] = await query(`select proretset as set, prorettype::regtype::text as type from pg_proc where proname = $1 and pronamespace = 'public'::regnamespace`, [path[1]]);
    await db.exec(`set role ${role}`);
    const keys = Object.keys(body ?? {});
    const call = `${name(path[1])}(${keys.map((k, i) => `${name(k)} => $${i + 1}`).join(', ')})`;
    const args = keys.map((k) => body[k]);
    if (info.type === 'void') return void (await query(`select ${call}`, args));
    if (info.set) return (await query(`select coalesce(json_agg(row_to_json(t)), '[]') v from ${call} t`, args))[0].v;
    return (await query(`select to_json(${call}) v`, args))[0].v;
  }
  await db.exec(`set role ${role}`);
  const table = name(path[0]);
  const w = where(q);
  if (req.method === 'GET') {
    const cols = (q.get('select') ?? '*') === '*' ? '*' : q.get('select').split(',').map(name).join(',');
    return (await query(`select coalesce(json_agg(row_to_json(t)), '[]') v from (select ${cols} from ${table}${w.sql}) t`, w.args))[0].v;
  }
  if (req.method === 'DELETE') return void (await query(`delete from ${table}${w.sql}`, w.args));
  const cols = Object.keys(body).map(name);
  if (req.method === 'POST') return void (await query(`insert into ${table} (${cols.join(',')}) select ${cols.join(',')} from json_populate_record(null::${table}, $1)`, [body]));
  if (req.method === 'PATCH') return void (await query(`update ${table} set ${cols.map((c, i) => `${c} = $${w.args.length + i + 1}`).join(',')}${w.sql}`, [...w.args, ...Object.values(body)]));
  throw new Error('unknown request');
}

let line = Promise.resolve(); // one request at a time: the small Postgres has one connection
createServer(async (req, res) => {
  const cors = {
    'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, PATCH, DELETE',
    'access-control-allow-headers': req.headers['access-control-request-headers'] ?? '*',
  };
  const send = (code, data) => {
    res.writeHead(code, { ...cors, 'content-type': 'application/json' });
    res.end(data === undefined ? '' : JSON.stringify(data));
  };
  if (req.method === 'OPTIONS') return send(204);
  let raw = '';
  for await (const c of req) raw += c;
  const body = raw ? JSON.parse(raw) : undefined;
  const url = new URL(req.url, 'http://x');
  const path = url.pathname.split('/').filter(Boolean);
  line = line.then(async () => {
    try {
      if (path[0] === 'auth') {
        await db.exec('reset role');
        if (path[2] === 'otp') return send(200, {});
        if (path[2] === 'logout') return send(204);
        if (path[2] === 'verify') {
          if (body.token !== '123456') return send(403, { code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' });
          const email = body.email.toLowerCase();
          await db.query(`insert into auth.users values ($1, $2) on conflict (email) do nothing`, [randomUUID(), email]);
          return send(200, session((await db.query(`select id, email from auth.users where email = $1`, [email])).rows[0]));
        }
        const id = path[2] === 'token' ? body.refresh_token : whoIs(req);
        const user = (await db.query(`select id, email from auth.users where id = $1`, [id])).rows[0];
        if (!user) return send(403, { code: 403, msg: 'no such user' });
        return send(200, path[2] === 'token' ? session(user) : session(user).user);
      }
      if (path[0] === 'rest') {
        const out = await rest(req, path.slice(2), url.searchParams, body, whoIs(req));
        return out === undefined ? send(204) : send(200, out);
      }
      send(404, { message: 'not here' });
    } catch (e) {
      send(e.code === '42501' ? 403 : 400, { message: e.message, code: e.code ?? 'error' });
    }
  });
}).listen(API, '127.0.0.1');

// the site itself, built against this stand-in
process.env.VITE_SUPABASE_URL = `http://127.0.0.1:${API}`;
process.env.VITE_SUPABASE_KEY = 'local-test-key';
const { build, preview } = await import('vite');
await build({ mode: 'live', logLevel: 'warn', build: { outDir: 'dist-test' } });
await preview({ mode: 'live', logLevel: 'warn', build: { outDir: 'dist-test' }, preview: { host: '127.0.0.1', port: SITE, strictPort: true } });
console.log(`\nTest site:  http://127.0.0.1:${SITE}\nCompany code TEST-CODE, any email, email code 123456.\nFor a second person, open the same address in a private window.\n`);
