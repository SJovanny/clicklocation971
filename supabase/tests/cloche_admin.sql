-- Droits de la cloche d'administration : l'admin lit le journal, un client ne le voit pas, personne ne peut y écrire
-- ni changer sa date de lecture depuis le navigateur. Rejouable sur la base locale, tout est annulé à la fin :
--   docker exec -i supabase_db_clicklocation971-local psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/cloche_admin.sql
begin;

insert into auth.users (id, email, instance_id, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c1', 'client@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000a1';
insert into public.admin_notifications (title, body, url) values ('Paiement reçu', 'Canapé · 12,00 €', '/admin/reservations');

create temp table seen (step text primary key, res text not null);
grant all on seen to authenticated;

create function pg_temp.attempt(p_step text, p_sql text) returns void language plpgsql as $$
begin
  execute p_sql;
  insert into seen values (p_step, 'ok');
exception when others then
  insert into seen values (p_step, sqlerrm);
end $$;
grant execute on function pg_temp.attempt(text, text) to authenticated;

set local role authenticated;

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into seen select 'admin_reads', count(*)::text from public.admin_notifications;
select pg_temp.attempt('admin_writes', $$insert into public.admin_notifications (title, body, url) values ('x', 'y', '/')$$);
select pg_temp.attempt('admin_seen', $$update public.profiles set notifications_seen_at = now() where id = '00000000-0000-0000-0000-0000000000a1'$$);

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
insert into seen select 'client_reads', count(*)::text from public.admin_notifications;
select pg_temp.attempt('client_writes', $$insert into public.admin_notifications (title, body, url) values ('x', 'y', '/')$$);

reset role;

do $$
declare
  expected jsonb := '{
    "admin_reads": "1",
    "admin_writes": "permission denied for table admin_notifications",
    "admin_seen": "permission denied for table profiles",
    "client_reads": "0",
    "client_writes": "permission denied for table admin_notifications"
  }';
  r record;
  bad text := '';
begin
  for r in select key, value from jsonb_each_text(expected) loop
    if coalesce((select res from seen where step = r.key), '<absent>') is distinct from r.value then
      bad := bad || format(E'\n  %s : attendu « %s », obtenu « %s »', r.key, r.value, coalesce((select res from seen where step = r.key), '<absent>'));
    end if;
  end loop;
  if bad <> '' then raise exception 'Scénario cloche en échec :%', bad; end if;
  raise notice 'Scénario cloche : OK';
end $$;

rollback;
