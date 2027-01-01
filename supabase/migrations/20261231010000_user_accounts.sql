-- حساب المستخدم (٣١ ديسمبر ٢٠٢٦). انطبقت في Supabase ١ يناير ٢٠٢٧ باسم `user_accounts`.
-- صف واحد لكل حساب فيه أغراضه واختياراته (`src/core/accountDoc.ts`). المشاوير وموقعه ووين راح ما تدخل هنا.

create table public.user_data (
  user_id uuid primary key references auth.users (id) on delete cascade,
  doc jsonb not null check (jsonb_typeof(doc) = 'object' and octet_length(doc::text) <= 1000000),
  -- يزيد مع كل حفظ. جوال يحفظ فوق نسخة ما شافها ينرفض، فيقرا ويدمج ويعيد
  version integer not null default 1,
  updated_at timestamptz not null default now()
);

-- لا قراءة ولا كتابة مباشرة أبد: عن طريق الدوال تحت، وكل واحد يوصل صفه بس
alter table public.user_data enable row level security;
revoke all on public.user_data from anon, authenticated;

-- صاحب الطلب، لو دخل بـGoogle (`oauth` في `amr`، وما فيه مزوّد غيره مفتوح). كلمة السر ورمز الإيميل ما ينقبلون (صاحب المشروع ٣١ ديسمبر:
-- «الدخول بس بقوقل»): أي أحد يقدر يفتح حسابًا بإيميل غيره وكلمة سر من عنده قبل ما يسجّل صاحبه، ثم يدخل بها. دخول الدعم له دواله، ما يمر من هنا.
-- طريقة ثانية بعدين (أبل 4.8)؟ تنضاف هنا وفي `mobile/src/services/signInWays.ts`
create function public.account_owner() returns uuid
language sql stable set search_path = '' as $$
  select auth.uid() where auth.jwt() -> 'amr' @> '[{"method": "oauth"}]'::jsonb
$$;
revoke all on function public.account_owner() from public, anon, authenticated;

create function public.my_data() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('doc', d.doc, 'version', d.version) from public.user_data d where d.user_id = (select public.account_owner())
$$;

-- يرجّع رقم النسخة الجديدة، أو null لو جوال ثاني سبقه
create function public.save_my_data(p_doc jsonb, p_version integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select public.account_owner());
  v integer;
begin
  if me is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if p_version = 0 then
    insert into public.user_data (user_id, doc) values (me, p_doc) on conflict (user_id) do nothing returning version into v;
  else
    update public.user_data set doc = p_doc, version = version + 1, updated_at = now()
      where user_id = me and version = p_version returning version into v;
  end if;
  return v;
end $$;

-- «احذف حسابي»: الحساب نفسه وكل اللي مربوط فيه. حساب الدعم ما ينحذف من التطبيق
create function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select public.account_owner());
begin
  if me is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if exists (select 1 from public.support_members m where m.user_id = me) then
    raise exception 'support account' using errcode = '42501';
  end if;
  delete from auth.users where id = me;
end $$;

revoke all on function public.my_data() from public, anon;
revoke all on function public.save_my_data(jsonb, integer) from public, anon;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.my_data(), public.save_my_data(jsonb, integer), public.delete_my_account() to authenticated;
