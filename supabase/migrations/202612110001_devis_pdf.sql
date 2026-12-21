-- Prestations : le devis a un numéro et une date d'envoi, pour le PDF téléchargeable avant l'acceptation.
-- Un devis modifié reçoit un nouveau numéro (le PDF est celui du devis en cours). Les trous dans la série sont sans importance.

create sequence public.quote_number_seq;
revoke all on sequence public.quote_number_seq from public, anon, authenticated;

alter table public.bookings add column quote_number integer, add column quote_sent_at timestamptz;

-- Reprise de l'existant : les devis déjà envoyés sont numérotés dans l'ordre de leur demande.
with old as (
  select id, row_number() over (order by created_at, id)::integer as n
  from public.bookings where kind = 'service' and total_cents is not null
)
update public.bookings b
set quote_number = old.n, quote_sent_at = coalesce(b.quote_accepted_at, b.paid_at, b.created_at)
from old where b.id = old.id;
-- la série continue après le dernier numéro repris (is_called = faux tant qu'aucun devis n'existe)
select setval('public.quote_number_seq', greatest((select coalesce(max(quote_number), 0) from public.bookings), 1),
              (select count(*) > 0 from public.bookings where quote_number is not null));

-- Reprend la version de 202612100004, avec le numéro et la date du devis en plus.
create or replace function public.admin_update_booking(p_booking uuid, p_action text, p_total_cents integer default null, p_details text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  b public.bookings;
  v_details text := nullif(trim(coalesce(p_details, '')), '');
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
    -- la prestation reste en attente jusqu'à l'acceptation du client
    -- chaque devis envoyé reçoit son numéro (DEV-année-numéro) : un devis modifié est un nouveau devis
    update public.bookings set total_cents = p_total_cents, quote_details = v_details, status = 'pending', quote_accepted_at = null,
      quote_number = nextval('public.quote_number_seq'), quote_sent_at = now()
    where id = b.id;
    -- le devis apparaît dans la discussion avec le client
    insert into public.booking_messages (booking_id, sender_id, from_admin, kind, body, amount_cents)
    values (b.id, auth.uid(), true, 'quote', coalesce(v_details, 'Devis'), p_total_cents);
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
