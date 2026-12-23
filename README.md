# France Chaleur Urbaine

> Le site officiel de france-chaleur-urbaine.beta.gouv.fr

Ce dépôt regroupe le code relatif au site france-chaleur-urbaine.beta.gouv.fr.

Il utilise, entre autre, [Docker](https://www.docker.com), [React](https://reactjs.org), [Next.js](https://nextjs.org), [PostgreSQL](https://www.postgresql.org/) et [MapLibre](https://maplibre.org).

## Installation de l'environnement de développement

Pré-requis :
- Node.js version 20
- pnpm
- Docker
- Avoir un accès SSH aux serveurs `fcu-prod` et `fcu-preprod`, pour ouvrir un tunnel vers leurs bases (voir [`infra/README.md`](infra/README.md), « Connexion SSH »)
- Récupérer le fichier `.env.local` auprès d'un membre de l'équipe

### Site local

- Installer les dépendances
```sh
pnpm i
```

- Déposer le fichier `.env.local` à la racine du projet.

- Lancer les conteneurs Docker (services annexes + app next).
```sh
docker compose up -d
```

- Déclarer les serveurs `fcu-prod` et `fcu-preprod` dans `~/.ssh/config` (voir [`infra/README.md`](infra/README.md), « Connexion SSH ») : la base de production et celle de la preprod ne se joignent que par un tunnel SSH.

- Déclarer les environnements : copier `scripts/environments.example.json` en `scripts/environments.json` (ignoré par git, lisible par son seul propriétaire) et y renseigner la `databaseUrl` de `prod` : celle de la base de production, avec l'adresse locale du tunnel SSH à la place de l'hôte et du port.
```sh
install -m 600 scripts/environments.example.json scripts/environments.json
```

- Préparer la structure de la BDD
```sh
pnpm db:migrate
```

- Ouvrir le tunnel SSH vers la base de production, sur le port indiqué dans la `databaseUrl`, et le laisser ouvert dans un autre terminal.

- Peupler la base de données locale à partir de la base de production, notamment les tables de référence et calculées.
```sh
pnpm db:bootstrap
```

- Pseudonymiser aussitôt les données personnelles de la copie locale (identités, contacts, commentaires, emails, IP, jetons). Les comptes non admin deviennent `<role>-<id>@fcu.local` ; les admins, les comptes `@fcu.local` et tous les mots de passe sont conservés (on se connecte localement avec ses identifiants de production). La commande refuse toute base distante.
```sh
pnpm cli db:anonymize
```

- Démarrer le serveur web
```sh
pnpm dev
```

- Si besoin, démarrer le service clock (crons et traitement des jobs)
```sh
pnpm clock:start
```

- Désormais, sont accessibles :
  - Le site internet : http://localhost:3000/
  - L'interface mailpit pour les emails : http://localhost:8025/
  - La base de données PostgreSQL : localhost:5432

### Kysely

Certaines requêtes à la base de données sont générées par [Kysely](https://github.com/koskimas/kysely) à partir du [fichier `src/server/db/kysely/database.ts`](src/server/db/kysely/database.ts).
Celui-ci doit être généré à partir de la base de données à chaque fois que celle-ci est modifiée.

- `pnpm db:verify` pour voir si des modifications ont été faites à la base de données sans avoir été incluses dans le fichier `src/db/kysely/database.ts`
- `pnpm db:sync` pour générer le fichier `src/db/kysely/database.ts` à partir de la base de données

## Développement avec Publicodes

La procédure ci-dessous permet de travailler avec le dépôt local [@incubateur-ademe/france-chaleur-urbaine-publicodes](https://github.com/incubateur-ademe/france-chaleur-urbaine-publicodes) sans avoir besoin de publier une version sur le registre NPM.

Le package est installé depuis une archive générée localement, et **non** via un lien — voir [Pourquoi une archive et pas un lien ?](#pourquoi-une-archive-et-pas-un-lien-) plus bas.

```sh
# recompile publicodes, génère l'archive et l'installe — à relancer après chaque modification des règles
pnpm publicodes:local
# attention, il faut garder cette modification en local, ne pas commit les changements du package.json et pnpm-lock.yaml

# pour revenir à la version d'origine
pnpm publicodes:reset
```

Le dépôt publicodes doit être cloné à côté de celui-ci, dans `../france-chaleur-urbaine-publicodes` : ce chemin est codé en dur dans les deux commandes.

### Pourquoi une archive et pas un lien ?

Le package ne doit pas être installé via un lien (`pnpm link`, ou `@link:../france-chaleur-urbaine-publicodes`) : Turbopack refuse de résoudre un module dont le chemin réel est en dehors du projet.

- au build, la résolution échoue avec `Module not found` sur les deux imports de valeur du package ;
- élargir la racine de Turbopack au répertoire parent (`turbopack.root`) corrige le build, mais rend le serveur de dev inutilisable : la mémoire grimpe de plusieurs Go en quelques secondes et la page n'est jamais rendue. En dev, Turbopack surveille toute sa racine, qui contient alors les dépôts voisins.

L'archive est extraite dans `node_modules`, donc à l'intérieur du projet, et la racine par défaut suffit.


## Lint

- [Biome](https://biomejs.dev/fr/) est utilisé comme formatteur de code et linter.

```sh
pnpm lint
```


## Tests

[Vitest](https://vitest.dev/) est le framework utilisé pour les tests unitaires.

```sh
pnpm test
```

[Playwright](https://playwright.dev/) + [axe-core](https://github.com/dequelabs/axe-core) sont utilisés pour les tests d'accessibilité automatisés (WCAG 2.1 AA).

```sh
pnpm test:a11y          # lancer les tests (serveur dev requis sur localhost:3000)
pnpm test:a11y:report   # ouvrir le rapport HTML
```


## Build

```sh
pnpm build
```


## Hook pre-commit

Un hook pre-commit Git permet de vérifier que le code est correctement linté avec [lint-staged](https://github.com/lint-staged/lint-staged), et [talisman](https://github.com/thoughtworks/talisman/) est un outil qui permet de détecter les fuites de secrets dans les commits.
À noter que [GitGuardian](https://www.gitguardian.com/) est configuré sur l'organisation beta.gouv et fait la même chose, mais le secret a alors été rendu public et il faut alors l'invalider.


Si talisman détecte une erreur au moment d'un commit, 2 options sont possibles :
- soit corriger l'erreur pour supprimer l'alerte ;
- soit ajouter une exception via la commande `pnpm talisman:add-exception`.


## Hébergement et déploiement

Le site est hébergé chez Scaleway et déployé par Coolify : la production sur https://france-chaleur-urbaine.beta.gouv.fr (branche `main`), la preprod sur https://preprod.fcu.incubateur.ademe.dev (branche `dev`), et une review app par pull request. Tout est décrit dans [`infra/README.md`](infra/README.md).

<!-- Architecture and deployment information lives in .ai/context/ (architecture.md, deployment.md, etc.) -->


# Licence

Le code de ce logiciel est soumis à la licence [Etalab 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/).
