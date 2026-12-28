# Email Module - AI Directives

## Architecture

Module qui produit et envoie les emails transactionnels de l'application.
Le rendu HTML/texte est assuré par les composants atomiques de
[`react-email`](https://react.email/) (`Layout`, `Text`, `Button`…).

```
src/modules/email/
├── email.config.tsx           # Registre central : tous les templates, leurs scénarios et métadonnées
├── index.tsx                  # `sendEmailTemplate(...)` : rendu + envoi via nodemailer + événement d'audit `email_sent`
├── scenarios.ts               # Helper `defineEmailScenarios` + types associés (sans dépendance vers la config)
├── react-email/
│   └── components.tsx         # Composants atomiques réutilisables
├── templates/                 # Un fichier par template, organisés par <module>/<destinataire>/
│   ├── auth/
│   │   ├── ccrt/
│   │   │   └── ouverture-espace.tsx
│   │   ├── gestionnaire/
│   │   │   └── ouverture-espace.tsx
│   │   └── utilisateur/
│   │       ├── confirmation-inscription.tsx
│   │       └── reinitialisation-mot-de-passe.tsx
│   └── demands/
│       ├── ccrt/
│       ├── demandeur/
│       └── gestionnaire/
├── server/
│   ├── audit.ts                   # `recordEmailsSent(...)` : événements `email_sent` (un par contexte et par modèle, avec ses destinataires)
│   ├── trpc-routes.ts             # Routers `email.list`, `email.preview` et `email.deliverability.*` (tous admin)
│   ├── scaleway-client.ts         # Appels HTTP à l'API Scaleway TEM (liste des bloqués, événements, déblocage)
│   └── deliverability-service.ts  # Exclusions locales permanentes, statut, déblocage, événements
└── client/
    ├── EmailDeliverabilityPanel.tsx  # Statut de délivrabilité d'une adresse (admin) + déblocage + historique
    ├── EmailEventsList.tsx           # Timeline des événements Scaleway TEM d'une adresse
    ├── EmailBlockedBadge.tsx         # Badge « Emails bloqués » + raccourci de déblocage (tableaux users / demandes / stats réseaux, taille `xs` pour les cellules denses)
    ├── EmailUnblockButton.tsx        # Bouton icône de déblocage avec confirmation, grisé si écritures désactivées
    └── admin/
        ├── EmailsPage.tsx                # Visualiseur dans /admin/emails
        └── EmailDeliverabilityPage.tsx   # Inventaire des adresses bloquées dans /admin/email-delivery
```

## Deliverability (Scaleway TEM)

- SMTP stays on nodemailer: `MAIL_HOST=smtp.tem.scaleway.com`, `MAIL_PORT=587`, `MAIL_USER` = Scaleway project ID, `MAIL_PASS` = API secret key. STARTTLS is mandatory for this host; ports 465/2465 use implicit TLS. Local and preview environments keep Mailpit.
- `server/scaleway-client.ts` calls the TEM API in `fr-par`. Configuration requires `SCW_SECRET_KEY`, `SCW_DEFAULT_PROJECT_ID` and `SCW_TEM_DOMAIN_ID` (the verified sending domain in that project). Missing API configuration fails the scheduled entry point; local-only admin unblocking remains available. Never enable the follow-up while SMTP still sends through another provider.
- `email_blocked_contacts` is the permanent local exclusion list, checked by `server/exclusions.ts` before rendering or SMTP (To/Cc/Bcc, parsed with nodemailer). Any excluded recipient rejects the whole message with `EmailExcludedError`; callers must not mark it as sent. Batch notifications opt into `sendEmailTemplate(..., { onExcluded: 'skip', ... })`, which returns `null` for excluded recipients; callers must only audit non-null results, and new-demand queries exclude known blocked accounts before marking demands as notified.
- Public password reset and demand-tracking services also use `onExcluded: 'skip'`, so exclusions never reveal account/demand existence or produce a sent event.
- `collectEmailDeliveryFailures` is scheduled daily at 07:00 Europe/Paris by the application clock (`src/modules/jobs/cron.config.ts`, handler in `src/server/cron/cron.ts`). Enable `CLOCK_CRONS_ENABLE=true` on one production clock, with the TEM credentials in its environment. Missing API configuration fails the scheduled handler; the cron runner logs failures and reports them to Sentry. Missed schedules are not replayed on startup: the next daily scan catches incidents still in provider retention. No webhook or Topics and Events subscription is needed.
- `listPermanentEmailFailures()` queries `mailbox_not_found`, `hard_bounce`, and `spam` separately (provider flag combinations are not assumed to be OR), scoped to the sending domain and project. All pages are validated and read, without the admin history cap. A fixed `until` bounds each scan. Every run rescans the retained history by creation date, so delayed failures and downtime are caught within provider retention. Soft bounces and full mailboxes alone are ignored.
- Collection only adds indefinite exclusions. Expired/removed provider blocks, successful deliveries or absence from history never clear local exclusions. Existing exclusions are retained. The first run also imports terminal failures still present in TEM history; incidents already outside retention cannot be recovered.
- Admins can run the same collection immediately through `email.deliverability.sync` (button on `/admin/email-delivery`, disabled without TEM configuration). Each successful manual or cron collection writes `email_delivery_collected` to the audit, including empty scans. `getLastSyncAt` reads the latest successful collection from this audit, so failures and skipped runs never advance the displayed date; no new DB table is needed.
- `email_delivery_events` stores provider email UUIDs and receipt dates, not addresses. The receipt, exclusion and account/demand audit commit atomically. Repeated polls cannot restore an exclusion explicitly removed by an admin. A new failed email with a different provider ID can exclude the address again.
- Admin unblocking removes provider entries first (requires `SCW_TEM_ALLOW_WRITES=true` when the shared TEM API is configured), then deletes the local exclusion and traces the action. Without API configuration, local-only unblocking remains available to admins. Provider API failure must preserve the local exclusion.
- The admin history shows the latest delivery status of up to 200 recent emails created in the last 90 days, within Scaleway retention. This does not change exclusions and includes no opens/clicks.
- Limits: detection is periodic, not instantaneous; downtime or API failures extend the delay. Already-submitted SMTP messages cannot be recalled. Failed API reads leave local exclusions intact and are retried by the next daily cron run. Monitor the clock logs and Sentry.
- Do not add a template name to outgoing email headers (product decision).

## Convention de nommage

Clés des templates dans `email.config.tsx` :

```
<module>.<destinataire>.<intention>
```

- **module** : `auth` ou `demands`.
- **destinataire** : `utilisateur`, `gestionnaire`, `demandeur`.
- **intention** : verbe ou expression courte en kebab-case français
  (ex: `confirmation-inscription`, `message-gestionnaire`, `verification-contact`).

L'arborescence des fichiers `templates/` reflète cette convention.

## Créer un nouveau template

### 1. Fichier du composant

```tsx
// templates/auth/utilisateur/mon-email.tsx
import { defineEmailScenarios } from '@/modules/email/scenarios';
import { Button, Layout, Text } from '@/modules/email/react-email/components';

const MonEmail = ({ token }: { token: string }) => (
  <Layout>
    <Text>Bonjour,</Text>
    <Button href={`/lien?token=${token}`}>Action</Button>
  </Layout>
);

// Scénarios pré-paramétrés affichés dans /admin/emails.
// Le helper applique un type-checking strict sur les props du composant.
export const scenarios = defineEmailScenarios<typeof MonEmail>({
  defaut: {
    label: 'Cas par défaut',
    props: { token: 'sample-token' },
  },
});

export default MonEmail;
```

**Règles** :
- Les composants importent **uniquement** depuis `@/modules/email/react-email/components`,
  jamais directement depuis `react-email`.
- Les textes suivent la typographie française de `.ai/context/conventions.md` (espaces insécables) : `&nbsp;` dans le JSX, U+00A0 littéral dans l'objet de l'email.
- Tout template doit déclarer au moins un scénario (clé `defaut` en général).
- Pour des templates avec branches conditionnelles (éligibilité, distance, type
  de bâtiment…), exposer un scénario par cas significatif — ils seront tous
  navigables dans l'admin.

### 2. Enregistrement dans `email.config.tsx`

La map est wrappée dans le helper `defineEmails({ ... })` qui :

- préserve les types littéraux des clés (utilisés pour `EmailType`) ;
- capture le type précis de chaque `Component` ;
- **valide à la compilation** que le `scenarios` de chaque entrée matche les
  props du `Component` de la même entrée (impossible de mélanger les
  scénarios d'un email avec un autre — TS rejette).

Ajouter une entrée :

```tsx
import MonEmail, { scenarios as monEmailScenarios } from './templates/.../mon-email';

export const emails = defineEmails({
  // ... entrées existantes
  'auth.utilisateur.mon-email': {
    Component: MonEmail,
    scenarios: monEmailScenarios,
    label: 'Mon email',
    description: 'Phrase descriptive (rôle + destinataire + déclencheur).',
    subject: '[France Chaleur Urbaine] Sujet',
    preview: 'Ligne de preview',
  },
});
```

Champs obligatoires :

- `Component` : default export du fichier de template.
- `scenarios` : export nommé `scenarios` du fichier — **renommer à l'import**
  pour éviter les collisions (`scenarios as monEmailScenarios`).
- `label` : titre humain affiché dans la sidebar de l'admin.
- `description` : phrase descriptive.
- `subject` : sujet par défaut envoyé au destinataire.
- `preview` : ligne de preview affichée par certains clients mail.

## Envoyer un email

```ts
import { sendEmailTemplate } from '@/modules/email';

await sendEmailTemplate(
  'auth.utilisateur.confirmation-inscription',
  { email: user.email, id: user.id },
  { activationToken: 'abc' },
  { userId: user.id }
);
```

Le typing garantit que `templateProps` correspond aux props du composant cible.

### Traçabilité (obligatoire)

L’option asynchrone `beforeSmtp` permet un dernier contrôle après les exclusions et le rendu avec `onExcluded: skip`. Si elle renvoie `false`, aucun email ni événement d’envoi n’est produit. Le cron des résultats sauvegardés s’en sert pour distinguer une erreur de préparation d’une tentative dont la livraison est incertaine.

Chaque envoi laisse un événement d'audit `email_sent`, pour qu'un admin retrouve les emails liés à une demande ou reçus par un compte. Le dernier argument désigne ce dont parle l'email par un identifiant, un seul : `{ demandId }`, `{ ccrtDemandId }`, `{ userId }`, `{ networkChangeRequestId }` ou `{ savedResultId }` (table `emailTraceContexts` dans `constants.ts` : un nouveau type d'objet tracé = une ligne). L'événement porte le type de modèle, son libellé au moment de l'envoi (le modèle peut disparaître ensuite) et les destinataires, jamais d'adresse ni de props du modèle (jetons d'activation, données personnelles).

