-- Écritures sur les réservations. Toutes vérifient l'appelant et calculent les prix côté base.
-- Les messages d'erreur sont des codes courts, traduits par l'application (lib/errors.ts).

-- La Guadeloupe n'a pas d'heure d'été : « aujourd'hui » se lit toujours dans ce fuseau.
create function public.today_local() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'America/Guadeloupe')::date;
$$;

-- Nombre de machines encore libres ce jour-là.
create function public.machine_free(p_machine text, p_date date, p_ignore uuid default null) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select greatest(m.stock - (
      select count(*) from public.bookings b
      where b.kind = 'rental' and b.machine_id = m.id and b.date = p_date
        and b.status <> 'cancelled'
        and (p_ignore is null or b.id <> p_ignore)
        and (b.hold_expires_at is null or b.hold_expires_at > now() or b.payment_status = 'paid')
    ), 0)::integer
    from public.machines m where m.id = p_machine and m.active
  ), 0);
$$;

create function public.availability(p_date date) returns table (machine_id text, free integer)
language sql stable security definer set search_path = '' as $$
  select m.id, public.machine_free(m.id, p_date) from public.machines m where m.active order by m.position;
$$;

create function public.check_request(p_date date, p_phone text, p_payment text) returns void
language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_date is null or p_date < public.today_local() or p_date > public.today_local() + 180 then
    raise exception 'invalid_date';
  end if;
  if p_phone is null or length(trim(p_phone)) not between 6 and 30 then raise exception 'invalid_phone'; end if;
  if p_payment is null or p_payment not in ('card', 'cash') then raise exception 'invalid_payment'; end if;
  -- Frein simple contre le remplissage de l'agenda par un seul compte.
  if (select count(*) from public.bookings
      where user_id = auth.uid() and status <> 'cancelled' and payment_status = 'unpaid'
        and date >= public.today_local()) >= 5 then
    raise exception 'too_many_pending';
  end if;
end $$;

create function public.create_rental(
  p_machine text, p_date date, p_options text[], p_phone text, p_payment text, p_details text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_machine public.machines;
  v_options jsonb;
  v_options_total integer;
  v_id uuid;
begin
  perform public.check_request(p_date, p_phone, p_payment);

  -- Deux demandes simultanées pour la même machine et le même jour passent l'une après l'autre.
  perform pg_advisory_xact_lock(hashtextextended(p_machine || p_date::text, 0));

  select * into v_machine from public.machines where id = p_machine and active;
  if not found then raise exception 'unknown_machine'; end if;
  if public.machine_free(p_machine, p_date) < 1 then raise exception 'unavailable'; end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'price_cents', o.price_cents) order by o.position), '[]'::jsonb),
         coalesce(sum(o.price_cents), 0)
    into v_options, v_options_total
    from public.options o where o.active and o.id = any (coalesce(p_options, '{}'));

  insert into public.bookings (
    user_id, kind, date, contact_phone, machine_id, machine_name, options, details,
    total_cents, payment_method, hold_expires_at
  ) values (
    auth.uid(), 'rental', p_date, trim(p_phone), v_machine.id, v_machine.name, v_options, nullif(trim(p_details), ''),
    v_machine.price_cents + v_options_total, p_payment,
    case when p_payment = 'card' then now() + interval '35 minutes' end
  ) returning id into v_id;

  update public.profiles set phone = trim(p_phone) where id = auth.uid() and phone is null;
  return v_id;
end $$;

