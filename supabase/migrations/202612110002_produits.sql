-- L'administrateur ajoute des machines et des options, chacune avec sa photo.
-- `image` : adresse d'une image du site (/machines/..., /images/...) ou d'une photo déposée dans l'espace « produits ».

alter table public.machines add column image text;
alter table public.options add column image text;

update public.machines set image = '/machines/' || id || '.webp' where id <> 'defonceuse';
update public.options set image = '/machines/' || id || '.webp' where id in ('perche', 'visseuse');

grant insert on public.machines, public.options to authenticated;
create policy "machines : ajout admin" on public.machines for insert to authenticated
  with check ((select public.is_admin()));
create policy "options : ajout admin" on public.options for insert to authenticated
  with check ((select public.is_admin()));

-- Photos des produits : publiques en lecture (elles s'affichent sur la page de réservation), écriture réservée à l'administrateur.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('produits', 'produits', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "produits : dépôt admin" on storage.objects for insert to authenticated
  with check (bucket_id = 'produits' and (select public.is_admin()));
create policy "produits : suppression admin" on storage.objects for delete to authenticated
  using (bucket_id = 'produits' and (select public.is_admin()));
