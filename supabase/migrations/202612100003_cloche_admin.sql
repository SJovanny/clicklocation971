-- Cloche de l'administration : journal des événements à traiter (nouvelle demande, devis accepté, paiement reçu,
-- message du client, annulation). Chaque notification envoyée aux administrateurs y est aussi inscrite, pour qu'ils
-- la retrouvent dans l'application même s'ils ont manqué la notification du téléphone.
-- Le journal est commun à tous les administrateurs ; chacun garde la date de sa dernière lecture.

create table public.admin_notifications (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) <= 200),
  body text not null check (length(body) <= 500),
  url text not null check (url like '/%'),
  created_at timestamptz not null default now()
);

create index admin_notifications_created_idx on public.admin_notifications (created_at desc);

alter table public.admin_notifications enable row level security;
revoke all on public.admin_notifications from public, anon, authenticated;
grant all on public.admin_notifications to service_role;
grant select on public.admin_notifications to authenticated;

-- Écriture par la clé serveur uniquement ; lecture réservée aux administrateurs.
create policy "cloche : lecture admin" on public.admin_notifications for select to authenticated
  using ((select public.is_admin()));

-- Dernière lecture de la cloche. Modifiée par le serveur seulement (le droit de modification des profils
-- ne couvre que le nom et le téléphone). Par défaut « maintenant » : rien n'est présenté comme non lu à l'installation.
alter table public.profiles add column notifications_seen_at timestamptz not null default now();