create function public.create_service(
  p_date date, p_items text[], p_address text, p_phone text, p_payment text, p_details text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_items text[];
begin
  perform public.check_request(p_date, p_phone, p_payment);
  select coalesce(array_agg(distinct i), '{}') into v_items
    from unnest(coalesce(p_items, '{}')) i
    where i in ('canape', 'matelas', 'tapis', 'sieges_auto', 'fauteuil', 'autre');
  if cardinality(v_items) = 0 then raise exception 'no_item'; end if;
  if p_address is null or length(trim(p_address)) not between 5 and 300 then raise exception 'invalid_address'; end if;

  insert into public.bookings (user_id, kind, date, contact_phone, items, address, details, payment_method)
  values (auth.uid(), 'service', p_date, trim(p_phone), v_items, trim(p_address), nullif(trim(p_details), ''), p_payment)
  returning id into v_id;

  update public.profiles set phone = trim(p_phone) where id = auth.uid() and phone is null;
  return v_id;
end $$;

-- Avant d'envoyer le client chez Stripe : la machine est-elle toujours à lui ?
create function public.prepare_card_payment(p_booking uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.bookings;
begin
  select * into b from public.bookings where id = p_booking and user_id = auth.uid() for update;
  if not found then raise exception 'not_found'; end if;
  if b.status in ('cancelled', 'completed') or b.payment_status <> 'unpaid' or coalesce(b.total_cents, 0) <= 0 then
    raise exception 'not_payable';
  end if;
  if b.date < public.today_local() then raise exception 'invalid_date'; end if;
  if b.kind = 'rental' then
    perform pg_advisory_xact_lock(hashtextextended(b.machine_id || b.date::text, 0));
    if public.machine_free(b.machine_id, b.date, b.id) < 1 then raise exception 'unavailable'; end if;
  end if;
  update public.bookings set
    payment_method = 'card',
    -- seule une location carte pas encore confirmée a une échéance ; celle en espèces garde sa machine
    hold_expires_at = case when b.hold_expires_at is not null then now() + interval '35 minutes' end
  where id = b.id;
end $$;

-- Le client annule tant que rien n'est payé et que le jour n'est pas passé.
create function public.cancel_booking(p_booking uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.bookings set status = 'cancelled', hold_expires_at = null
  where id = p_booking and user_id = auth.uid() and status in ('pending', 'confirmed')
    and payment_status = 'unpaid' and date >= public.today_local();
  if not found then raise exception 'not_cancellable'; end if;
end $$;

-- Actions de l'administrateur.
create function public.admin_update_booking(p_booking uuid, p_action text, p_total_cents integer default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.bookings;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'not_found'; end if;

  if p_action = 'quote' then
    if b.kind <> 'service' or b.payment_status <> 'unpaid' or b.status in ('cancelled', 'completed')
       or p_total_cents is null or p_total_cents <= 0 or p_total_cents > 1000000 then
      raise exception 'invalid_action';
    end if;
    update public.bookings set total_cents = p_total_cents, status = 'confirmed' where id = b.id;
  elsif p_action = 'confirm' then
    if b.status <> 'pending' or b.total_cents is null then raise exception 'invalid_action'; end if;
    if b.kind = 'rental' then
      perform pg_advisory_xact_lock(hashtextextended(b.machine_id || b.date::text, 0));
      if public.machine_free(b.machine_id, b.date, b.id) < 1 then raise exception 'unavailable'; end if;
    end if;
    update public.bookings set status = 'confirmed', hold_expires_at = null where id = b.id;
  elsif p_action = 'complete' then
    if b.status <> 'confirmed' then raise exception 'invalid_action'; end if;
    update public.bookings set status = 'completed', hold_expires_at = null where id = b.id;
  elsif p_action = 'cancel' then
    if b.status not in ('pending', 'confirmed') then raise exception 'invalid_action'; end if;
    update public.bookings set status = 'cancelled', hold_expires_at = null where id = b.id;
  elsif p_action = 'cash_paid' then
    if b.payment_status <> 'unpaid' or b.total_cents is null or b.status = 'cancelled' then
      raise exception 'invalid_action';
    end if;
    update public.bookings set payment_status = 'paid', payment_method = 'cash', paid_at = now(), hold_expires_at = null
    where id = b.id;
  else
    raise exception 'invalid_action';
  end if;
end $$;

-- ---------------------------------------------------------------- qui peut appeler quoi
revoke all on function public.handle_new_user(), public.handle_user_email_change(), public.is_admin(),
  public.today_local(), public.machine_free(text, date, uuid), public.availability(date),
  public.check_request(date, text, text), public.create_rental(text, date, text[], text, text, text),
  public.create_service(date, text[], text, text, text, text), public.prepare_card_payment(uuid),
  public.cancel_booking(uuid), public.admin_update_booking(uuid, text, integer)
  from public, anon, authenticated;

grant execute on function public.availability(date) to anon, authenticated;
grant execute on function public.today_local() to anon, authenticated, service_role;
grant execute on function public.is_admin(), public.create_rental(text, date, text[], text, text, text),
  public.create_service(date, text[], text, text, text, text), public.prepare_card_payment(uuid),
  public.cancel_booking(uuid), public.admin_update_booking(uuid, text, integer)
  to authenticated;
