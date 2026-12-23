# demand-contact-check module

Asks the requester of a demand whether they have actually been contacted, once the demand has been taken in charge, and reminds the people in charge when the answer is no. Same mechanism for connection demands (`demands`) and renewable-heat accompaniment demands (`demands_chaleur_renouvelable`). It replaced the satisfaction survey sent 1 month then 45 days after the deposit.

> Business documentation (French, kept up to date): `/admin/doc/relances-notifications` §4 — source in `src/modules/doc/content/relances-notifications.mdx`. Update it in the same PR as any behavior change here.

## Structure

- `constants.ts` — `DemandSentEmails` (shape of the `sent_emails` column), link builder, zod inputs of the public routes, answer label for the admin lists.
- `server/demandeur-contact-check.ts` — step 1, cron `sendContactChecks`: which demands are due and what the email sent to the requester names, for both kinds of demands.
- `server/demandeur-answer.ts` — step 2, the requester answers: `recordContactCheckAnswer` (never throws: false for an unknown token), `submitContactCheckAnswer`, `addContactCheckComment`, `isContactCheckTokenKnown`.
- `server/gestionnaire-and-ccrt-reminder.ts` — step 3, a « no » reminds the people in charge: recipients and email of each kind of demand.
- `server/demand-state.ts` — what a status update dates on a demand and what the module keeps on it: `resolveStatusDates` (merged into every status update of both tables: `status_changed_at`, read by the stuck demands reminder of the `demands` module, and `handled_at`), the reservation of a once-only email in `sent_emails`, the two demand tables behind the same code. Free of any email sending, because the modules that change a status import it.
- `server/test-fixtures.ts` — seeds of the two integration specs, built on the shared `seedDemand` / `seedUserPermissions` (the reminders are tested through the answers that trigger them).
- `server/trpc-routes.ts` — `demandContactCheck.submitAnswer` / `addComment`, public: the token of the email link is the only credential.
- `client/ContactCheckAnswer.tsx` — the whole answer screen: « link no longer valid » without a known token; thank-you right away for a « yes »; one confirmation button for a « no »; the optional comment form after the answer in both cases. Tested in `ContactCheckAnswer.spec.tsx` with the mutations mocked.
- Page: `src/pages/satisfaction.tsx` (address and parameters of the former survey, so that every email already sent still works). Its `getServerSideProps` never fails: an incomplete link or an unknown token renders the « link no longer valid » state. It records a « yes » itself. Emails: `demands.demandeur.verification-contact`, `demands.demandeur.verification-contact-chaleur-renouvelable`, `demands.gestionnaire.demandeur-non-contacte`, `demands.ccrt.demandeur-non-contacte`.

## Columns (same names on both demand tables)

- `handled_at` — first passage to « Recontacté pour étude » / « Recontacté pour premier échange », written once by `resolveStatusDates`, and only when the status changes: writing the status again on a demand that already holds it dates nothing, so a demand handled before the start stays out (it comes in only if it leaves the status and gets it again). The migration backfilled it from the status events for the demands taken in charge since 1 September 2026 (start decided with the PO); the ones handled earlier keep null and never get the check. The start date only lives in the migration, never in the runtime code.
- `requester_contacted`, `requester_contact_comment` — answer and free comment of the requester. They took over `Recontacté par le gestionnaire` and `Commentaire relance` from `demands.legacy_values`; an admin can edit the answer of a connection demand.
- `requester_token` — secret of the answer links, created with the first reservation of an email. It took over `Relance ID`. Never sent to a client.
- `sent_emails` — send date of each once-only email (`contact_check`, `contact_check_reminder`).

## Key invariants

- **State drives, events tell.** What decides a send is on the demand (`handled_at`, `sent_emails`, `requester_contacted`); the `email_sent` and `demand_satisfaction_*` events are the history. Never decide a send from the audit log: its event is written after the email, and a rewritten or purged log must not be able to email requesters again.
- **Once-only emails are reserved before they are sent** (`claimOnceOnlyEmail`: conditional update on `sent_emails`). The check to a single requester is released when the send fails, so the next run retries; the reminder, sent to several accounts, keeps its reservation (a retry would reach twice the accounts already emailed).
- **When the check is sent**: `contactCheckDelayDays` after `handled_at`, demand validated and not deleted (an archived accompaniment demand is never validated), status neither « À traiter » nor refused (« Non réalisable », « Non pertinent ») at send time, no answer yet, deposit at most `contactCheckMaxDemandAgeMonths` before `handled_at`, and for a connection demand a network assigned. A demand back to « À traiter » gets it once it leaves that status again.
- **Who is named**: the manager displayed on the network page (`getNearestNetwork`, so the extension when there is one); for an accompaniment demand, the `structure_name` of the account that first set « Recontacté pour premier échange », read from the `ccrt_demand_updated` events (no CCRT is assigned to a demand).
- **Who is reminded on a « no »**: active accounts with a permission on the demand's network, or every CCRT account with access to the accompaniment demand; notification preferences are ignored. A failed reminder never fails the answer (logged and reported to Sentry).
- **Opening the link records a « yes », never a « no »**: mail scanners open every link of an email (about 4 % of the answered demands got both answers within two minutes, mostly on corporate mailboxes). A « yes » concerns nobody else, so the page records it on load and spares the requester a click; a « no » emails the people in charge, so it needs the confirmation button. Consequence: a scanned mailbox leaves a phantom « yes » until the requester really answers. Never move the « no » to the page load.
- The links of the former survey still work, including on demands never taken in charge: their « no » also reminds the managers, with a text that does not mention a handling date.
