-- Adresse du client, saisie à la création du compte ou dans « Mon compte ».
-- Les coordonnées viennent de la Géoplateforme quand l'adresse est choisie dans les suggestions (vides en saisie libre).
alter table public.profiles
  add column address text check (length(address) <= 300),
  add column address_lat double precision check (address_lat between -90 and 90),
  add column address_lon double precision check (address_lon between -180 and 180);

grant update (address, address_lat, address_lon) on public.profiles to authenticated;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  meta jsonb := new.raw_user_meta_data;
begin
  insert into public.profiles (id, email, full_name, phone, address, address_lat, address_lon)
  values (
    new.id,
    new.email,
    left(coalesce(nullif(meta ->> 'full_name', ''), nullif(meta ->> 'name', '')), 120),
    left(nullif(meta ->> 'phone', ''), 30),
    left(nullif(meta ->> 'address', ''), 300),
    case when jsonb_typeof(meta -> 'address_lat') = 'number' then (meta ->> 'address_lat')::double precision end,
    case when jsonb_typeof(meta -> 'address_lon') = 'number' then (meta ->> 'address_lon')::double precision end
  )
  on conflict (id) do nothing;
  return new;
end $$;
