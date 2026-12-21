# Click Location 971

Site vitrine et application de réservation (Next.js, Supabase, Stripe), installable sur téléphone (PWA).

```bash
npx supabase start  # base locale (Docker), clés à recopier dans .env.local
npm run dev -- -p 3971  # http://localhost:3971
npm run typecheck
npm run build
```

## Pages

| Adresse | Rôle |
| --- | --- |
| `/` | Site vitrine |
| `/reserver` | Location d’une machine ou demande de prestation, avec calendrier des disponibilités et alerte « prévenez-moi » |
| `/connexion` | Connexion, inscription, Google, mot de passe oublié |
| `/compte` | Réservations, historique, prix, paiement, profil, notifications |
| `/admin` | Réservations et filtres, validation, retraits et retours, clients, stats du mois, disponibilités (calendrier, stock), tarifs |

## Mise en service

1. **Variables** : `.env` (modèle : `.env.example`), à recopier dans Vercel.
2. **Base** : créer un projet Supabase **propre à Click Location 971** (jamais celui d’un autre site), puis appliquer les migrations de `supabase/migrations/`.
   ```bash
   npx supabase login
   npx supabase link --project-ref <ref-du-projet>
   npx supabase db push --dry-run
   npx supabase db push
   ```
3. **Premier administrateur** : créer un compte sur le site, puis dans l’éditeur SQL de Supabase :
   ```sql
   update public.profiles set role = 'admin' where email = 'votre@adresse';
   ```
4. **Auth Supabase** (Authentication > URL Configuration) : Site URL = domaine de production ;
   Redirect URLs = `https://domaine/auth/callback` et `http://localhost:3971/auth/callback`
   (avec `**` à la fin pour les paramètres).
5. **Google** : créer un identifiant OAuth « application Web » dans Google Cloud avec l’URI de
   redirection `https://<ref-du-projet>.supabase.co/auth/v1/callback`, puis le saisir dans
   Supabase > Authentication > Providers > Google.
6. **Stripe** : renseigner `STRIPE_SECRET_KEY` et `SUPABASE_SERVICE_ROLE_KEY`. Webhook vers
   `/api/stripe/webhook` (`checkout.session.completed`, `checkout.session.async_payment_succeeded`,
   `charge.refunded`). En local :
   ```bash
   stripe listen --forward-to localhost:3971/api/stripe/webhook
   ```

Sans clé Stripe, seul le paiement sur place est proposé pour les locations.

7. **Limites de fréquence** : créer une base Redis sur Upstash (région proche de celle des fonctions Vercel),
   puis renseigner `UPSTASH_REDIS_REST_URL` et `UPSTASH_REDIS_REST_TOKEN` dans Vercel (Production et Preview).
   Les règles sont dans `lib/ratelimit.ts` (connexion, inscription, réinitialisation, réservations, paiements,
   messages, PDF, factures, notifications). Sans ces variables rien n'est limité ; si Upstash ne répond pas,
   les requêtes passent et l'erreur est journalisée. Le webhook Stripe et le cron ne sont pas limités :
   leur signature et leur secret les protègent.
8. **Protection côté Supabase** (le navigateur appelle aussi Supabase directement avec la clé publique, Upstash ne le voit pas) :
   Authentication > Rate Limits, Attack Protection (CAPTCHA, mots de passe compromis), longueur minimale du mot de passe à 8,
   et un SMTP personnalisé pour les e-mails de confirmation.

**Factures** : chaque paiement par carte génère une facture PDF Stripe, téléchargeable par le client (« Mon compte »)
et par l’admin sur la réservation (`/api/facture/[id]`). Avant la mise en service, renseigner dans Stripe >
Paramètres > Facturation la raison sociale, l’adresse et le SIRET, et dans `STRIPE_INVOICE_FOOTER` la mention de TVA
(ex. « TVA non applicable, art. 293 B du CGI »). Les paiements sur place et ceux d’avant l’activation n’ont pas de facture.

## Règles de réservation

- **Clients sans compte** : un client sans ordinateur ni smartphone a une fiche créée par l'admin (`/admin/clients/nouveau` :
  nom et téléphone suffisent). C'est un vrai compte dont l'e-mail est un identifiant technique `…@clients.clicklocation971.invalid`
  (jamais affiché ; la base le traduit par « aucune adresse »). L'admin réserve en son nom depuis la fiche
  (`/admin/clients/<id>/reserver`) : paiement sur place, code promo et bons du client appliqués, points crédités à
  l'encaissement, échange de points possible depuis la fiche. Une location saisie par l'admin est confirmée d'office ;
  pour une prestation, l'admin envoie le devis puis enregistre l'accord du client (« Accord du client reçu »).
  Le jour où le client veut son accès : « Accès au compte » sur la fiche. L'admin note son e-mail (son identifiant),
  puis le client fait « Mot de passe oublié » depuis son appareil, ou l'admin lui transmet un lien de connexion
  (valable une heure, un seul usage). Même compte, rien à fusionner. Ces actions demandent `SUPABASE_SERVICE_ROLE_KEY`.

