import type { Metadata } from "next";
import Link from "next/link";
import JsonLd from "@/components/JsonLd";
import LegalPage from "@/components/app/LegalPage";
import { breadcrumbJsonLd, faqJsonLd } from "@/lib/business";
import { BOOKING, CTA, FAQ } from "@/lib/data";

export const metadata: Metadata = {
  title: "Questions sur la location",
  description: "Retrait la veille, retour, points de retrait, livraison et choix de la machine.",
  alternates: { canonical: "/questions" },
};

export default function Page() {
  return (
    <LegalPage title="Questions sur la location">
      <JsonLd data={faqJsonLd()} />
      <JsonLd data={breadcrumbJsonLd("Questions", "/questions")} />
      {FAQ.map(([question, answer]) => (
        <section key={question}>
          <h2>{question}</h2>
          <p>{answer}</p>
        </section>
      ))}
      <p>
        <Link className="btn btn--primary" href={BOOKING}>{CTA}</Link>
      </p>
    </LegalPage>
  );
}
