/* eslint-disable @next/next/no-img-element */
import type { Metadata } from "next";
import type { CSSProperties } from "react";
import JsonLd from "@/components/JsonLd";
import HeroVideo from "@/components/HeroVideo";
import Reveal from "@/components/Reveal";
import TopBar from "@/components/TopBar";
import { businessJsonLd, catalogJsonLd, websiteJsonLd } from "@/lib/business";
import { homeMachines, homeOptions, type HomeMachine, type HomeOption } from "@/lib/catalog";
import {
  BOOKING, CTA, EMAIL, FACEBOOK, FAMILIES, HOURS, INSTAGRAM, OPTIONS, PHONE, PICKUP_POINTS, REVIEWS, SERVICE_STEPS, TEL, WHATSAPP,
  type FamilyId,
} from "@/lib/data";
import { firstRentalDay, ITEMS, shortDay } from "@/lib/format";
import { LEGAL_LINKS } from "@/lib/legal";
import "@/app/home.css";

export const metadata: Metadata = { alternates: { canonical: "/" } };

const NAV = [
  ["#machines", "Machines"],
  ["#veille", "Retrait la veille"],
  ["#retrait", "Où retirer"],
  ["#domicile", "Nettoyage à domicile"],
];

/** Un nombre reste sur la même ligne que son unité : « 150 bars », « 16 m ». */
const glue = (name: string) => name.replace(/(\d) (m|bars)\b/g, "$1\u00a0$2");

/** Les accessoires de la famille ; ceux que le site ne connaît pas (ajoutés par l'administrateur) vont dans « Autre matériel ». */
const extrasOf = (family: FamilyId, options: HomeOption[]) =>
  options.filter((o) => {
    const known = OPTIONS.find((k) => k.id === o.id);
    return known ? known.families[0] === family : family === "autre";
  });

/** L'indice d'un élément dans son groupe : il décale son apparition de celle de ses voisins. */
const at = (i: number) => ({ "--i": i }) as CSSProperties;

