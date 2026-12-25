import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite(), user = '10000000-0000-0000-0000-000000000001', other = '10000000-0000-0000-0000-000000000002', admin = '10000000-0000-0000-0000-000000000003';
try {
  await db.exec(`create schema auth; create role anon; create role authenticated;
    create table auth.users(id uuid primary key); create table public.profiles(id uuid primary key references auth.users, username text);
    create table public.admins(user_id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
    create function public.is_admin() returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.admins where user_id=auth.uid())$$;
    grant usage on schema public,auth to anon,authenticated;
    insert into auth.users values ('${user}'),('${other}'),('${admin}');
    insert into public.profiles values ('${user}','solver'),('${other}','other'),('${admin}','admin');
    insert into public.admins values ('${admin}');`);
  await db.exec(await readFile(new URL('../supabase/migrations/20261223000000_fb_planner_feedback.sql', import.meta.url), 'utf8'));
  await db.exec('set role anon');
  await assert.rejects(db.exec(`select public.fb_planner_feedback_page()`), /permission denied/);
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${user}',false)`);
  await assert.rejects(db.exec('select * from public.fb_planner_feedback'), /permission denied/);
  const submit = (request) => db.query(`select public.submit_fb_planner_feedback($1,$2,$3,$4,$5,$6) as id`, ["R U'", 1, 'too_alien', 'This breaks a triple I can preserve.', { version: 1 }, request]);
  const first = await submit('20000000-0000-0000-0000-000000000001');
  assert.equal((await submit('20000000-0000-0000-0000-000000000001')).rows[0].id, first.rows[0].id, 'retry is idempotent');
  await assert.rejects(db.exec('select public.fb_planner_feedback_page()'), /Administrator access/);
  await assert.rejects(db.exec(`select public.review_fb_planner_feedback('${first.rows[0].id}','dismissed')`), /Administrator access/);
  for (let i = 2; i <= 10; i++) await submit(`20000000-0000-0000-0000-${String(i).padStart(12, '0')}`);
  await assert.rejects(submit('20000000-0000-0000-0000-000000000011'), /Please wait/);
  await db.exec(`select set_config('request.jwt.claim.sub','${other}',false)`);
  await submit('20000000-0000-0000-0000-000000000011');
  await db.exec(`select set_config('request.jwt.claim.sub','${admin}',false)`);
  const page = (await db.query('select public.fb_planner_feedback_page(0,30,\'open\') as data')).rows[0].data;
  assert.equal(page.total, 11); assert.equal(page.reports.length, 11);
  assert.ok(page.reports.every((r) => ['solver','other'].includes(r.username)));
  await db.exec(`select public.review_fb_planner_feedback('${first.rows[0].id}','reviewed')`);
  assert.equal((await db.query('select public.fb_planner_feedback_page(0,30,\'reviewed\') as data')).rows[0].data.total, 1);
  console.log('Feedback DB checks passed: authentication, privacy, admin review, rate limits, idempotency, pagination.');
} finally { await db.close(); }
