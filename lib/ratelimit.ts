import "server-only";
import { headers } from "next/headers";
import { Ratelimit, type Duration } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

// Limites de fréquence (Upstash Redis). Chaque règle : nombre de requêtes autorisées par fenêtre glissante.
// Sans clé Upstash (développement local), rien n'est limité. Si Upstash ne répond pas, la requête passe
// et l'erreur est journalisée : une panne de limiteur ne doit pas fermer le site.
const RULES = {
  // Visiteurs non connectés : clé = IP (et adresse e-mail quand elle compte).
  signIn: [5, "1 m"], // IP + e-mail
  signInIp: [30, "15 m"],
  signUp: [3, "1 h"],
  resetEmail: [3, "1 h"],
  resetIp: [10, "1 h"],
  google: [10, "1 m"],
  callback: [20, "1 m"],
  // Comptes connectés : clé = identifiant de l'utilisateur.
  updatePassword: [5, "10 m"],
  updateProfile: [10, "10 m"],
  deleteAccount: [3, "1 h"],
  createBooking: [10, "1 h"],
  cancelBooking: [10, "1 h"],
  payment: [10, "10 m"],
  message: [10, "1 m"],
  push: [10, "1 m"],
  quotePdf: [20, "1 m"],
  invoice: [20, "1 m"],
  paymentReturn: [10, "1 m"],
  refund: [10, "1 m"],
  coupon: [20, "10 m"],
  redeem: [10, "10 m"],
  // Administrateurs : fiches clients et invitations.
  clientFile: [30, "10 m"],
  invite: [10, "1 h"],
} as const satisfies Record<string, readonly [number, Duration]>;

export type Rule = keyof typeof RULES;

let redis: Redis | null | undefined;
const limiters = new Map<Rule, Ratelimit>();

function client() {
  if (redis !== undefined) return redis;
  // L'intégration Vercel Marketplace nomme parfois les variables KV_REST_API_*.
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  redis = url && token ? new Redis({ url, token }) : null;
  if (!redis && process.env.NODE_ENV === "production") console.warn("Limites de fréquence désactivées : Upstash n’est pas configuré.");
  return redis;
}

function limiter(rule: Rule) {
  const db = client();
  if (!db) return null;
  let found = limiters.get(rule);
  if (!found) {
    const [max, window] = RULES[rule];
    // timeout : au-delà, Upstash laisse passer la requête (voir plus haut).
    found = new Ratelimit({ redis: db, limiter: Ratelimit.slidingWindow(max, window), prefix: `clicklocation971:rl:${rule}`, timeout: 1500 });
    limiters.set(rule, found);
  }
  return found;
}

/**
 * Adresse IP du visiteur, ou null si aucun en-tête ne la donne. Vercel renseigne x-forwarded-for lui-même :
 * le premier élément est celui du client.
 */
export async function clientIp() {
  const list = await headers();
  return list.get("x-forwarded-for")?.split(",")[0]?.trim() || list.get("x-real-ip")?.trim() || null;
}

/** Vrai si `key` a épuisé la règle : l'appelant refuse alors la requête. */
export async function tooMany(rule: Rule, key: string) {
  const limit = limiter(rule);
  if (!limit) return false;
  try {
    return !(await limit.limit(key.slice(0, 200))).success;
  } catch (error) {
    console.error("Limite de fréquence indisponible", rule, error instanceof Error ? error.message : error);
    return false;
  }
}

/**
 * Même contrôle, avec l'IP du visiteur comme clé (et des éléments en plus : `ip:e-mail`).
 * Sans IP connue, on ne limite que par les éléments en plus : une clé « inconnue » commune à tous les visiteurs
 * leur ferait épuiser la limite les uns des autres.
 */
export async function tooManyFromIp(rule: Rule, ...extra: string[]) {
  if (!client()) return false;
  const key = [await clientIp(), ...extra].filter(Boolean).join(":");
  return key ? tooMany(rule, key) : false;
}
