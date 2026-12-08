# Infrastructure : Scaleway + Coolify

La preprod et les review apps tournent sur un VPS Scaleway piloté par [Coolify](https://coolify.io). La production est encore sur Scalingo : sa cible est décrite dans « Production (cible) ».

Pendant la transition, Scalingo continue de déployer le staging et ses propres review apps (voir `.ai/context/deployment.md`).

## Workflow de développement

| Événement | Ce que fait la CI | Résultat |
|---|---|---|
| PR ouverte ou nouveau commit sur une PR | Valide, construit l'image, la publie, appelle Coolify | Review app sur `https://pr-<numéro>-<branche>.fcu.incubateur.ademe.dev`, avec sa propre base, ses migrations et sa clock |
| PR fermée ou fusionnée | Appelle Coolify | Review app supprimée |
| Push sur `dev` | Valide, construit l'image, la publie, appelle Coolify | Preprod redéployée sur `https://preprod.fcu.incubateur.ademe.dev` |
| Push sur `main` | Valide et construit l'image, sans la publier | Production déployée par Scalingo |

À savoir :

- **Rien n'est déployé sans validation.** L'image est publiée par la dernière étape de la CI : un commit dont le lint, les tests ou le build échouent n'a pas d'image, donc Coolify ne peut pas le déployer.
- Une branche poussée sans PR n'est pas validée.
- Pas de review app pour une PR vers `main` (copie de la preprod), ni pour une PR venant d'un fork ou de Dependabot (pas d'accès aux secrets). Elles sont validées quand même.
- L'adresse de la review app figure dans le résumé du passage de CI.
- Les e-mails de la preprod et des review apps arrivent tous dans `https://mailpit.fcu.incubateur.ademe.dev`, étiquetés par environnement. Aucun ne part vers une vraie boîte.

## Vue d'ensemble

```
GitHub Actions                               VPS Scaleway (Coolify)
┌──────────────────────────┐                ┌──────────────────────────────────────────────┐
│ build de l'image         │  ghcr.io       │ Application FCU (preprod)   web + clock      │
│ tag = hash-environnement ├───────────────►│ Review app PR 123           web + clock      │
│                          │                │ Review app PR 124           web + clock      │
│ appel de l'API Coolify   ├───────────────►│        │                        │            │
│ (déployer / supprimer)   │                │        ▼                        ▼            │
└──────────────────────────┘                │ Postgres 18 + PostGIS      Mailpit           │
                                            │ une base par environnement  une étiquette    │
                                            │ clonée depuis fcu_template  par environnement│
                                            │        │                                     │
                                            │ volume Block Storage formaté en XFS          │
                                            └──────────────────────────────────────────────┘
```

| Environnement | Branche | Nom dans Coolify (`ENV_NAME`) | Base | Étiquette Mailpit |
|---|---|---|---|---|
| Preprod | `dev` | `preprod` | `fcu_preprod` | `preprod` |
| Review app | PR | `web-pr-<numéro>` | `fcu_web-pr-<numéro>` | `pr-<numéro>-<branche>` |

Tous les domaines sont couverts par le DNS générique `*.fcu.incubateur.ademe.dev`, qui pointe sur le VPS. La preprod et les review apps sont accessibles sans mot de passe supplémentaire, avec un en-tête `noindex` : c'est la connexion de l'application qui protège les données.

Fichiers :

| Fichier | Rôle |
|---|---|
| [`Dockerfile`](Dockerfile) | Image de l'application : web, clock et migrations |
| [`Dockerfile.dockerignore`](Dockerfile.dockerignore) | Ce qui reste hors de l'image |
| [`docker-compose.yml`](docker-compose.yml) | Un environnement, lu par Coolify pour la preprod et pour chaque review app |
| [`postgres.yml`](postgres.yml), [`postgres-init.sql`](postgres-init.sql) | Postgres partagé, rôle `fcu` et base modèle |
| [`mailpit.yml`](mailpit.yml) | Mailpit partagé |
| [`../.github/workflows/ci.yml`](../.github/workflows/ci.yml) | Validation, image et déploiement |

Le `docker-compose.yml` à la racine du dépôt reste celui du développement local.

## Image et CI

**Une image par commit et par environnement**, publiée sous `ghcr.io/incubateur-ademe/france-chaleur-urbaine:<hash du commit>-<ENV_NAME>`.

