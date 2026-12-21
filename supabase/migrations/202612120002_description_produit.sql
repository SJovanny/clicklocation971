-- Description des produits, modifiable par l'administrateur. Vide : le site garde son texte d'origine.
alter table public.machines add column description text check (char_length(description) <= 300);
alter table public.options add column description text check (char_length(description) <= 300);

grant update (description) on public.machines, public.options to authenticated;
