-- Prestations : le devis de l'administrateur doit d'abord être accepté par le client.
--   espèces : l'acceptation confirme la prestation aussitôt ;
--   carte   : l'acceptation ouvre le paiement Stripe, et c'est le paiement validé qui confirme.
-- Tant que le devis n'est pas accepté, la prestation reste « en attente » et rien ne peut être payé.

alter table public.bookings add column quote_accepted_at timestamptz;

-- Reprise de l'existant. Avant cette migration, envoyer un devis confirmait la prestation d'office.
--   payée, terminée ou annulée : le devis est tenu pour accepté (on ne touche pas à l'historique) ;
--   devis en attente de règlement : il repasse « en attente » et le client doit l'accepter.
update public.bookings
set quote_accepted_at = coalesce(paid_at, completed_at, created_at)
where kind = 'service' and total_cents is not null
  and (payment_status <> 'unpaid' or status in ('completed', 'cancelled'));

update public.bookings
set status = 'pending'
where kind = 'service' and total_cents is not null and status = 'confirmed'
  and payment_status = 'unpaid' and quote_accepted_at is null;

-- ---------------------------------------------------------------- acceptation par le client
-- Renvoie true à la première acceptation, false si le devis l'était déjà (double clic, retour arrière).
create function public.accept_quote(p_booking uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  b public.bookings;
begin
  select * into b from public.bookings where id = p_booking and user_id = auth.uid() for update;
  if not found then raise exception 'not_found'; end if;
  if b.kind <> 'service' or b.total_cents is null or b.payment_status <> 'unpaid'
     or b.status not in ('pending', 'confirmed') then
    raise exception 'invalid_action';
  end if;
  if b.quote_accepted_at is not null then return false; end if;
  if b.date < public.today_local() then raise exception 'invalid_date'; end if;

  update public.bookings set
    quote_accepted_at = now(),
    -- espèces : confirmée tout de suite ; carte : confirmée par le paiement (voir syncCheckout)
    status = case when b.payment_method = 'cash' then 'confirmed' else b.status end
  where id = b.id;
  return true;
end $$;

revoke all on function public.accept_quote(uuid) from public, anon;
grant execute on function public.accept_quote(uuid) to authenticated;

-- La garde unique : une prestation dont le devis n'est pas accepté ne se paie pas et ne se confirme pas.
-- Appelée par prepare_card_payment et admin_update_booking ; la règle miroir de l'interface est lib/quote.ts.
create function public.assert_quote_accepted(b public.bookings) returns void
language plpgsql stable set search_path = '' as $$
begin
  if b.kind = 'service' and b.quote_accepted_at is null then raise exception 'quote_not_accepted'; end if;
end $$;

revoke all on function public.assert_quote_accepted(public.bookings) from public, anon, authenticated;

-- ---------------------------------------------------------------- paiement par carte : devis accepté d'abord
-- Reprend la version de 202612080003, avec la seule garde « devis accepté » en plus.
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
  perform public.assert_quote_accepted(b);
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

-- ---------------------------------------------------------------- actions de l'administrateur
-- Reprend la dernière version (202612100001), avec trois changements pour les prestations :
--   devis    : le client doit l'accepter ; un devis modifié après acceptation est à accepter de nouveau ;
--   confirm, cash_paid : impossibles tant que le devis n'est pas accepté.
create or replace function public.admin_update_booking(p_booking uuid, p_action text, p_total_cents integer default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.bookings;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'not_found'; end if;

  if p_action = 'quote' then
    if b.kind <> 'service' or b.payment_status <> 'unpaid' or b.status not in ('pending', 'confirmed')
       or p_total_cents is null or p_total_cents <= 0 or p_total_cents > 1000000 then
      raise exception 'invalid_action';
    end if;
    -- la prestation reste en attente jusqu'à l'acceptation du client
    update public.bookings set total_cents = p_total_cents, status = 'pending', quote_accepted_at = null where id = b.id;
    -- le devis apparaît dans la discussion avec le client
    insert into public.booking_messages (booking_id, sender_id, from_admin, kind, body, amount_cents)
    values (b.id, auth.uid(), true, 'quote', 'Devis', p_total_cents);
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
