create table public.fb_planner_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null,
  scramble text not null check (char_length(scramble) <= 4096),
  level integer not null check (level between 1 and 15),
  kind text not null check (kind in ('too_alien', 'missed_obvious', 'other')),
  description text not null check (char_length(btrim(description)) between 5 and 5000),
  context jsonb not null default '{}' check (jsonb_typeof(context) = 'object' and octet_length(context::text) <= 65536),
  status text not null default 'open' check (status in ('open', 'reviewed', 'dismissed')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id),
  unique (user_id, request_id)
);
create index fb_planner_feedback_queue on public.fb_planner_feedback(status, created_at desc);
create index fb_planner_feedback_rate on public.fb_planner_feedback(user_id, created_at desc);
alter table public.fb_planner_feedback enable row level security;
revoke all on public.fb_planner_feedback from public, anon, authenticated;

create function public.submit_fb_planner_feedback(report_scramble text, report_level integer, report_kind text,
  report_description text, report_context jsonb, report_request_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare previous uuid; submitted uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  perform 1 from public.profiles where id = auth.uid() for update;
  if not found then raise exception 'Choose a username first'; end if;
  select id into previous from public.fb_planner_feedback where user_id = auth.uid() and request_id = report_request_id;
  if previous is not null then return previous; end if;
  if (select count(*) from public.fb_planner_feedback where user_id = auth.uid() and created_at > now() - interval '1 hour') >= 10
    then raise exception 'Please wait before sending another report'; end if;
  insert into public.fb_planner_feedback(user_id, request_id, scramble, level, kind, description, context)
    values(auth.uid(), report_request_id, report_scramble, report_level, report_kind, btrim(report_description), coalesce(report_context, '{}')) returning id into submitted;
  return submitted;
end; $$;

create function public.fb_planner_feedback_page(page_offset integer default 0, page_limit integer default 30, review_status text default 'open')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare reports jsonb; total bigint;
begin
  if not public.is_admin() then raise exception 'Administrator access required'; end if;
  if page_offset < 0 or page_offset > 100000 or page_limit < 1 or page_limit > 100 or review_status not in ('open', 'reviewed', 'dismissed', 'all')
    then raise exception 'Invalid report filter'; end if;
  select count(*) into total from public.fb_planner_feedback where review_status = 'all' or status = review_status;
  select coalesce(jsonb_agg(to_jsonb(row)), '[]'::jsonb) into reports from (
    select r.id, p.username, r.scramble, r.level, r.kind, r.description, r.context, r.status, r.created_at
      from public.fb_planner_feedback r join public.profiles p on p.id = r.user_id
      where review_status = 'all' or r.status = review_status
      order by r.created_at desc, r.id desc offset page_offset limit page_limit
  ) row;
  return jsonb_build_object('reports', reports, 'total', total);
end; $$;

create function public.review_fb_planner_feedback(report_id uuid, next_status text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Administrator access required'; end if;
  if next_status not in ('open', 'reviewed', 'dismissed') then raise exception 'Invalid report status'; end if;
  update public.fb_planner_feedback set status = next_status, reviewed_at = now(), reviewed_by = auth.uid() where id = report_id;
  if not found then raise exception 'Report not found'; end if;
end; $$;
revoke all on function public.submit_fb_planner_feedback(text, integer, text, text, jsonb, uuid),
  public.fb_planner_feedback_page(integer, integer, text), public.review_fb_planner_feedback(uuid, text) from public, anon;
grant execute on function public.submit_fb_planner_feedback(text, integer, text, text, jsonb, uuid),
  public.fb_planner_feedback_page(integer, integer, text), public.review_fb_planner_feedback(uuid, text) to authenticated;
