-- Scénario « codes promo et fidélité » : remise calculée par la base, limites d'usage, bons personnels, points gagnés au paiement,
-- retirés au remboursement, échangés contre des bons, ajustés par l'administrateur, et droits d'accès de chaque rôle.
-- Rejouable sur la base locale, tout est annulé à la fin ; s'arrête à la première règle non respectée :
--   docker exec -i supabase_db_clicklocation971-local psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/coupons_fidelite.sql
begin;
-- Le programme est livré éteint : on l'allume pour le tester.
update public.loyalty_settings set points_per_euro = 1;
update public.loyalty_rewards set is_active = true;

insert into auth.users (id, email, instance_id, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c1', 'client1@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c2', 'client2@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c3', 'client3@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000a1';

create temp table seen (step text primary key, res text not null);
create temp table ids (name text primary key, id uuid);
grant all on seen, ids to authenticated, anon;

-- Tente une action : note l'erreur levée, ou « ok ».
create function pg_temp.attempt(p_step text, p_sql text) returns void language plpgsql as $$
begin
  execute p_sql;
  insert into seen values (p_step, 'ok');
exception when others then
  insert into seen values (p_step, sqlerrm);
end $$;
grant execute on function pg_temp.attempt(text, text) to authenticated, anon;

-- Se met à la place d'un utilisateur (ou revient à la base avec 'postgres').
create function pg_temp.as_user(p_who text) returns void language plpgsql as $$
begin
  reset role;
  if p_who = 'postgres' then return; end if;
  perform set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_who), true);
  set local role authenticated;
end $$;

-- ---------------------------------------------------------------- les codes de l'administrateur
insert into public.coupons (code, discount_type, discount_value, min_order_cents, max_discount_cents, expires_at, usage_limit, user_id) values
  ('PROMO10', 'percent', 10, 0, null, null, 1, null),
  ('FIXE5', 'fixed', 500, 4000, null, null, null, null),
  ('PASSE', 'percent', 10, 0, null, now() - interval '1 day', null, null),
  ('TOUT', 'percent', 100, 0, null, null, null, null),
  ('PRESTA20', 'percent', 20, 0, 1000, null, null, null),
  ('PRESTAMIN', 'percent', 20, 5000, null, null, null, null),
  ('PERSO2', 'fixed', 100, 0, null, null, 1, '00000000-0000-0000-0000-0000000000c2');

-- ================================================================ locations avec un code
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.attempt('inconnu', $$select public.create_rental('se', public.today_local() + 3, '{}', '0696000001', 'cash', null, 'NOPE')$$);
select pg_temp.attempt('minimum', $$select public.create_rental('se', public.today_local() + 3, '{}', '0696000001', 'cash', null, 'FIXE5')$$);
select pg_temp.attempt('expire', $$select public.create_rental('se', public.today_local() + 3, '{}', '0696000001', 'cash', null, 'PASSE')$$);
select pg_temp.attempt('personnel_dun_autre', $$select public.create_rental('se', public.today_local() + 3, '{}', '0696000001', 'cash', null, 'PERSO2')$$);
-- les codes de l'administrateur ne se lisent pas : seul l'aperçu les évalue
insert into seen select 'apercu_inconnu', out_error from public.preview_coupon('NOPE', 3500);
insert into seen select 'apercu_remise', out_discount_cents::text || '/' || out_discount_type from public.preview_coupon('promo10 ', 3500);
insert into seen select 'apercu_sans_prix', out_discount_cents::text || '/' || coalesce(out_error, 'ok') from public.preview_coupon('PRESTAMIN', null);
insert into seen select 'apercu_perso_dun_autre', out_error from public.preview_coupon('PERSO2', 3500);

-- un code à 100 % laisse au moins 0,50 € à encaisser (minimum de Stripe)
insert into ids select 'tout', public.create_rental('se', public.today_local() + 3, '{}', '0696000001', 'card', null, 'TOUT');
select public.cancel_booking((select id from ids where name = 'tout'));

insert into ids select 'a', public.create_rental('se', public.today_local() + 3, '{}', '0696000001', 'cash', null, 'promo10');

-- PROMO10 est à usage unique : pris par une réservation en cours, il est refusé aux autres
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select pg_temp.attempt('limite_atteinte', $$select public.create_rental('se', public.today_local() + 4, '{}', '0696000002', 'cash', null, 'PROMO10')$$);
-- annulée, la réservation libère le code
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select public.cancel_booking((select id from ids where name = 'a'));
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select pg_temp.attempt('libere_apres_annulation', $$select public.create_rental('se', public.today_local() + 4, '{}', '0696000002', 'cash', null, 'PROMO10')$$);
select public.cancel_booking((select id from public.bookings where user_id = '00000000-0000-0000-0000-0000000000c2' and status = 'pending'));