function Arrow() {
  return (
    <svg className="line__go" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

function Plus() {
  return (
    <svg className="add__plus" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M12 4v16M4 12h16" />
    </svg>
  );
}

function Family({ id, title, text, machines, options }: { id: FamilyId; title: string; text: string; machines: HomeMachine[]; options: HomeOption[] }) {
  const photos = machines.filter((m) => m.img);
  // Un accessoire qui ne se loue pas seul part avec la première machine qui l'accepte.
  const link = (o: HomeOption) => {
    const machine = OPTIONS.find((k) => k.id === o.id)?.only ?? machines[0]?.id;
    return `${BOOKING}?machine=${o.standalone || !machine ? "aucune" : machine}&options=${o.id}`;
  };
  // Le matériel qui se loue aussi seul passe avant les produits.
  const shown = [...options].sort((a, b) => Number(b.standalone) - Number(a.standalone));
  // La visseuse pose avec les shampouineuses, comme la perche avec les nettoyeurs haute pression.
  const tool = id === "textile" ? options.find((o) => o.id === "visseuse" && o.image) : undefined;
  return (
    <article className={`fam fam--${id}`}>
      {photos.length > 0 && (
        <div className="fam__stage" data-count={Math.min(photos.length, 2)} data-reveal>
          {id === "exterieur" && <img className="fam__scene" src="/images/perche.jpg" alt="Une personne lave un haut mur blanc depuis le sol avec une perche" width={713} height={454} loading="lazy" />}
          {photos.slice(0, 2).map((m, i) => <img className={`fam__photo fam__photo--${i + 1}`} key={m.id} src={m.img ?? ""} alt={m.alt} loading="lazy" />)}
          {tool?.image && <img className="fam__tool" src={tool.image} alt={tool.name} loading="lazy" />}
        </div>
      )}
      <div className="fam__list">
        <div data-reveal>
          <h3>{title}</h3>
          {text && <p className="fam__text">{text}</p>}
        </div>
        <ul className="lines">
          {machines.map((m, i) => (
            <li key={m.id} data-reveal style={at(i + 1)}>
              <a className={`line line--${i + 1}`} href={`${BOOKING}?machine=${m.id}`}>
                <span className="line__name">{glue(m.name)}{m.use && <small>{m.use}</small>}</span>
                <Arrow />
              </a>
            </li>
          ))}
        </ul>
        {shown.length > 0 && (
          <>
            <h4 className="adds__h" data-reveal>À ajouter à votre machine</h4>
            <ul className="adds">
              {shown.map((o, i) => (
                <li key={o.id} data-reveal style={at(i + 1)}>
                  <a className="add" href={link(o)}>
                    <Plus />
                    <span className="add__name">
                      {glue(o.name)}
                      {(o.text || o.standalone) && <small>{o.text} {o.standalone && <span>Se loue aussi seul.</span>}</small>}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </article>
  );
}

function WhatsAppIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 20.5 4.8 16A8.6 8.6 0 1 1 8 19.2Z" />
      <path d="M9 8.6c0 3.4 3 6.4 6.4 6.4.7 0 1.3-.6 1.3-1.3l-2-1-1 1c-1.300-.5-2.400-1.600-2.900-2.900l1-1-1-2C9.600 7.300 9 7.900 9 8.600Z" />
    </svg>
  );
}

export default async function Home() {
  const [machines, options] = await Promise.all([homeMachines(), homeOptions()]);
  const next = firstRentalDay();
  const families = FAMILIES
    .map((f) => ({ ...f, machines: machines.filter((m) => m.family === f.id), options: extrasOf(f.id, options) }))
    .filter((f) => f.machines.length || f.options.length);

  return (
    <div className="home">
      <a className="skip" href="#contenu">Aller au contenu</a>
      <TopBar nav={NAV} booking={BOOKING} cta={CTA} />

      <main id="contenu">
        <section className="hero" aria-labelledby="hero-h">
          <HeroVideo />
          <div className="wrap hero__grid">
            <div className="hero__text">
              <h1 id="hero-h">
                Louez votre <span className="gold">matériel de nettoyage</span> en&nbsp;Guadeloupe
              </h1>
              <p className="hero__lead">
                Shampouineuses, nettoyeurs haute pression et nettoyeurs vapeur, à la journée. Vous retirez la machine à <span>Baie-Mahault</span> dès la veille au soir, 7 jours sur 7.
              </p>
              <div className="hero__btns">
                <a className="btn btn--primary" href={BOOKING}>Réserver une machine</a>
                <a className="btn btn--secondary" href={WHATSAPP}><WhatsAppIcon />{PHONE}</a>
              </div>
            </div>
          </div>
        </section>

        <div className="band">
        <section className="catalog wrap" id="machines" aria-labelledby="machines-h">
          <div className="head">
            <h2 id="machines-h">Que voulez-vous nettoyer ?</h2>
            <p>Touchez une ligne pour voir le prix et choisir votre jour.</p>
          </div>
          <div className="fams">
            {families.map((f) => <Family key={f.id} {...f} />)}
          </div>
        </section>
        </div>

        <section className="eve" id="veille" aria-labelledby="veille-h">
          <div className="wrap">
            <h2 id="veille-h">Une journée payée, la machine chez vous dès la veille au soir</h2>
            <ol className="axis">
              <li className="axis__pickup"><b>Retrait</b><span>{shortDay(next, -1)}</span><span>{HOURS.pickup}</span></li>
              <li className="axis__night"><b>La nuit est offerte</b><span>Installez-vous, lisez la notice, préparez la pièce.</span></li>
              <li className="axis__day"><b>Votre jour de location</b><span>{shortDay(next)}</span><span>{HOURS.day}</span></li>
              <li className="axis__back"><b>Retour</b><span>avant {HOURS.back}</span></li>
            </ol>
            <div className="eve__foot">
              <p>Premier jour réservable en ligne : {shortDay(next)}.</p>
              <a className="btn eve__btn" href={`${BOOKING}?date=${next}`}>Réserver ce jour</a>
            </div>
          </div>
        </section>

        <section className="places wrap" id="retrait" aria-labelledby="retrait-h">
          <div className="head">
            <h2 id="retrait-h">Deux points de retrait à Baie-Mahault</h2>
            <p>Vous choisissez en réservant. Ouvert tous les jours de {HOURS.day}, week-ends et jours fériés compris.</p>
          </div>
          <ul className="places__list">
            {PICKUP_POINTS.map((p) => (
              <li key={p.id}>
                <h3>{p.name}</h3>
                <p>{p.address}</p>
                <div className="places__links">
                  <a className="btn btn--secondary btn--sm" href={`${BOOKING}?retrait=${p.id}`}>Réserver avec ce retrait</a>
                  <a className="text-link" href={p.map} target="_blank" rel="noopener">Voir sur la carte</a>
                </div>
              </li>
            ))}
          </ul>
          <p className="places__more">Vous ne pouvez pas vous déplacer ? La livraison est possible : <a className="text-link" href={TEL}>appelez-nous</a> avant de réserver.</p>
        </section>

        <section className="service" id="domicile" aria-labelledby="domicile-h">
          <div className="wrap service__grid">
            <div>
              <h2 id="domicile-h">Pas le temps ? Nous venons nettoyer chez vous</h2>
              <p>Taches tenaces, mauvaises odeurs, matelas marqué : dites-nous ce qu’il y a à nettoyer et vous recevez un devis.</p>
              <ol className="service__steps">
                {SERVICE_STEPS.map((s) => <li key={s.name}><b>{s.name}</b>{s.text}</li>)}
              </ol>
            </div>
            <ul className="service__items">
              {Object.entries(ITEMS).filter(([id]) => id !== "autre").map(([id, label]) => (
                <li key={id}><a href={`${BOOKING}?type=prestation&items=${id}`}>{label}</a></li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      <footer className="foot">
        <div className="wrap foot__grid">
          <div className="foot__brand">
            <img src="/logo.png" alt="Click Location 971" width={132} height={132} loading="lazy" />
            <p>Location de matériel de nettoyage et nettoyage à domicile en Guadeloupe.</p>
          </div>
          <div>
            <h2>Nous joindre</h2>
            <ul>
              <li><a href={TEL}>{PHONE}</a></li>
              <li><a href={WHATSAPP}>WhatsApp</a></li>
              <li><a href={`mailto:${EMAIL}`}>E-mail</a></li>
              <li><a href={INSTAGRAM}>Instagram</a></li>
              <li><a href={FACEBOOK}>Facebook</a></li>
            </ul>
          </div>
          <div>
            <h2>Horaires</h2>
            <ul>
              <li>Tous les jours, {HOURS.day}</li>
              <li>Retrait la veille, {HOURS.pickup}</li>
            </ul>
          </div>
          <div>
            <h2>Le site</h2>
            <ul>
              <li><a href={BOOKING}>{CTA}</a></li>
              <li><a href="/compte">Mon compte</a></li>
              <li><a href="/questions">Questions</a></li>
              <li><a href={REVIEWS}>Avis Google</a></li>
            </ul>
          </div>
        </div>
        <p className="wrap foot__legal">
          <span>© 2026 Click Location 971</span>
          {LEGAL_LINKS.map(({ href, label }) => <a key={href} href={href}>{label}</a>)}
        </p>
      </footer>

      <nav className="dock" aria-label="Réservation">
        <a className="btn btn--primary" href={BOOKING}>Réserver une machine</a>
        <a className="btn btn--secondary dock__wa" href={WHATSAPP} aria-label="Écrire sur WhatsApp"><WhatsAppIcon /></a>
      </nav>

      <Reveal />
      <JsonLd data={websiteJsonLd()} />
      <JsonLd data={businessJsonLd(machines)} />
      <JsonLd data={catalogJsonLd(machines, options)} />
    </div>
  );
}
