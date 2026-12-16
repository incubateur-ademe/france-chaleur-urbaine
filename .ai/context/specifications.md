# Specifications (Notion tickets)

Applies to anyone who writes, completes or reviews a ticket of the Notion backlog with an agent: product owner, business developer, designer or developer. Tickets are written in French; the section names and the example below are the literal ones.

A ticket carries a need and the decisions a developer cannot guess. It is a delta, read once: the lasting description of the product is `src/modules/doc/content/*.mdx` (`/admin/doc`), updated in the PR that ships the change.

## Before writing: check the need against what exists

Do these checks yourself, before the first line. They are what allows the ticket to be short.

1. Check the clone: on `dev`, up to date with `origin/dev` (`git fetch`, then `git status`). If it is not, say so and update it with the person's agreement, never over uncommitted changes. A ticket written against stale code describes a product that no longer exists.
2. Read the `/admin/doc` pages of the area (`src/modules/doc/content/`), then the code paths involved.
3. Look for:
   - **other paths to the same result**: a status changes from several screens, a cron, the API, the creation form;
   - **other actors**: which roles and permissions reach the same action;
   - **what the request assumes**: « l'email actuel », « le comportement habituel », checked on every path;
   - **existing data**: what happens to the stock, and how many demands or accounts each case concerns;
   - **external contracts**: public API, emails, exports;
   - **what already covers part of the need**, in the product or in another ticket of the backlog.
4. Put a number on each case: PostHog, an admin export, or the database when you have access to one. Without access, do not estimate: ask the developer, in « À trancher », for the numbers that could overturn a rule. A missing number does not prevent writing the ticket.

The checks produce findings. Put each one to the person before writing (next section). What they cannot settle enters the ticket as a question in « À trancher », in a plain sentence or two that carry the fact behind it. Keep a question only when its answer changes what is built.

## Challenge the request with its author

The person asking knows the business; you know what the product already does; the developer knows how to build it. A ticket written without questioning its author records their first idea, not their need. Never write the ticket before the checks, nor while a doubt remains that the author can lift.

Keep it proportionate. The checks are always done: they are what shows whether a change is small. When they leave no doubt (a wording, a value, a display in one place, no rule touched), write the ticket directly, without a round of questions.

- **Talk like a colleague.** In French, in product terms (screens, emails, statuses, roles, never code), in plain sentences. No labelled template (« Fait / Question / Reco »), no form to fill in: say what you found, why it matters and what you would do, the most structural point first, a few points at a time.
- **Ask before writing.** Go on until no doubt remains that would change what is built. What the person cannot answer goes to « À trancher », with the name of who can.
- **Question the need, and the business rule behind it.** What happens if nothing is built? How often does the problem occur, and for whom? Does a manual action, an existing screen or an export already cover it? A business practice that forces a special case into the product is worth questioning too: say so.
- **Show what complexity costs.** Each variant, exception, special case, setting or new status is one more case to build, test, document and remember, for years. Say it in those terms, and what dropping it would lose, with the number of cases concerned when you have it. Recommend the plainest, most common way to meet the need, built on what the product already has, and the smallest scope first: the rest is a later ticket once the need is confirmed.
- **The author decides the need, the developer decides the solution.** Put to the author the choices about what the product does and for whom, with their cost. Do not ask them to choose between ways of building it: a trade-off between solutions goes to `Pistes`, for the developer to settle at review.
- **When the author insists, do not just comply.** On a more complex option, or on skipping the questions, say plainly that you think it is the wrong call and why, as an adviser who wants their project to succeed, not one who wants to please. Ask for their reason. It can be a good one (simpler for users, a commitment already made, a deadline): then write the choice with its reason, so the developer can weigh it at review. An insistence without a reason often hides a modelling problem or a need not yet understood: look for the real case behind it. If they still want the ticket, write it and list in « À trancher » what remains in doubt.
- **No shortcut.** A request that sounds simple gets the same checks. An objection costs one message now, days once the feature is built.

## Structure

