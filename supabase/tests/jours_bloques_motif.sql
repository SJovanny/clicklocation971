-- Le motif d'un jour fermé n'est lisible que par l'administrateur ; la date reste publique. Rejouable sur la base
-- locale, tout est annulé à la fin :
--   docker exec -i supabase_db_clicklocation971-local psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/jours_bloques_motif.sql
begin;

truncate public.day_blocks;

insert into auth.users (id, email, instance_id, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c1', 'client@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000a1';
insert into public.day_blocks (date, scope, item_id, reason) values ('2099-01-01', 'all', '', 'Motif privé');

create temp table seen (step text primary key, res text not null);
grant all on seen to anon, authenticated;

create function pg_temp.attempt(p_step text, p_sql text) returns void language plpgsql as $$
declare n bigint;
begin
  execute format('select count(*) from (%s) q', p_sql) into n;
  insert into seen values (p_step, 'ok ' || n);
exception when others then
  insert into seen values (p_step, sqlerrm);
end $$;
grant execute on function pg_temp.attempt(text, text) to anon, authenticated;

set local role anon;
select pg_temp.attempt('anon_date', $$select date from public.day_blocks$$);
select pg_temp.attempt('anon_reason', $$select reason from public.day_blocks$$);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select pg_temp.attempt('client_date', $$select date from public.day_blocks$$);
select pg_temp.attempt('client_reason', $$select reason from public.day_blocks$$);
select pg_temp.attempt('client_admin_fn', $$select * from public.admin_day_blocks('2099-01-01', '2099-01-31')$$);

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select pg_temp.attempt('admin_fn', $$select * from public.admin_day_blocks('2099-01-01', '2099-01-31')$$);

reset role;

do $$
declare
  expected jsonb := '{
    "anon_date": "ok 1",
    "anon_reason": "permission denied for table day_blocks",
    "client_date": "ok 1",
    "client_reason": "permission denied for table day_blocks",
    "client_admin_fn": "forbidden",
    "admin_fn": "ok 1"
  }';
  r record;
  bad text := '';
begin
  for r in select key, value from jsonb_each_text(expected) loop
    if coalesce((select res from seen where step = r.key), '<absent>') is distinct from r.value then
      bad := bad || format(E'\n  %s : attendu « %s », obtenu « %s »', r.key, r.value, coalesce((select res from seen where step = r.key), '<absent>'));
    end if;
  end loop;
  if bad <> '' then raise exception 'Scénario jours bloqués en échec :%', bad; end if;
  raise notice 'Scénario jours bloqués : OK';
end $$;

rollback;