- `recipient.id` est le compte du destinataire : ne pas le renseigner pour un destinataire sans compte (demandeur), tracé comme `requester`.
- `trace: false` est réservé aux deux cas où l'appelant trace lui-même :
  - **envoi groupé** (notifications de nouvelles demandes, gestionnaires et CCRT) : l'appelant collecte les envois et appelle `recordEmailsSent` (`server/audit.ts`), qui écrit un événement par demande et par modèle avec tous les comptes prévenus ;
  - **événement dédié existant** : `demand_email_sent` / `ccrt_demand_email_sent` (message rédigé par un gestionnaire ou un CCRT), `demand_tracking_requested`.
- Les rappels des demandes en attente sont tracés sur le compte relancé, pas sur chaque demande : un événement par demande en attente et par semaine saturerait le journal.
- Un échec d'écriture de l'événement ne fait pas échouer l'envoi : il est journalisé.

## Composants disponibles

Depuis `@/modules/email/react-email/components` :

`Layout`, `Text`, `Title`, `Button`, `Link`, `Note`, `Callout`, `Table`,
`TableRow`, `TableColumn`, `SummaryTable`, `Section`, `Row`, `Column`, `Hr`, `Markdown`,
`Img`, `LogoFCU`, `LogoRF`, `LogoADEME`.

