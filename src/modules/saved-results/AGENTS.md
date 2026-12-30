# saved-results module

Saves a visitor's heat-network or renewable-heating result by email and sends at most one reminder per email.

## Structure

- `constants.ts`: shared public schemas and snapshot types.
- `email-details.ts` defines campaign variants and subjects. `links.ts` builds internal replay links. Both confirmation and reminder emails use `classifyConnectionDistance` from `src/services/eligibility.ts`.
- `server/save-result.ts`: authoritative network snapshot, unique-email upsert and immediate email.
- `server/result-reminder.ts`: cancellation, durable reminder claim, demand lookup and send.
- `server/trpc-routes.ts`: `savedResults.save` (public, 5/hour/IP) and `savedResults.cancelReminder` (public, UUID token, neutral idempotent reply).
- `client/SaveResultForm.tsx`: TanStack email/CGU form used by both journeys.
- `client/ShareResultButton.tsx`: multi-ENR copy/email dialog. Copying is available for any ready simulation. Email requires a resolved address and a building type.

## Model and boundaries

Owns `saved_results`: one normalized email, latest JSON result, terms acceptance, due date, stable cancellation token, result send date and reminder claim/send/cancellation dates. Repeated saves postpone only a pending reminder; a cancelled reminder or SMTP attempt never rearms. Network results are resolved server-side and retain the heating mode alone when no building type was collected; up to three renewable solution IDs are resolved to labels using the shared catalog. Replay URLs allow only simulation parameters, no applicant contact fields or attribution; the existing origin demand id is preserved because it records a known refusal.

The cron checks coverage and demands before claiming each reminder. Failed lookups retry on the next run. Once claimed, even rendering or delivery failures never retry automatically. The cron finishes the batch before reporting aggregated errors. SMTP runs outside transactions. A database timestamp orders successful saves even when delivery completes out of order. An unsent first save cannot trigger a reminder. The atomic claim checks cancellations and postponements before calling the email service. The demand lookup is read-only and case-insensitive across both demand tables, including archived/unvalidated requests made since the last save. A demand, cancellation or new save after its last check can race email rendering and delivery. SMTP delivery cannot be rolled back or recalled. The CCRT reminder requires collective heating, available solutions and current territorial coverage.

Dependencies: app rules, email registry/audit/exclusions, jobs cron, heat-network eligibility and CCRT territorial access. Does not create demands, change simulation tracking, or export contacts to Grist. Database anonymization deletes saved results and cancellation secrets. Product documentation: `doc/content/chaleur-renouvelable.mdx`.
