-- مذكرة العائلة (٣١ ديسمبر ٢٠٢٦). انطبقت في Supabase ١ يناير ٢٠٢٧ باسم `family`، بعد `user_accounts` (تحتاج `account_owner`).
-- قاعدة صاحب المشروع: «ما أبي أحد يتدخل بخصوصية أحد، حتى لو كان من العائلة». فهنا الغرض ومين كتبه ومين رايح له ومين جابه وبأي يوم، وبس:
-- ولا موقع ولا محل بعينه ولا ساعة ولا «متصل الحين». وقت القفل (`held_at`) ووقت الكتابة ما يطلعون من السيرفر، ومين نبهناه أو قال «لا» ما يوصله أصلًا.

create table public.families (
  id uuid primary key default gen_random_uuid(),
  -- بصمة رمز الدخول، ما نحفظ الرمز نفسه. فاضي = ما فيه رمز شغال
  code_hash bytea unique,
  code_until timestamptz,
  created_at timestamptz not null default now()
);

-- عائلة وحدة لكل حساب. `id` للشيل والقبول: رقم الحساب نفسه ما يطلع لأحد
create table public.family_members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  id uuid not null unique default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 20),
  -- كتب الرمز وينتظر صاحب العائلة: ما يشوف شي
  accepted boolean not null default false,
  is_owner boolean not null default false check (accepted or not is_owner),
  joined_at timestamptz not null default now()
);
create index on public.family_members (family_id);
create unique index on public.family_members (family_id) where is_owner;

-- مربوط بالعضو مو بالحساب: اللي يطلع أو ينشال أو يحذف حسابه ينشال اسمه من الأغراض لحاله، وينفك اللي كان عليه
create table public.family_errands (
  family_id uuid not null references public.families (id) on delete cascade,
  -- من الجوال: لو ضاع الرد وأعاد الإضافة ما يتكرر
  id text not null check (char_length(id) between 6 and 40),
  n bigint not null generated always as identity,
  title text not null check (char_length(title) between 1 and 200),
  -- نوع محل أو اسمه. محل بعينه (إحداثيات) ما ينقبل أبد
  target jsonb not null check (jsonb_typeof(target) = 'object' and target ->> 'kind' in ('category', 'brand') and octet_length(target::text) <= 2000),
  deadline timestamptz,
  urgent_until timestamptz,
  added_by uuid references public.family_members (user_id) on delete set null,
  holder uuid references public.family_members (user_id) on delete set null,
  held_at timestamptz,
  done_by uuid references public.family_members (user_id) on delete set null,
  done_on date,
  primary key (family_id, id)
);
create index on public.family_errands (added_by);
create index on public.family_errands (holder);
create index on public.family_errands (done_by);

-- الرموز الغلط: ٦ أرقام تنخمّن بدون حد. `who` بصمة الإيميل مو رقم الحساب، وإلا يحذف حسابه ويسجّل من جديد ويكمل. تنحذف بعد يوم
create table public.family_tries (
  who bytea not null,
  at timestamptz not null default now()
);
create index on public.family_tries (at);

-- لا قراءة ولا كتابة مباشرة أبد: عن طريق الدوال تحت بس
alter table public.families enable row level security;
alter table public.family_members enable row level security;
alter table public.family_errands enable row level security;
alter table public.family_tries enable row level security;
revoke all on public.families, public.family_members, public.family_errands, public.family_tries from anon, authenticated;

-- صاحب العائلة طلع أو حذف حسابه: تروح لأقدم واحد بعده. ما بقى أحد مقبول: تنحذف هي وأغراضها
create function public.family_member_gone() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.families f where f.id = old.family_id for update;
  if not found then return null; end if;
  if old.is_owner then
    update public.family_members set is_owner = true where user_id = (
      select m.user_id from public.family_members m where m.family_id = old.family_id and m.accepted order by m.joined_at, m.id limit 1);
    -- الرمز اللي طلّعه صاحبها القديم ما يبقى شغال بعده
    update public.families set code_hash = null, code_until = null where id = old.family_id;
  end if;
  if not exists (select 1 from public.family_members m where m.family_id = old.family_id and m.accepted) then
    delete from public.families where id = old.family_id;
  end if;
  return null;
