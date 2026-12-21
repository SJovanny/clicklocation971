-- Règles propres à Click Location 971 :
--   la machine se retire la veille du jour loué, de 17h à 19h30, à l'un des deux points de retrait ;
--   on ne loue donc pas en ligne pour le jour même, ni pour le lendemain une fois 19h30 passées.

-- Accessoires : un exemplaire (valeur par défaut). Produits : stock de départ, à corriger dans « Tarifs et stock ».
update public.options set stock = 20 where id in ('produit-shampouineuse', 'detachant', 'desodorisant', 'produit-hp');

-- Vide : prestation, ou location saisie par l'administrateur sans préciser.
alter table public.bookings add column pickup_point text check (pickup_point in ('pepinieres', 'vito'));

-- 19h30 + 4h30 = minuit : passé cette heure, le retrait du soir est terminé et on compte à partir du lendemain.
-- Même calcul côté site : firstRentalDay (lib/format.ts).
create function public.first_rental_day() returns date
language sql stable set search_path = '' as $$
  select ((now() at time zone 'America/Guadeloupe') + interval '4 hours 30 minutes')::date + 1;
$$;

-- Une machine non rendue à 18h manque aussi à la location du lendemain, puisqu'elle devait repartir le soir même.
create or replace function public.occupies(b public.bookings, p_date date) returns boolean
language sql stable set search_path = '' as $$
  select b.kind = 'rental' and b.status <> 'cancelled'
    and (b.hold_expires_at is null or b.hold_expires_at > now() or b.payment_status = 'paid')
    and (b.date = p_date
         or (b.status = 'picked_up' and b.date < p_date and p_date between public.today_local() and public.first_rental_day()
             and now() > ((b.date + time '18:00') at time zone 'America/Guadeloupe')));
$$;

-- Reprennent 202612170002, avec le point de retrait et le délai.
drop function public.admin_create_rental(uuid, text, date, text[], text, text, text);
drop function public.create_rental(text, date, text[], text, text, text, text);

create function public.create_rental(
  p_machine text, p_date date, p_options text[], p_phone text, p_payment text, p_details text default null, p_coupon text default null,
  p_pickup text default null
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
  if p_pickup is not null and p_pickup not in ('pepinieres', 'vito') then raise exception 'invalid_pickup'; end if;
  -- L'administrateur peut accepter une location de dernière minute (il remet la machine lui-même).
  if p_date < public.first_rental_day() and not public.is_admin() then raise exception 'too_late'; end if;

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
    subtotal_cents, discount_cents, total_cents, coupon_id, coupon_code, payment_method, hold_expires_at, pickup_point
  ) values (
    public.acting_user(), 'rental', p_date, trim(p_phone), v_machine.id, v_machine.name, v_options, nullif(trim(p_details), ''),
    v_subtotal, v_discount, v_subtotal - v_discount, v_coupon_id, v_coupon_code, p_payment,
    case when p_payment = 'card' then now() + interval '35 minutes' end, p_pickup
  ) returning id into v_id;

  update public.profiles set phone = trim(p_phone) where id = public.acting_user() and phone is null;
  return v_id;
end $$;

create function public.admin_create_rental(
  p_user uuid, p_machine text, p_date date, p_options text[], p_phone text, p_details text default null, p_coupon text default null,
  p_pickup text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'profile_not_found'; end if;
  perform set_config('app.acting_user', p_user::text, true);
  v_id := public.create_rental(p_machine, p_date, p_options, p_phone, 'cash', p_details, p_coupon, p_pickup);
  perform set_config('app.acting_user', '', true);
  update public.bookings set status = 'confirmed', hold_expires_at = null where id = v_id;
  return v_id;
end $$;

revoke all on function
  public.first_rental_day(),
  public.create_rental(text, date, text[], text, text, text, text, text),
  public.admin_create_rental(uuid, text, date, text[], text, text, text, text)
  from public, anon, authenticated;
grant execute on function
  public.create_rental(text, date, text[], text, text, text, text, text),
  public.admin_create_rental(uuid, text, date, text[], text, text, text, text)
  to authenticated;

-- ---------------------------------------------------------------- fidélité : livrée éteinte
-- Aucune remise n'est promise tant que l'entreprise ne l'a pas décidé. Pour l'activer : Fidélité, dans la gestion.
update public.loyalty_settings set points_per_euro = 0, discount_percent = 0;
update public.loyalty_rewards set is_active = false;
