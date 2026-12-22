-- Company carpool: tables, privacy rules and the functions that change rides.
-- Paste this whole file into Supabase: SQL Editor -> New query -> Run. Running it twice is safe.
-- Every rule the app shows is checked here again: the phone app is never trusted.

-- ---------- tables ----------
create table if not exists companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  invite_code text not null unique check (invite_code = upper(invite_code) and length(invite_code) between 4 and 32),
  email_domain text check (email_domain = lower(email_domain) and email_domain not like '%@%') -- e.g. company.mn; empty = any email may join
);

create table if not exists profiles (
  id uuid primary key references auth.users on delete cascade,
  company_id uuid not null references companies on delete cascade,
  name text not null check (length(name) between 1 and 24),
  woman boolean,                      -- null = not asked yet
  car_model text check (length(car_model) <= 40),
  car_color text check (length(car_color) <= 20),
  is_admin boolean not null default false, -- set by hand for the company contact; sees totals only
  created_at timestamptz not null default now()
);

-- Phone and plate live apart, so the rule "only after acceptance" can be enforced on its own.
create table if not exists contacts (
  id uuid primary key references profiles on delete cascade,
  phone text check (length(phone) <= 20),
  plate text check (length(plate) <= 12)
);

-- Pickup points are ids from the app's list of public places. There is no free-text place anywhere.
create table if not exists rides (
  id uuid primary key,
  company_id uuid not null references companies on delete cascade,
  driver_id uuid not null references profiles on delete cascade,
  dir text not null check (dir in ('to', 'from')),
  time text not null check (time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  seats int not null check (seats between 1 and 6),
  start text not null check (start ~ '^[a-z0-9_-]{1,40}$'),
  pickups text[] not null check (cardinality(pickups) between 1 and 5),
  women_only boolean not null default false,
  days int[] check (days <@ array[0,1,2,3,4,5,6]),
  date date,
  cancelled date[] not null default '{}',
  ended boolean not null default false, -- the driver stopped a repeating ride
  created_at timestamptz not null default now(),
  check ((days is null) <> (date is null))
);

create table if not exists bookings (
  id uuid primary key,
  company_id uuid not null references companies on delete cascade,
  ride_id uuid not null references rides on delete cascade,
  date date not null,
  rider_id uuid not null references profiles on delete cascade,
  stop_id text not null,
  status text not null default 'requested' check (status in ('requested', 'accepted', 'declined', 'cancelled', 'done')),
  cancelled_by text check (cancelled_by in ('driver', 'rider')),
  msgs jsonb not null default '[]',
  created_at timestamptz not null default now()
);
create unique index if not exists one_active_booking on bookings (ride_id, date, rider_id) where status in ('requested', 'accepted');

-- Answers after a ride. Each person sees only their own: nobody learns who gave a thumbs down.
create table if not exists feedback (
  booking_id uuid not null references bookings on delete cascade,
  person uuid not null references profiles on delete cascade,
  answers jsonb not null default '{}',
  primary key (booking_id, person)
);

create table if not exists open_requests (
  id uuid primary key,
  company_id uuid not null references companies on delete cascade,
  rider_id uuid not null references profiles on delete cascade,
  dir text not null check (dir in ('to', 'from')),
  time text not null check (time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  stop_id text not null,
  date date,
  created_at timestamptz not null default now()
);

create table if not exists blocks (
  blocker uuid not null references profiles on delete cascade,
  blocked uuid not null references profiles on delete cascade,
  primary key (blocker, blocked)
);

create table if not exists reports (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies on delete cascade,
  reporter uuid references profiles on delete set null,
  about uuid references profiles on delete set null,
  reason text not null check (length(reason) <= 40),
  text text check (length(text) <= 1000),
  created_at timestamptz not null default now()
);

create table if not exists survey_answers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies on delete cascade,
  district text not null check (length(district) <= 40),
  start text check (length(start) <= 5),
  car boolean not null, drive boolean not null, ride boolean not null,
  why text check (length(why) <= 500),
  created_at timestamptz not null default now()
);

-- ---------- helpers ----------
create or replace function my_company() returns uuid language sql stable security definer set search_path = public as
$$ select company_id from profiles where id = auth.uid() $$;

create or replace function i_am_woman() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select woman from profiles where id = auth.uid()), false) $$;

