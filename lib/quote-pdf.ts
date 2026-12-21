import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { LEGAL } from "@/lib/legal";

// Devis d'une prestation, en PDF. Pur : toutes les données arrivent par QuotePdfData (voir app/api/devis/[id]/route.ts).
export type QuotePdfData = {
  /** Référence affichée, ex. DEV-2026-0003. */
  number: string;
  sentAt: string;
  client: { name: string; email: string | null; phone: string };
  address: string | null;
  /** Jour souhaité de la prestation (AAAA-MM-JJ). */
  date: string;
  /** Éléments à nettoyer, ex. « Canapé, Matelas ». */
  items: string;
  /** Demande écrite du client. */
  request: string | null;
  /** Libellé saisi par l'administrateur : intitulé de la ligne, repris sur la facture. */
  label: string | null;
  /** Montant à régler, remise déduite. */
  totalCents: number;
  /** Prix de la prestation avant remise (absent : pas de remise). */
  subtotalCents?: number | null;
  /** Code promo appliqué au devis. */
  discount?: { code: string; cents: number } | null;
  payment: "card" | "cash";
  acceptedAt: string | null;
};

export const QUOTE_VALIDITY_DAYS = 30;

const TZ = "America/Guadeloupe";
const A4 = [595.28, 841.89] as const;
const MARGIN = 50;
const INK = rgb(0.1, 0.1, 0.1);
const MUTED = rgb(0.4, 0.4, 0.4);
const LINE = rgb(0.8, 0.78, 0.7);

const longDate = (iso: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: TZ }).format(new Date(iso));
const civilDay = (date: string) =>
  new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
const money = (cents: number) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(cents / 100);

/** Date de fin de validité : QUOTE_VALIDITY_DAYS jours après l'envoi. */
export const quoteValidUntil = (sentAt: string) => new Date(new Date(sentAt).getTime() + QUOTE_VALIDITY_DAYS * 86_400_000).toISOString();

