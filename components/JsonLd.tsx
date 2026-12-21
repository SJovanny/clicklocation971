import { serializeJsonLd } from "@/lib/business";

/** Données structurées pour les moteurs de recherche et les assistants IA (schema.org, JSON-LD). */
export default function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}