create or replace function ub_now() returns timestamp language sql stable as
$$ select now() at time zone 'Asia/Ulaanbaatar' $$;

create or replace function runs_on(r rides, d date) returns boolean language sql immutable as
$$ select not r.ended and not (d = any(r.cancelled)) and (case when r.date is not null then r.date = d else extract(dow from d)::int = any(r.days) end) $$;

create or replace function departed(d date, t text) returns boolean language sql stable as
$$ select (d + t::time) <= ub_now() $$;

create or replace function seats_taken(ride uuid, d date) returns int language sql stable security definer set search_path = public as
$$ select count(*)::int from bookings where ride_id = ride and date = d and status in ('accepted', 'done') $$;

create or replace function no(code text) returns void language plpgsql as
$$ begin raise exception '%', code using errcode = 'P0001'; end $$;

-- ---------- row rules ----------
alter table companies enable row level security;
alter table profiles enable row level security;
alter table contacts enable row level security;
alter table rides enable row level security;
alter table bookings enable row level security;
alter table feedback enable row level security;
alter table open_requests enable row level security;
alter table blocks enable row level security;
alter table reports enable row level security;
alter table survey_answers enable row level security;

drop policy if exists "own company" on companies;
create policy "own company" on companies for select to authenticated using (id = my_company());

drop policy if exists "coworkers" on profiles;
create policy "coworkers" on profiles for select to authenticated using (company_id = my_company());
drop policy if exists "edit self" on profiles;
create policy "edit self" on profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid() and company_id = my_company());
-- Coworkers see name and car. "Woman" and the company-contact flag stay private (my_details below).
-- Only the person edits their row, and never their company or the contact flag.
revoke all on profiles from anon, authenticated;
grant select (id, company_id, name, car_model, car_color, created_at) on profiles to authenticated;
grant update (name, woman, car_model, car_color) on profiles to authenticated;

-- Phone and plate: yourself, or the other person of a ride that is accepted right now. Hidden again once it is done.
drop policy if exists "after acceptance" on contacts;
create policy "after acceptance" on contacts for select to authenticated using (
  id = auth.uid() or exists (
    select 1 from bookings b join rides r on r.id = b.ride_id
    where b.status = 'accepted'
      and ((b.rider_id = auth.uid() and r.driver_id = contacts.id) or (r.driver_id = auth.uid() and b.rider_id = contacts.id))));
drop policy if exists "write own contact" on contacts;
create policy "write own contact" on contacts for insert to authenticated with check (id = auth.uid());
drop policy if exists "update own contact" on contacts;
create policy "update own contact" on contacts for update to authenticated using (id = auth.uid());

drop policy if exists "company rides" on rides;
create policy "company rides" on rides for select to authenticated using (company_id = my_company());
drop policy if exists "post own ride" on rides;
create policy "post own ride" on rides for insert to authenticated with check (
  driver_id = auth.uid() and company_id = my_company() and cancelled = '{}'
  and not ended and (not women_only or i_am_woman()));
-- Written out in full, because Supabase projects differ in what they allow by default.
revoke all on companies, contacts, rides, bookings, feedback, open_requests, blocks, reports, survey_answers from anon, authenticated;
grant select on companies, contacts, rides, bookings, feedback, open_requests, blocks to authenticated;
grant insert on contacts, rides, open_requests, blocks to authenticated;
grant update (phone, plate) on contacts to authenticated;
grant delete on open_requests, blocks to authenticated;
grant usage on schema public to anon, authenticated;

-- Bookings: only the rider and the driver of that ride. Everyone else sees seat counts only (free_seats below).
drop policy if exists "rider or driver" on bookings;
create policy "rider or driver" on bookings for select to authenticated using (
  rider_id = auth.uid() or exists (select 1 from rides r where r.id = ride_id and r.driver_id = auth.uid()));

drop policy if exists "own answers" on feedback;
create policy "own answers" on feedback for select to authenticated using (person = auth.uid());

drop policy if exists "own requests" on open_requests;
create policy "own requests" on open_requests for all to authenticated using (rider_id = auth.uid()) with check (rider_id = auth.uid() and company_id = my_company());