`SummaryTable` takes `rows` as label/value pairs and omits null, undefined, empty string and false values while retaining zeroes. Renewable-heat templates share formatting helpers and preview demand data in `templates/demands/chaleur-renouvelable.ts`.

Ne pas créer de composants stylés ad-hoc dans les templates — étendre
`components.tsx` si un nouveau primitif est nécessaire.

## Visualiser les templates

La page `/admin/emails` (rôle `admin` requis) liste tous les modèles avec
sélecteur de scénario et rendu HTML/texte. C'est la seule façon supportée
de prévisualiser les emails (pas de `dev:email`).

## Tests

Les tests d'intégration (`*.integration.spec.ts`) qui déclenchent l'envoi
d'emails mockent `sendEmailTemplate` :

```ts
vi.mock('@/modules/email', () => ({
  sendEmailTemplate: vi.fn().mockResolvedValue({ messageId: 'test-message-id' }),
}));
```

L'événement `email_sent` d'un envoi simple est écrit par `sendEmailTemplate` : avec ce mock, vérifier le dernier argument de l'appel (`{ demandId }`…). Celui d'un envoi groupé est écrit par `recordEmailsSent`, qui n'est pas mocké : il se vérifie en base. `index.integration.spec.ts` couvre l'écriture elle-même (nodemailer mocké).
