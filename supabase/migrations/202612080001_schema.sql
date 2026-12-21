-- Click Location 971 : comptes, catalogue, réservations (locations et prestations), abonnements push.
-- Principe : le navigateur ne fait que lire (RLS). Toute écriture sensible passe par une fonction
-- qui vérifie auth.uid() et calcule elle-même les prix (202612080002_functions.sql).

-- ---------------------------------------------------------------- profils
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  full_name text check (length(full_name) <= 120),
  phone text check (length(phone) <= 30),
  role text not null default 'customer' check (role in ('customer', 'admin')),
  created_at timestamptz not null default now()
);

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, full_name, phone)
  values (
    new.id,
    new.email,
    left(coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), nullif(new.raw_user_meta_data ->> 'name', '')), 120),
    left(nullif(new.raw_user_meta_data ->> 'phone', ''), 30)
  )
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create function public.handle_user_email_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end $$;

create trigger on_auth_user_email_changed after update of email on auth.users
  for each row execute function public.handle_user_email_change();

-- Les comptes créés avant cette migration reçoivent aussi leur profil.
insert into public.profiles (id, email, full_name)
select id, email, left(coalesce(raw_user_meta_data ->> 'full_name', raw_user_meta_data ->> 'name'), 120)
from auth.users
on conflict (id) do nothing;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin');
$$;

-- ---------------------------------------------------------------- catalogue
create table public.machines (
  id text primary key,
  name text not null,
  price_cents integer not null check (price_cents >= 0),
  stock integer not null default 1 check (stock >= 0),
  active boolean not null default true,
  position integer not null default 0
);

create table public.options (
  id text primary key,
  name text not null,
  price_cents integer not null check (price_cents >= 0),
  active boolean not null default true,
  position integer not null default 0
);

insert into public.machines (id, name, price_cents, stock, position) values
  ('puzzi', 'Kärcher Puzzi 8/1', 5000, 2, 1),
  ('se', 'Kärcher SE', 3500, 1, 2),
  ('hp-thermique', 'Nettoyeur haute pression thermique', 5000, 1, 3),
  ('hp-electrique', 'Nettoyeur haute pression électrique 150 bars', 4000, 1, 4),
  ('sc4', 'Nettoyeur vapeur Kärcher SC4', 3000, 2, 5),
  ('defonceuse', 'Défonceuse', 4000, 1, 6);

insert into public.options (id, name, price_cents, position) values
  ('manche-puzzi', 'Manche pour Puzzi 8/1', 3000, 1),
  ('perche', 'Perche 8 m', 4000, 2),
  ('rallonge-hp', 'Rallonge haute pression 16 m', 2500, 3),
  ('visseuse', 'Visseuse et brosses', 1200, 4),
  ('produit-shampouineuse', 'Produit shampouineuse supplémentaire', 350, 5),
  ('detachant', 'Produit détachant', 450, 6),
  ('desodorisant', 'Désodorisant', 600, 7),
  ('produit-hp', 'Produit nettoyant haute pression', 1000, 8);

-- ---------------------------------------------------------------- réservations
create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete restrict,
  kind text not null check (kind in ('rental', 'service')),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'completed', 'cancelled')),
  date date not null,
  contact_phone text not null check (length(contact_phone) between 6 and 30),
  -- location
  machine_id text references public.machines (id),
  machine_name text,
  options jsonb not null default '[]'::jsonb,
  -- prestation à domicile
  items text[] not null default '{}',
  address text check (length(address) <= 300),
  details text check (length(details) <= 1000),
  -- paiement ; total_cents vide = prestation en attente de devis
  total_cents integer check (total_cents >= 0),
  payment_method text not null check (payment_method in ('card', 'cash')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'paid', 'refunded')),
  paid_at timestamptz,
  -- une location par carte non payée ne bloque la machine que le temps du paiement
  hold_expires_at timestamptz,
  stripe_session_id text unique,
  stripe_payment_intent text,
  -- rappel de la veille déjà envoyé
  reminded_at timestamptz,
  created_at timestamptz not null default now(),
  check (kind <> 'rental' or (machine_id is not null and total_cents is not null)),
  check (kind <> 'service' or (address is not null and cardinality(items) > 0))
);

create index bookings_user_idx on public.bookings (user_id, date desc);
create index bookings_date_idx on public.bookings (date);
create index bookings_rental_slot_idx on public.bookings (machine_id, date) where kind = 'rental' and status <> 'cancelled';

-- ---------------------------------------------------------------- notifications push
-- Serveur uniquement : l'adresse et les clés permettent d'envoyer un message à un appareil.
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique check (length(endpoint) <= 2048),
  p256dh text not null check (length(p256dh) <= 256),
  auth text not null check (length(auth) <= 64),
  created_at timestamptz not null default now()
);

create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

-- ---------------------------------------------------------------- droits et RLS
alter table public.profiles enable row level security;
alter table public.machines enable row level security;
alter table public.options enable row level security;
alter table public.bookings enable row level security;
alter table public.push_subscriptions enable row level security;

revoke all on public.profiles, public.machines, public.options, public.bookings, public.push_subscriptions
  from public, anon, authenticated;
grant all on public.profiles, public.machines, public.options, public.bookings, public.push_subscriptions
  to service_role;

grant select on public.machines, public.options to anon, authenticated;
grant select on public.profiles, public.bookings to authenticated;
-- Un client ne peut changer que son nom et son téléphone, jamais son rôle.
grant update (full_name, phone) on public.profiles to authenticated;
-- Réservé aux administrateurs par les règles ci-dessous.
grant update (price_cents, stock, active) on public.machines to authenticated;
grant update (price_cents, active) on public.options to authenticated;

create policy "profil : lecture du sien ou admin" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));
create policy "profil : modification du sien" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "machines : lecture" on public.machines for select to anon, authenticated using (true);
create policy "machines : modification admin" on public.machines for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "options : lecture" on public.options for select to anon, authenticated using (true);
create policy "options : modification admin" on public.options for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "réservations : les siennes ou admin" on public.bookings for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
