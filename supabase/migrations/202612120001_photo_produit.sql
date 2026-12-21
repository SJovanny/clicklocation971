-- L'administrateur remplace la photo d'un produit existant (la règle « modification admin » s'applique déjà).
grant update (image) on public.machines, public.options to authenticated;