end $$;
create trigger family_member_gone after delete on public.family_members
  for each row execute function public.family_member_gone();

-- عضويته المقبولة، أو خطأ. كل دالة تحت تبدأ منها أو من `family_owned`
create function public.family_mine() returns public.family_members
language plpgsql stable security definer set search_path = '' as $$
declare m public.family_members;
begin
  select * into m from public.family_members x where x.user_id = (select public.account_owner()) and x.accepted;
  if not found then raise exception 'no family' using errcode = '42501'; end if;
  return m;
end $$;

create function public.family_owned() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare m public.family_members := public.family_mine();
begin
  if not m.is_owner then raise exception 'not the owner' using errcode = '42501'; end if;
  return m.family_id;
end $$;

-- بدون حروف الاتجاه المخفية: تقلب الكلام اللي جنب الاسم
create function public.family_label(p_name text) returns text
language sql immutable set search_path = '' as $$
  select left(btrim(regexp_replace(regexp_replace(p_name, '[\u200b-\u200f\u202a-\u202e\u2066-\u2069]', '', 'g'), '\s+', ' ', 'g')), 20)
$$;

-- رمز جديد لعائلة، والقديم يوقف. `gen_random_uuid` عشوائية قوية بدون إضافات
create function public.family_code(p_family uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare c text;
begin
  -- رموز منتهية تحجز أرقامها
  update public.families set code_hash = null, code_until = null where code_until < now();
  for i in 1..20 loop
    c := lpad((('x' || left(gen_random_uuid()::text, 8))::bit(32)::bigint % 1000000)::text, 6, '0');
    begin
      update public.families set code_hash = sha256(convert_to(c, 'UTF8')), code_until = now() + interval '24 hours' where id = p_family;
      return c;
    exception when unique_violation then null;
    end;
  end loop;
  raise exception 'no code';
end $$;

-- «سوّ عائلة»: يرجّع رمزها. null = عنده عائلة أو طلب ينتظر
create function public.family_create(p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select public.account_owner()); f uuid;
begin
  if me is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if exists (select 1 from public.family_members m where m.user_id = me) then return null; end if;
  insert into public.families default values returning id into f;
  insert into public.family_members (user_id, family_id, name, accepted, is_owner) values (me, f, public.family_label(p_name), true, true);
  return public.family_code(f);
end $$;

create function public.family_new_code() returns text
language sql security definer set search_path = '' as $$ select public.family_code(public.family_owned()) $$;

-- «عندي رمز»: `ok` = وصل طلبه لصاحبها، وما يشوف شي لين يقبله. `wrong` غلط أو انتهى، `wait` محاولات كثيرة، `full` عشرة، `have` عنده عائلة
create function public.family_join(p_code text, p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select public.account_owner());
  mail text;
  w bytea;
  f uuid;
begin
  if me is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if exists (select 1 from public.family_members m where m.user_id = me) then return 'have'; end if;
  -- «sara+1@» و«sara+2@» نفس الشخص
  select lower(u.email) into mail from auth.users u where u.id = me;
  w := sha256(convert_to(coalesce(regexp_replace(mail, '\+[^@]*@', '@'), me::text), 'UTF8'));
  -- طلبات بنفس اللحظة كانت تتجاوز الحد: وحدة وحدة
  perform pg_advisory_xact_lock(hashtextextended('family_join', 0));
  delete from public.family_tries where at < now() - interval '1 day';
  if (select count(*) from public.family_tries t where t.who = w) >= 10
    or (select count(*) from public.family_tries t where t.at > now() - interval '1 hour') >= 300 then return 'wait'; end if;
  select x.id into f from public.families x where x.code_hash = sha256(convert_to(p_code, 'UTF8')) and x.code_until > now() for update;
  if f is null then
    insert into public.family_tries (who) values (w);
    return 'wrong';
  end if;
  if (select count(*) from public.family_members m where m.family_id = f) >= 10 then return 'full'; end if;
  insert into public.family_members (user_id, family_id, name) values (me, f, public.family_label(p_name));
  return 'ok';
end $$;

-- صاحب العائلة: «اقبل»، أو «لا» و«شيل». اللي ما انقبل أو انشال ما يرجع بنفس الرمز
create function public.family_accept(p_member uuid) returns void
language sql security definer set search_path = '' as $$
  update public.family_members set accepted = true, joined_at = now() where family_id = public.family_owned() and id = p_member and not accepted
$$;

create function public.family_remove(p_member uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare f uuid := public.family_owned();
begin
  update public.families set code_hash = null, code_until = null where id = f;
  delete from public.family_members where family_id = f and id = p_member and not is_owner;
end $$;

-- «اطلع من العائلة»، أو يلغي طلبه وهو ينتظر
create function public.family_leave() returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select public.account_owner());
begin
  if me is null then raise exception 'not signed in' using errcode = '42501'; end if;
  perform 1 from public.families f where f.id = (select m.family_id from public.family_members m where m.user_id = me) for update;
  delete from public.family_members where user_id = me;
end $$;

create function public.family_rename(p_name text) returns void
language sql security definer set search_path = '' as $$
  update public.family_members set name = public.family_label(p_name) where user_id = (select public.account_owner())
$$;

-- القفل: أول «اذهب» ياخذه ساعة، ثم ينفك لحاله
create function public.family_locked(e public.family_errands) returns boolean
language sql stable set search_path = '' as $$ select e.holder is not null and e.held_at > now() - interval '1 hour' $$;

-- كل اللي يشوفه الواحد. `p_tag`: بصمة آخر نسخة عنده، ولو ما تغيّر شي يرجع الرد صغير
create function public.family_list(p_tag text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select public.account_owner());
  m public.family_members;
  out jsonb;
  tag text;
begin
  if me is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select * into m from public.family_members x where x.user_id = me;
  if not found then out := jsonb_build_object('state', 'none');
  elsif not m.accepted then out := jsonb_build_object('state', 'wait', 'name', m.name);
  else
    delete from public.family_tries where at < now() - interval '1 day';
    delete from public.family_errands where family_id = m.family_id and done_on < (now() at time zone 'Asia/Riyadh')::date - 30;
    out := jsonb_build_object(
      'state', 'in', 'name', m.name, 'owner', m.is_owner,
      'code', m.is_owner and exists (select 1 from public.families f where f.id = m.family_id and f.code_until > now()),
      'members', (select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'me', x.user_id = me, 'owner', x.is_owner) order by x.joined_at, x.id)
        from public.family_members x where x.family_id = m.family_id and x.accepted),
      'asking', case when m.is_owner then (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name) order by x.joined_at), '[]')
        from public.family_members x where x.family_id = m.family_id and not x.accepted) else '[]' end,
      'errands', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'id', e.id, 'n', e.n, 'title', e.title, 'target', e.target,
          'deadline', (extract(epoch from e.deadline) * 1000)::bigint,
          'urgent', case when e.urgent_until > now() and e.done_on is null then (extract(epoch from e.urgent_until) * 1000)::bigint end,
          'by', a.name, 'mine', e.added_by = me,
          'held', case when public.family_locked(e) then case when e.holder = me then 'me' else 'other' end end,
          'holder', case when public.family_locked(e) then h.name end,
          'doneOn', e.done_on, 'doneBy', d.name, 'doneMe', case when e.done_on is not null then e.done_by = me end)) order by e.n desc), '[]')
        from public.family_errands e
        left join public.family_members a on a.user_id = e.added_by
        left join public.family_members h on h.user_id = e.holder
        left join public.family_members d on d.user_id = e.done_by
        where e.family_id = m.family_id));
  end if;
  tag := md5(out::text);
  if tag = p_tag then return jsonb_build_object('tag', tag); end if;
  -- `now`: ساعة السيرفر، لأن ساعة الجوال ممكن غلط ومدة «مستعجل» تنحسب منها
  return out || jsonb_build_object('tag', tag, 'now', (extract(epoch from now()) * 1000)::bigint);
