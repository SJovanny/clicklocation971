// Évite qu'un lien de connexion renvoie vers un autre site.
// Le navigateur retire les tabulations et retours à la ligne d'une adresse : « /\t/site.com » devient « //site.com ».
// On refuse donc tout caractère de contrôle ou espace, et l'antislash (lu comme une barre).
export function safeNext(value: unknown, fallback = "/compte") {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || /[\u0000-\u0020\u007f-\u009f\\]/.test(value)) return fallback;
  return value;
}

// Ajoute un paramètre à une adresse qui en a déjà peut-être un : ?a=1 devient ?a=1&ok=...
export function withParam(path: string, key: string, value: string) {
  return `${path}${path.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(value)}`;
}
