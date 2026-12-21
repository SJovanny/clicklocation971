-- Prestations : photos du client (3 au maximum) et discussion avec l'administrateur.
-- Les photos sont déposées dans un espace privé, rangées dans un dossier au nom du client.
-- La discussion n'est pas en temps réel : le navigateur relit les messages à intervalle régulier.

-- ---------------------------------------------------------------- photos
alter table public.bookings
  add column photos text[] not null default '{}' check (cardinality(photos) <= 3);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('prestations', 'prestations', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Nombre de fichiers déjà déposés par un client. Fonction à part : une politique qui relit sa propre table
-- tourne en boucle (récursion infinie), alors que la fonction lit sans passer par les politiques.
create function public.prestation_files(p_user uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer from storage.objects
  where bucket_id = 'prestations' and (storage.foldername(name))[1] = p_user::text;
$$;
revoke all on function public.prestation_files(uuid) from public, anon;
grant execute on function public.prestation_files(uuid) to authenticated;

-- Dépôt dans son propre dossier, 60 fichiers au plus par client (frein contre le remplissage de l'espace).
create policy "prestations : dépôt dans son dossier" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'prestations'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.prestation_files((select auth.uid())) < 60
  );

create policy "prestations : lecture" on storage.objects for select to authenticated
  using (
    bucket_id = 'prestations'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_admin()))
  );

-- Le client retire une photo tant qu'elle n'est liée à aucune demande.
create policy "prestations : suppression avant envoi" on storage.objects for delete to authenticated
  using (
    bucket_id = 'prestations'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and not exists (select 1 from public.bookings b where storage.objects.name = any (b.photos))
  );

drop function public.create_service(date, text[], text, text, text, text);

create or replace function public.create_service(
  p_date date, p_items text[], p_address text, p_phone text, p_payment text, p_details text default null,
  p_photos text[] default '{}'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_items text[];
  v_photos text[];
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

  insert into public.bookings (user_id, kind, date, contact_phone, items, address, details, payment_method, photos)
  values (auth.uid(), 'service', p_date, trim(p_phone), v_items, trim(p_address), nullif(trim(p_details), ''), p_payment, v_photos)
  returning id into v_id;

  update public.profiles set phone = trim(p_phone) where id = auth.uid() and phone is null;
  return v_id;
end $$;

revoke all on function public.create_service(date, text[], text, text, text, text, text[]) from public, anon;
grant execute on function public.create_service(date, text[], text, text, text, text, text[]) to authenticated;

-- ---------------------------------------------------------------- discussion
create table public.booking_messages (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  sender_id uuid not null references public.profiles (id),
  from_admin boolean not null,
  kind text not null default 'text' check (kind in ('text', 'quote')),
  body text not null check (length(body) between 1 and 1000),
  amount_cents integer,
  created_at timestamptz not null default now()
);
create index booking_messages_booking_idx on public.booking_messages (booking_id, created_at);

alter table public.booking_messages enable row level security;
revoke all on public.booking_messages from public, anon, authenticated;
grant all on public.booking_messages to service_role;
grant select on public.booking_messages to authenticated;

create policy "messages : ceux de ses demandes ou admin" on public.booking_messages for select to authenticated
  using (
    (select public.is_admin())
    or exists (select 1 from public.bookings b where b.id = booking_id and b.user_id = (select auth.uid()))
  );

-- Seule voie d'écriture : le client écrit sur sa demande, l'administrateur sur n'importe laquelle.
create function public.send_booking_message(p_booking uuid, p_body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  b public.bookings;
  v_admin boolean := public.is_admin();
  v_body text := trim(coalesce(p_body, ''));
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into b from public.bookings where id = p_booking for share;
  -- une demande qui n'est pas la sienne est traitée comme inexistante
  if not found or (not v_admin and b.user_id <> auth.uid()) then raise exception 'not_found'; end if;
  if b.kind <> 'service' then raise exception 'invalid_action'; end if;
  if b.status in ('cancelled', 'completed') then raise exception 'chat_closed'; end if;
  if length(v_body) not between 1 and 1000 then raise exception 'empty_message'; end if;
  if (select count(*) from public.booking_messages where booking_id = b.id) >= 200 then
    raise exception 'too_many_messages';
  end if;

  insert into public.booking_messages (booking_id, sender_id, from_admin, body)
  values (b.id, auth.uid(), v_admin and b.user_id <> auth.uid(), v_body)
  returning id into v_id;
  return v_id;
end $$;

revoke all on function public.send_booking_message(uuid, text) from public, anon;
grant execute on function public.send_booking_message(uuid, text) to authenticated;

-- ---------------------------------------------------------------- le devis écrit dans la discussion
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
    -- le devis apparaît dans la discussion avec le client
    insert into public.booking_messages (booking_id, sender_id, from_admin, kind, body, amount_cents)
    values (b.id, auth.uid(), true, 'quote', 'Devis', p_total_cents);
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