- **Retrait la veille** : la machine se retire la veille du jour loué, de 17h à 19h30, et revient le jour loué avant 18h.
  En ligne, on ne loue donc pas pour le jour même, ni pour le lendemain une fois 19h30 passées. L’administrateur, lui, le
  peut. La règle est écrite deux fois et change des deux côtés : `first_rental_day` (base, migration `202612210001`) et
  `firstRentalDay` (`lib/format.ts`). Horaires affichés : `HOURS` dans `lib/data.ts`.
- **Point de retrait** : obligatoire en ligne, Résidence Les Pépinières ou Station Vito de Calvaire (`PICKUP_POINTS`).
  En ajouter un demande aussi une migration : la base n’accepte que les identifiants connus.
- **Options** : chacune n’est proposée qu’avec les machines où elle sert (`OPTIONS` dans `lib/data.ts`). Une option créée
  dans la gestion est proposée partout.
- **Fidélité** : livrée éteinte (0 point par euro, récompenses masquées). S’active dans Gestion > Fidélité.
- Une location dure une journée ; le stock des machines et des options se règle dans `/admin/disponibilites`
  (ou `/admin/tarifs`). À 0, plus aucune réservation n’est possible.
- Le calendrier de `/reserver` vient de la base : l’admin ferme un jour (atelier fermé : locations et prestations),
  retire une machine ou une option un jour donné, ou ferme une période, dans `/admin/disponibilites`.
  Les réservations déjà prises ne sont jamais annulées automatiquement.
- Alertes : un client peut demander à être prévenu quand une machine épuisée revient en stock, ou quand une machine
  se libère un jour précis. L’envoi (notification push) part après chaque changement qui libère du matériel
  (stock relevé, jour rouvert, réservation annulée) et chaque jour via `/api/cron/rappels`.
  Il exige `SUPABASE_SERVICE_ROLE_KEY` ; les alertes déjà satisfaites restent visibles dans « Mon compte ».
- Suivi : en attente → confirmée → récupérée → rendue. Une machine non rendue à 18h reste indisponible, y compris
  pour la location du lendemain.
- Espèces : la réservation attend la confirmation de l’admin. Carte : confirmée au paiement.
  Une machine est retenue 35 minutes pendant le paiement.
- Prestation : demande sans prix, l’admin envoie un devis, que le client doit **accepter** dans « Mon compte ».
  Espèces : l’acceptation confirme la prestation aussitôt. Carte : elle ouvre le paiement Stripe, et c’est le
  paiement validé (webhook ou retour de Stripe) qui confirme. Tant que le devis n’est pas accepté, la prestation
  reste « en attente » et ni le paiement par carte, ni « Confirmer », ni « Encaissé sur place » ne sont possibles.
  Le devis porte un montant et un libellé (intitulé de la ligne sur la page de paiement et sur la facture). Chaque devis
  envoyé a un numéro (`DEV-année-0001`, séquence `quote_number_seq`, un devis modifié reçoit un nouveau numéro) et un PDF
  téléchargeable avant l'acceptation (`/api/devis/[id]`, généré par `lib/quote-pdf.ts`), valable 30 jours. Les identités
  du PDF viennent de `lib/legal.ts`.
  Un devis modifié après acceptation est à accepter de nouveau. Le client qui refuse annule sa demande.
  Côté admin, « À valider » ne liste que ce qu’il y a à traiter (locations à confirmer, prestations à chiffrer) ;
  les prestations dont le devis attend le client sont dans la vue « Devis envoyés ». La discussion indique si le
  dernier devis est accepté ou en attente, et marque les précédents « Remplacé ».
  La règle « devis accepté » est écrite une fois côté base (`assert_quote_accepted`) et une fois côté interface
  (`lib/quote.ts`) : les deux changent ensemble. Scénario SQL rejouable sur la base locale :
  `docker exec -i supabase_db_clicklocation971-local psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/devis_acceptation.sql`.