drop policy if exists "own blocks" on blocks;
create policy "own blocks" on blocks for all to authenticated using (blocker = auth.uid()) with check (blocker = auth.uid());

-- reports and survey answers: written only through functions, never read by ordinary users.

-- ---------- functions the app calls ----------
create or replace function check_invite(code text) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from companies where invite_code = upper(trim(code))) $$;

create or replace function join_company(code text, display_name text, is_woman boolean default null) returns void
language plpgsql security definer set search_path = public as $$
declare c uuid; domain text;
begin
  if auth.uid() is null then perform no('login'); end if;
  select id, email_domain into c, domain from companies where invite_code = upper(trim(code));
  if c is null then perform no('code'); end if;
  if domain is not null and not exists (select 1 from auth.users where id = auth.uid() and split_part(lower(email), '@', 2) = domain) then perform no('domain'); end if;
  insert into profiles (id, company_id, name, woman) values (auth.uid(), c, trim(display_name), is_woman)
    on conflict (id) do update set name = excluded.name;
  insert into contacts (id) values (auth.uid()) on conflict do nothing;
end $$;

create or replace function my_details() returns table (woman boolean, is_admin boolean) language sql stable security definer set search_path = public as
$$ select woman, is_admin from profiles where id = auth.uid() $$;

-- People waiting on a road, for drivers: place and time only, no name.
create or replace function waiting_requests() returns table (dir text, "time" text, stop_id text, date date)
language sql stable security definer set search_path = public as $$
  select o.dir, o.time, o.stop_id, o.date from open_requests o
  where o.company_id = my_company() and o.rider_id <> auth.uid() and (o.date is null or o.date >= ub_now()::date) $$;

-- Seats taken on every ride of my company from today on, so the app can show free seats without seeing who sits there.
create or replace function free_seats() returns table (ride_id uuid, date date, taken int)
language sql stable security definer set search_path = public as $$
  select b.ride_id, b.date, count(*)::int from bookings b
  where b.company_id = my_company() and b.date >= ub_now()::date and b.status in ('accepted', 'done')
  group by b.ride_id, b.date $$;

create or replace function ask_seat(booking uuid, ride uuid, d date, stop text) returns void
language plpgsql security definer set search_path = public as $$
declare r rides; me profiles;
begin
  select * into me from profiles where id = auth.uid();
  if me is null then perform no('login'); end if;
  select * into r from rides where id = ride and company_id = me.company_id for update; -- one ask at a time per ride
  if r is null or not runs_on(r, d) or departed(d, r.time) then perform no('gone'); end if;
  if not (stop = any(r.pickups)) then perform no('outside'); end if;
  if r.driver_id = me.id then perform no('own'); end if;
  if r.women_only and me.woman is null then perform no('askWoman'); end if;
  if r.women_only and not me.woman then perform no('womenOnly'); end if;
  if exists (select 1 from blocks where (blocker = me.id and blocked = r.driver_id) or (blocker = r.driver_id and blocked = me.id)) then perform no('gone'); end if;
  if exists (select 1 from bookings where ride_id = ride and date = d and rider_id = me.id and status in ('requested', 'accepted')) then perform no('twice'); end if;
  if seats_taken(ride, d) >= r.seats then perform no('full'); end if;
  insert into bookings (id, company_id, ride_id, date, rider_id, stop_id) values (booking, me.company_id, ride, d, me.id, stop);
end $$;

-- The seat is counted again inside a lock, so the last seat can only be given once, even if two people tap together.
create or replace function accept_booking(booking uuid) returns void
language plpgsql security definer set search_path = public as $$
declare b bookings; r rides;
begin
  select x.* into r from rides x where x.id = (select ride_id from bookings where id = booking) and x.driver_id = auth.uid() for update;
  select * into b from bookings where id = booking for update; -- read after the lock: the rider may have just cancelled
  if b is null or r is null or b.status <> 'requested' or not runs_on(r, b.date) then perform no('gone'); end if;
  if seats_taken(r.id, b.date) >= r.seats then perform no('full'); end if;
  update bookings set status = 'accepted' where id = booking;
end $$;

