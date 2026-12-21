-- Scénario du devis de prestation : envoi, acceptation (espèces et carte), refus avant acceptation, nouveau devis.
-- Rejouable sur la base locale, tout est annulé à la fin ; s'arrête à la première règle non respectée :
--   docker exec -i supabase_db_clicklocation971-local psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/devis_acceptation.sql
begin;
-- Un compteur n'est pas remis en arrière par « rollback » : sans ceci, le scénario ne passe qu'une fois.
alter sequence public.quote_number_seq restart;

insert into auth.users (id, email, instance_id, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c1', 'client@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c2', 'autre@t.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000a1';
insert into public.bookings (id, user_id, kind, date, contact_phone, items, address, payment_method) values
  ('00000000-0000-0000-0000-00000000b001', '00000000-0000-0000-0000-0000000000c1', 'service', current_date + 5, '0696000000', '{canape}', '12 rue test', 'cash'),
  ('00000000-0000-0000-0000-00000000b002', '00000000-0000-0000-0000-0000000000c1', 'service', current_date + 5, '0696000000', '{canape}', '12 rue test', 'card');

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

set local role authenticated;

-- L'admin envoie les deux devis : les prestations restent en attente, non acceptées.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select public.admin_update_booking('00000000-0000-0000-0000-00000000b001', 'quote', 12000);
select public.admin_update_booking('00000000-0000-0000-0000-00000000b002', 'quote', 8000);
insert into seen select 'after_quote', string_agg(status || ':' || (quote_accepted_at is not null), ',' order by id) from public.bookings where id::text like '%b00_';
insert into seen select 'numbers', string_agg(quote_number::text || ':' || (quote_sent_at is not null), ',' order by id) from public.bookings where id::text like '%b00_';
-- Avant acceptation, l'admin ne confirme pas et n'encaisse pas.
select pg_temp.attempt('confirm_before', $$select public.admin_update_booking('00000000-0000-0000-0000-00000000b001','confirm')$$);
select pg_temp.attempt('cash_before', $$select public.admin_update_booking('00000000-0000-0000-0000-00000000b001','cash_paid')$$);

-- Le client ne paie pas par carte avant d'avoir accepté ; un autre client ne peut pas accepter.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select pg_temp.attempt('card_before', $$select public.prepare_card_payment('00000000-0000-0000-0000-00000000b002')$$);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated"}';
select pg_temp.attempt('stranger', $$select public.accept_quote('00000000-0000-0000-0000-00000000b001')$$);

-- Le client accepte : espèces = confirmée aussitôt, carte = en attente du paiement. Un second appel ne refait rien.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
insert into seen select 'accept_cash', public.accept_quote('00000000-0000-0000-0000-00000000b001')::text;
insert into seen select 'accept_cash_again', public.accept_quote('00000000-0000-0000-0000-00000000b001')::text;
insert into seen select 'accept_card', public.accept_quote('00000000-0000-0000-0000-00000000b002')::text;
select pg_temp.attempt('card_after', $$select public.prepare_card_payment('00000000-0000-0000-0000-00000000b002')$$);
insert into seen select 'after_accept', string_agg(status || ':' || (quote_accepted_at is not null) || ':' || payment_method, ',' order by id) from public.bookings where id::text like '%b00_';

-- Un devis modifié après acceptation est à accepter de nouveau.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select public.admin_update_booking('00000000-0000-0000-0000-00000000b001', 'quote', 15000, '  Canapé 3 places : shampoing  ');
insert into seen select 'requote', status || ':' || (quote_accepted_at is not null) || ':' || total_cents from public.bookings where id::text like '%b001';
-- Le détail est enregistré (sans espaces autour) et repris dans le message du devis. Les messages d'une même transaction
-- ont la même date : on compte au lieu de chercher « le dernier ».
insert into seen select 'details', coalesce(b.quote_details, '<vide>') || ' / ' || (select count(*) from public.booking_messages m where m.booking_id = b.id and m.kind = 'quote' and m.body = b.quote_details)
  from public.bookings b where b.id::text like '%b001';
-- Un devis modifié est un nouveau devis : nouveau numéro (le premier était 1).
insert into seen select 'renumbered', quote_number::text from public.bookings where id::text like '%b001';
insert into seen select 'quotes_in_chat', count(*)::text from public.booking_messages where booking_id::text like '%b001' and kind = 'quote';

reset role;

do $$
declare
  expected jsonb := '{
    "after_quote": "pending:false,pending:false",
    "confirm_before": "quote_not_accepted",
    "cash_before": "quote_not_accepted",
    "card_before": "quote_not_accepted",
    "stranger": "not_found",
    "accept_cash": "true",
    "accept_cash_again": "false",
    "accept_card": "true",
    "card_after": "ok",
    "after_accept": "confirmed:true:cash,pending:true:card",
    "requote": "pending:false:15000",
    "details": "Canapé 3 places : shampoing / 1",
    "numbers": "1:true,2:true",
    "renumbered": "3",
    "quotes_in_chat": "2"
  }';
  r record;
  bad text := '';
begin
  for r in select key, value from jsonb_each_text(expected) loop
    if coalesce((select res from seen where step = r.key), '<absent>') is distinct from r.value then
      bad := bad || format(E'\n  %s : attendu « %s », obtenu « %s »', r.key, r.value, coalesce((select res from seen where step = r.key), '<absent>'));
    end if;
  end loop;
  if bad <> '' then raise exception 'Scénario devis en échec :%', bad; end if;
  raise notice 'Scénario devis : OK';
end $$;

rollback;