end $$;

-- إضافة (`p_new`) أو تعديل. ما ينعدل وهو على غيره، واللي انحذف ما يرجع بتعديل جا متأخر. `p_urgent`: null = مثل ما كان
create function public.family_save(p_id text, p_title text, p_target jsonb, p_deadline bigint, p_urgent boolean, p_new boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.family_members := public.family_mine();
  due timestamptz := to_timestamp(p_deadline / 1000.0);
begin
  if p_new and (select count(*) from public.family_errands e where e.family_id = m.family_id and e.done_on is null) < 200 then
    insert into public.family_errands (family_id, id, title, target, deadline, urgent_until, added_by)
      values (m.family_id, p_id, p_title, p_target, due, case when p_urgent then now() + interval '3 hours' end, m.user_id)
      on conflict do nothing;
    if found then return; end if;
  end if;
  update public.family_errands e set title = p_title, target = p_target, deadline = due,
    urgent_until = case when p_urgent is null then urgent_until when not p_urgent then null when urgent_until > now() then urgent_until else now() + interval '3 hours' end
    where e.family_id = m.family_id and e.id = p_id and e.done_on is null and (e.holder = m.user_id or not public.family_locked(e));
end $$;

-- «اذهب»: يرجّع اللي صارت عليه. ثنين بنفس اللحظة: واحد بس ياخذه
create function public.family_hold(p_ids text[]) returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  m public.family_members := public.family_mine();
  mine text[];
begin
  with won as (
    update public.family_errands e set holder = m.user_id, held_at = now()
      where e.family_id = m.family_id and e.id = any (p_ids) and e.done_on is null and (e.holder = m.user_id or not public.family_locked(e))
      returning e.id)
    select coalesce(array_agg(w.id), '{}') into mine from won w;
  return mine;
end $$;

-- «ما راح أجيبه»، أو ما حصله، أو تجاوز المحل
create function public.family_release(p_ids text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.family_members := public.family_mine();
begin
  update public.family_errands e set holder = null, held_at = null where e.family_id = m.family_id and e.id = any (p_ids) and e.holder = m.user_id;
end $$;

-- انجاب: باسم أول واحد يقول. يقدر يقولها أي واحد حتى لو مقفل على غيره أو انفك منه قبل ساعة. اليوم بس، بدون ساعة
create function public.family_done(p_ids text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.family_members := public.family_mine();
begin
  update public.family_errands e set done_by = m.user_id, done_on = (now() at time zone 'Asia/Riyadh')::date, holder = null, held_at = null, urgent_until = null
    where e.family_id = m.family_id and e.id = any (p_ids) and e.done_on is null;
end $$;

-- علّم عليه بالغلط: يرجع للقائمة
create function public.family_undo(p_ids text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.family_members := public.family_mine();
begin
  update public.family_errands e set done_by = null, done_on = null where e.family_id = m.family_id and e.id = any (p_ids) and e.done_on is not null;
end $$;

-- الحذف للي كتبه ولصاحب العائلة
create function public.family_delete(p_ids text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.family_members := public.family_mine();
begin
  delete from public.family_errands e where e.family_id = m.family_id and e.id = any (p_ids) and (e.added_by = m.user_id or m.is_owner);
end $$;

-- الداخلية ما تنادى من برا، والباقي للي دخل بحسابه بس
revoke all on function public.family_member_gone(), public.family_mine(), public.family_owned(), public.family_label(text), public.family_code(uuid),
  public.family_locked(public.family_errands) from public, anon, authenticated;
revoke all on function public.family_create(text), public.family_new_code(), public.family_join(text, text), public.family_accept(uuid), public.family_remove(uuid),
  public.family_leave(), public.family_rename(text), public.family_list(text), public.family_save(text, text, jsonb, bigint, boolean, boolean),
  public.family_hold(text[]), public.family_release(text[]), public.family_done(text[]), public.family_undo(text[]), public.family_delete(text[]) from public, anon;
grant execute on function public.family_create(text), public.family_new_code(), public.family_join(text, text), public.family_accept(uuid), public.family_remove(uuid),
  public.family_leave(), public.family_rename(text), public.family_list(text), public.family_save(text, text, jsonb, bigint, boolean, boolean),
  public.family_hold(text[]), public.family_release(text[]), public.family_done(text[]), public.family_undo(text[]), public.family_delete(text[]) to authenticated;
