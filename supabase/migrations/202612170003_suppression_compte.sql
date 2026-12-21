-- Suppression de son compte par le client.
--
-- Ce que la loi oblige à garder (justificatifs de paiement, dix ans) reste : les réservations réglées ou remboursées
-- gardent leur adresse, leur téléphone et leur montant. Tout le reste disparaît : profil (nom, e-mail, téléphone, adresse),
-- réservations non réglées et leurs messages, alertes de stock, appareils de notification, points et bons de fidélité.
--
-- Une réservation réglée pointe toujours vers un profil (user_id est « on delete restrict »). Le profil n'est donc pas
-- supprimé : il est vidé et devient une fiche anonyme, détachée de la connexion (auth.users) qui, elle, est supprimée.
-- Pour que la suppression de la connexion ne l'emporte pas avec elle, le lien profiles.id -> auth.users disparaît.

alter table public.profiles drop constraint profiles_id_fkey;

-- Un profil sans connexion ne peut plus être qu'une fiche effacée : on la reconnaît à cette date.
alter table public.profiles add column erased_at timestamptz;

-- Réservé à la clé serveur (le serveur a déjà vérifié qui appelle et qu'aucune réservation n'est en cours).
-- Renvoie les photos à supprimer du stockage : celles de réservations supprimées, jamais celles d'une réservation conservée.
create function public.erase_account(p_user uuid) returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  v_photos text[];
begin
  if p_user is null or not exists (select 1 from public.profiles where id = p_user and role = 'customer') then
    raise exception 'not_found';
  end if;
  if exists (
    select 1 from public.bookings b
    where b.user_id = p_user
      and b.status <> 'cancelled'
      and not (b.status = 'completed' and b.payment_status in ('paid', 'refunded'))
      and not (b.payment_status = 'unpaid' and b.hold_expires_at is not null and b.hold_expires_at <= now())
  ) then
    raise exception 'booking_in_progress';
  end if;

  -- Rien n'est à conserver pour une réservation jamais réglée (annulée ou expirée) ; ses messages partent avec elle.
  select coalesce(array_agg(distinct p), '{}') into v_photos
    from public.bookings b, unnest(b.photos) p
    where b.user_id = p_user and b.payment_status = 'unpaid';
  delete from public.bookings where user_id = p_user and payment_status = 'unpaid';

  delete from public.push_subscriptions where user_id = p_user;
  delete from public.stock_alerts where user_id = p_user;
  delete from public.coupons where user_id = p_user;
  delete from public.loyalty_ledger where user_id = p_user;

  update public.profiles
  set email = null, full_name = null, phone = null, address = null, address_lat = null, address_lon = null,
      loyalty_points_balance = 0, erased_at = now()
  where id = p_user;

  return v_photos;
end $$;

revoke all on function public.erase_account(uuid) from public, anon, authenticated;
grant execute on function public.erase_account(uuid) to service_role;
