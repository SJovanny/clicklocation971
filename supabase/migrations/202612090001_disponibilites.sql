-- Disponibilités définies par l'administrateur (jours fermés, matériel indisponible un jour donné)
-- et alertes « prévenez-moi » quand une machine redevient disponible.
-- Le stock lui-même (machines.stock, options.stock) existe déjà : à 0, plus aucune réservation n'est possible.

-- ---------------------------------------------------------------- jours bloqués
-- scope 'all'     : l'atelier est fermé ce jour-là (locations et prestations)
-- scope 'machine' : une machine est indisponible ce jour-là (item_id = machines.id)
-- scope 'option'  : une option est indisponible ce jour-là (item_id = options.id)
create table public.day_blocks (
  date date not null,
  scope text not null check (scope in ('all', 'machine', 'option')),
  item_id text not null default '',
  reason text check (length(reason) <= 120),
  created_at timestamptz not null default now(),
  primary key (date, scope, item_id),
  check ((scope = 'all') = (item_id = ''))
);

alter table public.day_blocks enable row level security;
revoke all on public.day_blocks from public, anon, authenticated;
grant all on public.day_blocks to service_role;
-- Le calendrier est public : on y voit les jours fermés, pas les réservations des autres.
grant select on public.day_blocks to anon, authenticated;
grant insert, delete on public.day_blocks to authenticated;

create policy "jours bloqués : lecture" on public.day_blocks for select to anon, authenticated using (true);
create policy "jours bloqués : ajout admin" on public.day_blocks for insert to authenticated
  with check ((select public.is_admin()));
create policy "jours bloqués : suppression admin" on public.day_blocks for delete to authenticated
  using ((select public.is_admin()));

create function public.is_blocked(p_scope text, p_item text, p_date date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.day_blocks
    where date = p_date and (scope = 'all' or (scope = p_scope and item_id = p_item))
  );
$$;

-- ---------------------------------------------------------------- disponibilité : les blocs comptent
create or replace function public.machine_free(p_machine text, p_date date, p_ignore uuid default null) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case when public.is_blocked('machine', m.id, p_date) then 0 else greatest(m.stock - (
      select count(*) from public.bookings b
      where b.machine_id = m.id and public.occupies(b, p_date)
        and (p_ignore is null or b.id <> p_ignore)
    ), 0)::integer end
    from public.machines m where m.id = p_machine and m.active
  ), 0);
$$;

create or replace function public.option_free(p_option text, p_date date, p_ignore uuid default null) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case when public.is_blocked('option', o.id, p_date) then 0 else greatest(o.stock - (
      select count(*) from public.bookings b
      where b.options @> jsonb_build_array(jsonb_build_object('id', o.id))
        and public.occupies(b, p_date)
        and (p_ignore is null or b.id <> p_ignore)
    ), 0)::integer end
    from public.options o where o.id = p_option and o.active
  ), 0);
$$;

-- Même contrôle qu'avant, avec des messages qui disent pourquoi la machine n'est pas disponible.
create or replace function public.reserve_check(p_machine text, p_options text[], p_date date, p_ignore uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_option text;
  v_stock integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('rental:' || p_date::text, 0));
  if public.is_blocked('all', '', p_date) then raise exception 'day_closed'; end if;
  if public.machine_free(p_machine, p_date, p_ignore) < 1 then
    select stock into v_stock from public.machines where id = p_machine;
    if coalesce(v_stock, 0) = 0 then raise exception 'out_of_stock'; end if;
    if public.is_blocked('machine', p_machine, p_date) then raise exception 'machine_blocked'; end if;
    raise exception 'unavailable';
  end if;
  foreach v_option in array coalesce(p_options, '{}') loop
    if public.option_free(v_option, p_date, p_ignore) < 1 then raise exception 'option_unavailable'; end if;
  end loop;
end $$;

