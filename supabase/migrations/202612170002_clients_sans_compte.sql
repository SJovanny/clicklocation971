-- Clients sans compte : l'administrateur crée la fiche d'un client qui n'a ni ordinateur ni smartphone, puis réserve en son nom.
--
-- Une fiche est un vrai compte (auth.users + profiles) créé par le serveur avec un identifiant technique à la place de
-- l'adresse e-mail : client-<uuid>@clients.clicklocation971.invalid. Le domaine « .invalid » n'existe pas (RFC 2606) : aucun e-mail
-- ne peut y arriver, et personne ne connaît de mot de passe. Les réservations, points de fidélité et bons restent donc
-- rattachés au même identifiant. Le jour où le client veut son accès, l'administrateur saisit sa vraie adresse sur la fiche
-- (le serveur remplace l'identifiant technique) et lui envoie un lien « choisir mon mot de passe » : rien à fusionner.
--
-- Côté base :
--   profiles.email reste vide pour une fiche sans adresse (l'identifiant technique n'est jamais affiché) ;
--   acting_user() : le client au nom duquel l'administrateur agit (ou l'appelant lui-même, dans tous les autres cas) ;
--   les fonctions de création de réservation passent par acting_user() au lieu de auth.uid() ;
--   admin_create_rental / admin_create_service / admin_accept_quote : les trois entrées réservées à l'administrateur ;
--   preview_coupon, my_available_coupons, loyalty_redeem_reward : un client facultatif, pour que l'administrateur serve aussi
--   ses codes, ses bons et ses points.

-- ---------------------------------------------------------------- identifiant technique
create function public.is_placeholder_email(p_email text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_email, '') like '%@clients.clicklocation971.invalid';
$$;

-- Reprend la version de 202612130001 : une fiche sans adresse n'a pas d'e-mail dans son profil.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  meta jsonb := new.raw_user_meta_data;
begin
  insert into public.profiles (id, email, full_name, phone, address, address_lat, address_lon)
  values (
    new.id,
    case when public.is_placeholder_email(new.email) then null else new.email end,
    left(coalesce(nullif(meta ->> 'full_name', ''), nullif(meta ->> 'name', '')), 120),
    left(nullif(meta ->> 'phone', ''), 30),
    left(nullif(meta ->> 'address', ''), 300),
    case when jsonb_typeof(meta -> 'address_lat') = 'number' then (meta ->> 'address_lat')::double precision end,
    case when jsonb_typeof(meta -> 'address_lon') = 'number' then (meta ->> 'address_lon')::double precision end
  )
  on conflict (id) do nothing;
  return new;
end $$;

-- Reprend la version de 202612080001. La vraie adresse remplace l'identifiant technique quand l'administrateur la saisit.
create or replace function public.handle_user_email_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles
  set email = case when public.is_placeholder_email(new.email) then null else new.email end
  where id = new.id;
  return new;
end $$;

-- ---------------------------------------------------------------- au nom de qui on agit
-- Seul un administrateur peut agir pour un autre : même si le réglage était posé par quelqu'un d'autre, il est ignoré.
create function public.acting_user() returns uuid
language sql stable set search_path = '' as $$
  select case
    when nullif(current_setting('app.acting_user', true), '') is not null and public.is_admin()
      then nullif(current_setting('app.acting_user', true), '')::uuid
    else auth.uid()
  end;
$$;

-- Reprend la version de 202612160002 : le client concerné est acting_user().
create or replace function public.has_open_booking() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.bookings b
    where b.user_id = public.acting_user()
      and b.status <> 'cancelled'
      and not (b.status = 'completed' and b.payment_status in ('paid', 'refunded'))
      and not (b.payment_status = 'unpaid' and b.hold_expires_at is not null and b.hold_expires_at <= now())
  );
$$;

-- Reprend la version de 202612160002 : l'appelant doit être connecté, les limites s'appliquent au client concerné.
create or replace function public.check_request(p_date date, p_phone text, p_payment text) returns void
language plpgsql set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_date is null or p_date < public.today_local() or p_date > public.today_local() + 180 then
    raise exception 'invalid_date';
  end if;
  if p_phone is null or length(trim(p_phone)) not between 6 and 30 then raise exception 'invalid_phone'; end if;
  if p_payment is null or p_payment not in ('card', 'cash') then raise exception 'invalid_payment'; end if;
  perform pg_advisory_xact_lock(hashtextextended('open_booking:' || public.acting_user()::text, 0));
  if public.has_open_booking() then raise exception 'booking_in_progress'; end if;
  if (select count(*) from public.bookings
      where user_id = public.acting_user() and status <> 'cancelled' and payment_status = 'unpaid'
        and date >= public.today_local()) >= 5 then
    raise exception 'too_many_pending';
  end if;
