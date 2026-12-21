-- Le rôle d'un profil devient un type énuméré au lieu d'un texte contrôlé par une contrainte.
create type public.user_role as enum ('customer', 'admin');

-- En une seule instruction : la colonne n'est jamais laissée sans contrôle ni valeur par défaut.
alter table public.profiles
  drop constraint profiles_role_check,
  alter column role drop default,
  alter column role type public.user_role using role::public.user_role,
  alter column role set default 'customer';
