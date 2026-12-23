# saved-results module

Saves a visitor's heat-network or renewable-heating result by email and sends at most one reminder per email.

## Structure

- `constants.ts`: shared public schemas and snapshot types.
- `links.ts`: internal replay links and the confirmation-email distance thresholds (Paris included).
- `server/save-result.ts`: authoritative network snapshot, unique-email upsert and immediate email.
- `server/result-reminder.ts`: cancellation, durable reminder claim, demand lookup and send.
- `server/trpc-routes.ts`: `savedResults.save` (public, 5/hour/IP) and `savedResults.cancelReminder` (public, UUID token, neutral idempotent reply).
- `client/SaveResultForm.tsx`: TanStack email/CGU form used by both journeys.
- `client/ShareResultButton.tsx`: multi-ENR copy/email dialog.

## Model and boundaries

Owns `saved_results`: one normalized email, latest JSON result, terms acceptance, due date, stable cancellation token, result send date and reminder claim/send/cancellation dates. Repeated saves postpone only a pending reminder; a cancelled or claimed reminder never rearms. Network results are resolved server-side; renewable solutions are the bounded snapshot displayed by the simulator. Replay URLs allow only simulation parameters, no applicant contact fields or attribution; the existing origin demand id is preserved because it records a known refusal.

Reminder claims commit before SMTP; failures are logged and never automatically retried (at-most-once attempt). Cancellation, snapshot saves and sending serialize on the same row. The demand lookup is read-only and case-insensitive across both demand tables, including archived/unvalidated requests. A demand committed after that final lookup can race an already-started email. SMTP delivery cannot be rolled back or recalled. CCRT coverage is resolved when sending, not when saving.

Dependencies: app rules, email registry/audit/exclusions, jobs cron, heat-network eligibility and CCRT territorial access. Does not create demands, change simulation tracking, or export contacts to Grist. Database anonymization deletes saved results and cancellation secrets. Product documentation: `doc/content/chaleur-renouvelable.mdx`.