- Le client annule en ligne tant que rien n’est payé.
- Une réservation à la fois : un client qui a une location ou une prestation en cours n’en prend pas une autre. Il
  recommence quand la précédente est **terminée** (machine rendue, prestation réalisée) **et réglée** (carte ou espèces
  enregistrées par l’administrateur), ou annulée. Une location terminée mais pas encore réglée bloque donc toujours :
  l’administrateur doit enregistrer « Paiement sur place ». Une carte jamais payée dont les 35 minutes sont écoulées ne
  compte plus. La règle est écrite une fois, côté base (`has_open_booking`, contrôlée par `check_request` sous verrou) ;
  la page `/reserver` s’en sert pour désactiver le bouton. Migration `202612160002`. Scénario rejouable :
  `docker exec -i supabase_db_clicklocation971-local psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/une_reservation_a_la_fois.sql`.
- Compte : téléphone obligatoire à l’inscription, vérifié et enregistré au format international (`lib/phone.ts`,
  libphonenumber-js) ; adresse facultative avec suggestions de la Géoplateforme (`lib/address.ts`, service public sans
  clé, appelé depuis le navigateur). Les deux se modifient dans « Mon profil » et préremplissent la réservation.
  L’adresse exige la migration `202612130001` : à appliquer avant de déployer. Un compte créé avec Google les renseigne
  dans « Mon profil ».
- Photos et discussion (prestations) : à la demande, le client joint 3 photos au plus (réduites à 1600 px avant l'envoi,
  espace privé `prestations`, un dossier par client). L'administrateur les voit dans la fiche de la demande, écrit au
  client dans une discussion et chiffre avec « Envoyer le devis » : le devis apparaît dans la discussion. Pas de temps
  réel : la page relit les messages toutes les 8 secondes tant que la discussion est visible, et chaque message envoie
  une notification à l'autre côté. Une demande annulée ou terminée ferme la discussion.
- Actualisation : pour un compte connecté, la page affichée se relit sans rechargement à l'arrivée d'une notification,
  au retour dans l'application et toutes les 30 secondes, sauf pendant une saisie (`components/app/AutoRefresh.tsx`).
- Notifications : chaque événement est signalé à la bonne personne par notification push. Au client : devis prêt,
  confirmation, annulation, remboursement, message, rappel de la veille. À l'administrateur : nouvelle demande,
  devis accepté, paiement reçu (webhook Stripe), annulation par le client, message du client.
  Côté admin, la cloche (à droite des onglets de `/admin`) garde le journal des 30 derniers événements, même si le
  push n'est pas activé : table `admin_notifications` (écrite par `notifyAdmins`, lisible par les admins seulement),
  badge des non lus d'après `profiles.notifications_seen_at` (propre à chaque administrateur, mis à jour à
  l'ouverture de la cloche). Sans la migration `202612100003`, la cloche n'apparaît
  pas. Pastille sur l’icône de l’application installée : les non lus de la cloche pour un administrateur (sur un
  appareil abonné, relus à chaque retour par `/api/badge`), les notifications non vues pour un client (effacée et
  notifications fermées à l’ouverture). Android n’affiche que son propre point.
  Droits rejouables : `docker exec -i supabase_db_clicklocation971-local psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/cloche_admin.sql`.
- Remboursement : le bouton « Rembourser » (carte, remboursement total chez Stripe) ou « Espèces rendues » apparaît
  sur toute réservation payée, dans `/admin/reservations` et la fiche client. Il ne change pas l'état de la
  réservation : annuler et rembourser sont deux actions. Il exige `SUPABASE_SERVICE_ROLE_KEY` ; un remboursement
  fait directement dans Stripe est repris par le webhook (`charge.refunded`) s'il est total.

## Pages légales

`/mentions-legales`, `/conditions` et `/confidentialite`. L'identité de l'éditeur (exploitant, statut, SIRET, e-mail,
médiateur) se renseigne dans `lib/legal.ts` : un champ vide est omis de la page, donc à remplir avant l'annonce publique.

## Tests

```bash
npm test
```

Ils tournent aussi avant chaque `npm run build` (donc avant chaque déploiement Vercel) : un test qui échoue bloque le build.

## Contenus

- Contacts, horaires, points de retrait, textes du matériel, questions : `lib/data.ts`
- Page d’accueil : `app/page.tsx`, `app/home.css` ; cercle et vague du logo : `components/Ring.tsx`
- Couleurs, polices, boutons (partagés) : `app/theme.css` ; application : `app/app.css`
- Prix, stock, descriptions et photos : Gestion > Tarifs et stock
