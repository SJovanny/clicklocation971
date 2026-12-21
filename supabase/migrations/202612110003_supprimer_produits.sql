-- L'administrateur supprime une machine ou une option.
-- Une machine déjà réservée ne peut pas être supprimée (la réservation la référence) : on la désactive à la place.

grant delete on public.machines, public.options to authenticated;
create policy "machines : suppression admin" on public.machines for delete to authenticated
  using ((select public.is_admin()));
create policy "options : suppression admin" on public.options for delete to authenticated
  using ((select public.is_admin()));
