-- Le motif d'un jour fermé est une note de l'administrateur (« rendez-vous médical »…) : le calendrier public
-- n'a besoin que de la date. Jusqu'ici n'importe quel visiteur pouvait lire `reason` par l'API.
--   anon et clients : date, portée et élément seulement ;
--   administrateur  : tout, par la fonction admin_day_blocks (la table n'est plus lisible en entier).
-- Les écritures ne changent pas : l'ajout et la suppression restent réservés à l'administrateur par RLS.

revoke select on public.day_blocks from anon, authenticated;
grant select (date, scope, item_id, created_at) on public.day_blocks to anon, authenticated;

create function public.admin_day_blocks(p_from date, p_to date)
returns table (date date, scope text, item_id text, reason text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return query
    select b.date, b.scope, b.item_id, b.reason
    from public.day_blocks b
    where b.date between p_from and p_to
    order by b.date;
end $$;

revoke all on function public.admin_day_blocks(date, date) from public, anon, authenticated;
grant execute on function public.admin_day_blocks(date, date) to authenticated;