select pg_temp.as_user('postgres');
insert into seen select 'tout_total', subtotal_cents || '/' || discount_cents || '/' || total_cents from public.bookings where id = (select id from ids where name = 'tout');
insert into seen select 'a_total', subtotal_cents || '/' || discount_cents || '/' || total_cents || '/' || coupon_code from public.bookings where id = (select id from ids where name = 'a');

-- une carte jamais payée dont les 35 minutes sont écoulées ne retient plus le code
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
insert into ids select 'abandon', public.create_rental('se', public.today_local() + 3, '{}', '0696000001', 'card', null, 'PROMO10');
select pg_temp.as_user('postgres');
insert into seen select 'carte_en_cours_retient', public.coupon_uses((select id from public.coupons where code = 'PROMO10'))::text;
update public.bookings set hold_expires_at = now() - interval '1 minute' where id = (select id from ids where name = 'abandon');
insert into seen select 'carte_abandonnee_libere', public.coupon_uses((select id from public.coupons where code = 'PROMO10'))::text;
delete from public.bookings where id = (select id from ids where name = 'abandon');

-- ================================================================ points : gagnés au paiement, retirés au remboursement
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
insert into ids select 'a2', public.create_rental('se', public.today_local() + 3, '{}', '0696000001', 'cash', null, 'PROMO10');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select public.admin_update_booking((select id from ids where name = 'a2'), 'cash_paid');
select pg_temp.as_user('postgres');
insert into seen select 'points_gagnes', loyalty_points_balance::text from public.profiles where id = '00000000-0000-0000-0000-0000000000c1';

-- le paiement relu ne rapporte pas deux fois
update public.bookings set payment_status = 'unpaid' where id = (select id from ids where name = 'a2');
update public.bookings set payment_status = 'paid' where id = (select id from ids where name = 'a2');
insert into seen select 'points_une_seule_fois', count(*)::text from public.loyalty_ledger where type = 'earn' and booking_id = (select id from ids where name = 'a2');

update public.bookings set payment_status = 'refunded' where id = (select id from ids where name = 'a2');
insert into seen select 'points_rembourses', loyalty_points_balance::text from public.profiles where id = '00000000-0000-0000-0000-0000000000c1';
update public.bookings set payment_status = 'paid' where id = (select id from ids where name = 'a2');
insert into seen select 'points_remboursement_annule', loyalty_points_balance::text from public.profiles where id = '00000000-0000-0000-0000-0000000000c1';

-- des points déjà dépensés ne font pas passer le solde sous zéro, et seuls ceux réellement retirés sont rendus
update public.profiles set loyalty_points_balance = 10 where id = '00000000-0000-0000-0000-0000000000c1';
update public.bookings set payment_status = 'refunded' where id = (select id from ids where name = 'a2');
insert into seen select 'points_deja_depenses', loyalty_points_balance::text from public.profiles where id = '00000000-0000-0000-0000-0000000000c1';
update public.bookings set payment_status = 'paid' where id = (select id from ids where name = 'a2');
insert into seen select 'points_rendus_apres_depense', loyalty_points_balance::text from public.profiles where id = '00000000-0000-0000-0000-0000000000c1';
update public.profiles set loyalty_points_balance = 31 where id = '00000000-0000-0000-0000-0000000000c1';

-- ================================================================ ajustement par l'administrateur
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.attempt('ajuster_client', $$select public.admin_adjust_loyalty_points('00000000-0000-0000-0000-0000000000c1', 500, 'triche')$$);
select pg_temp.attempt('solde_direct', $$update public.profiles set loyalty_points_balance = 99999 where id = '00000000-0000-0000-0000-0000000000c1'$$);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.attempt('ajuster_zero', $$select public.admin_adjust_loyalty_points('00000000-0000-0000-0000-0000000000c1', 0, 'rien')$$);
select pg_temp.attempt('ajuster_sans_motif', $$select public.admin_adjust_loyalty_points('00000000-0000-0000-0000-0000000000c1', 5, ' ')$$);
select pg_temp.attempt('ajuster_sous_zero', $$select public.admin_adjust_loyalty_points('00000000-0000-0000-0000-0000000000c1', -9999, 'trop')$$);
select pg_temp.attempt('ajuster_inconnu', $$select public.admin_adjust_loyalty_points('00000000-0000-0000-0000-0000000000ff', 5, 'fantome')$$);
insert into seen select 'ajuster_ok', public.admin_adjust_loyalty_points('00000000-0000-0000-0000-0000000000c1', 120, 'Geste commercial')::text;

