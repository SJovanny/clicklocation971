-- Codes promo et programme de fidélité (modelé sur Fresh Tea'M, adapté aux réservations de Click Location 971).
--
--   codes promo   : l'administrateur crée des codes (pourcentage ou montant fixe, dates, minimum, plafond, limite d'usage) ;
--                   le client en saisit un en réservant. Un code = une réservation. La remise est calculée par la base.
--   points        : 1 point par euro réglé (taux modifiable). Crédités quand la réservation passe « payée » (carte ou espèces),
--                   retirés si elle est remboursée, rétablis si le remboursement est annulé. Un trigger s'en charge, quel que soit
--                   le chemin du paiement (webhook Stripe, retour de paiement, encaissement sur place).
--   récompenses   : le client échange ses points contre un bon personnel à usage unique (code FID-…).
--   N-ième résa   : tous les N paiements, le client reçoit un bon personnel de X % pour la réservation suivante
--                   (code BON-…, désactivé par défaut : pourcentage à 0).
--   total_cents   : reste le montant à régler (Stripe, factures, statistiques le lisent déjà) ; il vaut subtotal_cents - discount_cents.

-- ---------------------------------------------------------------- solde de points
alter table public.profiles
  add column loyalty_points_balance integer not null default 0 check (loyalty_points_balance >= 0);
-- Le solde ne bouge que par les fonctions ci-dessous : le droit de modification des profils ne couvre pas cette colonne.

-- ---------------------------------------------------------------- réglages du programme (une seule ligne)
create table public.loyalty_settings (
  singleton boolean primary key default true check (singleton),
  points_per_euro numeric(6, 2) not null default 1 check (points_per_euro between 0 and 100),
  discount_every integer not null default 10 check (discount_every between 2 and 100),
  discount_percent integer not null default 0 check (discount_percent between 0 and 100),
  updated_at timestamptz not null default now()
);
insert into public.loyalty_settings default values;

-- ---------------------------------------------------------------- codes promo
create table public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^[A-Z0-9_-]{3,32}$'),
  description text check (description is null or length(description) <= 200),
  discount_type text not null check (discount_type in ('percent', 'fixed')),
  -- pourcentage entier, ou montant en centimes
  discount_value integer not null check (discount_value > 0),
  min_order_cents integer not null default 0 check (min_order_cents >= 0),
  max_discount_cents integer check (max_discount_cents is null or max_discount_cents > 0),
  starts_at timestamptz,
  expires_at timestamptz,
  usage_limit integer check (usage_limit is null or usage_limit > 0),
  is_active boolean not null default true,
  -- bon personnel : seul son propriétaire peut l'utiliser (il ressemble à un code inconnu pour les autres)
  user_id uuid references public.profiles (id) on delete cascade,
  source text check (source in ('reward', 'nth_booking')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint coupons_percent_valid check (discount_type <> 'percent' or discount_value between 1 and 100),
  constraint coupons_fixed_valid check (discount_type <> 'fixed' or discount_value <= 100000),
  constraint coupons_dates_valid check (starts_at is null or expires_at is null or expires_at > starts_at)
);
create unique index coupons_code_key on public.coupons (code);
create index coupons_user_idx on public.coupons (user_id) where user_id is not null;

-- ---------------------------------------------------------------- récompenses échangeables contre des points
create table public.loyalty_rewards (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 2 and 80),
  points_cost integer not null check (points_cost between 1 and 100000),
  discount_type text not null check (discount_type in ('percent', 'fixed')),
  discount_value integer not null check (discount_value > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint loyalty_rewards_percent_valid check (discount_type <> 'percent' or discount_value between 1 and 100),
  constraint loyalty_rewards_fixed_valid check (discount_type <> 'fixed' or discount_value <= 100000)
);

