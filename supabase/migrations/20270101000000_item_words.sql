-- القاموس اللي يكبر: كلمة ما يعرفها قاموس التطبيق وصنّفها Claude Haiku (١ يناير ٢٠٢٧). انطبقت في Supabase نفس اليوم باسم `item_words`.
-- صاحب المشروع: «خله 50 وابي القاموس ينحفظ عشان يستخدم، للبرنامج نفسه».

-- ١) الكلمة ومحلها، وبس. لا مين كتبها ولا الساعة ولا الجملة. دالة `item-place` تكتب فيه، وما أحد يقراه كامل من برا: اللي يسأل عن كلمة يجيه محلها
create table public.item_words (
  word text primary key check (char_length(word) between 2 and 40),
  shops text[] not null check (cardinality(shops) between 1 and 3),
  added_on date not null default (now() at time zone 'Asia/Riyadh')::date
);

-- ٢) عداد اليوم، عشان الرصيد. `who` بصمة الإيميل (لو حذف حسابه وسجّل من جديد ما يبدأ من صفر)، والفاضية مجموع التطبيق كله. ما فيه وش الكلمات
create table public.item_asks (
  day date not null,
  who bytea not null,
  n integer not null,
  primary key (day, who)
);

alter table public.item_words enable row level security;
alter table public.item_asks enable row level security;
revoke all on public.item_words, public.item_asks from anon, authenticated;

-- ٣) اللي نعرفه من الكلمات، ونأخذ من الحد للباقي. `ask`: مسموح نسأل Haiku عن الباقي. الكلمة المعروفة ما تنحسب.
-- تنطلب بدخول المستخدم نفسه، فاللي يناديها مباشرة ما يصرف إلا من حده
create function public.item_words_ask(p_words text[], p_ask boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select public.account_owner());
  today date := (now() at time zone 'Asia/Riyadh')::date;
  mine bytea;
  known jsonb;
  need integer;
  used integer;
begin
  if me is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if p_words is null or cardinality(p_words) not between 1 and 5 then raise exception 'bad words' using errcode = '22023'; end if;
  select coalesce(jsonb_object_agg(w.word, to_jsonb(w.shops)), '{}'::jsonb) into known from public.item_words w where w.word = any (p_words);
  select count(distinct x) into need from unnest(p_words) x where not known ? x;
  if need = 0 or not coalesce(p_ask, false) then return jsonb_build_object('known', known, 'ask', false); end if;

  select sha256(convert_to(lower(u.email), 'UTF8')) into mine from auth.users u where u.id = me;
  if mine is null then return jsonb_build_object('known', known, 'ask', false); end if;
  -- بصمات الأيام اللي راحت ما لها داعي، والمجموع يبقى شهرين
  delete from public.item_asks where (day < today and who <> ''::bytea) or day < today - 62;
  begin
    insert into public.item_asks as a (day, who, n) values (today, mine, need)
      on conflict (day, who) do update set n = a.n + excluded.n returning a.n into used;
    if used > 50 then raise exception 'full' using errcode = 'P0001'; end if;
    insert into public.item_asks as a (day, who, n) values (today, ''::bytea, need)
      on conflict (day, who) do update set n = a.n + excluded.n returning a.n into used;
    if used > 500 or (select sum(a.n) from public.item_asks a where a.who = ''::bytea and a.day > today - 30) > 5000 then
      raise exception 'full' using errcode = 'P0001';
    end if;
  exception when sqlstate 'P0001' then
    -- العد يرجع مثل ما كان
    return jsonb_build_object('known', known, 'ask', false);
  end;
  return jsonb_build_object('known', known, 'ask', true);
end $$;

revoke all on function public.item_words_ask(text[], boolean) from public, anon;
grant execute on function public.item_words_ask(text[], boolean) to authenticated;
