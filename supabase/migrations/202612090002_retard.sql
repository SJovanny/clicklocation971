-- Retard de retour : calculé ici, jamais dans le front.
-- Une location est en retard si la machine est encore dehors après 18h (Guadeloupe) le jour de la location,
-- ou si elle a été rendue après cette heure. Colonne calculée PostgREST : select=*,is_late ou .eq("is_late", true).
create or replace function public.is_late(b public.bookings)
returns boolean
language sql
stable
set search_path = public
as $$
  select b.kind = 'rental'
    and (
      (b.status = 'picked_up' and now() > ((b.date + time '18:00') at time zone 'America/Guadeloupe'))
      or (b.status = 'completed' and b.completed_at is not null
          and b.completed_at > ((b.date + time '18:00') at time zone 'America/Guadeloupe'))
    );
$$;

grant execute on function public.is_late(public.bookings) to authenticated;
