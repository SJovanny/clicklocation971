// Fiches clients créées par l'administrateur pour des personnes sans ordinateur ni smartphone.
//
// Une fiche est un vrai compte dont l'adresse e-mail est un identifiant technique (jamais affiché, jamais joignable) :
// la base le traduit par « aucune adresse » dans le profil (voir 202612170002_clients_sans_compte.sql).
// Quand le client veut son accès, l'administrateur saisit sa vraie adresse sur la fiche et lui transmet un lien pour
// choisir son mot de passe : c'est le même compte, rien n'est à fusionner.

/** Domaine réservé (RFC 2606) : aucun message ne peut y être remis. Doit rester identique à is_placeholder_email en base. */
export const PLACEHOLDER_DOMAIN = "clients.clicklocation971.invalid";

export const placeholderEmail = () => `client-${crypto.randomUUID()}@${PLACEHOLDER_DOMAIN}`;

export const isPlaceholderEmail = (email: string | null | undefined) => Boolean(email?.toLowerCase().endsWith(`@${PLACEHOLDER_DOMAIN}`));

/** Adresse plausible ; la vérification définitive est celle du service d'authentification. */
export const isEmail = (value: string) => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Où en est l'accès du client : aucune adresse, adresse saisie mais jamais connecté, ou compte déjà utilisé. */
export type Access = "none" | "invited" | "active";

export function accessOf(user: { email?: string | null; last_sign_in_at?: string | null }): Access {
  if (user.last_sign_in_at) return "active";
  return isPlaceholderEmail(user.email) || !user.email ? "none" : "invited";
}
