-- Une réservation à la fois : un client qui a déjà une location ou une prestation en cours n'en prend pas une autre.
-- Il peut recommencer quand la précédente est terminée (appareil rendu, ou prestation réalisée) ET réglée (carte ou espèces),
-- ou quand elle est annulée.
--
-- Ce qui compte comme « en cours » :
--   en attente, confirmée, récupérée   → oui ;
--   terminée mais pas encore réglée    → oui (l'administrateur enregistre le paiement sur place) ;
--   terminée et payée ou remboursée    → non ;
--   annulée                            → non ;
--   carte jamais payée dont les 35 minutes sont écoulées → non : elle ne retient plus rien (voir occupies), et
--     le client ne pourrait pas l'annuler si son jour est passé.

create function public.has_open_booking() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.bookings b
    where b.user_id = auth.uid()
      and b.status <> 'cancelled'
      and not (b.status = 'completed' and b.payment_status in ('paid', 'refunded'))
      and not (b.payment_status = 'unpaid' and b.hold_expires_at is not null and b.hold_expires_at <= now())
  );
$$;

revoke all on function public.has_open_booking() from public, anon;
grant execute on function public.has_open_booking() to authenticated;

-- Reprend la version de 202612080002, avec le contrôle en plus (après les contrôles de la demande elle-même).
-- Plus « stable » : le verrou doit précéder la lecture, qui doit voir ce que l'autre demande vient de valider.
create or replace function public.check_request(p_date date, p_phone text, p_payment text) returns void
language plpgsql set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_date is null or p_date < public.today_local() or p_date > public.today_local() + 180 then
    raise exception 'invalid_date';
  end if;
  if p_phone is null or length(trim(p_phone)) not between 6 and 30 then raise exception 'invalid_phone'; end if;
  if p_payment is null or p_payment not in ('card', 'cash') then raise exception 'invalid_payment'; end if;
  -- Deux demandes simultanées du même client passent l'une après l'autre (le verrou tombe à la fin de la transaction).
  perform pg_advisory_xact_lock(hashtextextended('open_booking:' || auth.uid()::text, 0));
  if public.has_open_booking() then raise exception 'booking_in_progress'; end if;
  -- Frein simple contre le remplissage de l'agenda par un seul compte.
  if (select count(*) from public.bookings
      where user_id = auth.uid() and status <> 'cancelled' and payment_status = 'unpaid'
        and date >= public.today_local()) >= 5 then
    raise exception 'too_many_pending';
  end if;
end $$;
