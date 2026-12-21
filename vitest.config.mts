import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": here("."),
      // « server-only » lève une erreur hors du serveur Next : on le neutralise pour les tests.
      "server-only": here("tests/server-only.ts"),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    // Les tests ne dépendent pas de l'environnement : sur Vercel Upstash et la clé serveur Supabase sont configurés, et un
    // test sans mock appellerait le vrai Redis ou contrôlerait de vraies photos.
    // Un test qui a besoin d'une valeur la remet lui-même avec vi.stubEnv.
    env: { UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "", KV_REST_API_URL: "", KV_REST_API_TOKEN: "", SUPABASE_SERVICE_ROLE_KEY: "" },
  },
});
