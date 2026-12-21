-- Certains accessoires (perche, rallonge, visseuse) se louent sans machine.
-- Une location porte donc soit une machine, soit au moins une option « louable seule ».

alter table public.options add column standalone boolean not null default false;
grant update (standalone) on public.options to authenticated;
update public.options set standalone = true where id in ('perche', 'rallonge-hp', 'visseuse');

-- L'ancienne règle exigeait une machine pour toute location.
do $$
declare
  v_name text;
begin
  for v_name in
    select conname from pg_constraint
    where conrelid = 'public.bookings'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%machine_id IS NOT NULL%'
  loop
    execute format('alter table public.bookings drop constraint %I', v_name);
  end loop;
end $$;

alter table public.bookings add constraint bookings_rental_check
  check (kind <> 'rental' or (total_cents is not null and (machine_id is not null or jsonb_array_length(options) > 0)));

-- Sans machine, on ne contrôle que la fermeture et le stock des options.
create or replace function public.reserve_check(p_machine text, p_options text[], p_date date, p_ignore uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_option text;
  v_stock integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('rental:' || p_date::text, 0));
  if public.is_blocked('all', '', p_date) then raise exception 'day_closed'; end if;
  if p_machine is not null and public.machine_free(p_machine, p_date, p_ignore) < 1 then
    select stock into v_stock from public.machines where id = p_machine;
    if coalesce(v_stock, 0) = 0 then raise exception 'out_of_stock'; end if;
    if public.is_blocked('machine', p_machine, p_date) then raise exception 'machine_blocked'; end if;
    raise exception 'unavailable';
  end if;
  foreach v_option in array coalesce(p_options, '{}') loop
    if public.option_free(v_option, p_date, p_ignore) < 1 then raise exception 'option_unavailable'; end if;
  end loop;
end $$;

create or replace function public.create_rental(
  p_machine text, p_date date, p_options text[], p_phone text, p_payment text, p_details text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_machine public.machines;
  v_options jsonb;
  v_options_total integer;
  v_dependent boolean;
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

  insert into public.bookings (
    user_id, kind, date, contact_phone, machine_id, machine_name, options, details,
    total_cents, payment_method, hold_expires_at
  ) values (
    auth.uid(), 'rental', p_date, trim(p_phone), v_machine.id, v_machine.name, v_options, nullif(trim(p_details), ''),
    coalesce(v_machine.price_cents, 0) + v_options_total, p_payment,
    case when p_payment = 'card' then now() + interval '35 minutes' end
  ) returning id into v_id;

  update public.profiles set phone = trim(p_phone) where id = auth.uid() and phone is null;
  return v_id;
end $$;