create or replace function decline_booking(booking uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update bookings b set status = 'declined' from rides r
  where b.id = booking and r.id = b.ride_id and r.driver_id = auth.uid() and b.status = 'requested';
end $$;

create or replace function cancel_booking(booking uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update bookings set status = 'cancelled', cancelled_by = 'rider'
  where id = booking and rider_id = auth.uid() and status in ('requested', 'accepted');
end $$;

create or replace function cancel_ride(ride uuid, d date) returns void
language plpgsql security definer set search_path = public as $$
begin
  update rides set cancelled = array_append(cancelled, d) where id = ride and driver_id = auth.uid() and not (d = any(cancelled));
  if not found then return; end if;
  update bookings set status = 'cancelled', cancelled_by = 'driver'
  where ride_id = ride and date = d and status in ('requested', 'accepted');
end $$;

-- Stops a repeating ride for good and cancels everyone still to come.
create or replace function end_ride(ride uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update rides set ended = true where id = ride and driver_id = auth.uid();
  if not found then return; end if;
  update bookings set status = 'cancelled', cancelled_by = 'driver'
  where ride_id = ride and date >= ub_now()::date and status in ('requested', 'accepted');
end $$;

create or replace function send_message(booking uuid, msg text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if msg not in ('here', 'late') then perform no('gone'); end if;
  update bookings b set msgs = b.msgs || jsonb_build_array(jsonb_build_object('from', auth.uid(), 'key', msg))
  from rides r where b.id = booking and r.id = b.ride_id and b.status = 'accepted' and auth.uid() in (b.rider_id, r.driver_id);
end $$;

create or replace function finish_booking(booking uuid, answers jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare clean jsonb := jsonb_strip_nulls(jsonb_build_object(
  'happened', answers->'happened',
  'thumbs', case when answers->>'thumbs' in ('up', 'down') then answers->'thumbs' end,
  'alt', case when answers->>'alt' in ('car', 'bus', 'taxi', 'walk') then answers->'alt' end));
begin
  update bookings b set status = 'done'
  from rides r where b.id = booking and r.id = b.ride_id and auth.uid() in (b.rider_id, r.driver_id) and b.status in ('accepted', 'done');
  if not found then return; end if;
  insert into feedback as f (booking_id, person, answers) values (booking, auth.uid(), clean)
    on conflict (booking_id, person) do update set answers = f.answers || excluded.answers;
end $$;

create or replace function report_person(about_person uuid, why text, details text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into reports (company_id, reporter, about, reason, text)
  select my_company(), auth.uid(), about_person, left(why, 40), left(details, 1000) where my_company() is not null;
end $$;

-- The survey can be answered before joining, with the company code.
create or replace function submit_survey(code text, district text, start text, car boolean, drive boolean, ride boolean, why text) returns void
language plpgsql security definer set search_path = public as $$
declare c uuid;
begin
  select id into c from companies where invite_code = upper(trim(code));
  if c is null then perform no('code'); end if;
  insert into survey_answers (company_id, district, start, car, drive, ride, why) values (c, district, start, car, drive, ride, left(why, 500));
end $$;

-- Totals for the company contact. Any number with fewer than 5 people behind it comes back empty (null).
create or replace function company_report() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c uuid; k int := 5; out jsonb;
begin
  select company_id into c from profiles where id = auth.uid() and is_admin;
  if c is null then perform no('admin'); end if;
  with done as (
    select b.*, r.driver_id, r.start as route, f.answers as after from bookings b join rides r on r.id = b.ride_id
    left join feedback f on f.booking_id = b.id and f.person = b.rider_id
    where b.company_id = c and b.status = 'done' and b.date >= ub_now()::date - 28 and coalesce(f.answers->>'happened', 'true') <> 'false'),
  cx as (select * from bookings where company_id = c and status = 'cancelled' and date >= ub_now()::date - 28),
  ns as (select * from open_requests where company_id = c and created_at >= now() - interval '28 days'),
  car as (select * from done where after->>'alt' = 'car'),
  routes as (select route, count(*)::int trips, count(distinct rider_id)::int people from done group by route),
  -- if only one group is small, the next smallest is hidden too, or it could be worked out from the total
  rt as (select *, people >= k and not (count(*) filter (where people < k) over () = 1 and row_number() over (partition by people >= k order by people, route) = 1) as show from routes),
  weeks as (select date_trunc('week', date)::date wk, count(*)::int seats, count(distinct rider_id)::int people from done group by 1),
  sv as (select district, count(*)::int people, count(*) filter (where car)::int car, count(*) filter (where drive)::int drive, count(*) filter (where ride)::int ride from survey_answers where company_id = c group by district),
  sd as (select *, people >= k and not (count(*) filter (where people < k) over () = 1 and row_number() over (partition by people >= k order by people, district) = 1) as show from sv)
  select jsonb_build_object(
    'riders', (select case when count(distinct rider_id) >= k then count(distinct rider_id) end from done),
    'drivers', (select case when count(distinct driver_id) >= k then count(distinct driver_id) end from done),
    'rides', (select case when count(distinct rider_id) >= k then count(distinct (ride_id, date)) end from done),
    'seats', (select case when count(distinct rider_id) >= k then count(*) end from done),
    'noseat', (select case when count(distinct rider_id) >= k then count(*) end from ns),
    'cancelled', (select case when count(distinct rider_id) >= k then count(*) end from cx),
    'carsHome', (select case when count(distinct rider_id) >= k then count(*) end from car),
    'routes', coalesce((select jsonb_agg(jsonb_build_object('area', route, 'trips', trips, 'people', people) order by people desc) from rt where show), '[]'),
    'routesHidden', (select count(*) from rt where not show),
    'weeks', coalesce((select jsonb_agg(jsonb_build_object('week', wk, 'seats', case when people >= k then seats end) order by wk) from weeks), '[]'),
    'survey', jsonb_build_object(
      'all', (select case when sum(people) >= k then sum(people) end from sv),
      'drive', (select case when sum(drive) >= k then sum(drive) end from sv),
      'ride', (select case when sum(ride) >= k then sum(ride) end from sv),
      'shown', coalesce((select jsonb_agg(jsonb_build_object('district', district, 'people', people,
          'car', case when car >= k then car end, 'drive', case when drive >= k then drive end, 'ride', case when ride >= k then ride end)
          order by people desc) from sd where show), '[]'),
      'hidden', (select count(*) from sd where not show))
  ) into out;
  return out;
end $$;

-- Deleting an account removes the person and everything they posted.
create or replace function delete_me() returns void language plpgsql security definer set search_path = public, auth as $$
begin
  delete from auth.users where id = auth.uid();
end $$;

-- Nobody but signed-in users may call the functions; the survey and invite check also work before joining.
revoke all on function ask_seat, accept_booking, decline_booking, cancel_booking, cancel_ride, end_ride, send_message, finish_booking,
  report_person, company_report, delete_me, join_company, free_seats, my_details, waiting_requests from public, anon;
grant execute on function ask_seat, accept_booking, decline_booking, cancel_booking, cancel_ride, end_ride, send_message, finish_booking,
  report_person, company_report, delete_me, join_company, free_seats, my_details, waiting_requests to authenticated;
grant execute on function check_invite, submit_survey to anon, authenticated;

-- ---------- forget old rides after 90 days ----------
create or replace function forget_old() returns void language sql security definer set search_path = public as $$
  delete from bookings where date < ub_now()::date - 90;
  delete from open_requests where created_at < now() - interval '90 days';
  delete from rides where date is not null and date < ub_now()::date - 90;
  update rides set cancelled = array(select x from unnest(cancelled) x where x >= ub_now()::date - 90);
  delete from rides r where r.ended and not exists (select 1 from bookings b where b.ride_id = r.id);
  delete from reports where created_at < now() - interval '90 days';
$$;
revoke all on function forget_old, seats_taken from public, anon, authenticated;
do $$ begin
  create extension if not exists pg_cron;
  perform cron.schedule('forget-old-rides', '0 20 * * *', 'select public.forget_old()'); -- 04:00 in Ulaanbaatar
exception when others then raise notice 'pg_cron not available: run select forget_old(); by hand once a day';
end $$;

-- ---------- live updates ----------
do $$ begin
  alter publication supabase_realtime add table rides, bookings;
exception when others then null;
end $$;

-- ---------- your company ----------
-- Change the name and code, then run these two lines. Give the code only to employees.
-- insert into companies (name, invite_code, email_domain) values ('[gap]', 'CHANGE-ME', null); -- null = any email; or 'company.mn'
-- After you join in the app: update profiles set is_admin = true where id = (select id from auth.users where email = 'contact@company.mn');
