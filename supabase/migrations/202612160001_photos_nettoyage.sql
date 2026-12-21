-- Photos des prestations : poids maximal réduit à 2 Mo (une photo réduite par l'application en fait moins de 1 Mo),
-- et liste des fichiers jamais liés à une demande pour que le rappel quotidien les supprime.
update storage.buckets set file_size_limit = 2097152 where id = 'prestations';

-- Réservé à la clé serveur : le rappel quotidien supprime ensuite ces fichiers par l'API de stockage.
create function public.orphan_prestation_files() returns setof text
language sql stable security definer set search_path = '' as $$
  select o.name from storage.objects o
  where o.bucket_id = 'prestations'
    and o.created_at < now() - interval '1 day'
    and not exists (select 1 from public.bookings b where o.name = any (b.photos))
  limit 200;
$$;
revoke all on function public.orphan_prestation_files() from public, anon, authenticated;
grant execute on function public.orphan_prestation_files() to service_role;
