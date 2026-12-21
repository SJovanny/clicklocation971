import { getPublicCatalog } from "@/lib/catalog";
import { buildLlmsTxt } from "@/lib/llms";

/** /llms.txt : le site, ses tarifs et ses réponses en Markdown, pour les assistants IA. */
export async function GET() {
  return new Response(buildLlmsTxt(await getPublicCatalog()), {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