-- ================================================================ échange de points contre un bon
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.attempt('echange_trop_cher', format($$select public.loyalty_redeem_reward(%L)$$, (select id from public.loyalty_rewards where points_cost = 200)));
select pg_temp.attempt('echange_inconnu', $$select public.loyalty_redeem_reward('00000000-0000-0000-0000-0000000000ff')$$);
select pg_temp.attempt('echange_ok', format($$select public.loyalty_redeem_reward(%L)$$, (select id from public.loyalty_rewards where points_cost = 100)));
insert into seen select 'solde_apres_echange', loyalty_points_balance::text from public.profiles where id = '00000000-0000-0000-0000-0000000000c1';
insert into seen select 'mes_bons', count(*)::text || '/' || min(out_discount_value) from public.my_available_coupons();

select pg_temp.as_user('postgres');
create temp table fid as select code from public.coupons where user_id = '00000000-0000-0000-0000-0000000000c1' and source = 'reward';
grant select on fid to authenticated;

-- ================================================================ le bon obtenu se dépense sur la réservation suivante
-- la réservation en cours doit d'abord être terminée (rendue ET réglée)
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select public.admin_update_booking((select id from ids where name = 'a2'), 'confirm');
select public.admin_update_booking((select id from ids where name = 'a2'), 'pickup');
select public.admin_update_booking((select id from ids where name = 'a2'), 'complete');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select pg_temp.attempt('bon_dun_autre', format($$select public.create_rental('se', public.today_local() + 4, '{}', '0696000002', 'cash', null, %L)$$, (select code from fid)));
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
insert into ids select 'b', public.create_rental('se', public.today_local() + 5, '{}', '0696000001', 'cash', null, (select code from fid));
insert into seen select 'bon_deja_pris', count(*)::text from public.my_available_coupons();
select pg_temp.as_user('postgres');
insert into seen select 'b_total', subtotal_cents || '/' || discount_cents || '/' || total_cents from public.bookings where id = (select id from ids where name = 'b');

-- ================================================================ prestations : la remise se calcule au devis
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
insert into ids select 's', public.create_service(public.today_local() + 6, '{canape}', 'Rue Test, Fort-de-France', '0696000002', 'cash', null, '{}', 'presta20');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c3');
select pg_temp.attempt('presta_code_inconnu', $$select public.create_service(public.today_local() + 7, '{canape}', 'Rue Test, Fort-de-France', '0696000003', 'cash', null, '{}', 'NOPE')$$);
insert into ids select 's_min', public.create_service(public.today_local() + 6, '{matelas}', 'Rue Test, Fort-de-France', '0696000003', 'cash', null, '{}', 'PRESTAMIN');
select pg_temp.as_user('postgres');
insert into seen select 's_avant_devis', coalesce(total_cents::text, 'sans prix') || '/' || discount_cents || '/' || coalesce(coupon_code, '-') from public.bookings where id = (select id from ids where name = 's');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
-- 100 € de devis, remise de 20 % plafonnée à 10 €
select public.admin_update_booking((select id from ids where name = 's'), 'quote', 10000, 'Canapé 3 places');
select pg_temp.as_user('postgres');
insert into seen select 's_devis', subtotal_cents || '/' || discount_cents || '/' || total_cents from public.bookings where id = (select id from ids where name = 's');
insert into seen select 's_message', amount_cents || '/' || (body like '%Code PRESTA20 : -10,00 €%')::text from public.booking_messages where booking_id = (select id from ids where name = 's') and kind = 'quote';
-- le devis modifié repart du prix de la prestation, pas du montant déjà remisé
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select public.admin_update_booking((select id from ids where name = 's'), 'quote', 6000, 'Canapé 3 places');
select pg_temp.as_user('postgres');
insert into seen select 's_devis_modifie', subtotal_cents || '/' || discount_cents || '/' || total_cents from public.bookings where id = (select id from ids where name = 's');

-- minimum de commande non atteint au devis : le code est retiré et le devis le dit
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select public.admin_update_booking((select id from ids where name = 's_min'), 'quote', 4000, 'Matelas');
select pg_temp.as_user('postgres');
insert into seen select 's_min_devis', subtotal_cents || '/' || discount_cents || '/' || total_cents || '/' || coalesce(coupon_code, 'sans code') from public.bookings where id = (select id from ids where name = 's_min');
insert into seen select 's_min_message', (body like '%non appliqué%')::text from public.booking_messages where booking_id = (select id from ids where name = 's_min') and kind = 'quote';

