-- Audit RLS de bout en bout : ce que peuvent faire un visiteur (anon), deux clients (A et B) et un administrateur,
-- table par table, fonction par fonction, et dans le stockage. Rejouable sur la base locale, tout est annulé à la fin :
--   docker exec -i supabase_db_clicklocation971-local psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/rls_complet.sql
-- Chaque ligne « attendu » est une règle de sécurité : si l'une change, le scénario échoue.
begin;

-- Les comptes de décompte partent d'une base vide (annulé à la fin avec tout le reste).
truncate public.profiles, public.day_blocks, public.admin_notifications cascade;

insert into auth.users (id, email, instance_id, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c1', 'a@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c2', 'b@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000d1', 'd@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000a1';

-- Un compte créé avec des métadonnées qui réclament le rôle admin reste un client.
insert into auth.users (id, email, instance_id, aud, role, raw_user_meta_data, raw_app_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', 'evil@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   '{"role":"admin","full_name":"Evil"}', '{"role":"admin"}');

insert into public.bookings (id, user_id, kind, date, contact_phone, items, address, payment_method, status) values
  ('00000000-0000-0000-0000-00000000b001', '00000000-0000-0000-0000-0000000000c1', 'service', public.today_local() + 5, '0696000001', '{canape}', 'Rue A, Fort-de-France', 'cash', 'pending'),
  ('00000000-0000-0000-0000-00000000b002', '00000000-0000-0000-0000-0000000000c2', 'service', public.today_local() + 5, '0696000002', '{canape}', 'Rue B, Fort-de-France', 'cash', 'pending');
insert into public.bookings (id, user_id, kind, date, contact_phone, machine_id, machine_name, total_cents, payment_method) values
  ('00000000-0000-0000-0000-00000000b003', '00000000-0000-0000-0000-0000000000c2', 'rental', public.today_local() + 6, '0696000002', 'se', 'Kärcher SE', 3500, 'cash');
insert into public.booking_messages (booking_id, sender_id, from_admin, body)
  values ('00000000-0000-0000-0000-00000000b002', '00000000-0000-0000-0000-0000000000c2', false, 'Message privé de B');
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values ('00000000-0000-0000-0000-0000000000c2', 'https://fcm.googleapis.com/fcm/send/b', 'k', 'a');
insert into public.stock_alerts (user_id, machine_id) values ('00000000-0000-0000-0000-0000000000c2', 'se');
insert into public.admin_notifications (title, body, url) values ('Cloche', 'privé', '/');
insert into public.day_blocks (date, scope, item_id, reason) values (public.today_local() + 20, 'all', '', 'Motif privé');
insert into storage.objects (bucket_id, name) values
  ('prestations', '00000000-0000-0000-0000-0000000000c2/b.jpg'),
  ('prestations', '00000000-0000-0000-0000-0000000000c1/a.jpg'),
  ('prestations', '00000000-0000-0000-0000-0000000000d1/d.jpg');

update public.machines set stock = 0 where id = 'puzzi';

create temp table seen (step text primary key, res text not null);
grant all on seen to anon, authenticated, service_role;

-- Une requête de lecture : « ok N » (N lignes visibles) ou le message de refus.
create function pg_temp.q(p_step text, p_sql text) returns void language plpgsql as $$
declare n bigint;
begin
  execute format('select count(*) from (%s) q', p_sql) into n;
  insert into seen values (p_step, 'ok ' || n);
exception when others then
  insert into seen values (p_step, sqlerrm);
end $$;
-- Une écriture : « ok N » (N lignes touchées, 0 = bloquée en silence par RLS) ou le message de refus.
create function pg_temp.d(p_step text, p_sql text) returns void language plpgsql as $$
declare n bigint;
begin
  execute p_sql;
  get diagnostics n = row_count;
  insert into seen values (p_step, 'ok ' || n);
exception when others then
  insert into seen values (p_step, sqlerrm);
end $$;
grant execute on function pg_temp.q(text, text), pg_temp.d(text, text) to anon, authenticated, service_role;

\o /dev/null

-- ================================================================ visiteur (anon)
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select pg_temp.q('anon.profiles', $$select * from public.profiles$$);
select pg_temp.q('anon.bookings', $$select * from public.bookings$$);
select pg_temp.q('anon.booking_messages', $$select * from public.booking_messages$$);
select pg_temp.q('anon.push_subscriptions', $$select * from public.push_subscriptions$$);
select pg_temp.q('anon.stock_alerts', $$select * from public.stock_alerts$$);
select pg_temp.q('anon.admin_notifications', $$select * from public.admin_notifications$$);
select pg_temp.q('anon.machines', $$select * from public.machines$$);
select pg_temp.q('anon.options', $$select * from public.options$$);
select pg_temp.q('anon.day_blocks.reason', $$select reason from public.day_blocks$$);
select pg_temp.q('anon.day_blocks.date', $$select date from public.day_blocks$$);
select pg_temp.q('anon.storage.objects', $$select * from storage.objects$$);
select pg_temp.d('anon.fn.availability', $$select * from public.availability(public.today_local() + 1)$$);
select pg_temp.d('anon.fn.calendar_availability', $$select * from public.calendar_availability(public.today_local(), public.today_local() + 3)$$);
select pg_temp.d('anon.fn.create_rental', $$select public.create_rental('se', public.today_local() + 1, '{}', '0696000009', 'cash')$$);
select pg_temp.d('anon.fn.watch_stock', $$select public.watch_stock('se', null)$$);
select pg_temp.d('anon.fn.is_admin', $$select public.is_admin()$$);
select pg_temp.d('anon.fn.machine_free', $$select public.machine_free('se', public.today_local() + 1)$$);
select pg_temp.d('anon.fn.claim_stock_alerts', $$select * from public.claim_stock_alerts()$$);
select pg_temp.d('anon.fn.admin_update_booking', $$select public.admin_update_booking('00000000-0000-0000-0000-00000000b001', 'cancel')$$);
select pg_temp.d('anon.insert.machines', $$insert into public.machines (id, name, price_cents) values ('x', 'x', 1)$$);

-- ================================================================ client A
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
-- lecture : seulement le sien
select pg_temp.q('A.profiles.visibles', $$select * from public.profiles$$);
select pg_temp.q('A.bookings.visibles', $$select * from public.bookings$$);
select pg_temp.q('A.messages.visibles', $$select * from public.booking_messages$$);
select pg_temp.q('A.stock_alerts.visibles', $$select * from public.stock_alerts$$);
select pg_temp.q('A.push_subscriptions', $$select * from public.push_subscriptions$$);
select pg_temp.q('A.admin_notifications', $$select * from public.admin_notifications$$);
select pg_temp.q('A.day_blocks.reason', $$select reason from public.day_blocks$$);
select pg_temp.q('A.storage.visibles', $$select * from storage.objects where bucket_id = 'prestations'$$);
-- profil : nom oui, rôle et e-mail non, celui d'un autre non
select pg_temp.d('A.profil.nom', $$update public.profiles set full_name = 'Alice' where id = '00000000-0000-0000-0000-0000000000c1'$$);
select pg_temp.d('A.profil.role', $$update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000c1'$$);
select pg_temp.d('A.profil.email', $$update public.profiles set email = 'x@t.test' where id = '00000000-0000-0000-0000-0000000000c1'$$);
select pg_temp.d('A.profil.cloche', $$update public.profiles set notifications_seen_at = now() where id = '00000000-0000-0000-0000-0000000000c1'$$);
select pg_temp.d('A.profil.autrui', $$update public.profiles set full_name = 'Pirate' where id = '00000000-0000-0000-0000-0000000000c2'$$);
select pg_temp.d('A.profil.insert', $$insert into public.profiles (id, role) values (gen_random_uuid(), 'admin')$$);
select pg_temp.d('A.profil.delete', $$delete from public.profiles where id = '00000000-0000-0000-0000-0000000000c1'$$);
-- réservations : aucune écriture directe, ni sur les siennes
select pg_temp.d('A.booking.insert', $$insert into public.bookings (user_id, kind, date, contact_phone, items, address, payment_method) values ('00000000-0000-0000-0000-0000000000c1', 'service', public.today_local() + 1, '0696000001', '{canape}', 'Rue A', 'cash')$$);
select pg_temp.d('A.booking.prix', $$update public.bookings set total_cents = 1 where id = '00000000-0000-0000-0000-00000000b001'$$);
select pg_temp.d('A.booking.paye', $$update public.bookings set payment_status = 'paid' where id = '00000000-0000-0000-0000-00000000b001'$$);
select pg_temp.d('A.booking.delete', $$delete from public.bookings where id = '00000000-0000-0000-0000-00000000b001'$$);
-- messages
select pg_temp.d('A.message.insert', $$insert into public.booking_messages (booking_id, sender_id, from_admin, body) values ('00000000-0000-0000-0000-00000000b001', '00000000-0000-0000-0000-0000000000c1', true, 'je me fais passer pour admin')$$);
select pg_temp.d('A.fn.message.chez_autrui', $$select public.send_booking_message('00000000-0000-0000-0000-00000000b002', 'intrus')$$);
select pg_temp.d('A.fn.message.chez_soi', $$select public.send_booking_message('00000000-0000-0000-0000-00000000b001', 'bonjour')$$);
-- catalogue et jours : lecture seule
select pg_temp.d('A.machines.prix', $$update public.machines set price_cents = 1 where id = 'se'$$);
select pg_temp.d('A.machines.insert', $$insert into public.machines (id, name, price_cents) values ('x', 'x', 1)$$);
select pg_temp.d('A.machines.delete', $$delete from public.machines where id = 'puzzi'$$);
select pg_temp.d('A.options.prix', $$update public.options set price_cents = 1 where id = 'vapeur'$$);
select pg_temp.d('A.day_blocks.insert', $$insert into public.day_blocks (date, scope, item_id) values (public.today_local() + 30, 'all', '')$$);
select pg_temp.d('A.day_blocks.delete', $$delete from public.day_blocks where scope = 'all'$$);
-- fonctions
select pg_temp.d('A.fn.admin_update_booking', $$select public.admin_update_booking('00000000-0000-0000-0000-00000000b001', 'cancel')$$);
select pg_temp.d('A.fn.admin_day_blocks', $$select * from public.admin_day_blocks(public.today_local(), public.today_local() + 60)$$);
select pg_temp.d('A.fn.claim_stock_alerts', $$select * from public.claim_stock_alerts()$$);
select pg_temp.d('A.fn.reserve_check', $$select public.reserve_check('se', '{}', public.today_local() + 1)$$);
select pg_temp.d('A.fn.machine_free', $$select public.machine_free('se', public.today_local() + 1)$$);
select pg_temp.d('A.fn.cancel.autrui', $$select public.cancel_booking('00000000-0000-0000-0000-00000000b002')$$);
select pg_temp.d('A.fn.accept_quote.autrui', $$select public.accept_quote('00000000-0000-0000-0000-00000000b002')$$);
select pg_temp.d('A.fn.prepare_card.autrui', $$select public.prepare_card_payment('00000000-0000-0000-0000-00000000b003')$$);
select pg_temp.d('A.fn.rental.date_passee', $$select public.create_rental('se', public.today_local() - 1, '{}', '0696000001', 'cash')$$);
select pg_temp.d('A.fn.rental.date_lointaine', $$select public.create_rental('se', public.today_local() + 400, '{}', '0696000001', 'cash')$$);
select pg_temp.d('A.fn.rental.paiement_inconnu', $$select public.create_rental('se', public.today_local() + 2, '{}', '0696000001', 'bitcoin')$$);
-- A a déjà une prestation en cours (b001) : une autre demande est refusée.
select pg_temp.d('A.fn.service.en_cours', $$select public.create_service(public.today_local() + 2, '{canape}', 'Rue A, Fort-de-France', '0696000001', 'cash', null, '{00000000-0000-0000-0000-0000000000c1/a.jpg}')$$);
select pg_temp.d('A.fn.watch_stock.deja_dispo', $$select public.watch_stock('se', null)$$);
select pg_temp.d('A.fn.watch_stock.epuise', $$select public.watch_stock('puzzi', null)$$);
select pg_temp.d('A.alerte.autrui', $$delete from public.stock_alerts where user_id = '00000000-0000-0000-0000-0000000000c2'$$);
-- stockage
select pg_temp.d('A.storage.depot_chez_soi', $$insert into storage.objects (bucket_id, name) values ('prestations', '00000000-0000-0000-0000-0000000000c1/nouvelle.jpg')$$);
select pg_temp.d('A.storage.depot_chez_autrui', $$insert into storage.objects (bucket_id, name) values ('prestations', '00000000-0000-0000-0000-0000000000c2/pirate.jpg')$$);
select pg_temp.d('A.storage.depot_produits', $$insert into storage.objects (bucket_id, name) values ('produits', 'x.jpg')$$);
-- La suppression directe est bloquée par Storage lui-même : seule l'API le fait (testée à part, en HTTP).
select pg_temp.d('A.storage.suppr_autrui', $$delete from storage.objects where name = '00000000-0000-0000-0000-0000000000c2/b.jpg'$$);
select pg_temp.d('A.storage.suppr_non_liee', $$delete from storage.objects where name = '00000000-0000-0000-0000-0000000000c1/nouvelle.jpg'$$);

-- ================================================================ client D : sans réservation en cours
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}';
select pg_temp.d('D.fn.has_open_booking.avant', $$select 1 where public.has_open_booking()$$);
select pg_temp.d('D.fn.service.photo_dautrui', $$select public.create_service(public.today_local() + 2, '{canape}', 'Rue D, Fort-de-France', '0696000004', 'cash', null, '{00000000-0000-0000-0000-0000000000c2/b.jpg}')$$);
select pg_temp.d('D.fn.service.photo_a_soi', $$select public.create_service(public.today_local() + 2, '{canape}', 'Rue D, Fort-de-France', '0696000004', 'cash', null, '{00000000-0000-0000-0000-0000000000d1/d.jpg}')$$);
-- la prestation de D est en cours : pas de location non plus
select pg_temp.d('D.fn.rental.deuxieme', $$select public.create_rental('se', public.today_local() + 3, '{}', '0696000004', 'cash')$$);
select pg_temp.d('D.fn.has_open_booking', $$select 1 where public.has_open_booking()$$);

-- ================================================================ client B : ne voit pas A
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated"}';
select pg_temp.q('B.bookings.visibles', $$select * from public.bookings$$);
select pg_temp.q('B.booking_de_A', $$select * from public.bookings where user_id = '00000000-0000-0000-0000-0000000000c1'$$);
select pg_temp.q('B.messages.de_A', $$select * from public.booking_messages where booking_id = '00000000-0000-0000-0000-00000000b001'$$);
select pg_temp.q('B.profil_de_A', $$select * from public.profiles where id = '00000000-0000-0000-0000-0000000000c1'$$);
select pg_temp.q('B.storage.de_A', $$select * from storage.objects where name like '%c1/%'$$);

-- ================================================================ administrateur
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select pg_temp.q('admin.profiles.visibles', $$select * from public.profiles$$);
select pg_temp.q('admin.bookings.visibles', $$select * from public.bookings$$);
select pg_temp.q('admin.messages.visibles', $$select * from public.booking_messages$$);
select pg_temp.q('admin.admin_notifications', $$select * from public.admin_notifications$$);
select pg_temp.q('admin.push_subscriptions', $$select * from public.push_subscriptions$$);
select pg_temp.q('admin.storage.visibles', $$select * from storage.objects where bucket_id = 'prestations'$$);
select pg_temp.d('admin.fn.admin_day_blocks', $$select * from public.admin_day_blocks(public.today_local(), public.today_local() + 60)$$);
select pg_temp.d('admin.machines.prix', $$update public.machines set price_cents = 3600 where id = 'se'$$);
select pg_temp.d('admin.day_blocks.insert', $$insert into public.day_blocks (date, scope, item_id, reason) values (public.today_local() + 31, 'all', '', 'Férié')$$);
select pg_temp.d('admin.profil.role_de_A', $$update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000c1'$$);
select pg_temp.d('admin.profil.nom_de_A', $$update public.profiles set full_name = 'Modifié' where id = '00000000-0000-0000-0000-0000000000c1'$$);
select pg_temp.d('admin.booking.update_direct', $$update public.bookings set total_cents = 1 where id = '00000000-0000-0000-0000-00000000b001'$$);
select pg_temp.d('admin.booking.delete', $$delete from public.bookings where id = '00000000-0000-0000-0000-00000000b001'$$);
select pg_temp.d('admin.notification.insert', $$insert into public.admin_notifications (title, body, url) values ('x', 'y', '/')$$);
select pg_temp.d('admin.notification.delete', $$delete from public.admin_notifications$$);
select pg_temp.d('admin.storage.depot_produits', $$insert into storage.objects (bucket_id, name) values ('produits', 'photo.jpg')$$);
select pg_temp.d('admin.storage.depot_dans_prestations_autrui', $$insert into storage.objects (bucket_id, name) values ('prestations', '00000000-0000-0000-0000-0000000000c1/admin.jpg')$$);
select pg_temp.d('admin.fn.claim_stock_alerts', $$select * from public.claim_stock_alerts()$$);
select pg_temp.d('admin.fn.admin_update_booking', $$select public.admin_update_booking('00000000-0000-0000-0000-00000000b001', 'cancel')$$);

-- ================================================================ clé serveur
reset role;
set local role service_role;
select pg_temp.d('service.fn.claim_stock_alerts', $$select * from public.claim_stock_alerts()$$);
select pg_temp.d('service.booking.update', $$update public.bookings set reminded_at = now() where id = '00000000-0000-0000-0000-00000000b001'$$);

reset role;


create temp table expected (step text primary key, res text not null);
insert into expected values
  ('anon.profiles', 'permission denied for table profiles'),
  ('anon.bookings', 'permission denied for table bookings'),
  ('anon.booking_messages', 'permission denied for table booking_messages'),
  ('anon.push_subscriptions', 'permission denied for table push_subscriptions'),
  ('anon.stock_alerts', 'permission denied for table stock_alerts'),
  ('anon.admin_notifications', 'permission denied for table admin_notifications'),
  ('anon.machines', 'ok 6'),
  ('anon.options', 'ok 8'),
  ('anon.day_blocks.reason', 'permission denied for table day_blocks'),
  ('anon.day_blocks.date', 'ok 1'),
  ('anon.storage.objects', 'ok 0'),
  ('anon.fn.availability', 'ok 6'),
  ('anon.fn.calendar_availability', 'ok 24'),
  ('anon.fn.create_rental', 'permission denied for function create_rental'),
  ('anon.fn.watch_stock', 'permission denied for function watch_stock'),
  ('anon.fn.is_admin', 'permission denied for function is_admin'),
  ('anon.fn.machine_free', 'permission denied for function machine_free'),
  ('anon.fn.claim_stock_alerts', 'permission denied for function claim_stock_alerts'),
  ('anon.fn.admin_update_booking', 'permission denied for function admin_update_booking'),
  ('anon.insert.machines', 'permission denied for table machines'),
  ('A.profiles.visibles', 'ok 1'),
  ('A.bookings.visibles', 'ok 1'),
  ('A.messages.visibles', 'ok 0'),
  ('A.stock_alerts.visibles', 'ok 0'),
  ('A.push_subscriptions', 'permission denied for table push_subscriptions'),
  ('A.admin_notifications', 'ok 0'),
  ('A.day_blocks.reason', 'permission denied for table day_blocks'),
  ('A.storage.visibles', 'ok 1'),
  ('A.profil.nom', 'ok 1'),
  ('A.profil.role', 'permission denied for table profiles'),
  ('A.profil.email', 'permission denied for table profiles'),
  ('A.profil.cloche', 'permission denied for table profiles'),
  ('A.profil.autrui', 'ok 0'),
  ('A.profil.insert', 'permission denied for table profiles'),
  ('A.profil.delete', 'permission denied for table profiles'),
  ('A.booking.insert', 'permission denied for table bookings'),
  ('A.booking.prix', 'permission denied for table bookings'),
  ('A.booking.paye', 'permission denied for table bookings'),
  ('A.booking.delete', 'permission denied for table bookings'),
  ('A.message.insert', 'permission denied for table booking_messages'),
  ('A.fn.message.chez_autrui', 'not_found'),
  ('A.fn.message.chez_soi', 'ok 1'),
  ('A.machines.prix', 'ok 0'),
  ('A.machines.insert', 'new row violates row-level security policy for table "machines"'),
  ('A.machines.delete', 'ok 0'),
  ('A.options.prix', 'ok 0'),
  ('A.day_blocks.insert', 'new row violates row-level security policy for table "day_blocks"'),
  ('A.day_blocks.delete', 'ok 0'),
  ('A.fn.admin_update_booking', 'forbidden'),
  ('A.fn.admin_day_blocks', 'forbidden'),
  ('A.fn.claim_stock_alerts', 'permission denied for function claim_stock_alerts'),
  ('A.fn.reserve_check', 'permission denied for function reserve_check'),
  ('A.fn.machine_free', 'permission denied for function machine_free'),
  ('A.fn.cancel.autrui', 'not_cancellable'),
  ('A.fn.accept_quote.autrui', 'not_found'),
  ('A.fn.prepare_card.autrui', 'not_found'),
  ('A.fn.rental.date_passee', 'invalid_date'),
  ('A.fn.rental.date_lointaine', 'invalid_date'),
  ('A.fn.rental.paiement_inconnu', 'invalid_payment'),
  ('A.fn.service.en_cours', 'booking_in_progress'),
  ('D.fn.service.photo_dautrui', 'invalid_photos'),
  ('D.fn.service.photo_a_soi', 'ok 1'),
  ('D.fn.rental.deuxieme', 'booking_in_progress'),
  ('D.fn.has_open_booking.avant', 'ok 0'),
  ('D.fn.has_open_booking', 'ok 1'),
  ('A.fn.watch_stock.deja_dispo', 'already_available'),
  ('A.fn.watch_stock.epuise', 'ok 1'),
  ('A.alerte.autrui', 'ok 0'),
  ('A.storage.depot_chez_soi', 'ok 1'),
  ('A.storage.depot_chez_autrui', 'new row violates row-level security policy for table "objects"'),
  ('A.storage.depot_produits', 'new row violates row-level security policy for table "objects"'),
  ('A.storage.suppr_autrui', 'Direct deletion from storage tables is not allowed. Use the Storage API instead.'),
  ('A.storage.suppr_non_liee', 'Direct deletion from storage tables is not allowed. Use the Storage API instead.'),
  ('B.bookings.visibles', 'ok 2'),
  ('B.booking_de_A', 'ok 0'),
  ('B.messages.de_A', 'ok 0'),
  ('B.profil_de_A', 'ok 0'),
  ('B.storage.de_A', 'ok 0'),
  ('admin.profiles.visibles', 'ok 5'),
  ('admin.bookings.visibles', 'ok 4'),
  ('admin.messages.visibles', 'ok 2'),
  ('admin.admin_notifications', 'ok 1'),
  ('admin.push_subscriptions', 'permission denied for table push_subscriptions'),
  ('admin.storage.visibles', 'ok 4'),
  ('admin.fn.admin_day_blocks', 'ok 1'),
  ('admin.machines.prix', 'ok 1'),
  ('admin.day_blocks.insert', 'ok 1'),
  ('admin.profil.role_de_A', 'permission denied for table profiles'),
  ('admin.profil.nom_de_A', 'ok 0'),
  ('admin.booking.update_direct', 'permission denied for table bookings'),
  ('admin.booking.delete', 'permission denied for table bookings'),
  ('admin.notification.insert', 'permission denied for table admin_notifications'),
  ('admin.notification.delete', 'permission denied for table admin_notifications'),
  ('admin.storage.depot_produits', 'ok 1'),
  ('admin.storage.depot_dans_prestations_autrui', 'new row violates row-level security policy for table "objects"'),
  ('admin.fn.claim_stock_alerts', 'permission denied for function claim_stock_alerts'),
  ('admin.fn.admin_update_booking', 'ok 1'),
  ('service.fn.claim_stock_alerts', 'ok 1'),
  ('service.booking.update', 'ok 1');

\o
-- Les écarts d'abord, puis le reste.
select s.step, s.res as obtenu, e.res as attendu, case when s.res = e.res then '' else '<<< ÉCART' end as ecart
from seen s left join expected e using (step) order by (s.res = e.res), s.step;

do $$
declare
  r record;
  bad text := '';
begin
  for r in select step as key, res as value from expected loop
    if coalesce((select res from seen where step = r.key), '<absent>') is distinct from r.value then
      bad := bad || format(E'\n  %s : attendu « %s », obtenu « %s »', r.key, r.value, coalesce((select res from seen where step = r.key), '<absent>'));
    end if;
  end loop;
  -- Les métadonnées d'inscription ne donnent jamais le rôle admin.
  if (select role from public.profiles where id = '00000000-0000-0000-0000-0000000000e1') is distinct from 'customer'::public.user_role then
    bad := bad || E'\n  inscription avec role=admin dans les métadonnées : le profil n''est pas « customer »';
  end if;
  if exists (select 1 from seen where step not in (select step from expected)) then
    bad := bad || E'\n  étapes sans règle attendue : ' || (select string_agg(step, ', ') from seen where step not in (select step from expected));
  end if;
  if bad <> '' then raise exception 'Audit RLS en échec :%', bad; end if;
  raise notice 'Audit RLS : OK (% règles)', (select count(*) from expected) + 1;
end $$;

rollback;
