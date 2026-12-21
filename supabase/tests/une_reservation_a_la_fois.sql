-- Scénario « une réservation à la fois » : tant qu'un client a une location ou une prestation en cours, il n'en prend pas une autre ;
-- il peut recommencer une fois la précédente terminée (machine rendue) ET réglée (espèces ou carte), ou annulée.
-- Rejouable sur la base locale, tout est annulé à la fin ; s'arrête à la première règle non respectée :
--   docker exec -i supabase_db_clicklocation971-local psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/une_reservation_a_la_fois.sql
begin;

insert into auth.users (id, email, instance_id, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c1', 'client@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c2', 'autre@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000a1';

create temp table seen (step text primary key, res text not null);
grant all on seen to authenticated;

-- Tente une action : note l'erreur levée, ou « ok ».
create function pg_temp.attempt(p_step text, p_sql text) returns void language plpgsql as $$
begin
  execute p_sql;
  insert into seen values (p_step, 'ok');
exception when others then
  insert into seen values (p_step, sqlerrm);
end $$;
grant execute on function pg_temp.attempt(text, text) to authenticated;

-- ---------------------------------------------------------------- chaque état d'une réservation, lu par la base
-- (état, ce qu'on insère, « en cours » attendu)
create temp table cases (name text, status text, payment_status text, method text, hold text, expected boolean);
insert into cases values
  ('en attente',               'pending',   'unpaid',   'cash', null,        true),
  ('confirmee',                'confirmed', 'unpaid',   'cash', null,        true),
  ('confirmee_payee',          'confirmed', 'paid',     'card', null,        true),
  ('recuperee',                'picked_up', 'unpaid',   'cash', null,        true),
  ('recuperee_payee',          'picked_up', 'paid',     'card', null,        true),
  ('rendue_non_payee',         'completed', 'unpaid',   'cash', null,        true),
  ('rendue_payee_especes',     'completed', 'paid',     'cash', null,        false),
  ('rendue_payee_carte',       'completed', 'paid',     'card', null,        false),
  ('rendue_remboursee',        'completed', 'refunded', 'card', null,        false),
  ('annulee',                  'cancelled', 'unpaid',   'cash', null,        false),
  ('carte_en_cours_de_paiement', 'pending', 'unpaid',   'card', '+10 min',   true),
  ('carte_abandonnee',         'pending',   'unpaid',   'card', '-10 min',   false);

do $$
declare
  c record;
  got boolean;
begin
  for c in select * from cases loop
    delete from public.bookings where user_id = '00000000-0000-0000-0000-0000000000c1';
    insert into public.bookings (user_id, kind, date, contact_phone, machine_id, machine_name, total_cents, payment_method, payment_status, status, hold_expires_at)
    values ('00000000-0000-0000-0000-0000000000c1', 'rental', public.today_local() + 3, '0696000001', 'se', 'Kärcher SE', 3500,
            c.method, c.payment_status, c.status, case when c.hold is null then null else now() + c.hold::interval end);
    set local role authenticated;
    perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
    got := public.has_open_booking();
    reset role;
    insert into seen values ('etat.' || c.name, got::text || '/' || c.expected::text);
  end loop;
  delete from public.bookings where user_id = '00000000-0000-0000-0000-0000000000c1';
end $$;

-- ---------------------------------------------------------------- le parcours complet d'un client
-- une location en espèces, puis une demande refusée à chaque étape, jusqu'au paiement enregistré après le retour
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated;
insert into ids select 'premiere', public.create_rental('se', public.today_local() + 3, '{}', '0696000001', 'cash');
select pg_temp.attempt('seconde_location', $$select public.create_rental('se', public.today_local() + 4, '{}', '0696000001', 'cash')$$);
select pg_temp.attempt('seconde_prestation', $$select public.create_service(public.today_local() + 4, '{canape}', 'Rue Test, Fort-de-France', '0696000001', 'cash')$$);
-- un autre client n'est pas concerné
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated"}';
select pg_temp.attempt('autre_client', $$select public.create_service(public.today_local() + 4, '{canape}', 'Rue Autre, Fort-de-France', '0696000002', 'cash')$$);

-- l'administrateur confirme, remet la machine, la récupère le jour J, puis la reçoit de retour
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select public.admin_update_booking((select id from ids where name = 'premiere'), 'confirm');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select pg_temp.attempt('apres_confirmation', $$select public.create_rental('se', public.today_local() + 4, '{}', '0696000001', 'cash')$$);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select public.admin_update_booking((select id from ids where name = 'premiere'), 'pickup');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select pg_temp.attempt('apres_recuperation', $$select public.create_rental('se', public.today_local() + 4, '{}', '0696000001', 'cash')$$);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select public.admin_update_booking((select id from ids where name = 'premiere'), 'complete');
-- rendue mais pas payée : toujours refusé
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select pg_temp.attempt('rendue_non_payee', $$select public.create_rental('se', public.today_local() + 4, '{}', '0696000001', 'cash')$$);
-- l'administrateur enregistre le paiement sur place : le client peut de nouveau réserver
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select public.admin_update_booking((select id from ids where name = 'premiere'), 'cash_paid');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select pg_temp.attempt('rendue_et_payee', $$select public.create_rental('se', public.today_local() + 4, '{}', '0696000001', 'cash')$$);
-- et cette nouvelle réservation bloque à son tour
select pg_temp.attempt('de_nouveau_bloque', $$select public.create_service(public.today_local() + 5, '{canape}', 'Rue Test, Fort-de-France', '0696000001', 'cash')$$);
-- l'annuler libère le client
select public.cancel_booking((select id from public.bookings where user_id = '00000000-0000-0000-0000-0000000000c1' and status = 'pending'));
select pg_temp.attempt('apres_annulation', $$select public.create_service(public.today_local() + 5, '{canape}', 'Rue Test, Fort-de-France', '0696000001', 'cash')$$);
reset role;

do $$
declare
  bad text := '';
  r record;
begin
  for r in select step, res from seen order by step loop
    if r.step like 'etat.%' then
      if split_part(r.res, '/', 1) <> split_part(r.res, '/', 2) then
        bad := bad || format(E'\n  %s : obtenu %s, attendu %s', r.step, split_part(r.res, '/', 1), split_part(r.res, '/', 2));
      end if;
    end if;
  end loop;
  for r in select * from (values
    ('seconde_location', 'booking_in_progress'),
    ('seconde_prestation', 'booking_in_progress'),
    ('autre_client', 'ok'),
    ('apres_confirmation', 'booking_in_progress'),
    ('apres_recuperation', 'booking_in_progress'),
    ('rendue_non_payee', 'booking_in_progress'),
    ('rendue_et_payee', 'ok'),
    ('de_nouveau_bloque', 'booking_in_progress'),
    ('apres_annulation', 'ok')
  ) as t(step, res) loop
    if coalesce((select s.res from seen s where s.step = r.step), '<absent>') is distinct from r.res then
      bad := bad || format(E'\n  %s : attendu « %s », obtenu « %s »', r.step, r.res, coalesce((select s.res from seen s where s.step = r.step), '<absent>'));
    end if;
  end loop;
  if bad <> '' then raise exception 'Scénario « une réservation à la fois » en échec :%', bad; end if;
  raise notice 'Scénario une réservation à la fois : OK';
end $$;

rollback;
