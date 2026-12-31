-- رسائل الدعم: سؤال ومشكلة واقتراح وغيرها، والدعم يرد (٣١ ديسمبر ٢٠٢٦). ما انطبقت: تنتظر موافقة صاحب المشروع.
-- صاحب المشروع: «أبي صفحة الدعم تكون كاملة بكل أنواع الدعم». بلاغ المحل المقفل يبقى مثل ما هو (`support_reviews`).

-- ١) المحادثة. صاحبها جوال بدون حساب: عنده مفتاح عشوائي طويل، وهنا بصمته بس. اللي ما عنده المفتاح ما يوصل لها
create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  owner text not null check (char_length(owner) = 64),
  kind text not null check (kind in ('question', 'problem', 'idea', 'other')),
  -- wait = تنتظر الدعم، answered = انرد عليها، done = خلصت بدون رد
  status text not null default 'wait' check (status in ('wait', 'answered', 'done')),
  -- نسخة التطبيق ونوع الجوال، مع «مشكلة» بس
  about text check (char_length(about) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index support_tickets_owner on public.support_tickets (owner);

-- ٢) كلامها. id من الجوال: لو انقطع النت وأعاد الإرسال ما تنكتب مرتين
create table public.support_messages (
  id uuid primary key,
  ticket_id uuid not null references public.support_tickets (id) on delete cascade,
  from_support boolean not null,
  body text not null check (char_length(body) between 1 and 1000),
  -- بصمة الشبكة للحد باليوم، مثل البلاغات. رد الدعم بدونها
  ip_hash text,
  at timestamptz not null default now()
);
create index support_messages_ticket on public.support_messages (ticket_id, at);
create index support_messages_at on public.support_messages (at) where not from_support;

alter table public.support_tickets enable row level security;
alter table public.support_messages enable row level security;
revoke all on public.support_tickets, public.support_messages from anon, authenticated;

-- ٣) رسالة من الجوال، جديدة أو تكملة. دالة `support-messages` بس تناديها، بعد ما تحسب البصمات
create function public.support_send(p_owner text, p_net text, p_id uuid, p_ticket uuid, p_kind text, p_body text, p_about text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare t uuid := p_ticket;
begin
  -- وصلت قبل، والرد هو اللي ضاع
  select m.ticket_id into t from public.support_messages m join public.support_tickets k on k.id = m.ticket_id where m.id = p_id and k.owner = p_owner;
  if found then return t; end if;
  t := p_ticket;
  if (select count(*) from public.support_messages m join public.support_tickets k on k.id = m.ticket_id
        where k.owner = p_owner and not m.from_support and m.at > now() - interval '1 day') >= 20
    or (select count(*) from public.support_messages m where m.ip_hash = p_net and m.at > now() - interval '1 day') >= 60
    or (select count(*) from public.support_messages m where not m.from_support and m.at > now() - interval '1 day') >= 2000
  then raise exception 'too many' using errcode = 'P0001'; end if;
  if t is null then
    insert into public.support_tickets (owner, kind, about) values (p_owner, p_kind, p_about) returning id into t;
  else
    update public.support_tickets set status = 'wait', updated_at = now() where id = t and owner = p_owner;
    if not found then raise exception 'no such ticket' using errcode = 'P0002'; end if;
  end if;
  insert into public.support_messages (id, ticket_id, from_support, body, ip_hash) values (p_id, t, false, p_body, p_net);
  return t;
end $$;

-- ٤) محادثات هالجوال، الأحدث أول
create function public.support_mine(p_owner text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'kind', k.kind, 'status', k.status, 'at', k.updated_at,
    'messages', (select jsonb_agg(jsonb_build_object('support', m.from_support, 'body', m.body, 'at', m.at) order by m.at) from public.support_messages m where m.ticket_id = k.id)
  ) order by k.updated_at desc), '[]'::jsonb) from public.support_tickets k where k.owner = p_owner
$$;

-- ٥) المدد: ٩٠ يوم بعد ما انرد عليها أو خلصت، وسنة لو ما انرد
create function public.purge_support_tickets() returns void
language sql security definer set search_path = '' as $$
  delete from public.support_tickets
  where (status <> 'wait' and updated_at < now() - interval '90 days') or updated_at < now() - interval '1 year'
$$;

-- ٦) صفحة الدعم: كل المحادثات، والرد، وإنهاؤها. كلها تتأكد من `support_ok` (حساب دعم ورمز التحقق)
create function public.support_inbox() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.support_ok() then raise exception 'not support' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'kind', k.kind, 'status', k.status, 'about', k.about, 'at', k.updated_at,
      'messages', (select jsonb_agg(jsonb_build_object('support', m.from_support, 'body', m.body, 'at', m.at) order by m.at) from public.support_messages m where m.ticket_id = k.id)
    -- اللي ينتظر من زمان أول، والباقي الأحدث أول
    ) order by (k.status <> 'wait'), case when k.status = 'wait' then k.updated_at end, k.updated_at desc), '[]'::jsonb)
    from (select * from public.support_tickets order by (status <> 'wait'), updated_at desc limit 500) k);
end $$;

-- `p_seen`: وقت آخر رسالة شافها الدعم. لو كتب المستخدم شي بعدها ما يمشي الرد قبل ما ينشاف
create function public.support_answer(p_ticket uuid, p_id uuid, p_body text, p_seen timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.support_ok() then raise exception 'not support' using errcode = '42501'; end if;
  if exists (select 1 from public.support_messages where id = p_id) then return; end if;
  perform 1 from public.support_tickets where id = p_ticket for update;
  if not found then raise exception 'no such ticket' using errcode = 'P0002'; end if;
  if exists (select 1 from public.support_messages where ticket_id = p_ticket and not from_support and at > p_seen) then
    raise exception 'newer message' using errcode = 'P0003';
  end if;
  if p_body is not null then
    insert into public.support_messages (id, ticket_id, from_support, body) values (p_id, p_ticket, true, p_body);
  end if;
  update public.support_tickets set status = case when p_body is null then 'done' else 'answered' end, updated_at = now() where id = p_ticket;
end $$;

revoke all on function public.support_send(text, text, uuid, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.support_mine(text) from public, anon, authenticated;
revoke all on function public.purge_support_tickets() from public, anon, authenticated;
revoke all on function public.support_inbox() from public, anon;
revoke all on function public.support_answer(uuid, uuid, text, timestamptz) from public, anon;
grant execute on function public.support_send(text, text, uuid, uuid, text, text, text), public.support_mine(text), public.purge_support_tickets() to service_role;
grant execute on function public.support_inbox(), public.support_answer(uuid, uuid, text, timestamptz) to authenticated;
