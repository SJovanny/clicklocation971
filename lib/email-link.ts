// Liens envoyés par e-mail (jeton dans l'adresse, sans cookie) : les seuls types acceptés et leur destination par défaut.
// « recovery » : mot de passe oublié. « email » : confirmation d'inscription.
export const EMAIL_LINKS = {
  recovery: { next: "/nouveau-mot-de-passe", title: "Nouveau mot de passe", text: "Confirmez pour choisir votre nouveau mot de passe.", button: "Continuer" },
  email: { next: "/compte", title: "Confirmer mon adresse", text: "Confirmez votre adresse e-mail pour activer votre compte.", button: "Confirmer mon adresse" },
} as const;

export type EmailLinkType = keyof typeof EMAIL_LINKS;

export function emailLinkType(value: unknown): EmailLinkType {
  return value === "email" ? "email" : "recovery";
}
