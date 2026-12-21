-- Stock des options, et suivi d'une location : confirmée → récupérée → rendue (completed).

alter table public.options add column stock integer not null default 1 check (stock >= 0);
grant update (stock) on public.options to authenticated;

alter table public.bookings drop constraint bookings_status_check;
alter table public.bookings add constraint bookings_status_check
  check (status in ('pending', 'confirmed', 'picked_up', 'completed', 'cancelled'));
alter table public.bookings add column picked_up_at timestamptz;
alter table public.bookings add column completed_at timestamptz;

-- Une location occupe son stock le jour réservé. Si elle n'est pas rendue à temps,
-- elle l'occupe aussi aujourd'hui : le matériel n'est pas là.
create function public.occupies(b public.bookings, p_date date) returns boolean
language sql stable set search_path = '' as $$
  select b.kind = 'rental' and b.status <> 'cancelled'
    and (b.hold_expires_at is null or b.hold_expires_at > now() or b.payment_status = 'paid')
    and (b.date = p_date
         or (b.status = 'picked_up' and b.date < p_date and p_date = public.today_local()));
$$;

create or replace function public.machine_free(p_machine text, p_date date, p_ignore uuid default null) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select greatest(m.stock - (
      select count(*) from public.bookings b
      where b.machine_id = m.id and public.occupies(b, p_date)
        and (p_ignore is null or b.id <> p_ignore)
    ), 0)::integer
    from public.machines m where m.id = p_machine and m.active
  ), 0);
$$;

create function public.option_free(p_option text, p_date date, p_ignore uuid default null) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select greatest(o.stock - (
      select count(*) from public.bookings b
      where b.options @> jsonb_build_array(jsonb_build_object('id', o.id))
        and public.occupies(b, p_date)
        and (p_ignore is null or b.id <> p_ignore)
    ), 0)::integer
    from public.options o where o.id = p_option and o.active
  ), 0);
$$;

create function public.option_availability(p_date date) returns table (option_id text, free integer)
language sql stable security definer set search_path = '' as $$
  select o.id, public.option_free(o.id, p_date) from public.options o where o.active order by o.position;
$$;

-- Verrou unique par jour (une option est partagée entre les machines), puis contrôle du stock.
create function public.reserve_check(p_machine text, p_options text[], p_date date, p_ignore uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_option text;
begin
  perform pg_advisory_xact_lock(hashtextextended('rental:' || p_date::text, 0));
  if public.machine_free(p_machine, p_date, p_ignore) < 1 then raise exception 'unavailable'; end if;
  foreach v_option in array coalesce(p_options, '{}') loop
    if public.option_free(v_option, p_date, p_ignore) < 1 then raise exception 'option_unavailable'; end if;
  end loop;
end $$;

create function public.option_ids(p_options jsonb) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(o ->> 'id'), '{}') from jsonb_array_elements(p_options) o;
$$;

create or replace function public.create_rental(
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

  select * into v_machine from public.machines where id = p_machine and active;
  if not found then raise exception 'unknown_machine'; end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'price_cents', o.price_cents) order by o.position), '[]'::jsonb),
         coalesce(sum(o.price_cents), 0)
    into v_options, v_options_total
    from public.options o where o.active and o.id = any (coalesce(p_options, '{}'));

  perform public.reserve_check(p_machine, public.option_ids(v_options), p_date);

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

create or replace function public.prepare_card_payment(p_booking uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.bookings;
begin
  select * into b from public.bookings where id = p_booking and user_id = auth.uid() for update;
  if not found then raise exception 'not_found'; end if;
  if b.status in ('cancelled', 'completed') or b.payment_status <> 'unpaid' or coalesce(b.total_cents, 0) <= 0 then
    raise exception 'not_payable';
  end if;
  -- machine déjà chez le client : on peut encaisser même si le jour est passé
  if b.status <> 'picked_up' then
    if b.date < public.today_local() then raise exception 'invalid_date'; end if;
    if b.kind = 'rental' then
      perform public.reserve_check(b.machine_id, public.option_ids(b.options), b.date, b.id);
    end if;
  end if;
  update public.bookings set
    payment_method = 'card',
    -- seule une location carte pas encore confirmée a une échéance ; celle en espèces garde sa machine
    hold_expires_at = case when b.hold_expires_at is not null then now() + interval '35 minutes' end
  where id = b.id;
end $$;

create or replace function public.admin_update_booking(p_booking uuid, p_action text, p_total_cents integer default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.bookings;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'not_found'; end if;

  if p_action = 'quote' then
    -- pour une prestation : fixer le prix vaut validation
    if b.kind <> 'service' or b.payment_status <> 'unpaid' or b.status not in ('pending', 'confirmed')
       or p_total_cents is null or p_total_cents <= 0 or p_total_cents > 1000000 then
      raise exception 'invalid_action';
    end if;
    update public.bookings set total_cents = p_total_cents, status = 'confirmed' where id = b.id;
  elsif p_action = 'confirm' then
    if b.status <> 'pending' or b.total_cents is null then raise exception 'invalid_action'; end if;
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
    update public.bookings set payment_status = 'paid', payment_method = 'cash', paid_at = now(), hold_expires_at = null
    where id = b.id;
  else
    raise exception 'invalid_action';
  end if;
end $$;

revoke all on function public.occupies(public.bookings, date), public.option_free(text, date, uuid),
  public.option_availability(date), public.reserve_check(text, text[], date, uuid), public.option_ids(jsonb)
  from public, anon, authenticated;
grant execute on function public.option_availability(date) to anon, authenticated;