-- ================================================================ bon « N-ième réservation »
update public.loyalty_settings set discount_every = 2, discount_percent = 15;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select public.accept_quote((select id from ids where name = 's'));
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select public.admin_update_booking((select id from ids where name = 's'), 'cash_paid');
select pg_temp.as_user('postgres');
-- 60 € de devis - 10 € de remise = 50 € réglés = 50 points ; première réservation payée sur deux : le bon est accordé
insert into seen select 's_points', loyalty_points_balance::text from public.profiles where id = '00000000-0000-0000-0000-0000000000c2';
insert into seen select 'bon_nieme', count(*)::text || '/' || min(discount_value) || '/' || (min(code) like 'BON-%')::text from public.coupons where user_id = '00000000-0000-0000-0000-0000000000c2' and source = 'nth_booking';
-- un second paiement ne lui en accorde pas un autre tant que le premier n'est pas utilisé
update public.bookings set payment_status = 'unpaid' where id = (select id from ids where name = 's');
update public.bookings set payment_status = 'paid' where id = (select id from ids where name = 's');
insert into seen select 'bon_nieme_une_fois', count(*)::text from public.coupons where user_id = '00000000-0000-0000-0000-0000000000c2' and source = 'nth_booking';
-- programme désactivé (0 %) : aucun bon
update public.loyalty_settings set discount_percent = 0;
delete from public.coupons where user_id = '00000000-0000-0000-0000-0000000000c2' and source = 'nth_booking';
update public.bookings set payment_status = 'unpaid' where id = (select id from ids where name = 's');
update public.bookings set payment_status = 'paid' where id = (select id from ids where name = 's');
insert into seen select 'bon_nieme_desactive', count(*)::text from public.coupons where user_id = '00000000-0000-0000-0000-0000000000c2' and source = 'nth_booking';

-- ================================================================ droits d'accès
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
insert into seen select 'client_codes_visibles', count(*)::text from public.coupons where user_id is null;
insert into seen select 'client_journal_des_autres', count(*)::text from public.loyalty_ledger where user_id <> '00000000-0000-0000-0000-0000000000c1';
insert into seen select 'client_son_journal', (count(*) > 0)::text from public.loyalty_ledger where user_id = '00000000-0000-0000-0000-0000000000c1';
select pg_temp.attempt('client_cree_un_code', $$insert into public.coupons (code, discount_type, discount_value) values ('GRATUIT', 'percent', 100)$$);
with changed as (update public.coupons set discount_value = 100 where code = 'PROMO10' returning 1)
insert into seen select 'client_modifie_un_code', count(*)::text from changed;
select pg_temp.attempt('client_ecrit_le_journal', $$insert into public.loyalty_ledger (user_id, type, points, balance_after, description) values ('00000000-0000-0000-0000-0000000000c1', 'earn', 1000, 1000, 'x')$$);
with changed as (update public.loyalty_rewards set is_active = false returning 1)
insert into seen select 'client_modifie_une_recompense', count(*)::text from changed;
with changed as (update public.loyalty_settings set points_per_euro = 100 returning 1)
insert into seen select 'client_modifie_les_reglages', count(*)::text from changed;
select pg_temp.attempt('client_appelle_check_coupon', $$select public.check_coupon('PROMO10', 3500, '00000000-0000-0000-0000-0000000000c1')$$);
select pg_temp.attempt('client_appelle_apply_delta', $$select public.loyalty_apply_delta('00000000-0000-0000-0000-0000000000c1', 500, 'adjustment', 'x')$$);

set local role anon;
insert into seen select 'visiteur_recompenses', count(*)::text from public.loyalty_rewards;
insert into seen select 'visiteur_reglages', count(*)::text from public.loyalty_settings;
select pg_temp.attempt('visiteur_lit_les_codes', $$select count(*) from public.coupons$$);
select pg_temp.attempt('visiteur_apercu', $$select * from public.preview_coupon('PROMO10', 3500)$$);

-- l'administrateur gère tout
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.attempt('admin_cree_un_code', $$insert into public.coupons (code, discount_type, discount_value) values ('NOUVEAU', 'percent', 5)$$);
insert into seen select 'admin_voit_les_codes', (count(*) >= 8)::text from public.coupons;
with changed as (update public.loyalty_rewards set is_active = false where points_cost = 200 returning 1)
insert into seen select 'admin_masque_une_recompense', count(*)::text from changed;
with changed as (update public.loyalty_settings set points_per_euro = 2 returning 1)
insert into seen select 'admin_modifie_les_reglages', count(*)::text from changed;
-- un code déjà utilisé ne se supprime pas : il garde l'historique
select pg_temp.attempt('admin_supprime_un_code_utilise', $$delete from public.coupons where code = 'PRESTA20'$$);
select pg_temp.as_user('postgres');