export async function quotePdf(data: QuotePdfData): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Devis ${data.number}`);
  doc.setAuthor(LEGAL.brand);
  doc.setCreator(LEGAL.brand);
  const page = doc.addPage([...A4]);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  // Les polices standard ne savent écrire que le jeu WinAnsi : tout autre caractère (emoji, espace fine des montants…) est remplacé.
  const known = new Set(regular.getCharacterSet());
  const clean = (text: string) =>
    Array.from(text.replace(/[   ]/g, " ").replace(/[\r\n\t]+/g, " "))
      .map((c) => (known.has(c.codePointAt(0)!) ? c : "?"))
      .join("");

  const right = A4[0] - MARGIN;
  const width = A4[0] - 2 * MARGIN;
  let y = A4[1] - MARGIN;

  const put = (page: PDFPage, text: string, x: number, at: number, font: PDFFont, size: number, color = INK) =>
    page.drawText(clean(text), { x, y: at, size, font, color });
  const putRight = (text: string, at: number, font: PDFFont, size: number, edge = right) =>
    put(page, text, edge - font.widthOfTextAtSize(clean(text), size), at, font, size);
  const wrap = (text: string, font: PDFFont, size: number, max: number) => {
    const lines: string[] = [];
    let current = "";
    for (const word of clean(text).split(" ").filter(Boolean)) {
      const next = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= max) current = next;
      else {
        if (current) lines.push(current);
        // mot plus long qu'une ligne : coupé net
        let rest = word;
        while (font.widthOfTextAtSize(rest, size) > max) {
          let n = rest.length;
          while (n > 1 && font.widthOfTextAtSize(rest.slice(0, n), size) > max) n--;
          lines.push(rest.slice(0, n));
          rest = rest.slice(n);
        }
        current = rest;
      }
    }
    if (current) lines.push(current);
    return lines;
  };
  const paragraph = (text: string, x: number, font: PDFFont, size: number, max: number, color = INK, limit = 12) => {
    const lines = wrap(text, font, size, max);
    for (const line of lines.slice(0, limit)) {
      put(page, line, x, y, font, size, color);
      y -= size * 1.45;
    }
    if (lines.length > limit) {
      put(page, "…", x, y, font, size, color);
      y -= size * 1.45;
    }
  };

  // ---------------------------------------------------------------- en-tête : l'entreprise à gauche, le devis à droite
  const top = y;
  put(page, LEGAL.brand, MARGIN, y - 14, bold, 20);
  y -= 34;
  const identity = [
    LEGAL.owner,
    LEGAL.status,
    LEGAL.address,
    LEGAL.siret ? `SIRET ${LEGAL.siret}` : "",
    LEGAL.vat ? `TVA n° ${LEGAL.vat}` : "",
    LEGAL.phone ? `Tél. ${LEGAL.phone}` : "",
    LEGAL.email,
  ].filter(Boolean);
  for (const line of identity) {
    put(page, line, MARGIN, y, regular, 9.5, MUTED);
    y -= 13;
  }
  const leftBottom = y;

  putRight("DEVIS", top - 20, bold, 24);
  putRight(`N° ${data.number}`, top - 40, bold, 11);
  putRight(`Émis le ${longDate(data.sentAt)}`, top - 56, regular, 10);
  putRight(`Valable jusqu'au ${longDate(quoteValidUntil(data.sentAt))}`, top - 70, regular, 10);

  y = Math.min(leftBottom, top - 80) - 22;
  page.drawLine({ start: { x: MARGIN, y }, end: { x: right, y }, thickness: 0.8, color: LINE });
  y -= 24;

  // ---------------------------------------------------------------- client et prestation
  put(page, "Client", MARGIN, y, bold, 11);
  put(page, "Prestation", MARGIN + width / 2 + 10, y, bold, 11);
  y -= 16;
  const blockTop = y;
  const colWidth = width / 2 - 20;
  for (const line of [data.client.name, data.client.phone, data.client.email ?? ""].filter(Boolean)) {
    put(page, line, MARGIN, y, regular, 10);
    y -= 14;
  }
  const clientBottom = y;
  y = blockTop;
  put(page, `Date souhaitée : ${civilDay(data.date)}`, MARGIN + width / 2 + 10, y, regular, 10);
  y -= 14;
  if (data.address) for (const line of wrap(`Lieu : ${data.address}`, regular, 10, colWidth).slice(0, 3)) {
    put(page, line, MARGIN + width / 2 + 10, y, regular, 10);
    y -= 14;
  }
  y = Math.min(y, clientBottom) - 20;

  // ---------------------------------------------------------------- tableau : désignation et montant
  page.drawRectangle({ x: MARGIN, y: y - 6, width, height: 22, color: rgb(0.95, 0.94, 0.9) });
  put(page, "Désignation", MARGIN + 8, y, bold, 10);
  putRight("Montant", y, bold, 10, right - 8);
  y -= 26;

  const designation = data.label || "Nettoyage à domicile";
  const rowTop = y;
  for (const line of wrap(designation, bold, 11, width - 140).slice(0, 6)) {
    put(page, line, MARGIN + 8, y, bold, 11);
    y -= 15;
  }
  if (data.items) paragraph(`Éléments : ${data.items}`, MARGIN + 8, regular, 9.5, width - 140, MUTED, 3);
  if (data.request) paragraph(`Demande du client : ${data.request}`, MARGIN + 8, regular, 9.5, width - 140, MUTED, 6);
  putRight(money(data.discount ? (data.subtotalCents ?? data.totalCents + data.discount.cents) : data.totalCents), rowTop, bold, 11, right - 8);
  y -= 6;
  page.drawLine({ start: { x: MARGIN, y }, end: { x: right, y }, thickness: 0.8, color: LINE });
  y -= 24;

  if (data.discount) {
    put(page, `Remise · code ${data.discount.code}`, MARGIN + 8, y, regular, 10.5);
    putRight(`-${money(data.discount.cents)}`, y, regular, 10.5, right - 8);
    y -= 26;
  }

  putRight("Total à payer", y, bold, 12, right - 120);
  putRight(money(data.totalCents), y, bold, 14, right - 8);
  y -= 18;
  putRight(LEGAL.vat ? "Montant toutes taxes comprises" : "TVA non applicable, art. 293 B du CGI", y, regular, 9, right - 8);
  y -= 34;

  // ---------------------------------------------------------------- règlement et acceptation
  put(page, "Règlement", MARGIN, y, bold, 11);
  y -= 16;
  paragraph(
    data.payment === "card"
      ? "Par carte bancaire, en ligne, une fois le devis accepté. Le paiement est traité par Stripe."
      : "Sur place, à la réalisation de la prestation.",
    MARGIN,
    regular,
    10,
    width,
  );
  y -= 12;

  const boxHeight = 62;
  page.drawRectangle({ x: MARGIN, y: y - boxHeight + 14, width, height: boxHeight, borderColor: INK, borderWidth: 1 });
  const inner = y - 6;
  y = inner;
  put(page, "Acceptation du devis", MARGIN + 12, y, bold, 11);
  y -= 17;
  const accepted = data.acceptedAt
    ? `Devis accepté en ligne par le client le ${longDate(data.acceptedAt)}.`
    : "Pour accepter ce devis, connectez-vous à votre compte sur le site et touchez « Accepter ». Tant qu'il n'est pas accepté, rien n'est débité.";
  for (const line of wrap(accepted, regular, 10, width - 24).slice(0, 3)) {
    put(page, line, MARGIN + 12, y, regular, 10);
    y -= 13.5;
  }

  put(page, `${LEGAL.brand} · ${LEGAL.owner} · SIRET ${LEGAL.siret} · Conditions de vente consultables sur le site.`, MARGIN, 36, regular, 8, MUTED);

  return doc.save();
}