| Section | Content |
|---|---|
| `📌 Besoin` | Who has which problem, and how we know: a number, a quote, or who asked and when. The original need, not a solution. |
| `🎯 Résultat attendu` | What will be different, for whom, on which screens or emails, named as the interface names them. One to three sentences. |
| `✅ Règles` | The decisions needed to build it that the existing product does not already imply. |
| `❓ À trancher` | Open questions, each with the person who decides. Empty when the ticket is ready. |
| `💡 Pistes` (optional) | Solution ideas, a workaround that needs no development. Never binding. |
| `🔗 Ressources` | Links, files, and texts when the wording itself is delivered (email templates, labels). |
| `🔁 Changements` (once in « Dev prêt ») | One dated line per change made to the ticket after the developer review. |

A small change needs no sections: the need and the expected result in a few lines, one when one is enough (see the example).

No user story, no review checklist, no restated context of the workstream: link its page.

## Writing rules

- **Need, not solution.** Describe the problem and its evidence. A component, a data model or a technical approach is at most a `Piste`: the developer chooses the solution, and the simplest one that fits the existing code wins. When the request already is a solution, write the need it answers in `Besoin`; what a user of the product will see or receive stays a rule, how it is built or run is a `Piste`.
- **A rule is a decision someone made.** A detail you inferred is not a rule: leave it out when the existing behaviour answers it, ask it in « À trancher » when it does not. Two statements of the request that contradict each other are a question, not a choice you make. Never fill a section to make the ticket look complete.
- **The existing product is the default.** Do not write what follows from its conventions: accessibility, responsive behaviour, supported browsers, tracking, audit events. Each notification setting governs one email, so a new email depends on none of them. For something new, the default is what its closest existing equivalents all do; where they differ, ask in « À trancher ». Write only what departs from the default.
- **Nothing about what does not change.** No « pas d'impact sur… », no « reste inchangé », no line that reads as a test case. An option discussed and dropped leaves no line either: the rules describe what is built. A precision worth keeping goes in a comment, outside the ticket body.
- **One idea per line**, affirmative, in a sentence understood at first reading. Several cases make a table (status × email variant), not a sentence chaining three « ou ».
- **Variants**: one full text, then what differs in the others, not one copy per variant: a list, or a table when variants cross (role × sending). Example data stays the same from one line to the next.
- **Interface vocabulary**: labels and names as users see them and as `/admin/doc` writes them. No file path, function or column name; the URL of a page is fine.
- **Prefer removing to adding**: unifying two behaviours or deleting one beats a new rule or a special case.
- **Length**: when `Besoin`, `Résultat attendu` and `Règles` together exceed one screen, cut or split the ticket.

## Keeping the ticket true

- An answered question leaves « À trancher »: it becomes a line of `Règles`, or disappears. The body states the current decision; discussion threads are resolved, they are not the record.
- A changed decision rewrites the line it replaces. Title and body never disagree.
- Once the ticket has reached « Dev prêt », a change of its body also adds one line to `🔁 Changements`: the date, what changed, who decided. The developer reads there what moved since the review. Before « Dev prêt », the ticket changes freely, without a log.
- Show every text before writing it in Notion; without Notion access, hand it over ready to paste. Do not change the status of a ticket: the person you work with does.

## Developer review

Every ticket, with or without a design, reaches « Dev prêt » only once a developer has reviewed it: same checks as above, with the database, plus technical feasibility and consistency with the rest of the site. It is a pass to catch the big gaps, not a guarantee: questions can still come up during development, the aim is to make them rare. The developer answers the numbers asked in « À trancher », sets the size, then validates the ticket or sends it back with the remaining questions written in « À trancher ». A ticket with an open question is not ready.

## Example

A small change, complete ticket:

> **Champ habitants du simulateur : pas de 0,5**
>
> Sur `/chaleur-renouvelable/resultat`, 12 % des personnes qui renseignent « Habitants par logement » cliquent à répétition sur les flèches du champ : il avance de 0,1, il faut 10 clics pour passer de 2 à 3. 37 personnes ont enregistré par erreur une valeur entre 0,1 et 0,4, et 39 saisissent volontairement une demi-valeur (PostHog, depuis le 08/09/2026).
>
> Résultat attendu : les flèches du champ avancent de 0,5.
