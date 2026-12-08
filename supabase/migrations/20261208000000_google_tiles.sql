-- أماكن Google Places لكل مربع ونوع (دالة nearby-places-google)، بنفس شكل place_tiles. شروط Google: ٣٠ يوم بالكثير.
-- الكتابة من الدالة بس. القراءة للتطبيق عشان «تفاصيل المشوار» (مثل place_tiles).
create table public.google_tiles (
  tile text not null,
  category text not null,
  fetched_at timestamptz not null default now(),
  places jsonb not null default '[]'::jsonb,
  primary key (tile, category)
);
alter table public.google_tiles enable row level security;
create policy "test: page reads" on public.google_tiles for select to anon using (true);
