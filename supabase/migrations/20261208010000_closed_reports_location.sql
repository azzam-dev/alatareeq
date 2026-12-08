-- مكان المحل المبلّغ عنه: رقم المحل يختلف بين TomTom وGoogle، فالتطبيق يطابق بالمكان والاسم (src/core/sameStore.ts).
alter table public.closed_reports add column lat double precision, add column lon double precision;
-- التبليغات القديمة (أرقام TomTom): مكانها من place_tiles
update public.closed_reports c set lat = (x->>'lat')::double precision, lon = (x->>'lon')::double precision
from public.place_tiles t, jsonb_array_elements(t.places) x
where x->>'id' = c.place_id and c.lat is null;
