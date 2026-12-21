-- Scénario « clients sans compte » : l'administrateur crée une fiche (identifiant technique à la place de l'e-mail),
-- réserve en son nom, et personne d'autre ne peut le faire.
-- Rejouable sur la base locale, tout est annulé à la fin ; s'arrête à la première règle non respectée :
--   docker exec -i supabase_db_clicklocation971-local psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/clients_sans_compte.sql
begin;
-- Le programme de fidélité est livré éteint : on l'allume pour le tester.
update public.loyalty_settings set points_per_euro = 1;
update public.loyalty_rewards set is_active = true;

insert into auth.users (id, email, instance_id, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c2', 'autre@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  -- la fiche sans compte, telle que la crée le serveur
  ('00000000-0000-0000-0000-0000000000f1', 'client-00000000-0000-0000-0000-0000000000f1@clients.clicklocation971.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000a1';

create temp table seen (step text primary key, res text not null);
grant all on seen to authenticated;
create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated;

create function pg_temp.attempt(p_step text, p_sql text) returns void language plpgsql as $$
begin
  execute p_sql;
  insert into seen values (p_step, 'ok');
exception when others then
  insert into seen values (p_step, sqlerrm);
end $$;
grant execute on function pg_temp.attempt(text, text) to authenticated;

-- ---------------------------------------------------------------- la fiche
insert into seen select 'fiche.email_vide', (email is null)::text from public.profiles where id = '00000000-0000-0000-0000-0000000000f1';
insert into seen select 'compte_normal.email_gardee', (email = 'autre@t.test')::text from public.profiles where id = '00000000-0000-0000-0000-0000000000c2';

-- la vraie adresse remplace l'identifiant technique
update auth.users set email = 'vraie@t.test' where id = '00000000-0000-0000-0000-0000000000f1';
insert into seen select 'fiche.email_saisie', (email = 'vraie@t.test')::text from public.profiles where id = '00000000-0000-0000-0000-0000000000f1';
update auth.users set email = 'client-00000000-0000-0000-0000-0000000000f1@clients.clicklocation971.invalid' where id = '00000000-0000-0000-0000-0000000000f1';

-- ---------------------------------------------------------------- un client ordinaire ne peut pas agir pour un autre
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated"}';
select pg_temp.attempt('client.admin_create_rental', $$select public.admin_create_rental('00000000-0000-0000-0000-0000000000f1', 'se', public.today_local() + 3, '{}', '0696000001')$$);
select pg_temp.attempt('client.admin_create_service', $$select public.admin_create_service('00000000-0000-0000-0000-0000000000f1', public.today_local() + 3, '{canape}', 'Rue Test, Fort-de-France', '0696000001')$$);
select pg_temp.attempt('client.admin_accept_quote', $$select public.admin_accept_quote(gen_random_uuid())$$);
-- même en posant lui-même le réglage : la réservation reste à son nom
select set_config('app.acting_user', '00000000-0000-0000-0000-0000000000f1', true);
insert into ids select 'forge', public.create_rental('se', public.today_local() + 3, '{}', '0696000002', 'cash');
select set_config('app.acting_user', '', true);
insert into seen select 'client.reglage_ignore', (user_id = '00000000-0000-0000-0000-0000000000c2')::text from public.bookings where id = (select id from ids where name = 'forge');
reset role;
delete from public.bookings;

-- ---------------------------------------------------------------- l'administrateur réserve au nom de la fiche
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into ids select 'location', public.admin_create_rental('00000000-0000-0000-0000-0000000000f1', 'se', public.today_local() + 3, '{visseuse}', '0696 00 00 01', 'Par téléphone');
reset role;
insert into seen select 'location.au_nom_du_client', (user_id = '00000000-0000-0000-0000-0000000000f1')::text from public.bookings where id = (select id from ids where name = 'location');
insert into seen select 'location.confirmee_especes', (status = 'confirmed' and payment_method = 'cash' and payment_status = 'unpaid' and hold_expires_at is null)::text
  from public.bookings where id = (select id from ids where name = 'location');
insert into seen select 'location.prix', (total_cents = 3500 + 1200)::text from public.bookings where id = (select id from ids where name = 'location');
insert into seen select 'location.telephone_fiche', (phone = '0696 00 00 01')::text from public.profiles where id = '00000000-0000-0000-0000-0000000000f1';
insert into seen select 'location.rien_pour_ladmin', (count(*) = 0)::text from public.bookings where user_id = '00000000-0000-0000-0000-0000000000a1';

-- une réservation à la fois s'applique au client concerné, pas à l'administrateur
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select pg_temp.attempt('seconde_pour_la_fiche', $$select public.admin_create_service('00000000-0000-0000-0000-0000000000f1', public.today_local() + 4, '{canape}', 'Rue Test, Fort-de-France', '0696000001')$$);
select pg_temp.attempt('admin_peut_reserver_pour_un_autre', $$select public.admin_create_service('00000000-0000-0000-0000-0000000000c2', public.today_local() + 4, '{canape}', 'Rue Autre, Fort-de-France', '0696000002')$$);
select pg_temp.attempt('fiche_inconnue', $$select public.admin_create_rental(gen_random_uuid(), 'se', public.today_local() + 5, '{}', '0696000001')$$);
select pg_temp.attempt('autre_client_deja_en_cours', $$select public.admin_create_rental('00000000-0000-0000-0000-0000000000c2', 'puzzi', public.today_local() + 5, '{}', '0696000001')$$);
reset role;
-- la machine prise par l'administrateur n'est plus libre pour tout le monde
insert into seen select 'location.machine_prise', (public.machine_free('se', public.today_local() + 3) = 0)::text;
delete from public.bookings where user_id = '00000000-0000-0000-0000-0000000000f1';
delete from public.bookings where user_id = '00000000-0000-0000-0000-0000000000c2';

-- ---------------------------------------------------------------- prestation : devis, accord enregistré par l'administrateur
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into ids select 'prestation', public.admin_create_service('00000000-0000-0000-0000-0000000000f1', public.today_local() + 4, '{canape,tapis}', 'Rue Test, Fort-de-France', '0696000001', 'Canapé 3 places');
reset role;
insert into seen select 'prestation.en_attente', (user_id = '00000000-0000-0000-0000-0000000000f1' and status = 'pending' and total_cents is null and payment_method = 'cash')::text
  from public.bookings where id = (select id from ids where name = 'prestation');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select pg_temp.attempt('accord_sans_devis', format($$select public.admin_accept_quote(%L)$$, (select id from ids where name = 'prestation')));
select public.admin_update_booking((select id from ids where name = 'prestation'), 'quote', 8000, 'Nettoyage canapé et tapis');
select pg_temp.attempt('confirmer_sans_accord', format($$select public.admin_update_booking(%L, 'confirm')$$, (select id from ids where name = 'prestation')));
insert into seen select 'accord.premier', public.admin_accept_quote((select id from ids where name = 'prestation'))::text;
insert into seen select 'accord.second', public.admin_accept_quote((select id from ids where name = 'prestation'))::text;
-- un client ordinaire ne peut pas enregistrer l'accord à la place d'un autre
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated"}';
select pg_temp.attempt('accord_par_un_client', format($$select public.admin_accept_quote(%L)$$, (select id from ids where name = 'prestation')));
reset role;
insert into seen select 'accord.effet', (status = 'confirmed' and quote_accepted_at is not null)::text from public.bookings where id = (select id from ids where name = 'prestation');

-- un devis à régler par carte n'est jamais accepté par l'administrateur
update public.bookings set payment_method = 'card', quote_accepted_at = null, status = 'pending' where id = (select id from ids where name = 'prestation');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select pg_temp.attempt('accord_carte', format($$select public.admin_accept_quote(%L)$$, (select id from ids where name = 'prestation')));
reset role;

-- ---------------------------------------------------------------- codes promo et points : la fiche en profite aussi
delete from public.bookings where user_id in ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c2');
insert into public.coupons (code, discount_type, discount_value, user_id) values
  ('PERSOF1', 'fixed', 100, '00000000-0000-0000-0000-0000000000f1');
insert into public.loyalty_rewards (name, points_cost, discount_type, discount_value, is_active) values ('Test 20 pts', 20, 'fixed', 300, true);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into seen select 'bons.liste_admin', count(*)::text from public.my_available_coupons('00000000-0000-0000-0000-0000000000f1');
insert into seen select 'bons.liste_sans_client', count(*)::text from public.my_available_coupons();
insert into seen select 'bons.apercu_fiche', out_discount_cents::text from public.preview_coupon('PERSOF1', 3500, '00000000-0000-0000-0000-0000000000f1');
insert into seen select 'bons.apercu_sans_client', out_error from public.preview_coupon('PERSOF1', 3500);
-- un bon personnel d'un autre client ne s'applique pas à la fiche, et inversement
select pg_temp.attempt('bons.perso_dun_autre', $$select public.admin_create_rental('00000000-0000-0000-0000-0000000000c2', 'se', public.today_local() + 3, '{}', '0696000002', null, 'PERSOF1')$$);
insert into ids select 'avec_bon', public.admin_create_rental('00000000-0000-0000-0000-0000000000f1', 'se', public.today_local() + 3, '{}', '0696000001', null, 'persof1');
reset role;
insert into seen select 'bons.remise_appliquee', (subtotal_cents = 3500 and discount_cents = 100 and total_cents = 3400 and coupon_code = 'PERSOF1' and user_id = '00000000-0000-0000-0000-0000000000f1')::text
  from public.bookings where id = (select id from ids where name = 'avec_bon');

-- un autre client ne peut ni lire les bons de la fiche ni s'en servir en passant p_user
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated"}';
insert into seen select 'bons.client_liste', count(*)::text from public.my_available_coupons('00000000-0000-0000-0000-0000000000f1');
insert into seen select 'bons.client_apercu', out_error from public.preview_coupon('PERSOF1', 3500, '00000000-0000-0000-0000-0000000000f1');
reset role;

-- le paiement enregistré par l'administrateur crédite la fiche : 34 points pour 34,00 €
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select public.admin_update_booking((select id from ids where name = 'avec_bon'), 'cash_paid');
reset role;
insert into seen select 'points.credites', loyalty_points_balance::text from public.profiles where id = '00000000-0000-0000-0000-0000000000f1';

-- l'administrateur échange des points pour la fiche ; un client qui passe p_user ne dépense que les siens
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated"}';
select pg_temp.attempt('points.echange_par_un_client', format($$select public.loyalty_redeem_reward(%L, '00000000-0000-0000-0000-0000000000f1')$$, (select id from public.loyalty_rewards where name = 'Test 20 pts')));
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into seen select 'points.echange_admin', out_balance::text from public.loyalty_redeem_reward((select id from public.loyalty_rewards where name = 'Test 20 pts'), '00000000-0000-0000-0000-0000000000f1');
reset role;
insert into seen select 'points.bon_pour_la_fiche', count(*)::text from public.coupons where user_id = '00000000-0000-0000-0000-0000000000f1' and source = 'reward';
insert into seen select 'points.rien_pour_ladmin', loyalty_points_balance::text from public.profiles where id = '00000000-0000-0000-0000-0000000000a1';

do $$
declare
  bad text := '';
  r record;
begin
  for r in select * from (values
    ('fiche.email_vide', 'true'),
    ('compte_normal.email_gardee', 'true'),
    ('fiche.email_saisie', 'true'),
    ('client.admin_create_rental', 'forbidden'),
    ('client.admin_create_service', 'forbidden'),
    ('client.admin_accept_quote', 'forbidden'),
    ('client.reglage_ignore', 'true'),
    ('location.au_nom_du_client', 'true'),
    ('location.confirmee_especes', 'true'),
    ('location.prix', 'true'),
    ('location.telephone_fiche', 'true'),
    ('location.rien_pour_ladmin', 'true'),
    ('seconde_pour_la_fiche', 'booking_in_progress'),
    ('admin_peut_reserver_pour_un_autre', 'ok'),
    ('fiche_inconnue', 'profile_not_found'),
    ('autre_client_deja_en_cours', 'booking_in_progress'),
    ('location.machine_prise', 'true'),
    ('prestation.en_attente', 'true'),
    ('accord_sans_devis', 'invalid_action'),
    ('confirmer_sans_accord', 'quote_not_accepted'),
    ('accord.premier', 'true'),
    ('accord.second', 'false'),
    ('accord_par_un_client', 'forbidden'),
    ('accord.effet', 'true'),
    ('accord_carte', 'invalid_action'),
    ('bons.liste_admin', '1'),
    ('bons.liste_sans_client', '0'),
    ('bons.apercu_fiche', '100'),
    ('bons.apercu_sans_client', 'coupon_invalid'),
    ('bons.perso_dun_autre', 'coupon_invalid'),
    ('bons.remise_appliquee', 'true'),
    ('bons.client_liste', '0'),
    ('bons.client_apercu', 'coupon_invalid'),
    ('points.credites', '34'),
    ('points.echange_par_un_client', 'insufficient_points'),
    ('points.echange_admin', '14'),
    ('points.bon_pour_la_fiche', '1'),
    ('points.rien_pour_ladmin', '0')
  ) as t(step, res) loop
    if coalesce((select s.res from seen s where s.step = r.step), '<absent>') is distinct from r.res then
      bad := bad || format(E'\n  %s : attendu « %s », obtenu « %s »', r.step, r.res, coalesce((select s.res from seen s where s.step = r.step), '<absent>'));
    end if;
  end loop;
  if bad <> '' then raise exception 'Scénario « clients sans compte » en échec :%', bad; end if;
  raise notice 'Scénario clients sans compte : OK';
end $$;

rollback;