-- Programme de départ : environ 5 % du montant dépensé redonné en remise (modifiable dans l'administration).
insert into public.loyalty_rewards (name, points_cost, discount_type, discount_value) values
  ('5 € de réduction', 100, 'fixed', 500),
  ('10 € de réduction', 200, 'fixed', 1000);

-- ---------------------------------------------------------------- journal des points
create table public.loyalty_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  booking_id uuid references public.bookings (id) on delete set null,
  type text not null check (type in ('earn', 'redeem', 'refund', 'adjustment')),
  points integer not null check (points <> 0),
  balance_after integer not null check (balance_after >= 0),
  description text not null check (length(description) between 1 and 200),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index loyalty_ledger_user_idx on public.loyalty_ledger (user_id, created_at desc);
-- Une réservation ne rapporte des points qu'une fois, quel que soit le nombre de fois où son paiement est relu.
create unique index loyalty_ledger_earn_key on public.loyalty_ledger (booking_id) where type = 'earn' and booking_id is not null;

-- ---------------------------------------------------------------- réservations : remise appliquée
alter table public.bookings
  add column subtotal_cents integer check (subtotal_cents >= 0),
  add column discount_cents integer not null default 0 check (discount_cents >= 0),
  add column coupon_id uuid references public.coupons (id) on delete restrict,
  -- copie du code : le client ne peut pas lire les codes de l'administrateur, et le code peut être renommé
  add column coupon_code text;

-- Les réservations existantes n'ont pas de remise : leur sous-total est leur total.
update public.bookings set subtotal_cents = total_cents where total_cents is not null;

alter table public.bookings add constraint bookings_amounts_check
  check (subtotal_cents is null or (total_cents is not null and discount_cents <= subtotal_cents and total_cents = subtotal_cents - discount_cents));
create index bookings_coupon_idx on public.bookings (coupon_id) where coupon_id is not null;

-- ---------------------------------------------------------------- droits et RLS
alter table public.loyalty_settings enable row level security;
alter table public.coupons enable row level security;
alter table public.loyalty_rewards enable row level security;
alter table public.loyalty_ledger enable row level security;

revoke all on public.loyalty_settings, public.coupons, public.loyalty_rewards, public.loyalty_ledger
  from public, anon, authenticated;
grant all on public.loyalty_settings, public.coupons, public.loyalty_rewards, public.loyalty_ledger to service_role;

-- Le programme est public : un visiteur le voit avant de créer un compte. Seuls les administrateurs le modifient.
grant select on public.loyalty_settings, public.loyalty_rewards to anon, authenticated;
grant update (points_per_euro, discount_every, discount_percent, updated_at) on public.loyalty_settings to authenticated;
grant insert, update, delete on public.loyalty_rewards to authenticated;
grant select, insert, update, delete on public.coupons to authenticated;
grant select on public.loyalty_ledger to authenticated;

create policy "fidélité : lecture des réglages" on public.loyalty_settings for select to anon, authenticated using (true);
create policy "fidélité : réglages admin" on public.loyalty_settings for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "récompenses : actives pour tous" on public.loyalty_rewards for select to anon, authenticated using (is_active);
create policy "récompenses : gestion admin" on public.loyalty_rewards for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "codes : gestion admin" on public.coupons for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "codes : ses bons personnels" on public.coupons for select to authenticated
  using (user_id = (select auth.uid()));

create policy "points : les siens ou admin" on public.loyalty_ledger for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

-- ---------------------------------------------------------------- évaluation d'un code
-- Utilisations qui comptent pour la limite : une réservation annulée, ou une carte jamais payée dont les 35 minutes
-- sont écoulées, ne retient plus rien (comme pour le stock). `p_ignore` : la réservation en cours de calcul elle-même.
create function public.coupon_uses(p_coupon uuid, p_ignore uuid default null) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.bookings b
  where b.coupon_id = p_coupon
    and (p_ignore is null or b.id <> p_ignore)
    and (b.payment_status in ('paid', 'refunded')
         or (b.status <> 'cancelled'
             and not (b.payment_status = 'unpaid' and b.hold_expires_at is not null and b.hold_expires_at <= now())));
$$;

-- Erreur éventuelle et remise pour ce sous-total. Sous-total vide : on ne contrôle que le code lui-même
-- (prestation : le prix n'est connu qu'au devis, la remise est calculée à ce moment-là).
create function public.coupon_discount(c public.coupons, p_subtotal_cents integer, p_user uuid, p_booking uuid default null)
returns table (out_discount_cents integer, out_error text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_discount integer;
begin
  -- Un bon personnel ressemble exactement à un code inconnu pour tout autre client.
  if c.id is null or not c.is_active or (c.user_id is not null and c.user_id is distinct from p_user) then
    return query select 0, 'coupon_invalid'::text; return;
  end if;
  if c.starts_at is not null and c.starts_at > now() then
    return query select 0, 'coupon_not_started'::text; return;
  end if;
  if c.expires_at is not null and c.expires_at <= now() then
    return query select 0, 'coupon_expired'::text; return;
  end if;
  if c.usage_limit is not null and public.coupon_uses(c.id, p_booking) >= c.usage_limit then
    return query select 0, 'coupon_limit_reached'::text; return;
  end if;
  if p_subtotal_cents is null then
    return query select 0, null::text; return;
  end if;
  if p_subtotal_cents < c.min_order_cents then
    return query select 0, 'coupon_min_order'::text; return;
  end if;

  if c.discount_type = 'percent' then
    v_discount := floor(p_subtotal_cents * c.discount_value / 100.0)::integer;
  else
    v_discount := c.discount_value;
  end if;
  if c.max_discount_cents is not null then v_discount := least(v_discount, c.max_discount_cents); end if;
  -- Stripe exige au moins 0,50 € à encaisser : la remise ne descend jamais le total sous ce seuil.
  v_discount := greatest(0, least(v_discount, p_subtotal_cents - 50));
  return query select v_discount, null::text;
end $$;

-- Cherche un code (verrouillé quand une réservation va l'utiliser : deux demandes simultanées ne dépassent pas la limite).
create function public.check_coupon(p_code text, p_subtotal_cents integer, p_user uuid, p_booking uuid default null, p_lock boolean default false)
returns table (out_coupon_id uuid, out_discount_cents integer, out_error text)
language plpgsql security definer set search_path = '' as $$
declare
  v_coupon public.coupons;
  v_discount integer;
  v_error text;
begin
  if p_lock then
    select * into v_coupon from public.coupons where code = upper(trim(p_code)) for update;
  else
    select * into v_coupon from public.coupons where code = upper(trim(p_code));
  end if;
  if not found then
    return query select null::uuid, 0, 'coupon_invalid'::text; return;
  end if;
  select d.out_discount_cents, d.out_error into v_discount, v_error
  from public.coupon_discount(v_coupon, p_subtotal_cents, p_user, p_booking) d;
  if v_error is not null then
    return query select null::uuid, 0, v_error; return;
  end if;
  return query select v_coupon.id, v_discount, null::text;
end $$;

-- Aperçu pour le formulaire de réservation (sans rien réserver).
create function public.preview_coupon(p_code text, p_subtotal_cents integer default null)
returns table (out_discount_cents integer, out_discount_type text, out_discount_value integer, out_error text)
language plpgsql security definer set search_path = '' as $$
declare
  v_coupon public.coupons;
  v_discount integer;
  v_error text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into v_coupon from public.coupons where code = upper(trim(coalesce(p_code, '')));
  if not found then
    return query select 0, null::text, null::integer, 'coupon_invalid'::text; return;
  end if;
  select d.out_discount_cents, d.out_error into v_discount, v_error
  from public.coupon_discount(v_coupon, p_subtotal_cents, auth.uid()) d;
  if v_error is not null then
    return query select 0, null::text, null::integer, v_error; return;
  end if;
  return query select v_discount, v_coupon.discount_type, v_coupon.discount_value, null::text;
end $$;

-- Les bons personnels du client qu'il peut encore utiliser (échange de points, N-ième réservation).
create function public.my_available_coupons()
returns table (out_id uuid, out_code text, out_description text, out_discount_type text, out_discount_value integer,
               out_min_order_cents integer, out_max_discount_cents integer, out_expires_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id, c.code, c.description, c.discount_type, c.discount_value, c.min_order_cents, c.max_discount_cents, c.expires_at
  from public.coupons c
  where c.user_id = auth.uid() and c.is_active
    and (c.starts_at is null or c.starts_at <= now())
    and (c.expires_at is null or c.expires_at > now())
    and (c.usage_limit is null or public.coupon_uses(c.id) < c.usage_limit)
  order by c.created_at desc;
$$;

-- ---------------------------------------------------------------- mouvements de points
-- Verrouille le profil, déplace le solde et écrit la ligne du journal. Renvoie le nouveau solde.
create function public.loyalty_apply_delta(
  p_user_id uuid, p_points integer, p_type text, p_description text, p_booking_id uuid default null, p_created_by uuid default null
) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_balance integer;
begin
  select loyalty_points_balance into v_balance from public.profiles where id = p_user_id for update;
  if not found then raise exception 'profile_not_found'; end if;
  if v_balance + p_points < 0 then raise exception 'insufficient_points'; end if;
  v_balance := v_balance + p_points;
  update public.profiles set loyalty_points_balance = v_balance where id = p_user_id;
  insert into public.loyalty_ledger (user_id, booking_id, type, points, balance_after, description, created_by)
  values (p_user_id, p_booking_id, p_type, p_points, v_balance, p_description, p_created_by);
  return v_balance;
end $$;

create function public.booking_label(b public.bookings) returns text
language sql stable set search_path = '' as $$
  select (case b.kind when 'rental' then 'Location' else 'Prestation' end) || ' du ' || to_char(b.date, 'DD/MM/YYYY');
$$;

-- Crédite les points d'une réservation payée, une seule fois.
create function public.loyalty_earn_for_booking(p_booking uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  b public.bookings;
  v_rate numeric;
  v_points integer;
begin
  select * into b from public.bookings where id = p_booking;
  if not found or b.total_cents is null then return 0; end if;
  if exists (select 1 from public.loyalty_ledger where booking_id = p_booking and type = 'earn') then return 0; end if;
  select points_per_euro into v_rate from public.loyalty_settings;
  v_points := floor(b.total_cents * coalesce(v_rate, 1) / 100.0)::integer;
  if v_points <= 0 then return 0; end if;
  perform public.loyalty_apply_delta(b.user_id, v_points, 'earn', public.booking_label(b), p_booking);
  return v_points;
end $$;

-- Bon personnel de X % quand le client vient de payer sa (N-1)-ième réservation (la suivante est remisée).
-- Un client qui n'a pas encore utilisé le précédent n'en reçoit pas un second.
create function public.loyalty_grant_nth_coupon(p_booking uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user_id uuid;
  v_every integer;
  v_percent integer;
  v_paid integer;
begin
  select discount_every, discount_percent into v_every, v_percent from public.loyalty_settings;
  v_every := coalesce(v_every, 10);
  v_percent := coalesce(v_percent, 0);
  if v_percent <= 0 then return; end if;

  select user_id into v_user_id from public.bookings where id = p_booking;
  if v_user_id is null then return; end if;
  -- Même verrou que les mouvements de points : deux paiements simultanés n'accordent pas le bon deux fois.
  perform 1 from public.profiles where id = v_user_id for update;

  select count(*) into v_paid from public.bookings where user_id = v_user_id and payment_status = 'paid';
  if v_paid % v_every <> v_every - 1 then return; end if;

  if exists (
    select 1 from public.coupons c
    where c.user_id = v_user_id and c.source = 'nth_booking' and c.is_active and public.coupon_uses(c.id) = 0
  ) then return; end if;

  insert into public.coupons (code, description, discount_type, discount_value, min_order_cents, usage_limit, is_active, user_id, source)
  values (
    'BON-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
    'Fidélité : -' || v_percent || ' % sur votre ' || v_every || 'e réservation', 'percent', v_percent, 0, 1, true, v_user_id, 'nth_booking'
  );
end $$;

-- Le paiement d'une réservation fait bouger les points, dans la même transaction que le paiement.
--   non payée → payée    : points crédités, bon de la N-ième réservation éventuel ;
--   payée → remboursée   : points retirés (sans passer sous zéro si le client les a déjà dépensés) ;
--   remboursée → payée   : remboursement refusé après coup, les points retirés sont rendus.
create function public.loyalty_on_payment_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_earned integer;
  v_balance integer;
  v_applied integer;
  v_taken integer;
begin
  if new.payment_status = 'paid' and old.payment_status = 'unpaid' then
    perform public.loyalty_earn_for_booking(new.id);
    perform public.loyalty_grant_nth_coupon(new.id);
  elsif new.payment_status = 'refunded' and old.payment_status = 'paid' then
    select points into v_earned from public.loyalty_ledger where booking_id = new.id and type = 'earn';
    if coalesce(v_earned, 0) > 0 then
      select loyalty_points_balance into v_balance from public.profiles where id = new.user_id for update;
      v_applied := least(v_earned, coalesce(v_balance, 0));
      if v_applied > 0 then
        perform public.loyalty_apply_delta(new.user_id, -v_applied, 'refund', 'Points retirés après remboursement · ' || public.booking_label(new), new.id);
      end if;
    end if;
  elsif new.payment_status = 'paid' and old.payment_status = 'refunded' then
    select coalesce(-sum(points), 0)::integer into v_taken from public.loyalty_ledger where booking_id = new.id and type = 'refund';
    if v_taken > 0 then
      perform public.loyalty_apply_delta(new.user_id, v_taken, 'refund', 'Points rétablis après remboursement annulé · ' || public.booking_label(new), new.id);
    end if;
  end if;
  return null;
end $$;

create trigger bookings_loyalty after update of payment_status on public.bookings
  for each row when (old.payment_status is distinct from new.payment_status)
  execute function public.loyalty_on_payment_change();

-- Le client échange des points contre un bon personnel à usage unique.
create function public.loyalty_redeem_reward(p_reward uuid)
returns table (out_coupon_id uuid, out_coupon_code text, out_balance integer, out_points_spent integer)
language plpgsql security definer set search_path = '' as $$
declare
  v_user_id uuid := auth.uid();
  v_reward public.loyalty_rewards;
  v_code text;
  v_coupon_id uuid;
  v_balance integer;
begin
  if v_user_id is null then raise exception 'not_authenticated'; end if;
  select * into v_reward from public.loyalty_rewards where id = p_reward and is_active;
  if not found then raise exception 'reward_not_found'; end if;

  -- Dépenser les points verrouille d'abord le profil : deux échanges simultanés ne dépensent pas deux fois les mêmes points.
  v_balance := public.loyalty_apply_delta(v_user_id, -v_reward.points_cost, 'redeem', 'Échange : ' || v_reward.name);

  v_code := 'FID-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  insert into public.coupons (code, description, discount_type, discount_value, min_order_cents, usage_limit, is_active, user_id, source)
  values (
    v_code, 'Fidélité : ' || v_reward.name, v_reward.discount_type, v_reward.discount_value,
    -- un bon en montant fixe demande une réservation au moins égale à son montant
    case when v_reward.discount_type = 'fixed' then v_reward.discount_value else 0 end, 1, true, v_user_id, 'reward'
  ) returning id into v_coupon_id;

  return query select v_coupon_id, v_code, v_balance, v_reward.points_cost;
end $$;

-- Correction manuelle par un administrateur (geste commercial, erreur). Le motif est obligatoire.
create function public.admin_adjust_loyalty_points(p_user uuid, p_points integer, p_reason text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_reason text := trim(coalesce(p_reason, ''));
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if p_points is null or p_points = 0 or p_points not between -100000 and 100000 then raise exception 'invalid_points'; end if;
  if length(v_reason) not between 2 and 160 then raise exception 'invalid_reason'; end if;
  return public.loyalty_apply_delta(p_user, p_points, 'adjustment', 'Ajustement : ' || v_reason, null, auth.uid());
end $$;

-- ---------------------------------------------------------------- réservations : code promo à la création
-- Reprend la version de 202612120003, avec le code promo en plus (une signature de plus remplace l'ancienne).
drop function public.create_rental(text, date, text[], text, text, text);

create function public.create_rental(
  p_machine text, p_date date, p_options text[], p_phone text, p_payment text, p_details text default null, p_coupon text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_machine public.machines;
  v_options jsonb;
  v_options_total integer;
  v_dependent boolean;
  v_subtotal integer;
  v_discount integer := 0;
  v_coupon_id uuid;
  v_coupon_code text;
  v_error text;
  v_id uuid;
begin
  perform public.check_request(p_date, p_phone, p_payment);

  if nullif(p_machine, '') is not null then
    select * into v_machine from public.machines where id = p_machine and active;
    if not found then raise exception 'unknown_machine'; end if;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'price_cents', o.price_cents) order by o.position), '[]'::jsonb),
         coalesce(sum(o.price_cents), 0),
         coalesce(bool_or(not o.standalone), false)
    into v_options, v_options_total, v_dependent
    from public.options o where o.active and o.id = any (coalesce(p_options, '{}'));

  if v_machine.id is null and (jsonb_array_length(v_options) = 0 or v_dependent) then
    raise exception 'machine_required';
  end if;

  perform public.reserve_check(v_machine.id, public.option_ids(v_options), p_date);

  v_subtotal := coalesce(v_machine.price_cents, 0) + v_options_total;
  if nullif(trim(coalesce(p_coupon, '')), '') is not null then
    select c.out_coupon_id, c.out_discount_cents, c.out_error into v_coupon_id, v_discount, v_error
    from public.check_coupon(p_coupon, v_subtotal, auth.uid(), null, true) c;
    if v_error is not null then raise exception '%', v_error; end if;
    v_coupon_code := upper(trim(p_coupon));
  end if;

  insert into public.bookings (
    user_id, kind, date, contact_phone, machine_id, machine_name, options, details,
    subtotal_cents, discount_cents, total_cents, coupon_id, coupon_code, payment_method, hold_expires_at
  ) values (
    auth.uid(), 'rental', p_date, trim(p_phone), v_machine.id, v_machine.name, v_options, nullif(trim(p_details), ''),
    v_subtotal, v_discount, v_subtotal - v_discount, v_coupon_id, v_coupon_code, p_payment,
    case when p_payment = 'card' then now() + interval '35 minutes' end
  ) returning id into v_id;

  update public.profiles set phone = trim(p_phone) where id = auth.uid() and phone is null;
  return v_id;
end $$;

revoke all on function public.create_rental(text, date, text[], text, text, text, text) from public, anon;
grant execute on function public.create_rental(text, date, text[], text, text, text, text) to authenticated;

-- Reprend la version de 202612100001. Le prix d'une prestation n'est connu qu'au devis : le code est seulement
-- contrôlé et retenu ici, sa remise est calculée quand l'administrateur envoie le devis.
drop function public.create_service(date, text[], text, text, text, text, text[]);

create function public.create_service(
  p_date date, p_items text[], p_address text, p_phone text, p_payment text, p_details text default null,
  p_photos text[] default '{}', p_coupon text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_items text[];
  v_photos text[];
  v_coupon_id uuid;
  v_coupon_code text;
  v_error text;
begin
  perform public.check_request(p_date, p_phone, p_payment);
  if public.is_blocked('all', '', p_date) then raise exception 'day_closed'; end if;
  select coalesce(array_agg(distinct i), '{}') into v_items
    from unnest(coalesce(p_items, '{}')) i
    where i in ('canape', 'matelas', 'tapis', 'sieges_auto', 'fauteuil', 'autre');
  if cardinality(v_items) = 0 then raise exception 'no_item'; end if;
  if p_address is null or length(trim(p_address)) not between 5 and 300 then raise exception 'invalid_address'; end if;

  select coalesce(array_agg(distinct p), '{}') into v_photos from unnest(coalesce(p_photos, '{}')) p;
  if cardinality(v_photos) > 3 then raise exception 'too_many_photos'; end if;
  -- chaque photo doit exister dans le dossier du client
  if exists (
    select 1 from unnest(v_photos) p
    where not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'prestations' and o.name = p and (storage.foldername(o.name))[1] = auth.uid()::text
    )
  ) then raise exception 'invalid_photos'; end if;

  if nullif(trim(coalesce(p_coupon, '')), '') is not null then
    select c.out_coupon_id, c.out_error into v_coupon_id, v_error
    from public.check_coupon(p_coupon, null, auth.uid(), null, true) c;
    if v_error is not null then raise exception '%', v_error; end if;
    v_coupon_code := upper(trim(p_coupon));
  end if;

  insert into public.bookings (user_id, kind, date, contact_phone, items, address, details, payment_method, photos, coupon_id, coupon_code)
  values (auth.uid(), 'service', p_date, trim(p_phone), v_items, trim(p_address), nullif(trim(p_details), ''), p_payment, v_photos,
          v_coupon_id, v_coupon_code)
  returning id into v_id;

  update public.profiles set phone = trim(p_phone) where id = auth.uid() and phone is null;
  return v_id;
end $$;

revoke all on function public.create_service(date, text[], text, text, text, text, text[], text) from public, anon;
grant execute on function public.create_service(date, text[], text, text, text, text, text[], text) to authenticated;

-- ---------------------------------------------------------------- devis : la remise est calculée sur le montant du devis
-- Reprend la version de 202612110001. Seule la branche « quote » change : p_total_cents est le prix de la prestation avant
-- remise ; la base en tire la remise du code retenu par le client et enregistre le montant à régler dans total_cents.
-- Si le code n'est plus valable (expiré, minimum non atteint…), il est retiré et le devis le dit dans la discussion.
create or replace function public.admin_update_booking(p_booking uuid, p_action text, p_total_cents integer default null, p_details text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  b public.bookings;
  v_details text := nullif(trim(coalesce(p_details, '')), '');
  v_coupon public.coupons;
  v_discount integer := 0;
  v_error text;
  v_keep boolean := false;
  v_note text := '';
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'not_found'; end if;

  if p_action = 'quote' then
    if b.kind <> 'service' or b.payment_status <> 'unpaid' or b.status not in ('pending', 'confirmed')
       or p_total_cents is null or p_total_cents <= 0 or p_total_cents > 1000000
       or length(coalesce(v_details, '')) > 500 then
      raise exception 'invalid_action';
    end if;

    if b.coupon_id is not null then
      select * into v_coupon from public.coupons where id = b.coupon_id for update;
      select d.out_discount_cents, d.out_error into v_discount, v_error
      from public.coupon_discount(v_coupon, p_total_cents, b.user_id, b.id) d;
      if v_error is null then
        v_keep := true;
        if v_discount > 0 then
          v_note := ' · Code ' || v_coupon.code || ' : -' || replace(to_char(v_discount / 100.0, 'FM999990.00'), '.', ',') || ' €';
        end if;
      else
        v_discount := 0;
        v_note := ' · Code ' || b.coupon_code || ' non appliqué (' || case v_error
          when 'coupon_min_order' then 'montant minimum non atteint'
          when 'coupon_expired' then 'code expiré'
          when 'coupon_not_started' then 'code pas encore valable'
          when 'coupon_limit_reached' then 'code épuisé'
          else 'code plus valable' end || ')';
      end if;
    end if;

    -- la prestation reste en attente jusqu'à l'acceptation du client
    -- chaque devis envoyé reçoit son numéro (DEV-année-numéro) : un devis modifié est un nouveau devis
    update public.bookings set
      subtotal_cents = p_total_cents, discount_cents = v_discount, total_cents = p_total_cents - v_discount,
      coupon_id = case when v_keep then b.coupon_id end, coupon_code = case when v_keep then b.coupon_code end,
      quote_details = v_details, status = 'pending', quote_accepted_at = null,
      quote_number = nextval('public.quote_number_seq'), quote_sent_at = now()
    where id = b.id;
    -- le devis apparaît dans la discussion avec le client ; le montant est celui qu'il règle
    insert into public.booking_messages (booking_id, sender_id, from_admin, kind, body, amount_cents)
    values (b.id, auth.uid(), true, 'quote', left(coalesce(v_details, 'Devis') || v_note, 1000), p_total_cents - v_discount);
  elsif p_action = 'confirm' then
    if b.status <> 'pending' or b.total_cents is null then raise exception 'invalid_action'; end if;
    perform public.assert_quote_accepted(b);
    if b.kind = 'rental' then
      perform public.reserve_check(b.machine_id, public.option_ids(b.options), b.date, b.id);
    end if;
    update public.bookings set status = 'confirmed', hold_expires_at = null where id = b.id;
  elsif p_action = 'pickup' then
    if b.kind <> 'rental' or b.status <> 'confirmed' then raise exception 'invalid_action'; end if;
    update public.bookings set status = 'picked_up', picked_up_at = now(), hold_expires_at = null where id = b.id;
  elsif p_action = 'undo_pickup' then
    if b.status <> 'picked_up' then raise exception 'invalid_action'; end if;
    update public.bookings set status = 'confirmed', picked_up_at = null where id = b.id;
  elsif p_action = 'complete' then
    -- location : retour de la machine ; prestation : réalisée
    if b.status <> (case when b.kind = 'rental' then 'picked_up' else 'confirmed' end) then
      raise exception 'invalid_action';
    end if;
    update public.bookings set status = 'completed', completed_at = now(), hold_expires_at = null where id = b.id;
  elsif p_action = 'cancel' then
    if b.status not in ('pending', 'confirmed') then raise exception 'invalid_action'; end if;
    update public.bookings set status = 'cancelled', hold_expires_at = null where id = b.id;
  elsif p_action = 'cash_paid' then
    if b.payment_status <> 'unpaid' or b.total_cents is null or b.status = 'cancelled' then
      raise exception 'invalid_action';
    end if;
    perform public.assert_quote_accepted(b);
    update public.bookings set payment_status = 'paid', payment_method = 'cash', paid_at = now(), hold_expires_at = null
    where id = b.id;
  else
    raise exception 'invalid_action';
  end if;
end $$;

-- ---------------------------------------------------------------- qui peut appeler quoi
revoke all on function
  public.coupon_uses(uuid, uuid),
  public.coupon_discount(public.coupons, integer, uuid, uuid),
  public.check_coupon(text, integer, uuid, uuid, boolean),
  public.loyalty_apply_delta(uuid, integer, text, text, uuid, uuid),
  public.booking_label(public.bookings),
  public.loyalty_earn_for_booking(uuid),
  public.loyalty_grant_nth_coupon(uuid),
  public.loyalty_on_payment_change()
  from public, anon, authenticated;

revoke all on function
  public.preview_coupon(text, integer),
  public.my_available_coupons(),
  public.loyalty_redeem_reward(uuid),
  public.admin_adjust_loyalty_points(uuid, integer, text)
  from public, anon;
grant execute on function
  public.preview_coupon(text, integer),
  public.my_available_coupons(),
  public.loyalty_redeem_reward(uuid),
  public.admin_adjust_loyalty_points(uuid, integer, text)
  to authenticated;