-- ================================================================ verdict
do $$
declare
  bad text := '';
  r record;
begin
  for r in select * from (values
    ('inconnu', 'coupon_invalid'),
    ('minimum', 'coupon_min_order'),
    ('expire', 'coupon_expired'),
    ('personnel_dun_autre', 'coupon_invalid'),
    ('apercu_inconnu', 'coupon_invalid'),
    ('apercu_remise', '350/percent'),
    ('apercu_sans_prix', '0/ok'),
    ('apercu_perso_dun_autre', 'coupon_invalid'),
    ('tout_total', '3500/3450/50'),
    ('a_total', '3500/350/3150/PROMO10'),
    ('limite_atteinte', 'coupon_limit_reached'),
    ('libere_apres_annulation', 'ok'),
    ('carte_en_cours_retient', '1'),
    ('carte_abandonnee_libere', '0'),
    ('points_gagnes', '31'),
    ('points_une_seule_fois', '1'),
    ('points_rembourses', '0'),
    ('points_remboursement_annule', '31'),
    ('points_deja_depenses', '0'),
    ('points_rendus_apres_depense', '10'),
    ('ajuster_client', 'forbidden'),
    ('solde_direct', 'permission denied for table profiles'),
    ('ajuster_zero', 'invalid_points'),
    ('ajuster_sans_motif', 'invalid_reason'),
    ('ajuster_sous_zero', 'insufficient_points'),
    ('ajuster_inconnu', 'profile_not_found'),
    ('ajuster_ok', '151'),
    ('echange_trop_cher', 'insufficient_points'),
    ('echange_inconnu', 'reward_not_found'),
    ('echange_ok', 'ok'),
    ('solde_apres_echange', '51'),
    ('mes_bons', '1/500'),
    ('bon_dun_autre', 'coupon_invalid'),
    ('bon_deja_pris', '0'),
    ('b_total', '3500/500/3000'),
    ('s_avant_devis', 'sans prix/0/PRESTA20'),
    ('presta_code_inconnu', 'coupon_invalid'),
    ('s_devis', '10000/1000/9000'),
    ('s_message', '9000/true'),
    ('s_devis_modifie', '6000/1000/5000'),
    ('s_min_devis', '4000/0/4000/sans code'),
    ('s_min_message', 'true'),
    ('s_points', '50'),
    ('bon_nieme', '1/15/true'),
    ('bon_nieme_une_fois', '1'),
    ('bon_nieme_desactive', '0'),
    ('client_codes_visibles', '0'),
    ('client_journal_des_autres', '0'),
    ('client_son_journal', 'true'),
    ('client_cree_un_code', 'new row violates row-level security policy for table "coupons"'),
    ('client_modifie_un_code', '0'),
    ('client_ecrit_le_journal', 'permission denied for table loyalty_ledger'),
    ('client_modifie_une_recompense', '0'),
    ('client_modifie_les_reglages', '0'),
    ('client_appelle_check_coupon', 'permission denied for function check_coupon'),
    ('client_appelle_apply_delta', 'permission denied for function loyalty_apply_delta'),
    ('visiteur_recompenses', '2'),
    ('visiteur_reglages', '1'),
    ('visiteur_lit_les_codes', 'permission denied for table coupons'),
    ('visiteur_apercu', 'permission denied for function preview_coupon'),
    ('admin_cree_un_code', 'ok'),
    ('admin_voit_les_codes', 'true'),
    ('admin_masque_une_recompense', '1'),
    ('admin_modifie_les_reglages', '1'),
    ('admin_supprime_un_code_utilise', 'update or delete on table "coupons" violates foreign key constraint "bookings_coupon_id_fkey" on table "bookings"')
  ) as t(step, res) loop
    if coalesce((select s.res from seen s where s.step = r.step), '<absent>') is distinct from r.res then
      bad := bad || format(E'\n  %s : attendu « %s », obtenu « %s »', r.step, r.res, coalesce((select s.res from seen s where s.step = r.step), '<absent>'));
    end if;
  end loop;
  if bad <> '' then raise exception 'Scénario « codes promo et fidélité » en échec :%', bad; end if;
  raise notice 'Scénario codes promo et fidélité : OK';
end $$;

rollback;
