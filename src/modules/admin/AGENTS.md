# admin module

Cross-cutting admin features that belong to no business module: the themes and the permanent counters of the admin dashboard.

The admin dashboard (`src/components/dashboard/DashboardAdmin.tsx`) combines four work queues with links grouped under Gestion, Pilotage, Outils and Système. Only Outils uses leading icons. Management and system links display live counts or status badges. The data diagnostic follows in two columns, « À corriger » and « À vérifier ». Themes tag each anomaly and group the documentation.

**Counter or anomaly?** A counter tracks a work queue the team can clear. Cards stay visible at zero. What does not depend on the team (managers not answering their demands: such a counter would stay positive forever) or only matters when it exists (yearly survey discrepancies, a broken link, an inconsistent permission) is an anomaly of the data diagnostic, displayed only when present. The whole list is rendered in the product documentation (`/admin/doc/role-admin`, `DashboardAlertsInventory`), generated from `adminDashboardIndicators` and `diagnosticChecks`.

## Structure

- `constants.ts` — `adminDashboardThemeIds` and `adminDashboardThemeLabels` (short: they are used as tags); `adminDashboardIndicators`: the permanent counters in display order (key, label, description, target page, theme), client-safe.
- `server/service.ts` — `getAdminDashboardIndicators()`: one count per indicator (demands to validate, pending reassignments, renewable heat demands to validate, pending network change requests, organization attachment drift (networks matching a pattern but unattached, attached out of any pattern), jobs in error over the last 7 days).
- `server/trpc-routes.ts` — router `admin` with `getDashboardIndicators` (admin only).
- `client/AdminDashboardIndicators.tsx` — the row of compact cards, refetched on every mount (`staleTime: 0`, the app default is 5 minutes) and every minute.

## Adding an indicator

Add an entry to `adminDashboardIndicators` with its theme (the type of the service result follows), the matching count in the service, and a line in the integration test. Keep each indicator actionable: it must point to the page where the items are handled.