- La même image sert au web, à la clock et aux migrations : seule la commande change. Elle contient Node 24, `gdal-bin`, `tippecanoe`, les dépendances, les sources et le résultat de `next build`, et tourne sous l'utilisateur `node`.
- Elle est construite pour un seul environnement : Next.js inscrit `NEXT_PUBLIC_SITE_URL` dans le code au build. Le Dockerfile y inscrit aussi `NEXTAUTH_URL` (même valeur) et `MAIL_USER` (l'étiquette Mailpit). D'où le nom de l'environnement dans le tag.
- Pas de tag mouvant (`latest`) : un tag ne change jamais de contenu, revenir en arrière consiste à redéployer un ancien commit.
- Sur une PR, la branche publicodes du même nom est utilisée si elle existe (`scripts/fetch-publicodes-branch.sh`).

**La CI est un seul job linéaire** : installation, audit, lint, migrations, tests (sur Postgres 16, la version de la production), build de l'image, publication, appel de Coolify. Le build de l'image est aussi le contrôle du build et des types. Trois caches le raccourcissent : dépendances pnpm, couches de l'image, cache de `next build`.

Déploiement, par l'API de Coolify :

- **Preprod** : un appel, qui déploie le dernier commit de `dev`.
- **Review app** : trois appels, rejoués à chaque commit. Création de la preview sans la déployer, domaine `pr-<numéro>-<branche>` (Coolify ne sait nommer une preview que par son numéro), puis déploiement du commit.
- **Fermeture de la PR** : suppression de la preview.

Réglages du dépôt GitHub :

| Nom | Type | Valeur |
|---|---|---|
| `ENVIRONMENTS_DOMAIN` | Variable | `fcu.incubateur.ademe.dev`. Vide : l'image est construite mais pas publiée |
| `COOLIFY_URL` | Variable | Adresse de Coolify. Vide : rien n'est déployé |
| `COOLIFY_APP_UUID` | Variable | Identifiant de l'application FCU dans Coolify |
| `COOLIFY_TOKEN` | Secret | Jeton d'API Coolify avec droits d'écriture. Il équivaut à un accès root au serveur |

## Un environnement

Décrit par [`docker-compose.yml`](docker-compose.yml). Les services démarrent dans cet ordre :

| Service | Rôle |
|---|---|
| `db-init` | Crée la base de l'environnement au premier déploiement, en clonant `fcu_template`. Ne fait rien ensuite |
| `migrate` | Joue les migrations de la branche |
| `web` | Serveur Next.js. Traefik ne lui envoie de requêtes qu'une fois `/api/health` en réponse 200 |
| `clock` | Jobs et crons, actifs partout |

Variables à saisir dans Coolify. L'onglet « Production » sert à la preprod ; une variable sans valeur dans l'onglet « Preview Deployments » reprend celle de la preprod.

| Variable | Valeur |
|---|---|
| `ENV_NAME` | `preprod` pour la preprod, `${SERVICE_NAME_WEB}` pour les previews (vaut `web-pr-<numéro>`) |
| `PG_HOST`, `MAIL_HOST` | Noms des conteneurs Postgres et Mailpit sur le réseau de Coolify |
| `PG_PASSWORD` | Mot de passe du rôle `fcu`, sans caractère spécial (inséré dans une URL) |
| `NEXTAUTH_SECRET` | Un secret propre à ce serveur |
| `ADMIN_MFA_ENCRYPTION_KEY` | La clé qui a chiffré les secrets TOTP des administrateurs présents dans `fcu_template` : celle de la production une fois le modèle chargé depuis la production |
| Autres | `MATOMO_TOKEN`, `METRICS_AUTH_TOKEN`, `GRIST_API_KEY`, `DATA_GOUV_FR_*`, `ADEME_CONNECT_*`, repris du staging |

- **Toutes sont obligatoires, sauf la dernière ligne** : le fichier Compose refuse de démarrer sans elles. Sinon l'application démarrerait avec les valeurs de développement du `.env` suivi par git, présent dans l'image (`NEXTAUTH_SECRET=secret`, `MAIL_HOST=localhost`).
- **Fixées par le fichier Compose** : `DATABASE_URL` (base `fcu_<ENV_NAME>`), `DATABASE_POOL_MAX=10`, `MAIL_PORT`, `MAIL_PASS`, et `APP=france-chaleur-urbaine-<ENV_NAME>`, que Scalingo injecte de son côté : elle étiquette les métriques et indique à l'application qu'elle est déployée.
- **À ne pas saisir dans Coolify** : `SOURCE_COMMIT` et `SERVICE_NAME_WEB` (fournies par Coolify), `MAIL_USER` et `NEXTAUTH_URL` (dans l'image), `DATABASE_URL`, `BREVO_API_KEY`, `IS_REVIEW_APP`.
- Les `NEXT_PUBLIC_*` de mesure d'audience et de Sentry ne sont pas fournies au build : Matomo, PostHog et Sentry sont inactifs hors production.

Limites connues :

- **Pas de déploiement sans interruption**, ce qui est accepté hors production : Coolify arrête les anciens conteneurs puis démarre les nouveaux, soit quelques secondes de coupure. Si le démarrage échoue, l'environnement reste arrêté jusqu'au déploiement suivant.
- Une review app utilise le fichier Compose de `dev`, pas celui de sa PR.
- Rien ne limite le nombre de review apps ouvertes, alors que le serveur en tient environ quatre avec la preprod.

## Services partagés

### Postgres

Un seul serveur Postgres 18 avec PostGIS 3.7 ([`postgres.yml`](postgres.yml)), sans port publié : on s'y connecte par un tunnel SSH.

- **Une base par environnement, clonée par une instruction SQL** : `CREATE DATABASE … TEMPLATE fcu_template STRATEGY FILE_COPY`. Avec `file_copy_method=clone` sur XFS, le clone est instantané et ne consomme que ce qu'il modifie.
- **`fcu_template`** est la base modèle. Elle refuse toute connexion, parce qu'une session ouverte empêche de la cloner. Tant que les données de production n'y sont pas chargées, elle ne contient que les extensions et ce sont les migrations qui construisent le schéma.
- **Un rôle `fcu`** possède toutes les bases et peut en créer. Il n'est pas superutilisateur : les extensions sont créées dans le modèle par [`postgres-init.sql`](postgres-init.sql).
- **La séparation entre environnements est une convention, pas une barrière** : tous utilisent le même rôle et le même mot de passe. Accepté tant que le serveur ne porte que du hors production.
- `max_connections=300` pour 9 environnements de 2 processus à 10 connexions.
- **Les administrateurs gardent dans le modèle leur e-mail, leur mot de passe et leur second facteur de production**, pour tester comme en production. Les autres comptes sont anonymisés et perdent leur mot de passe (`pnpm cli db:anonymize`).

### Mailpit

Un seul Mailpit ([`mailpit.yml`](mailpit.yml)). Chaque environnement envoie avec son nom comme identifiant SMTP, et Mailpit en fait une étiquette : un clic filtre la boîte, `tag:pr-123-<branche>` dans la recherche aussi.

Son interface est protégée par un mot de passe (`MAILPIT_UI_AUTH`). Le port SMTP n'est pas publié et aucun relais n'est configuré.

## Serveur et installation

| Élément | Valeur |
|---|---|
| Instance | 4 vCPU, 16 Go. La preprod et environ quatre review apps (1,5 à 2 Go chacune) |
| Disque système | 60 Go : système, Docker, images. Aucune donnée |
| Données | Volume Block Storage de 200 Go à 15 000 IOPS, formaté en XFS avec reflink, monté sur `/mnt/fcu-data` |

Préparation du volume, une seule fois, en root :

```bash
apt-get install --yes xfsprogs
mkfs.xfs -m reflink=1 /dev/sdb                 # disque entier : l'agrandir se résumera à un xfs_growfs
mkdir --parents /mnt/fcu-data
chattr +i /mnt/fcu-data                        # rien ne s'écrit sur le disque système si le volume n'est pas monté
echo "UUID=$(blkid --match-tag UUID --output value /dev/sdb) /mnt/fcu-data xfs defaults,nofail 0 2" >> /etc/fstab
systemctl daemon-reload && mount /mnt/fcu-data
xfs_info /mnt/fcu-data | grep reflink          # doit afficher reflink=1
```

Sans reflink, le clonage ne signale rien et fait une copie complète. Le seul contrôle fiable : `df /mnt/fcu-data` ne doit pas bouger après un clone.

Ressources Coolify, dans un seul projet :

| Ressource | Type | Réglages |
|---|---|---|
| Postgres | Service « Docker Compose Empty », [`postgres.yml`](postgres.yml) collé dans la console | « Connect to predefined network ». Puis, une fois : `ssh <serveur> "docker exec --interactive <conteneur> psql --username=postgres --set=fcu_password='…'" < infra/postgres-init.sql` |
| Mailpit | Service « Docker Compose Empty », [`mailpit.yml`](mailpit.yml) collé dans la console | « Connect to predefined network », variable `MAILPIT_UI_AUTH` (`utilisateur:mot-de-passe`), domaine `https://mailpit.fcu.incubateur.ademe.dev` |
| Application FCU | Application depuis le dépôt git, branche `dev`, build pack « Docker Compose », « Docker Compose Location » `/infra/docker-compose.yml` | Voir ci-dessous |

Réglages de l'application FCU :

| Réglage | Valeur |
|---|---|
| Domaine du service `web` | `https://preprod.fcu.incubateur.ademe.dev:3000` (le suffixe est le port du conteneur) |
| Auto deploy, preview deployments automatiques | Désactivés : c'est la CI qui déclenche, une fois l'image publiée |
| Predefined network | « Connect to predefined network », sinon l'application ne voit ni Postgres ni Mailpit |
| Modèle d'URL des previews | `pr-{{pr_id}}.fcu.incubateur.ademe.dev`, remplacé par la CI avant le premier déploiement |
| « www redirect » | « No redirect » |
| Registre | Paquet ghcr.io public, ou connexion à ghcr.io dans « Registries » |

Les services partagés sont collés dans la console pour qu'un push ne redémarre jamais Postgres. Leur fichier de référence reste dans le dépôt.

## Production (cible)

Pas encore en place. La production suivra le même modèle, avec une base managée :

| | Hors production (aujourd'hui) | Production (cible) |
|---|---|---|
| Conteneurs | Coolify : `migrate`, `web`, `clock`, une instance de chaque | Coolify, même Dockerfile : au moins deux instances `web`, une seule `clock` |
| Mise à jour | Arrêt puis redémarrage, quelques secondes de coupure | Sans interruption |
| Image | `<hash>-preprod`, construite sur `dev` | `<hash>-prod`, construite sur `main` avec l'URL de production et les clés de mesure d'audience et de Sentry |
| Base | Postgres 18 en conteneur, une base clonée par environnement | PostgreSQL managé Scaleway, en version 18 : pas de `db-init`, sauvegardes gérées par Scaleway |
| E-mails | Mailpit | Brevo |
| Déploiement | Par la CI, après validation | Idem, avec un jeton d'API Coolify distinct |

Ce qui l'accompagne :

- **Rafraîchissement hebdomadaire du hors production** : sauvegarde de la production, anonymisation, chargement dans `fcu_template`, puis recréation de `fcu_preprod` et des bases de PR.
- **Postgres 18 partout** : la base de test locale y est déjà. La CI et la base de développement locale restent en version 16 tant que la production y est.

**Le déploiement sans interruption n'est exigé que pour la production** : la preprod et les review apps s'en passent. Le fichier Compose actuel ne le permet pas, sa mise en œuvre sera définie au moment de la migration.

À décider avant la migration : serveur dédié à la production, ou partagé avec le hors production.

Plus tard : l'environnement « publicodes dev », aujourd'hui sur Scalingo. Il lui faudra sans doute un environnement dédié, redéployé par un webhook du dépôt publicodes comme aujourd'hui.

## Choix

| Choix | Raison |
|---|---|
| Image construite par la CI, pas par Coolify | Rien n'est déployé sans validation, une erreur de build apparaît sur la PR, et le serveur n'a pas à absorber les builds |
| Un seul job de CI | Le découpage en jobs parallèles ne faisait pas gagner de temps. L'ordre des étapes suffit à garantir qu'une image publiée est validée |
| Tag `<hash>-<environnement>` | L'image dépend de son environnement. Une image générique est écartée : Next.js résout au build la différence entre production et hors production (CSP, `noindex`, `robots.txt`) |
| Review apps déclenchées par la CI, pas par le webhook de Coolify | Au moment du webhook, l'image n'existe pas encore |
| Un Postgres partagé, une base clonée par environnement | Un serveur Postgres par review app coûterait trop de mémoire. Le clone est instantané et ne duplique pas les données |
| Postgres 18 | Seule version qui clone une base par SQL en partageant les blocs. La production reste en 16 jusqu'à sa migration, d'où les tests de la CI en 16 |
| Image Postgres Debian, pas Alpine | Alpine (musl) trie le texte par octets, les lettres accentuées après `Z`. Même variante en local, dans la CI et sur les environnements |
| XFS avec reflink | btrfs se fragmente sous une charge de base de données, LVM thin et DBLab demandent des scripts ou un service de plus |
| Un Mailpit partagé | Une seule interface à surveiller, une étiquette par environnement |
| Branche dans l'adresse d'une review app | Lisible. Le numéro de PR la garde unique |
| Identifiants de production pour les administrateurs | Tester facilement. La clé `ADMIN_MFA_ENCRYPTION_KEY` de production vit donc sur ce serveur |
| Pas de runner GitHub sur le VPS | Dépôt public : une PR externe pourrait exécuter du code sur le serveur |

## Reste à faire

- Tâche planifiée nocturne sur le service Postgres, qui supprime les bases des PR fermées :

  ```sql
  SELECT format('DROP DATABASE %I', datname)
  FROM pg_stat_database
  WHERE datname LIKE 'fcu\_web-pr-%' AND numbackends = 0 \gexec
  ```

- Chargement de `fcu_template` avec les données de production anonymisées.
- À valider sur le serveur : premier passage du workflow en un seul job et du tag `<hash>-<ENV_NAME>`, suppression d'une review app à la fermeture de sa PR, clonage sans copie sur le volume Block Storage, build d'une PR qui a une branche publicodes.
