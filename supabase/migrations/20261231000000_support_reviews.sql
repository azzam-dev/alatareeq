-- مراجعة الدعم لبلاغات «مقفل نهائيًا» (٣١ ديسمبر ٢٠٢٦). بموافقة صاحب المشروع.
-- قاعدته: «المحل يبقى موجود، ألين ما يتم الرد من قبل السبورت… السبورت يبقيه أو يشيله». فالبلاغ لحاله ما يشيل شي، والدعم بس يشيل.

-- ١) البلاغ: ملاحظة للدعم، وهل كان عند المحل، والحي عشان يعرفه الدعم
alter table public.closed_reports
  add column note text check (char_length(note) <= 200),
  add column on_site boolean not null default true,
  add column branch text check (char_length(branch) <= 120);

-- ٢) قرار الدعم، واحد لكل محل. closed = ينشال عند الكل، open = يبقى. الاسم والمكان نسخة، عشان القرار يبقى لو انحذف البلاغ
create table public.closed_reviews (
  place_id text primary key check (char_length(place_id) <= 80),
  status text not null check (status in ('closed', 'open')),
  name text check (char_length(name) <= 120),
  branch text check (char_length(branch) <= 120),
  lat double precision,
  lon double precision,
  decided_at timestamptz not null default now(),
  decided_by uuid references auth.users (id) on delete set null
);

-- ٣) مين من الحسابات دعم. ينضاف باليد من لوحة Supabase بس
create table public.support_members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);

-- الجداول الثلاثة: لا قراءة ولا كتابة من برا أبد. التطبيق عن طريق دالة closed-places، والدعم عن طريق الدالتين تحت
alter table public.closed_reviews enable row level security;
alter table public.support_members enable row level security;
revoke all on public.closed_reports, public.closed_reviews, public.support_members from anon, authenticated;

-- ٤) دعم فعلًا: حسابه مضاف، ودخل بكلمة السر ورمز التحقق (aal2). كلمة السر لحالها ما تكفي
create function public.support_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.jwt() ->> 'aal') = 'aal2', false)
    and exists (select 1 from public.support_members m where m.user_id = (select auth.uid()))
$$;
revoke all on function public.support_ok() from public, anon, authenticated;

-- ٥) كل المحلات اللي عليها بلاغ أو قرار. ينتظر = فيه بلاغ بعد آخر قرار «يبقى»، أو ما فيه قرار. بدون رقم الجوال ولا بصمة الشبكة
create function public.support_queue() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.support_ok() then raise exception 'not support' using errcode = '42501'; end if;
  return (
    with per as (
      select c.place_id, max(c.created_at) as last_at,
        (array_agg(c.name order by c.created_at desc) filter (where c.name is not null))[1] as name,
        (array_agg(c.branch order by c.created_at desc) filter (where c.branch is not null))[1] as branch,
        (array_agg(c.lat order by c.created_at desc) filter (where c.lat is not null))[1] as lat,
        (array_agg(c.lon order by c.created_at desc) filter (where c.lon is not null))[1] as lon,
        jsonb_agg(jsonb_build_object('at', c.created_at, 'onSite', c.on_site, 'note', c.note) order by c.created_at desc) as reports
      from public.closed_reports c group by c.place_id
    ), rows as (
      select coalesce(v.place_id, p.place_id) as id, coalesce(p.name, v.name) as name, coalesce(p.branch, v.branch) as branch,
        coalesce(p.lat, v.lat) as lat, coalesce(p.lon, v.lon) as lon, v.decided_at, coalesce(p.reports, '[]'::jsonb) as reports,
        case when v.status = 'closed' then 'closed' when v.status = 'open' and (p.last_at is null or p.last_at <= v.decided_at) then 'open' else 'wait' end as status,
        coalesce(p.last_at, v.decided_at) as at
      from per p full join public.closed_reviews v on v.place_id = p.place_id
    ), top as (select * from rows order by (status = 'wait') desc, at desc limit 500)
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'branch', branch, 'lat', lat, 'lon', lon, 'status', status,
      'decidedAt', decided_at, 'reports', reports) order by at desc), '[]'::jsonb) from top
  );
end $$;
revoke all on function public.support_queue() from public, anon;
grant execute on function public.support_queue() to authenticated;

-- ٦) البلاغ ينحذف بعد ٩٠ يوم من رد الدعم (مكتوبة في سياسة الخصوصية)، والقرار يبقى. دالة closed-places تناديها مع كل طلب قائمة
create function public.purge_answered_reports() returns void
language sql security definer set search_path = '' as $$
  delete from public.closed_reports c using public.closed_reviews v
  where v.place_id = c.place_id and c.created_at <= v.decided_at and v.decided_at < now() - interval '90 days'
$$;
revoke all on function public.purge_answered_reports() from public, anon, authenticated;
grant execute on function public.purge_answered_reports() to service_role;

-- ٧) رد الدعم
create function public.support_decide(p_place text, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.support_ok() then raise exception 'not support' using errcode = '42501'; end if;
  if p_status is null or p_status not in ('closed', 'open') then raise exception 'bad status' using errcode = '22023'; end if;
  update public.closed_reviews set status = p_status, decided_at = now(), decided_by = (select auth.uid()) where place_id = p_place;
  if not found then
    insert into public.closed_reviews (place_id, status, name, branch, lat, lon, decided_by)
    select c.place_id, p_status, c.name, c.branch, c.lat, c.lon, (select auth.uid())
    from public.closed_reports c where c.place_id = p_place order by (c.lat is null), c.created_at desc limit 1;
    if not found then raise exception 'no such place' using errcode = 'P0002'; end if;
  end if;
end $$;
revoke all on function public.support_decide(text, text) from public, anon;
grant execute on function public.support_decide(text, text) to authenticated;
