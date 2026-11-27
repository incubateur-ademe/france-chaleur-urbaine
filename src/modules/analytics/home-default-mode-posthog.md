# Homepage default selection A/B test

The companion JSON contains the provisioned API payloads and resource IDs for project **129045** on `https://eu.posthog.com`. It does not provision or activate anything by itself. The flag starts inactive so that its creation can be reviewed before deployment. Activation and validation with real exposures require the matching code to be deployed.

## Provisioning

Use a connected PostHog administrative tool or a personal API key with feature-flag, dashboard and insight read/write scopes. The public ingestion key cannot create these resources. Keep the personal key outside the repository and never paste it into logs or this document.

1. Find the existing flag with key `home-default-mode`, dashboard with the configured name, and its insights before creating anything. Reuse their IDs on retries; do not create duplicates or overwrite a running experiment without review.
2. Create the inactive flag with `feature_flag` from the JSON using `POST /api/projects/129045/feature_flags/`. Preserve `control` / `test` keys and the equal variant percentages. Audience rollout is the entire eligible audience.
3. Create the dashboard with `dashboard` using `POST /api/projects/129045/dashboards/`.
4. For each entry in `insights`, create the insight using `POST /api/projects/129045/insights/`, adding `dashboards: [<created dashboard ID>]`. The payload uses current `query` nodes rather than legacy `filters`.
5. Read the resources back, verify all five tiles and run each query. Compare the two contact funnels with the ticket's existing insight `KPMEy8qQ` (dashboard 576023); do not alter the existing dashboard. Record the created URLs in the ticket after verification.
6. Deploy the matching application code, verify the scenarios below, then activate the flag. Deactivation restores the network default on subsequent homepage mounts; an already-applied form assignment stays fixed until navigation/reload.

## Metrics

- Unique exposed visitors, broken down by `home_default_mode_variant`.
- Exposure → successful network address test (`source=homepage`).
- Exposure → comparator simulation started.
- Exposure → network address test → network contact (`source=homepage`).
- Exposure → optional network test → comparator simulation started → optional solution opening / France Rénov’ CTA / next-step CTA → simulator contact (network or CCRT).

Funnels use the reference insight’s 30-day ordered conversion window and first-touch variant attribution. Both branches can be used by the same visitor; do not add the two rates as disjoint percentages. The denominator excludes visitors without consent, missing/invalid flags, an explicit valid `?mode=`, partner iframe auto-submission, and flag responses arriving after form interaction. Existing downstream events and success semantics are reused.

## Functional verification

- Consented `control`: network selected; radiator/outdoor fields hidden and inert.
- Consented `test`: comparator selected; radiator/outdoor fields visible.
- In either variation: network label includes “seulement”; switching branches hides/reveals comparator fields and keeps entered values.
- `?mode=raccordement` overrides B; `?mode=comparateur` overrides A. CTA navigation and explicit network selection in B retain their URL choice.
- Partner iframe handoff still auto-submits the network eligibility test.
- Delayed flag after form focus, pointer, keyboard or change interaction never changes the default or records an exposure.
- No consent, opted-out SDK, absent/disabled/unknown flag: network fallback, no A/B exposure, no extra browser storage.
- One exposure per eligible mount; feature-flag refresh does not change it. Confirm the registered variant on downstream test and contact events. Inspect the live dashboard after test events arrive before concluding that analytics provisioning is complete.