end $$;

-- Reprend la version de 202612170001, avec acting_user() à la place de auth.uid().
create or replace function public.create_rental(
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
    from public.check_coupon(p_coupon, v_subtotal, public.acting_user(), null, true) c;
    if v_error is not null then raise exception '%', v_error; end if;
    v_coupon_code := upper(trim(p_coupon));
  end if;

  insert into public.bookings (
    user_id, kind, date, contact_phone, machine_id, machine_name, options, details,
    subtotal_cents, discount_cents, total_cents, coupon_id, coupon_code, payment_method, hold_expires_at
  ) values (
    public.acting_user(), 'rental', p_date, trim(p_phone), v_machine.id, v_machine.name, v_options, nullif(trim(p_details), ''),
    v_subtotal, v_discount, v_subtotal - v_discount, v_coupon_id, v_coupon_code, p_payment,
    case when p_payment = 'card' then now() + interval '35 minutes' end
  ) returning id into v_id;

  update public.profiles set phone = trim(p_phone) where id = public.acting_user() and phone is null;
  return v_id;
end $$;

-- Reprend la version de 202612170001, avec acting_user() à la place de auth.uid(). Les photos restent celles de l'appelant :
-- elles sont déposées dans son dossier (l'administrateur peut joindre celles que le client lui a transmises).
create or replace function public.create_service(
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
  -- chaque photo doit exister dans le dossier de l'appelant
  if exists (
    select 1 from unnest(v_photos) p
    where not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'prestations' and o.name = p and (storage.foldername(o.name))[1] = auth.uid()::text
    )
  ) then raise exception 'invalid_photos'; end if;

  if nullif(trim(coalesce(p_coupon, '')), '') is not null then
    select c.out_coupon_id, c.out_error into v_coupon_id, v_error
    from public.check_coupon(p_coupon, null, public.acting_user(), null, true) c;
    if v_error is not null then raise exception '%', v_error; end if;
    v_coupon_code := upper(trim(p_coupon));
  end if;

  insert into public.bookings (user_id, kind, date, contact_phone, items, address, details, payment_method, photos, coupon_id, coupon_code)
  values (public.acting_user(), 'service', p_date, trim(p_phone), v_items, trim(p_address), nullif(trim(p_details), ''), p_payment, v_photos,
          v_coupon_id, v_coupon_code)
  returning id into v_id;

  update public.profiles set phone = trim(p_phone) where id = public.acting_user() and phone is null;
  return v_id;
end $$;

-- ---------------------------------------------------------------- codes promo et points : pour le compte d'un client
-- Reprennent 202612170001 avec un client facultatif (p_user). Il n'est pris en compte que pour un administrateur : pour tout
-- autre appelant, la fonction ne parle jamais que de lui-même.

drop function if exists public.preview_coupon(text, integer);
create function public.preview_coupon(p_code text, p_subtotal_cents integer default null, p_user uuid default null)
returns table (out_discount_cents integer, out_discount_type text, out_discount_value integer, out_error text)
language plpgsql security definer set search_path = '' as $$
declare
  v_coupon public.coupons;
  v_discount integer;
  v_error text;
  v_user uuid := case when p_user is not null and public.is_admin() then p_user else auth.uid() end;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into v_coupon from public.coupons where code = upper(trim(coalesce(p_code, '')));
  if not found then
    return query select 0, null::text, null::integer, 'coupon_invalid'::text; return;
  end if;
  select d.out_discount_cents, d.out_error into v_discount, v_error
  from public.coupon_discount(v_coupon, p_subtotal_cents, v_user) d;
  if v_error is not null then
    return query select 0, null::text, null::integer, v_error; return;
  end if;
  return query select v_discount, v_coupon.discount_type, v_coupon.discount_value, null::text;
end $$;

drop function if exists public.my_available_coupons();
create function public.my_available_coupons(p_user uuid default null)
returns table (out_id uuid, out_code text, out_description text, out_discount_type text, out_discount_value integer,
               out_min_order_cents integer, out_max_discount_cents integer, out_expires_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id, c.code, c.description, c.discount_type, c.discount_value, c.min_order_cents, c.max_discount_cents, c.expires_at
  from public.coupons c
  where c.user_id = case when p_user is not null and public.is_admin() then p_user else auth.uid() end and c.is_active
    and (c.starts_at is null or c.starts_at <= now())
    and (c.expires_at is null or c.expires_at > now())
    and (c.usage_limit is null or public.coupon_uses(c.id) < c.usage_limit)
  order by c.created_at desc;
$$;

-- Échange de points contre un bon personnel : l'administrateur peut le faire pour un client sans appareil.
drop function if exists public.loyalty_redeem_reward(uuid);
create function public.loyalty_redeem_reward(p_reward uuid, p_user uuid default null)
returns table (out_coupon_id uuid, out_coupon_code text, out_balance integer, out_points_spent integer)
language plpgsql security definer set search_path = '' as $$
declare
  v_user_id uuid := case when p_user is not null and public.is_admin() then p_user else auth.uid() end;
  v_reward public.loyalty_rewards;
  v_code text;
  v_coupon_id uuid;
  v_balance integer;
begin
  if auth.uid() is null or v_user_id is null then raise exception 'not_authenticated'; end if;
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

-- ---------------------------------------------------------------- réservations saisies par l'administrateur
-- Toujours « paiement sur place » : le client n'a pas d'appareil pour payer en ligne. L'administrateur enregistre
-- l'encaissement (« Encaissé sur place ») comme pour une réservation ordinaire.
-- Le client garde tous ses avantages : un code promo ou un bon personnel s'applique comme s'il réservait lui-même, et ses
-- points se créditent au paiement (ils suivent user_id, pas l'auteur de la saisie).

-- Une location prise par l'administrateur est confirmée aussitôt : c'est lui qui a vérifié la disponibilité en la saisissant.
create function public.admin_create_rental(
  p_user uuid, p_machine text, p_date date, p_options text[], p_phone text, p_details text default null, p_coupon text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'profile_not_found'; end if;
  perform set_config('app.acting_user', p_user::text, true);
  v_id := public.create_rental(p_machine, p_date, p_options, p_phone, 'cash', p_details, p_coupon);
  perform set_config('app.acting_user', '', true);
  update public.bookings set status = 'confirmed', hold_expires_at = null where id = v_id;
  return v_id;
end $$;

-- Une prestation reste « en attente » : l'administrateur envoie ensuite le devis, puis enregistre l'accord du client.
create function public.admin_create_service(
  p_user uuid, p_date date, p_items text[], p_address text, p_phone text, p_details text default null, p_photos text[] default '{}',
  p_coupon text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'profile_not_found'; end if;
  perform set_config('app.acting_user', p_user::text, true);
  v_id := public.create_service(p_date, p_items, p_address, p_phone, 'cash', p_details, p_photos, p_coupon);
  perform set_config('app.acting_user', '', true);
  return v_id;
end $$;

-- Le client a donné son accord (au téléphone, sur place) : même effet que public.accept_quote (202612100002), pour un
-- devis réglé sur place. Un devis à payer par carte reste à accepter par le client lui-même, qui paie ensuite en ligne.
-- Renvoie true à la première acceptation, false si le devis l'était déjà.
create function public.admin_accept_quote(p_booking uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  b public.bookings;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'not_found'; end if;
  if b.kind <> 'service' or b.total_cents is null or b.payment_status <> 'unpaid'
     or b.status not in ('pending', 'confirmed') or b.payment_method <> 'cash' then
    raise exception 'invalid_action';
  end if;
  if b.quote_accepted_at is not null then return false; end if;
  if b.date < public.today_local() then raise exception 'invalid_date'; end if;

  update public.bookings set quote_accepted_at = now(), status = 'confirmed' where id = b.id;
  return true;
end $$;

-- ---------------------------------------------------------------- qui peut appeler quoi
revoke all on function public.is_placeholder_email(text), public.acting_user() from public, anon, authenticated;

revoke all on function
  public.admin_create_rental(uuid, text, date, text[], text, text, text),
  public.admin_create_service(uuid, date, text[], text, text, text, text[], text),
  public.admin_accept_quote(uuid),
  public.preview_coupon(text, integer, uuid),
  public.my_available_coupons(uuid),
  public.loyalty_redeem_reward(uuid, uuid)
  from public, anon;
grant execute on function
  public.admin_create_rental(uuid, text, date, text[], text, text, text),
  public.admin_create_service(uuid, date, text[], text, text, text, text[], text),
  public.admin_accept_quote(uuid),
  public.preview_coupon(text, integer, uuid),
  public.my_available_coupons(uuid),
  public.loyalty_redeem_reward(uuid, uuid)
  to authenticated;
