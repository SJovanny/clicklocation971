-- Scénario « suppression de compte » : les réservations réglées sont conservées sur une fiche anonyme,
-- tout le reste disparaît, et la suppression est refusée tant qu'une réservation est en cours.
-- Rejouable sur la base locale (après la migration 202612170003), tout est annulé à la fin :
--   docker exec -i supabase_db_clicklocation971-local psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/suppression_compte.sql
begin;

insert into auth.users (id, email, instance_id, aud, role) values
  ('00000000-0000-0000-0000-0000000000c1', 'client@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a1', 'admin@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000a1';
update public.profiles set full_name = 'Client Test', phone = '0696000001', address = 'Rue Test', loyalty_points_balance = 40
  where id = '00000000-0000-0000-0000-0000000000c1';

create temp table seen (step text primary key, res text not null);
create function pg_temp.attempt(p_step text, p_sql text) returns void language plpgsql as $$
begin
  execute p_sql;
  insert into seen values (p_step, 'ok');
exception when others then
  insert into seen values (p_step, sqlerrm);
end $$;

-- une réservation en cours (espèces, à venir) : la suppression est refusée
insert into public.bookings (id, user_id, kind, status, date, contact_phone, machine_id, machine_name, total_cents, payment_method)
values ('00000000-0000-0000-0000-00000000b001', '00000000-0000-0000-0000-0000000000c1', 'rental', 'confirmed', public.today_local() + 3,
        '0696000001', 'se', 'Kärcher SE', 3500, 'cash');
select pg_temp.attempt('en_cours.refuse', $$select public.erase_account('00000000-0000-0000-0000-0000000000c1')$$);

-- l'administrateur ne peut pas être effacé par cette fonction
select pg_temp.attempt('admin.refuse', $$select public.erase_account('00000000-0000-0000-0000-0000000000a1')$$);

-- réservation terminée et payée (à conserver), une autre annulée non payée (à supprimer), avec un message et une photo
update public.bookings set status = 'completed', payment_status = 'paid', paid_at = now() where id = '00000000-0000-0000-0000-00000000b001';
insert into public.bookings (id, user_id, kind, status, date, contact_phone, address, items, payment_method, photos)
values ('00000000-0000-0000-0000-00000000b002', '00000000-0000-0000-0000-0000000000c1', 'service', 'cancelled', public.today_local() + 5,
        '0696000001', 'Rue Test', '{canape}', 'cash', '{c1/photo.jpg}');
insert into public.booking_messages (booking_id, sender_id, from_admin, body)
values ('00000000-0000-0000-0000-00000000b002', '00000000-0000-0000-0000-0000000000c1', false, 'Bonjour');
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ('00000000-0000-0000-0000-0000000000c1', 'https://t/push', 'k', 'a');

create temp table photos_out (p text[]);
insert into photos_out select public.erase_account('00000000-0000-0000-0000-0000000000c1');
insert into seen select 'photos.renvoyees', (p = '{c1/photo.jpg}')::text from photos_out;

insert into seen select 'reservation_reglee.gardee', exists (select 1 from public.bookings where id = '00000000-0000-0000-0000-00000000b001')::text;
insert into seen select 'reservation_annulee.supprimee', (not exists (select 1 from public.bookings where id = '00000000-0000-0000-0000-00000000b002'))::text;
insert into seen select 'messages.supprimes', (not exists (select 1 from public.booking_messages where booking_id = '00000000-0000-0000-0000-00000000b002'))::text;
insert into seen select 'push.supprime', (not exists (select 1 from public.push_subscriptions where user_id = '00000000-0000-0000-0000-0000000000c1'))::text;
insert into seen select 'profil.vide',
  (email is null and full_name is null and phone is null and address is null and loyalty_points_balance = 0 and erased_at is not null)::text
  from public.profiles where id = '00000000-0000-0000-0000-0000000000c1';

-- la connexion peut maintenant être supprimée sans emporter le profil ni la réservation conservée
delete from auth.users where id = '00000000-0000-0000-0000-0000000000c1';
insert into seen select 'connexion.supprimee', (not exists (select 1 from auth.users where id = '00000000-0000-0000-0000-0000000000c1'))::text;
insert into seen select 'profil.survit', exists (select 1 from public.profiles where id = '00000000-0000-0000-0000-0000000000c1')::text;
insert into seen select 'reservation.survit', exists (select 1 from public.bookings where id = '00000000-0000-0000-0000-00000000b001')::text;

do $$
declare
  r record;
  failed boolean := false;
  expected jsonb := '{
    "en_cours.refuse": "booking_in_progress",
    "admin.refuse": "not_found",
    "photos.renvoyees": "true", "reservation_reglee.gardee": "true", "reservation_annulee.supprimee": "true",
    "messages.supprimes": "true", "push.supprime": "true", "profil.vide": "true",
    "connexion.supprimee": "true", "profil.survit": "true", "reservation.survit": "true"
  }';
begin
  for r in select * from jsonb_each_text(expected) loop
    if (select res from seen where step = r.key) is distinct from r.value then
      raise warning 'ECHEC % : attendu %, obtenu %', r.key, r.value, (select res from seen where step = r.key);
      failed := true;
    end if;
  end loop;
  if failed then raise exception 'scénario suppression_compte : échec'; end if;
  raise notice 'scénario suppression_compte : OK';
end $$;

rollback;
