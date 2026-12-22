# Specifications (Notion tickets)

Applies to anyone who writes, completes or reviews a ticket of the Notion backlog with an agent, developer or not. Tickets are written in French.

A ticket says what must change and the decisions a developer cannot guess. It is read once: the lasting description of the product is `/admin/doc` (`src/modules/doc/content/*.mdx`).

## Before writing

1. Check the clone: on `dev`, up to date with `origin/dev`. If not, say so and update it with the person's agreement.
2. Read the `/admin/doc` pages of the area, then the code involved.
3. Understand the notions the request touches and name them as the product does. When the request uses a name that fits badly, propose a better one.
4. Look for what already exists: the same result reached another way (another screen, a cron, the API), the other roles concerned, the emails, exports and API that expose it.
5. Ask what the change does to the data already there: the demands, accounts and history created before it.
6. Verify before you state. Everything you say about the product comes from the request, the person's answers, the doc or the code. Mention what you could not verify only when a decision depends on it.

Numbers (PostHog, an export) tell whether the ticket is worth writing. Give them to the person when they help a choice; they never enter the ticket.

## Challenge the request

The person asking knows the business; you know what the product already does; the developer knows how to build it.

- **Question the need before the solution**: what happens if nothing is built, how often, for whom. With someone who is not a developer, speak of screens, emails, statuses and roles, never code, and steer towards what is simple to understand.
- **Fight complexity in business rules.** Each variant, exception or special case is one more thing to build, test, document and understand, for years. Say what it costs, recommend the plainest rule and the smallest scope, prefer removing to adding.
- **The author decides the need, the developer the solution.** No component, data model or technical approach in the ticket.
- **Ask little, before writing, like a colleague**: plain sentences, no form. Ask only what changes what is built and cannot be deduced. What follows from an existing notion (who sees, filters or exports what a permission covers) raises no question. A small unambiguous change is written directly.
- **When the author insists on a clearly worse choice**, say so once, with the reason, then respect it.

## Writing the ticket

No template: no fixed sections, user story, review checklist or restated context.

- **Open with a summary**: one or two full sentences saying what changes, where, and what it brings or replaces. Add the need in one sentence only when it is not obvious. A small change is that single sentence.
- **Write at the level of the notion the change extends** (a permission, a status, a notification). What that notion already implies is not written. Do not coin a notion the product already has, nor describe an implementation to name one.
- **Detail lines** start with the place (screen, form, email, export) and say what to do there, with a verb. Each is understood on its own.
- **A new mechanism** has its own section, named after it: the principle first (default, exception, what the interface shows), then the precisions (exclusions, what happens to the data already there). What goes away is listed under « Supprimé ». Crossed cases make a table.
- **Leave out** what does not change, what follows from the product's conventions, what a reader assumes without being told, and negative sentences.
- **A text** (email, label) is in the ticket only when its wording is itself a decision: one full text, then what differs in the variants. It never restates a rule of the product.
- **Labels** as the screen shows them. Without its texts, a ticket fits on one screen.

An analysis ticket expects no feature: it states the question and the conclusion needed to make a choice.

## Handing over

- Give the ticket in one block ready to paste, holding only what is decided.
- Below it, « Points à clarifier »: one line per open question, with who can answer. A point is listed only when the author must settle it and the ticket cannot be built without the answer: what the developer can settle alone (a send date, a technical limit) is not one. A line of the request that your checks contradict goes there, not in the ticket. Explanations stay outside the block.
- Show every text before writing it in Notion. Never change a ticket's status.
- A decision taken later is written in the ticket body, not only in a comment. Once the ticket is in « Dev prêt », a decision that changes adds a dated line under « Changements ».

## Examples

They show the reasoning, they are not templates.

A small change, in full:

> **Champ habitants du simulateur : pas de 0,5**
>
> Sur le simulateur (`/chaleur-renouvelable/resultat`), augmenter le pas à 0,5 pour les flèches du champ « Habitants par logement (moy) ».

A change that extends an existing notion, in full. Which demands the account sees, handles and exports, and which emails it receives, follow from the permission:

> **Restreindre une permission réseau à un territoire**
>
> Énergie du Grand Paris répartit les demandes du réseau de Paris (7501C) entre dix commerciaux, par arrondissement et par commune. Il faut pouvoir restreindre la permission d'un compte sur un réseau à un territoire, et faire des arrondissements de Paris des territoires.

A new mechanism:

> **Vérifier auprès du demandeur qu'il a été contacté**
>
> On demande au demandeur s'il a bien été contacté, et un « non » relance les personnes en charge de sa demande. Cela remplace l'enquête de satisfaction.
>
> **Supprimé**
>
> - Supprimer l'email « Enquête de satisfaction », envoyé un mois puis 45 jours après le dépôt.
>
> **Vérification du contact**
>
> - Envoyer un email au demandeur 60 jours après le passage de sa demande à « Recontacté pour étude » (raccordement) ou « Recontacté pour premier échange » (accompagnement).
> - Sur un « non », envoyer un email de relance aux gestionnaires du réseau, ou aux CCRT qui ont accès à la demande.
> - Dans « Gestion des demandes », afficher la réponse et le commentaire du demandeur aux admins.
>
> Précisions :
>
> - Pas d'email si la demande est passée à « Non réalisable » ou « Non pertinent », ni pour une demande de raccordement sans réseau.
> - Demandes existantes : celles prises en charge depuis le 1er septembre 2026 reçoivent l'email, les plus anciennes non.

What not to write:

| Written | Why it goes | Instead |
|---|---|---|
| « En tant que copropriétaire, je veux modifier le nombre d'habitants en quelques clics, afin d'obtenir rapidement une recommandation » | A user story restates the summary. | Nothing. |
| « Des boutons "+" et "−" sont visibles en permanence à côté du champ » | A solution written as a requirement. | « Augmenter le pas à 0,5. » |
| « L'envoi n'est pas conditionné par le réglage "Rappel des demandes en attente" » | Negative, and already true of any new email. | Nothing. |
| « Quand un secteur est modifié, les demandes suivent le nouveau découpage » | It follows from the permission. | Nothing. |
| « Coche : en fin de formulaire, sur tous les formulaires qui suivent un test d'adresse » | A noun, a colon and fragments. | « Dans les formulaires de demande, quand l'usager choisit "Professionnel", ajouter une case à cocher. » |
