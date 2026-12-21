-- Scénario « retrait la veille » : un client ne peut pas louer pour le jour même, ni sans point de retrait ; l'administrateur le peut.
-- Rejouable sur la base locale, tout est annulé à la fin :
--   docker exec -i supabase_db_clicklocation971-local psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/retrait_la_veille.sql
begin;
insert into auth.users (id, email, instance_id, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c1', 'client@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c2', 'autre@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000a1';

create function pg_temp.attempt(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlerrm;
end $$;
grant execute on function pg_temp.attempt(text) to authenticated;

create function pg_temp.expect(p_step text, p_got text, p_want text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception '% : attendu « % », obtenu « % »', p_step, p_want, p_got; end if;
end $$;
grant execute on function pg_temp.expect(text, text, text) to authenticated;

-- La fonction n'est pas ouverte aux clients : on garde le jour dans un réglage de la transaction.
select set_config('test.first', public.first_rental_day()::text, true);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select pg_temp.expect('jour même', pg_temp.attempt($$select public.create_rental(p_machine => 'puzzi', p_date => public.today_local(), p_options => '{}', p_phone => '0690 00 00 01', p_details => '', p_payment => 'cash', p_pickup => 'vito')$$), 'too_late');
select pg_temp.expect('point inconnu', pg_temp.attempt($$select public.create_rental(p_machine => 'puzzi', p_date => current_setting('test.first')::date, p_options => '{}', p_phone => '0690 00 00 01', p_details => '', p_payment => 'cash', p_pickup => 'ailleurs')$$), 'invalid_pickup');
select pg_temp.expect('premier jour', pg_temp.attempt($$select public.create_rental(p_machine => 'puzzi', p_date => current_setting('test.first')::date, p_options => '{detachant}', p_phone => '0690 00 00 01', p_details => '', p_payment => 'cash', p_pickup => 'vito')$$), 'ok');
select pg_temp.expect('point gardé', (select pickup_point || ' ' || total_cents from public.bookings), 'vito 5450');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select pg_temp.expect('administrateur, jour même', pg_temp.attempt($$select public.admin_create_rental('00000000-0000-0000-0000-0000000000c2', 'sc4', public.today_local(), '{}', '0690 00 00 01', '')$$), 'ok');

-- La seule SE devait revenir hier et n'est pas rentrée : elle manque aussi au premier jour réservable, pas au-delà.
reset role;
delete from public.bookings;
insert into public.bookings (user_id, kind, machine_id, date, status, payment_method, contact_phone, total_cents)
  values ('00000000-0000-0000-0000-0000000000c1', 'rental', 'se', public.today_local() - 1, 'picked_up', 'cash', '0690 00 00 01', 3500);
select pg_temp.expect('non rendue, premier jour', public.machine_free('se', public.first_rental_day())::text, '0');
select pg_temp.expect('non rendue, plus tard', public.machine_free('se', public.first_rental_day() + 1)::text, '1');
rollback;