-- Une prestation n'a pas de stock, mais ne se fait pas un jour de fermeture.
create or replace function public.create_service(
  p_date date, p_items text[], p_address text, p_phone text, p_payment text, p_details text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_items text[];
begin
  perform public.check_request(p_date, p_phone, p_payment);
  if public.is_blocked('all', '', p_date) then raise exception 'day_closed'; end if;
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

-- Ce que voit le calendrier : pour chaque jour et chaque machine proposée, combien d'exemplaires
-- restent et pourquoi il n'en reste pas. Du plus fort au plus faible :
-- closed (atelier fermé) > blocked (machine retirée ce jour) > out (stock à 0) > booked (déjà louée) > ok.
create function public.calendar_availability(p_from date, p_to date)
returns table (day date, machine_id text, free integer, state text)
language sql stable security definer set search_path = '' as $$
  select d::date, m.id, f.free,
    case
      when public.is_blocked('all', '', d::date) then 'closed'
      when public.is_blocked('machine', m.id, d::date) then 'blocked'
      when m.stock = 0 then 'out'
      when f.free = 0 then 'booked'
      else 'ok'
    end
  from generate_series(p_from, least(p_to, p_from + 200), interval '1 day') d
  cross join public.machines m
  cross join lateral (select public.machine_free(m.id, d::date) as free) f
  where m.active
  order by 1, m.position;
$$;

-- ---------------------------------------------------------------- alertes de disponibilité
-- machine + date : « prévenez-moi si cette machine se libère ce jour-là »
-- date seule     : « n'importe quelle machine ce jour-là »
-- machine seule  : « prévenez-moi quand cette machine est de nouveau en stock »
create table public.stock_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  machine_id text references public.machines (id) on delete cascade,
  date date,
  created_at timestamptz not null default now(),
  notified_at timestamptz,
  check (machine_id is not null or date is not null)
);

-- Une seule alerte en attente par demande.
create unique index stock_alerts_open_idx
  on public.stock_alerts (user_id, coalesce(machine_id, ''), coalesce(date, date '0001-01-01'))
  where notified_at is null;
create index stock_alerts_waiting_idx on public.stock_alerts (date) where notified_at is null;

alter table public.stock_alerts enable row level security;
revoke all on public.stock_alerts from public, anon, authenticated;
grant all on public.stock_alerts to service_role;
grant select, delete on public.stock_alerts to authenticated;
create policy "alertes : les siennes ou admin" on public.stock_alerts for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy "alertes : supprimer les siennes" on public.stock_alerts for delete to authenticated
  using (user_id = (select auth.uid()));

-- Ce que l'alerte attend est-il arrivé ?
create function public.alert_ready(p_machine text, p_date date) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when p_date is null then exists (select 1 from public.machines m where m.id = p_machine and m.active and m.stock > 0)
    when p_machine is null then exists (select 1 from public.machines m where m.active and public.machine_free(m.id, p_date) > 0)
    else public.machine_free(p_machine, p_date) > 0
  end;
$$;

create function public.watch_stock(p_machine text, p_date date default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_machine is null and p_date is null then raise exception 'invalid_action'; end if;
  if p_machine is not null and not exists (select 1 from public.machines where id = p_machine and active) then
    raise exception 'unknown_machine';
  end if;
  if p_date is not null and (p_date < public.today_local() or p_date > public.today_local() + 180) then
    raise exception 'invalid_date';
  end if;
  -- Inutile de s'abonner à ce qui est déjà disponible : on réserve.
  if public.alert_ready(p_machine, p_date) then raise exception 'already_available'; end if;
  if (select count(*) from public.stock_alerts where user_id = auth.uid() and notified_at is null) >= 10 then
    raise exception 'too_many_alerts';
  end if;
  insert into public.stock_alerts (user_id, machine_id, date) values (auth.uid(), p_machine, p_date)
  on conflict do nothing;
end $$;

-- Appelée par le serveur (clé secrète) après chaque changement qui libère du matériel, et chaque jour.
-- Marque les alertes satisfaites comme envoyées et les renvoie pour la notification.
create function public.claim_stock_alerts() returns table (alert_id uuid, user_id uuid, machine_id text, machine_name text, date date)
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.stock_alerts a
    where (a.notified_at is null and a.date < public.today_local()) or a.notified_at < now() - interval '30 days';
  return query
    with released as (
      update public.stock_alerts a set notified_at = now()
      where a.notified_at is null and public.alert_ready(a.machine_id, a.date)
      returning a.id, a.user_id, a.machine_id, a.date
    )
    select r.id, r.user_id, r.machine_id, m.name, r.date
    from released r left join public.machines m on m.id = r.machine_id;
end $$;

-- ---------------------------------------------------------------- qui peut appeler quoi
revoke all on function public.is_blocked(text, text, date), public.calendar_availability(date, date),
  public.alert_ready(text, date), public.watch_stock(text, date), public.claim_stock_alerts()
  from public, anon, authenticated;
grant execute on function public.calendar_availability(date, date) to anon, authenticated;
grant execute on function public.watch_stock(text, date) to authenticated;
grant execute on function public.claim_stock_alerts() to service_role;
