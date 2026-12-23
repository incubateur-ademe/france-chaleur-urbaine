# Infrastructure : Scaleway + Coolify

France Chaleur Urbaine est hébergé chez Scaleway (région `fr-par`) et déployé par [Coolify](https://coolify.io). La production y tourne depuis le 2026-12-23.

| | Production | Hors production |
|---|---|---|
| Serveur | `fcu-prod` | `fcu-preprod` |
| Adresse | `https://france-chaleur-urbaine.beta.gouv.fr` | `https://preprod.fcu.incubateur.ademe.dev` pour la preprod, `https://pr-<numéro>-<branche>.fcu.incubateur.ademe.dev` pour chaque review app |
| Branche | `main` | `dev` et les pull requests |
| Ce que porte le serveur | Les conteneurs `web` et `clock` | La preprod, les review apps, leur Postgres et leur Mailpit |
| Base | PostgreSQL managé `fcu-pg-prod`, hors du serveur | Postgres 18 en conteneur : `fcu_preprod`, une base par review app, la base modèle `fcu_template` |
| E-mails | Scaleway Transactional Email | Mailpit : aucun e-mail ne part vers une vraie boîte |

## Workflow de développement

| Événement | Ce que fait la CI | Résultat |
|---|---|---|
| PR ouverte ou nouveau commit sur une PR | Valide, construit l'image, la publie, appelle Coolify | Review app sur `https://pr-<numéro>-<branche>.fcu.incubateur.ademe.dev`, avec sa propre base, ses migrations et sa clock |
| PR fermée ou fusionnée | Appelle Coolify | Review app supprimée |
| Push sur `dev` | Valide, construit l'image, la publie, appelle Coolify | Preprod redéployée sur `https://preprod.fcu.incubateur.ademe.dev` |
| Push sur `main` | Valide, construit l'image de production, la publie, appelle Coolify | Production redéployée sur `https://france-chaleur-urbaine.beta.gouv.fr`, sans interruption |

À savoir :

- **Rien n'est déployé sans validation.** L'image est publiée par la dernière étape de la CI : un commit dont le lint, les tests ou le build échouent n'a pas d'image, donc Coolify ne peut pas le déployer.
- Une branche poussée sans PR n'est pas validée.
- Pas de review app pour une PR vers `main` (copie de la preprod), ni pour une PR venant d'un fork ou de Dependabot (pas d'accès aux secrets). Elles sont validées quand même.
- La PR affiche un bouton « View deployment » vers sa review app, qui répond une minute ou deux après son apparition. L'adresse figure aussi dans le résumé du passage de CI.
- Les e-mails de la preprod et des review apps arrivent tous dans `https://mailpit.fcu.incubateur.ademe.dev`, étiquetés par environnement.

## Vue d'ensemble

```
GitHub Actions                       Scaleway, réseau privé fcu-pn
┌──────────────────────────┐        ┌─────────────────────────────────────────────────┐
│ validation               │        │ fcu-preprod                                     │
│ build de l'image         │ ghcr.io│   preprod                 web + clock           │
│ tag = hash-environnement ├───────►│   review app PR 123       web + clock           │
│                          │        │   Postgres 18 + PostGIS   une base par          │
│ appel de l'API Coolify   │        │                           environnement, clonée │
│ (déployer / supprimer)   │        │                           depuis fcu_template   │
└────────────┬─────────────┘        │   Mailpit                 une étiquette par     │
             │                      │                           environnement         │
             ▼                      │   volume Block Storage formaté en XFS           │
┌──────────────────────────┐        ├─────────────────────────────────────────────────┤
│ Coolify                  │        │ fcu-prod                                        │
│ pilote les deux serveurs ├───────►│   web + clock                                   │
└──────────────────────────┘        │        │                                        │
                                    │        ▼                                        │
                                    │ fcu-pg-prod   PostgreSQL 17 managé              │
                                    └─────────────────────────────────────────────────┘
```

| Environnement | Branche | Serveur | Nom dans Coolify | Base | E-mails |
|---|---|---|---|---|---|
| Production | `main` | `fcu-prod` | Deux applications, `web` et `clock` | `fcu_prod` sur `fcu-pg-prod` | Scaleway Transactional Email |
| Preprod | `dev` | `fcu-preprod` | `ENV_NAME=preprod` | `fcu_preprod` | Mailpit, étiquette `preprod` |
| Review app | PR | `fcu-preprod` | `ENV_NAME=web-pr-<numéro>` | `fcu_web-pr-<numéro>` | Mailpit, étiquette `pr-<numéro>-<branche>` |

La preprod et les review apps sont accessibles sans mot de passe supplémentaire, avec un en-tête `noindex` : c'est la connexion de l'application qui protège les données.

Fichiers :

| Fichier | Rôle |
|---|---|
| [`Dockerfile`](Dockerfile) | Image de l'application : web, clock et migrations |
| [`Dockerfile.dockerignore`](Dockerfile.dockerignore) | Ce qui reste hors de l'image |
| [`docker-compose.yml`](docker-compose.yml) | Un environnement hors production, lu par Coolify pour la preprod et pour chaque review app |
| [`prod/Dockerfile`](prod/Dockerfile) | Production : reprend l'image publiée, joue les migrations, fixe le rôle du conteneur |
| [`postgres.yml`](postgres.yml), [`postgres-init.sql`](postgres-init.sql) | Postgres partagé du hors production, rôle `fcu` et base modèle |
| [`mailpit.yml`](mailpit.yml) | Mailpit partagé du hors production |
| [`refresh-template.sh`](refresh-template.sh) | Remplace la base modèle par une copie anonymisée de la production |
| [`cleanup-review-databases.sh`](cleanup-review-databases.sh), [`fcu-cleanup-review-databases.service`](fcu-cleanup-review-databases.service), [`fcu-cleanup-review-databases.timer`](fcu-cleanup-review-databases.timer) | Nettoyage nocturne des bases de PR fermées |
| [`copy-database.sh`](copy-database.sh) | Copie une base dans une autre : a servi à passer la production sur la base managée |
| [`../.github/workflows/ci.yml`](../.github/workflows/ci.yml) | Validation, image et déploiement |

Le `docker-compose.yml` à la racine du dépôt reste celui du développement local.

## Serveurs et accès

Ressources Scaleway, toutes dans le même projet, zone `fr-par-1` :

| Ressource | Nom | Caractéristiques |
|---|---|---|
| Serveur de production | `fcu-prod` | `STANDARD3-X4C-16G` : 4 vCPU, 16 Go. Ubuntu 26.04 LTS. Disque système `fcu-prod-system` de 100 Go (Block Storage, 15 000 IOPS). Aucune donnée : elles sont dans la base managée |
| Serveur hors production | `fcu-preprod` | `PRO2-XS` : 4 vCPU, 16 Go, soit la preprod et environ quatre review apps (1,5 à 2 Go chacune). Ubuntu 26.04 LTS. Disque système `fcu-preprod-system` de 200 Go : système, Docker, images. Volume de données `xfs` de 200 Go, monté sur `/mnt/fcu-data` : les bases |
| Base managée | `fcu-pg-prod` | Voir « Base de données managée » |
| Réseau privé | `fcu-pn` | Les deux serveurs, la base managée et la passerelle y sont rattachés |
| Passerelle publique | `bastion` | Bastion SSH vers les deux serveurs |
| Groupe de sécurité | `fcu-app-sg` | Commun aux deux serveurs. Ses règles par défaut sont désactivées (`disable-default-rules=true`), règles entrantes conservées : c'est ce qui autorise les sorties SMTP, fermées par défaut chez Scaleway |
| Transactional Email | Domaine `france-chaleur-urbaine.beta.gouv.fr` | Domaine d'expédition validé (SPF, DKIM), région `fr-par` |

Coolify n'est installé sur aucun des deux serveurs, ni dans ce projet Scaleway : l'instance est celle de l'incubateur de l'ADEME, qui les pilote à distance et n'y dépose que son proxy (Traefik) et son agent (Sentinel). C'est ce montage qui place pour l'instant les deux serveurs sur le même réseau privé.

Les images viennent de ghcr.io, où le paquet est privé : les deux serveurs y sont connectés par `docker login`, avec le même jeton GitHub personnel (PAT) limité à `read:packages`, aujourd'hui celui de Maxime. À son expiration, ou si son propriétaire quitte l'organisation, les déploiements échouent au téléchargement de l'image ; les conteneurs en place continuent de tourner.

### Connexion SSH

Les serveurs se joignent par leur adresse privée, à travers le bastion. Dans `~/.ssh/config` :

```
Host fcu-bastion
  HostName <IP publique de la passerelle>
  Port <port du bastion>
  User bastion

Host fcu-preprod
  HostName <adresse de fcu-preprod sur fcu-pn>
  User root
  ProxyJump fcu-bastion

Host fcu-prod
  HostName <adresse de fcu-prod sur fcu-pn>
  User root
  ProxyJump fcu-bastion
```

Les adresses et le port se lisent dans la console Scaleway (passerelle publique, puis réseau privé `fcu-pn`) : le dépôt étant public, ils n'y figurent pas. Le bastion accepte les clés SSH déclarées dans le projet Scaleway.

Ensuite : `ssh fcu-preprod` ou `ssh fcu-prod`. Toutes les commandes de ce document utilisent ces deux noms.

Aucune base n'a de port public. Pour s'y connecter depuis son poste, ouvrir un tunnel et le laisser ouvert dans un terminal :

```bash
# Base de production : fcu-pg-prod n'écoute que sur le réseau privé
ssh -N -L <port local>:<adresse de fcu-pg-prod sur fcu-pn>:5432 fcu-prod

# Postgres du hors production : l'adresse du conteneur sur le réseau Docker de Coolify
ssh fcu-preprod "docker inspect --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' <conteneur postgres>"
ssh -N -L <port local>:<adresse du conteneur>:5432 fcu-preprod
```

### DNS

| Nom | Cible |
|---|---|
| `france-chaleur-urbaine.beta.gouv.fr` | IP publique de `fcu-prod` |
| `*.fcu.incubateur.ademe.dev` | IP publique de `fcu-preprod` : preprod, review apps et Mailpit |

La zone `france-chaleur-urbaine.beta.gouv.fr` est déléguée à OVH (`dns100.ovh.net`, `ns100.ovh.net`) : l'équipe y gère elle-même ses enregistrements, sans passer par la zone `beta.gouv.fr`.

`www.france-chaleur-urbaine.beta.gouv.fr` n'existe pas. `prod.fcu.incubateur.ademe.dev`, le domaine provisoire de la production avant la bascule, n'est plus servi.

## Image et CI

**Une image par commit et par environnement**, publiée sous `ghcr.io/incubateur-ademe/france-chaleur-urbaine:<hash du commit>-<environnement>` : `-prod`, `-preprod` ou `-web-pr-<numéro>`.

- La même image sert au web, à la clock et aux migrations : seule la commande change. Elle contient Node 24, `gdal-bin`, `tippecanoe`, les dépendances, les sources et le résultat de `next build`, et tourne sous l'utilisateur `node`.
- Elle est construite pour un seul environnement : Next.js inscrit `NEXT_PUBLIC_SITE_URL` dans le code au build. Le Dockerfile y inscrit aussi `NEXTAUTH_URL` (même valeur) et `MAIL_USER` (l'étiquette Mailpit). D'où le nom de l'environnement dans le tag.
- Seule l'image de production reçoit les `NEXT_PUBLIC_*` de mesure d'audience et de Sentry (`PRODUCTION_BUILD_ENV`) : Matomo, PostHog et Sentry sont inactifs hors production.
- Pas de tag mouvant (`latest`) : un tag ne change jamais de contenu, revenir en arrière consiste à redéployer un ancien commit.
- Sur une PR, la branche publicodes du même nom est utilisée si elle existe (`scripts/fetch-publicodes-branch.sh`).

**La CI est un seul job linéaire** : installation, audit, lint, migrations, tests, build de l'image, publication, appel de Coolify. Le build de l'image est aussi le contrôle du build et des types. Trois caches le raccourcissent : dépendances pnpm, couches de l'image, cache de `next build`. Seule `dev` enregistre les deux derniers, les pull requests et `main` relisent les siens sans rien écrire.

Les tests tournent sur Postgres 18 avec PostGIS 3.7, la même image que la base de test locale et que le hors production. La base managée de la production est en 17.

Déploiement, par l'API de Coolify :

- **Preprod** : un appel, qui déploie le dernier commit de `dev`.
- **Review app** : trois appels, rejoués à chaque commit. Création de la preview sans la déployer, domaine `pr-<numéro>-<branche>` (Coolify ne sait nommer une preview que par son numéro), puis déploiement du commit.
- **Fermeture de la PR** : suppression de la preview.
- **Production** : deux appels, un par application (`web`, `clock`).
- **Lien vers l'environnement** : après l'appel à Coolify, la CI enregistre un déploiement GitHub qui porte l'adresse de l'environnement (`review-app`, `preprod` ou `prod`). Il est retiré à la fermeture de la PR.

Réglages du dépôt GitHub :

| Nom | Type | Valeur |
|---|---|---|
| `ENVIRONMENTS_DOMAIN` | Variable | `fcu.incubateur.ademe.dev`. Vide : l'image du hors production est construite mais pas publiée |
| `PRODUCTION_URL` | Variable | `https://france-chaleur-urbaine.beta.gouv.fr`, sans `/` final : l'application reconnaît la production par égalité stricte avec cette adresse (`src/client-config.ts`), faute de quoi l'image garde l'en-tête `noindex` et la CSP hors production. Vide : `main` ne publie rien |
| `PRODUCTION_BUILD_ENV` | Variable | Les `NEXT_PUBLIC_*` de la production (Matomo, PostHog, Google Tag Manager, Sentry), une ligne `CLÉ=valeur` chacune |
| `COOLIFY_URL` | Variable | Adresse de Coolify. Vide : rien n'est déployé |
| `COOLIFY_PREPROD_UUID` | Variable | Identifiant de l'application de la preprod dans Coolify |
| `COOLIFY_PROD_WEB_UUID`, `COOLIFY_PROD_CLOCK_UUID` | Variables | Identifiants des deux applications de la production. Vides : la production n'est pas déployée |
| `COOLIFY_TOKEN` | Secret | Jeton d'API Coolify avec droits d'écriture. Un jeton vaut pour toute l'instance : il équivaut à un accès root aux deux serveurs |

## Un environnement hors production

Décrit par [`docker-compose.yml`](docker-compose.yml). Les services démarrent dans cet ordre :

| Service | Rôle |
|---|---|
| `db-init` | Crée la base de l'environnement au premier déploiement, en clonant `fcu_template`. Ne fait rien ensuite |
| `migrate` | Joue les migrations de la branche |
| `web` | Serveur Next.js. Traefik ne lui envoie de requêtes qu'une fois `/api/health` en réponse 200 |
| `clock` | Jobs et crons, actifs partout |

Variables saisies dans Coolify. L'onglet « Production » sert à la preprod ; une variable sans valeur dans l'onglet « Preview Deployments » reprend celle de la preprod.

| Variable | Valeur |
|---|---|
| `ENV_NAME` | `preprod` pour la preprod, `${SERVICE_NAME_WEB}` pour les previews (vaut `web-pr-<numéro>`) |
| `PG_HOST`, `MAIL_HOST` | Noms des conteneurs Postgres et Mailpit sur le réseau de Coolify |
| `PG_PASSWORD` | Mot de passe du rôle `fcu`, sans caractère spécial (inséré dans une URL) |
| `NEXTAUTH_SECRET` | Un secret propre au hors production |
| `ADMIN_MFA_ENCRYPTION_KEY` | Celle de la production : elle a chiffré les secrets TOTP des administrateurs présents dans `fcu_template` |
| Autres | `MATOMO_TOKEN`, `METRICS_AUTH_TOKEN`, `GRIST_API_KEY`, `DATA_GOUV_FR_*`, `ADEME_CONNECT_*` |

- **Toutes sont obligatoires, sauf la dernière ligne** : le fichier Compose refuse de démarrer sans elles. Sinon l'application démarrerait avec les valeurs de développement du `.env` suivi par git, présent dans l'image (`NEXTAUTH_SECRET=secret`, `MAIL_HOST=localhost`).
- **Fixées par le fichier Compose** : `DATABASE_URL` (base `fcu_<ENV_NAME>`), `DATABASE_POOL_MAX=10`, `MAIL_PORT`, `MAIL_PASS`, et `APP=france-chaleur-urbaine-<ENV_NAME>`, le nom de l'application déployée : elle étiquette les métriques et indique à l'application qu'elle est déployée.
- **À ne pas saisir dans Coolify** : `SOURCE_COMMIT` et `SERVICE_NAME_WEB` (fournies par Coolify), `MAIL_USER` et `NEXTAUTH_URL` (dans l'image), `DATABASE_URL`, `SCW_SECRET_KEY`, `SCW_DEFAULT_PROJECT_ID`, `SCW_TEM_DOMAIN_ID`.

Limites connues :

- **Pas de déploiement sans interruption**, ce qui est accepté hors production : Coolify arrête les anciens conteneurs puis démarre les nouveaux, soit quelques secondes de coupure. Si le démarrage échoue, l'environnement reste arrêté jusqu'au déploiement suivant.
- Une review app utilise le fichier Compose de `dev`, pas celui de sa PR.
- Rien ne limite le nombre de review apps ouvertes, alors que le serveur en tient environ quatre avec la preprod.

## Services partagés du hors production

### Postgres

Un seul serveur Postgres 18 avec PostGIS 3.7 ([`postgres.yml`](postgres.yml)) sur `fcu-preprod`, sans port publié : on s'y connecte par un tunnel SSH (voir « Connexion SSH »).

- **Une base par environnement, clonée par une instruction SQL** : `CREATE DATABASE … TEMPLATE fcu_template STRATEGY FILE_COPY`. Avec `file_copy_method=clone` sur XFS, le clone est instantané et ne consomme que ce qu'il modifie : le 2026-12-23, le volume porte la preprod, cinq review apps et le modèle pour 61 Go occupés, quand la base de production seule en pèse 60.
- **`fcu_template`** est la base modèle : une copie anonymisée de la production (voir « Rafraîchissement de la base modèle »). Elle refuse toute connexion, parce qu'une session ouverte empêche de la cloner.
- **Un rôle `fcu`** possède toutes les bases et peut en créer. Il n'est pas superutilisateur : les extensions sont créées dans le modèle par [`postgres-init.sql`](postgres-init.sql).
- **La séparation entre environnements est une convention, pas une barrière** : tous utilisent le même rôle et le même mot de passe. Accepté parce que ce serveur ne porte que du hors production.
- `max_connections=300` pour 9 environnements de 2 processus à 10 connexions.
- **Les réglages du planificateur, de la mémoire et des points de contrôle sont ceux de la base de production** (voir « Base de données managée ») : `random_page_cost`, `effective_cache_size`, `effective_io_concurrency`, `work_mem`, `maintenance_work_mem`, `max_parallel_workers`, `max_parallel_workers_per_gather`, `jit`, `max_wal_size`, `checkpoint_timeout`. Un plan de requête observé ici diffère de celui de la production par la version de PostgreSQL (18 ici, 17 en production) et par les données, pas par la configuration. `track_io_timing=on` s'y ajoute : le temps de lecture disque apparaît dans les plans relevés par `pnpm bench sql`.
- **Les administrateurs gardent dans le modèle leur e-mail, leur mot de passe et leur second facteur de production**, pour tester comme en production. Les autres comptes sont anonymisés et perdent leur mot de passe (`pnpm cli db:anonymize`).

### Nettoyage des bases des review apps

À la fermeture d'une PR, la CI supprime la review app dans Coolify, mais sa base reste dans Postgres. [`cleanup-review-databases.sh`](cleanup-review-databases.sh) supprime les bases dont le nom correspond exactement à `fcu_web-pr-<numéro>` et dont la PR est **explicitement fermée** dans GitHub (fusionnée ou non). Une PR ouverte, même inactive ou en brouillon, garde sa base. La preprod et les bases modèles sont exclues.

Le script tourne en root sur `fcu-preprod`, avec Bash, Docker, `curl`, `jq` et `flock`. Il utilise le conteneur Postgres local : aucun accès à la base n'est donné à la CI, aucun port n'est publié. L'API du dépôt public est consultée sans jeton, une fois par base et une seconde fois avant chaque suppression ; sa limite anonyme peut interrompre un gros nettoyage, auquel cas il faudra le reprendre après réinitialisation du quota.

Toutes les réponses GitHub sont validées avant la première suppression. Une erreur HTTP, une PR introuvable, un quota dépassé ou une réponse invalide arrête le script. L'état est revérifié juste avant chaque suppression pour conserver une PR rouverte entre-temps. Un échec pendant cette seconde passe arrête les suppressions restantes, sans annuler celles déjà faites. GitHub et Postgres ne partagent pas de transaction : éviter de rouvrir une PR pendant un nettoyage ; si sa base vient d'être supprimée, redéployer sa review app pour la recréer depuis le modèle.

La suppression ne force aucune déconnexion : si une session utilise encore une base, Postgres refuse et le script sort en erreur. Vérifier alors que Coolify a bien supprimé la review app. Un verrou empêche deux nettoyages simultanés.

Lancement à la main :

```bash
ssh fcu-preprod 'bash -s --' < infra/cleanup-review-databases.sh
```

Le nettoyage tourne chaque nuit à 03 h 30, heure du serveur (UTC, soit 04 h 30 à Paris en hiver et 05 h 30 en été), par un timer systemd (voir « Installation de `fcu-preprod` »). Il ne rattrape pas une exécution manquée lorsque le serveur était arrêté. Les sorties et erreurs sont consultables avec `journalctl -u fcu-cleanup-review-databases.service`.

Comme dans `refresh-template.sh`, le conteneur est détecté par le label Compose `com.docker.compose.service=postgres`, sans filtre sur l'image : un tag peut changer après un téléchargement alors que le conteneur utilise encore l'ancienne image. Aucun ou plusieurs conteneurs correspondants arrêtent le script ; `PG_CONTAINER` permet une sélection explicite.

### Rafraîchissement de la base modèle

`fcu_template` est remplacée, à la demande, par une copie anonymisée de la production. Le script [`refresh-template.sh`](refresh-template.sh) tourne sur `fcu-preprod`, en root, et lit lui-même la base de production :

```bash
ssh fcu-preprod 'bash -s' < infra/refresh-template.sh
```

Rien n'est installé sur le serveur, sauf sa configuration, `/etc/fcu/refresh-template.env`, réservée à root (`chmod 600`) :

```bash
SOURCE_DATABASE_URL='postgres://<utilisateur>:<mot de passe>@<hôte>:<port>/<base>?sslmode=require'
```

Prérequis :

| Quoi | Comment |
|---|---|
| L'adresse de la base de production | Celle de `fcu_prod` sur `fcu-pg-prod`, par son adresse privée, avec `sslmode=require`, sans `sslrootcert` ni `sslmode=no-verify`, que `pg_dump` ne connaît pas |
| La base joignable depuis le serveur | `fcu-preprod` est sur le réseau privé `fcu-pn`, comme la base |
| L'image de production | `<dernier commit de main>-prod`, publiée par la CI de `main`, que le serveur tire de ghcr.io |
| `/etc/fcu/refresh-template.env` | Ci-dessus |

Sur le serveur, le script :

1. Vérifie que l'image de production existe et que l'espace libre suffit (90 Go par défaut), puis fait un `pg_dump` de la production sur le volume de données. Si un run a échoué après son dump il y a moins de 24 heures, ce dump est repris tel quel.
2. Restaure ce dump dans `fcu_template_next`, créée avec `CONNECTION LIMIT 0` : seul le superutilisateur s'y connecte, aucun environnement ne peut lire les données avant leur anonymisation. Les extensions sont créées par le superutilisateur, tout le reste appartient au rôle `fcu`. Une extension de la production absente de l'image Postgres du serveur est ignorée, avec ses données : c'est le cas du géocodeur de PostGIS (`postgis_tiger_geocoder`), que l'application n'utilise pas.
3. Anonymise cette base avec `pnpm cli db:anonymize`, lancé depuis l'image de production (`src/server/db/anonymize.ts`) : son code correspond au schéma restauré.
4. Contrôle le résultat : des administrateurs, des demandes et des réseaux sont présents, aucun compte non administrateur ni aucune demande ne garde son adresse e-mail. Un contrôle en échec arrête tout.
5. Lance `VACUUM FULL` sur les tables anonymisées, puis `VACUUM (FREEZE, ANALYZE)` sur toute la base.
6. Renomme `fcu_template_next` en `fcu_template` et supprime l'ancienne.

**Jusqu'à l'étape 6, un échec laisse `fcu_template` intacte** et supprime `fcu_template_next`. Le script se relance sans précaution.

**Un dump terminé est conservé après un échec**, pour que la relance ne relise pas la production. Il contient les données de production non anonymisées, dans `refresh-template/` sur le volume de données, lisible par root seulement. Il est supprimé à la réussite suivante ; pour repartir d'un dump neuf ou ne pas le laisser sur le serveur :

```bash
ssh fcu-preprod 'rm --recursive /mnt/fcu-data/postgres/refresh-template'
```

Pourquoi les deux `VACUUM` :

- Un `UPDATE` laisse l'ancienne version de chaque ligne dans les fichiers de la table, et un `VACUUM` simple ne l'efface pas. Sans `VACUUM FULL`, chaque clone embarquerait les données d'origine, invisibles en SQL mais lisibles dans les fichiers.
- Une restauration ne calcule pas les statistiques du planificateur et ne marque aucune page comme visible par tous. L'autovacuum ne le fera jamais : il n'entre pas dans une base qui refuse les connexions. Sans `VACUUM (FREEZE, ANALYZE)`, chaque clone démarre sans statistiques, et son premier `VACUUM` d'une table en réécrit toutes les pages, qu'il cesse alors de partager avec le modèle.

Ce qui change pour les environnements :

- **Une nouvelle review app** part des nouvelles données, puis joue les migrations de sa branche.
- **La preprod et les review apps déjà créées gardent leur base.** Pour repartir du modèle : supprimer la base, puis redéployer l'environnement dans Coolify (`db-init` la reclone, `migrate` rejoue les migrations).

  ```bash
  ssh fcu-preprod "docker exec <conteneur postgres> psql --username=postgres --command='DROP DATABASE fcu_preprod WITH (FORCE)'"
  ```

- Une base clonée d'un ancien modèle garde les blocs de celui-ci : tant qu'il en reste une, l'espace de l'ancien modèle n'est pas rendu.

Réglages facultatifs, dans le même fichier de configuration :

| Variable | Défaut | Rôle |
|---|---|---|
| `JOBS` | 4 | Processus en parallèle du dump, chacun une connexion à la production, puis de la restauration, qui occupe alors les 4 vCPU du serveur |
| `MIN_FREE_GB` | 90 | Espace libre exigé avant de commencer : un volume plein arrête Postgres pour tous les environnements |
| `PG_CONTAINER` | Conteneur du service `postgres` | À préciser si le script ne le trouve pas |

Effet sur la production pendant le dump :

- **Ne pas mettre en production pendant le dump.** `pg_dump` garde un verrou de lecture sur chaque table : une migration attend la fin du dump, et les requêtes sur la table qu'elle modifie attendent derrière elle.
- Toute la base est lue : les requêtes ralentissent le temps du dump. À lancer de nuit.

Limites :

- **L'image est celle du dernier commit de `main`.** Tant que la CI ne l'a pas publiée, ou que ce commit n'est pas encore déployé en production, le script échoue sans rien casser.
- **Le rôle `fcu`, celui des environnements, est propriétaire de `fcu_template_next` et de `fcu_template`.** Il ne peut pas s'y connecter par accident, mais le code d'un environnement pourrait lever la limite de connexion ou supprimer le modèle. C'est la même convention que la séparation entre environnements.
- **`fcu-preprod` détient les identifiants de la base de production**, ceux de l'application, dans `/etc/fcu/refresh-template.env`, et joint cette base par le réseau privé.
- **Une table sans règle d'anonymisation ne compile pas** (`AnonymizationReport` dans `anonymize.ts`). Une nouvelle colonne d'une table existante, ou une nouvelle clé dans les données d'un événement, n'est pas détectée : l'ajouter à `anonymize.ts` reste à la charge de la PR qui la crée.
- Les adresses, les fichiers déposés (`files`) et le contenu des tests d'éligibilité sont conservés tels quels.
- Toute erreur de `pg_dump` ou de `pg_restore` arrête le script, même bénigne. Une extension ignorée dont le schéma de l'application dépend fait échouer la restauration de ce qui en dépend.

### Mailpit

Un seul Mailpit ([`mailpit.yml`](mailpit.yml)), sur `https://mailpit.fcu.incubateur.ademe.dev`. Chaque environnement envoie avec son nom comme identifiant SMTP, et Mailpit en fait une étiquette : un clic filtre la boîte, `tag:pr-123-<branche>` dans la recherche aussi.

Son interface est protégée par un mot de passe (`MAILPIT_UI_AUTH`). Le port SMTP n'est pas publié et aucun relais n'est configuré.

## Production

Deux applications Coolify à un seul conteneur sur `fcu-prod`, `web` et `clock`, construites depuis [`prod/Dockerfile`](prod/Dockerfile). La base et les e-mails sont des services managés Scaleway.

| | Hors production | Production |
|---|---|---|
| Ressource Coolify | Une application Compose : `migrate`, `web`, `clock` | Deux applications à un seul conteneur, `web` et `clock` |
| Mise à jour | Arrêt puis redémarrage, quelques secondes de coupure | Progressive pour `web` : le nouveau conteneur démarre à côté de l'ancien, qui n'est retiré qu'une fois le nouveau sain |
| Image | `<hash>-preprod` ou `<hash>-web-pr-<numéro>` | `<hash>-prod`, construite sur `main` avec l'URL de production |
| Migrations | Service `migrate` | Étape de pré-déploiement de [`prod/Dockerfile`](prod/Dockerfile), jouée avant tout remplacement de conteneur |
| Base | Postgres 18 en conteneur, une base clonée par environnement | PostgreSQL 17 managé, base `fcu_prod` |
| E-mails | Mailpit | Scaleway Transactional Email, en SMTP |

Coolify ne sait remplacer sans interruption qu'une application à un seul conteneur : c'est la raison des deux applications. [`prod/Dockerfile`](prod/Dockerfile) ne construit pas l'application : il reprend l'image publiée par la CI pour le commit déployé, joue les migrations, puis fixe le rôle du conteneur. C'est donc `fcu-prod` qui construit l'image finale, à partir de celle de ghcr.io.

À savoir :

- **Les migrations sont une étape du build**, avec le code de la nouvelle version, pendant que les conteneurs de la précédente tournent encore. Si elles échouent, le déploiement échoue et rien n'est remplacé, ni `web` ni `clock`. La commande de pré-déploiement de Coolify ne convient pas : elle s'exécute dans le conteneur de l'ancienne version.
- **Une migration doit rester compatible avec le code de la version précédente**, qui sert encore pendant et juste après.
- Redéployer le même commit ne rejoue pas les migrations, l'étape étant en cache. Après une restauration de la base, forcer un build sans cache.
- **Une seule instance `web`** : la mise à jour est progressive, mais un conteneur qui tombe n'a pas de relais. C'est une limite de Coolify, acceptée pour l'instant.
- **La clock n'a jamais deux instances** : l'ancienne est arrêtée avant le démarrage de la nouvelle.
- Revenir en arrière consiste à redéployer un ancien commit, dont l'image existe toujours. Une migration déjà jouée n'est pas annulée.

### Variables

Communes aux deux applications, saisies dans Coolify :

| Variable | Valeur |
|---|---|
| `APP` | `france-chaleur-urbaine` : étiquette des métriques, et rend le second facteur des administrateurs obligatoire |
| `DATABASE_URL` | Adresse privée de la base managée, base `fcu_prod`, avec `?sslmode=verify-full&sslrootcert=<certificat de l'instance>`, ou à défaut `?sslmode=no-verify` |
| `DATABASE_POOL_MAX` | Trois processus pendant une mise à jour : leur total doit rester sous le `max_connections` de la base (200) |
| `MAIL_HOST`, `MAIL_PORT` | `smtp.tem.scaleway.com`, `587` |
| `MAIL_USER`, `MAIL_PASS` | Identifiant du projet Scaleway, et clé secrète d'API autorisée sur Transactional Email |
| `SCW_DEFAULT_PROJECT_ID`, `SCW_SECRET_KEY` | Mêmes identifiants que `MAIL_USER` et `MAIL_PASS`, pour le suivi de délivrabilité |
| `SCW_TEM_DOMAIN_ID` | Identifiant du domaine d'expédition TEM validé, rattaché à ce projet (région `fr-par`) |
| `SCW_TEM_ALLOW_WRITES` | `true`, en production seulement : permet le déblocage des destinataires |
| `GRIST_ALLOW_WRITES` | `true`, en production seulement |
| `NEXTAUTH_SECRET` | Celui de l'ancienne production, repris pour ne déconnecter personne à la bascule |
| `ADMIN_MFA_ENCRYPTION_KEY` | Celle de l'ancienne production : elle a chiffré les secrets TOTP des administrateurs |
| `CLOCK_CRONS_ENABLE` | `true` : les crons envoient les relances aux utilisateurs |
| `NEXT_PUBLIC_SENTRY_DSN` | Celui de la production : la clock le lit au démarrage, pas dans l'image |
| Autres | `MATOMO_TOKEN`, `METRICS_AUTH_TOKEN`, `GRIST_API_KEY`, `DATA_GOUV_FR_*`, `ADEME_CONNECT_*` |

Seule `DATABASE_URL` est disponible au build, pour les migrations. Toutes les autres le sont à l'exécution uniquement, sinon elles entrent dans l'historique de l'image.

### E-mails

Les e-mails partent par Scaleway Transactional Email, en SMTP avec STARTTLS sur le port 587, depuis le domaine d'expédition `france-chaleur-urbaine.beta.gouv.fr`.

Pour la liste locale d’exclusion des emails, appliquer la migration `20261216120000_email_delivery_events` au déploiement, puis configurer `SCW_SECRET_KEY`, `SCW_DEFAULT_PROJECT_ID` et `SCW_TEM_DOMAIN_ID` dans le conteneur applicatif de production (par exemple la clock). Les mêmes variables sur le web permettent le diagnostic et le déblocage par les admins. Le contrôle avant SMTP utilise la base partagée, sans appel API par envoi. Référence&nbsp;: [liste des emails et indicateurs de rejet](https://www.scaleway.com/en/developers/api/transactional-email/emails).

La collecte est exécutée par le cron applicatif `collectEmailDeliveryFailures` dans la **clock de production**, chaque jour à 7h00, heure de Paris. L’horaire est défini dans `src/modules/jobs/cron.config.ts` et le traitement est enregistré dans `src/server/cron/cron.ts`, comme les autres automatismes. Configurer les identifiants TEM dans son environnement. Les sorties et erreurs sont dans les journaux de la clock et les échecs remontent à Sentry. Une configuration TEM manquante ou une erreur API fait échouer le passage.

La collecte ajoute des exclusions permanentes et ne retire jamais les anciennes. Chaque passage relit l’historique encore conservé par le fournisseur pour détecter les échecs tardifs et reprendre après une indisponibilité. Les identifiants des emails déjà traités sont conservés dans `email_delivery_events`&nbsp;: un déblocage explicite reste valable lors des passages suivants pour ce même incident. Les incidents sortis de la conservation Scaleway ne peuvent pas être repris. Aucun webhook ni abonnement Topics and Events n’est utilisé.

### Base de données managée

Instance Scaleway `fcu-pg-prod` (région `fr-par`), base `fcu_prod`, rôle `fcu_prod` :

| Caractéristique | Valeur |
|---|---|
| Moteur | PostgreSQL 17, la version la plus récente proposée par Scaleway (pas de 18) |
| Offre | `db-pop2-2c-8g` : 2 vCPU, 8 Go |
| Stockage | Block Storage `sbs_15k`, 100 Go, dont 60 Go occupés le 2026-12-23 |
| Haute disponibilité | Non : une seule instance |
| Accès | Réseau privé `fcu-pn` uniquement, aucun accès public. Les deux serveurs sont sur ce réseau : seuls les identifiants séparent `fcu-preprod` de la base de production, et il les détient pour rafraîchir la base modèle |
| Sauvegardes automatiques | Instantanés du volume toutes les 24 heures, conservés 7 jours, dans la même région. Ils se restaurent dans Scaleway et n'en sortent pas |
| Sauvegarde hors hébergeur | `pnpm backup:prod`, lancé à la main depuis un poste : crée une sauvegarde logique de `fcu_prod`, l'exporte et la chiffre vers un stockage personnel, avec les variables d'environnement de Coolify (voir [`scripts/backup/README.md`](../scripts/backup/README.md)) |
| Chiffrement au repos | Désactivé |

Réglages avancés de l'instance. Scaleway ne laisse pas modifier `shared_buffers`, `track_io_timing` ni `checkpoint_completion_target`.

| Réglage | Valeur | Défaut Scaleway | Raison |
|---|---|---|---|
| `max_connections` | 200 | 100 | Trois processus pendant une mise à jour, à `DATABASE_POOL_MAX` connexions chacun |
| `effective_cache_size` | 5400 (Mo) | 4096 | Indication donnée au planificateur : mémoire de l'instance qui sert de cache |
| `work_mem` | 12 (Mo) | 4 | Mémoire d'un tri ou d'un hachage avant de passer sur disque |
| `maintenance_work_mem` | 400 (Mo) | 64 | Création d'index et `VACUUM` |
| `max_parallel_workers` | 2 | 8 | 2 vCPU |
| `max_parallel_workers_per_gather` | 1 | 2 | Une requête parallèle ne prend pas les deux vCPU |
| `random_page_cost` | 1.1 | 4.0 | Stockage SSD : le défaut suppose un disque rotatif et détourne le planificateur des index |
| `jit` | off | on | La compilation à la volée coûtait 2 s par liste de demandes (mesuré sur l'ancienne production : 2,2 s avec, 0,37 s sans) |
| `effective_io_concurrency` | 32 | 1 | Lectures anticipées sur un stockage réseau. 32 est le maximum accepté par Scaleway |
| `max_wal_size` | 4096 (Mo) | 1024 | Moins de points de contrôle forcés pendant les gros chargements (import de tuiles, tests d'adresses en masse), chacun étant un pic d'écritures disque |
| `checkpoint_timeout` | 900 (s) | 30 | Un point de contrôle toutes les 15 minutes au plus tard. Avec `max_wal_size`, le prix est un redémarrage plus long après un crash : plus de journal à rejouer |

Pour relire ou changer ces réglages :

```bash
# Réglages en place, et réglages qu'accepte le moteur avec leurs bornes
scw rdb instance get <identifiant de l'instance> region=fr-par -o json | jq .settings
scw rdb engine settings name=PostgreSQL version=17
```

`scw rdb instance list` donne l'identifiant de l'instance.

## Installation réalisée

Ce qui a été fait une fois, à la main, pour obtenir l'infrastructure décrite plus haut. À rejouer pour reconstruire un serveur.

### Scaleway

Dans la console, dans un seul projet : le réseau privé `fcu-pn`, la passerelle publique `bastion` avec son bastion SSH, le groupe de sécurité `fcu-app-sg`, les deux serveurs rattachés au réseau privé et au groupe de sécurité, la base managée, le domaine d'expédition Transactional Email. Leurs caractéristiques sont dans « Serveurs et accès ».

Les ports SMTP sortants sont fermés par défaut chez Scaleway : ils ont été ouverts en désactivant les règles par défaut de `fcu-app-sg` (`disable-default-rules=true`), règles entrantes conservées. L'authentification Transactional Email avec STARTTLS sur le port 587 a été vérifiée depuis le conteneur web, sans envoi de message.

### Installation de `fcu-preprod`

Préparation du volume de données, en root :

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

Ressources Coolify, dans un seul projet, sur le serveur `fcu-preprod` :

| Ressource | Type | Réglages |
|---|---|---|
| Postgres | Service « Docker Compose Empty », [`postgres.yml`](postgres.yml) collé dans la console | « Connect to predefined network ». Puis, une fois : `ssh fcu-preprod "docker exec --interactive <conteneur> psql --username=postgres --set=fcu_password='…'" < infra/postgres-init.sql` |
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
| Registre | Paquet ghcr.io privé : `docker login ghcr.io` sur le serveur, avec le jeton décrit dans « Serveurs et accès » |

Les services partagés sont collés dans la console pour qu'un push ne redémarre jamais Postgres. Leur fichier de référence reste dans le dépôt.

Tâche nocturne de nettoyage des bases : copier [`cleanup-review-databases.sh`](cleanup-review-databases.sh) et les deux unités systemd sur le serveur, puis, sur ce serveur :

```bash
install --owner=root --group=root --mode=755 cleanup-review-databases.sh /usr/local/sbin/fcu-cleanup-review-databases
install --owner=root --group=root --mode=644 fcu-cleanup-review-databases.service fcu-cleanup-review-databases.timer /etc/systemd/system/
systemd-analyze verify /etc/systemd/system/fcu-cleanup-review-databases.service /etc/systemd/system/fcu-cleanup-review-databases.timer
systemctl daemon-reload
systemctl enable --now fcu-cleanup-review-databases.timer
systemctl list-timers fcu-cleanup-review-databases.timer
```

Activer le timer ne lance pas immédiatement le nettoyage. Les mises à jour du script doivent être recopiées dans `/usr/local/sbin/` ; après une modification des unités, lancer `systemctl daemon-reload` et `systemctl restart fcu-cleanup-review-databases.timer`.

Base modèle : `/etc/fcu/refresh-template.env` créé, puis `fcu_template` chargée par [`refresh-template.sh`](refresh-template.sh) (voir « Rafraîchissement de la base modèle »).

### Installation de `fcu-prod`

Le serveur est ajouté à la même instance Coolify que `fcu-preprod`, et connecté à ghcr.io par `docker login`, avec le même jeton que `fcu-preprod` : c'est lui qui construit l'image finale.

Les deux applications se créent sur ce serveur : « + New », puis la source git du dépôt, et non la ressource « Dockerfile », qui attend un Dockerfile collé, sans dépôt ni commit. Branche `main`, build pack « Dockerfile », « Base Directory » `/`, « Dockerfile Location » `/infra/prod/Dockerfile`. Déploiements automatiques et previews désactivés : c'est la CI qui déclenche.

| Réglage | `web` | `clock` |
|---|---|---|
| Docker Build Stage Target | `web` | `clock` |
| Domaine | `https://france-chaleur-urbaine.beta.gouv.fr`, port exposé `3000`, sans redirection `www` | Aucun |
| Contrôle de santé de Coolify | Désactivé : celui du Dockerfile s'applique | Désactivé |
| Consistent Container Names | Désactivé, sinon pas de mise à jour progressive | **Activé** : l'ancienne clock est arrêtée avant la nouvelle, jamais deux en même temps |
| Port publié sur l'hôte | Aucun | Aucun |
| Source commit availability | « Available during build » : `SOURCE_COMMIT` désigne l'image à reprendre | Idem |
| Build secrets | **Désactivés** : activés, Coolify transmet aussi `SOURCE_COMMIT` comme secret, illisible par le `FROM` | Idem |
| Variables disponibles au build | `DATABASE_URL` seulement | Idem |
| Predefined network | Non connecté | Idem |

Puis les variables de « Variables », et les identifiants des deux applications dans les réglages du dépôt GitHub (`COOLIFY_PROD_WEB_UUID`, `COOLIFY_PROD_CLOCK_UUID`).

### Création de la base managée

L'instance a été créée avec les caractéristiques de « Base de données managée », rattachée au réseau privé `fcu-pn`, sans accès public. Ses réglages avancés sont en place depuis le 2026-12-10. Les cinq derniers ont été ajoutés ainsi, sans redémarrage :

```bash
scw rdb setting add instance-id=<identifiant de l'instance> region=fr-par \
  settings.0.name=random_page_cost settings.0.value=1.1 \
  settings.1.name=jit settings.1.value=off \
  settings.2.name=effective_io_concurrency settings.2.value=32 \
  settings.3.name=max_wal_size settings.3.value=4096 \
  settings.4.name=checkpoint_timeout settings.4.value=900
```

`scw rdb setting add` ajoute des réglages à ceux en place.

### Copie d'une base

[`copy-database.sh`](copy-database.sh) copie une base PostgreSQL dans une autre : dump de la source, restauration dans la cible, puis comparaison du nombre de lignes de chaque table. Il a servi à la migration et reste utilisable pour changer d'instance ou d'hébergeur. Il tourne sur toute machine qui joint les deux bases et dispose de Docker :

```bash
ssh fcu-preprod 'bash -s' < infra/copy-database.sh
```

Sa configuration est `/etc/fcu/copy-database.env` (`chmod 600`), ou le fichier passé en argument quand le script est lancé sur place. Elle contient les identifiants des deux bases : à supprimer une fois la copie faite.

```bash
SOURCE_DATABASE_URL='postgres://<utilisateur>:<mot de passe>@<hôte>:<port>/<base>?sslmode=require'
TARGET_DATABASE_URL='postgres://<utilisateur>:<mot de passe>@<hôte>:<port>/<base>?sslmode=require'
```

| Variable facultative | Défaut | Rôle |
|---|---|---|
| `IGNORED_EXTENSIONS` | Aucune | Extensions de la source que la cible ne propose pas et dont l'application ne se sert pas, séparées par des espaces. Exemple : `postgis_tiger_geocoder` |
| `JOBS` | 4 | Processus en parallèle du dump, chacun une connexion à la source, puis de la restauration |
| `WORK_DIR` | `/var/tmp/fcu-copy-database` | Répertoire du dump, supprimé à la fin. Il contient les données de la source telles quelles |

À savoir :

- **La source n'est que lue, et rien ne la fige.** Arrêter d'abord ce qui y écrit (application et clock) : sinon ce qui est écrit après le début du dump manque dans la cible, et la comparaison le signale.
- **La cible n'est jamais vidée** : une base qui contient déjà des tables est refusée. Pour rejouer, ou après une copie interrompue, la recréer vide.
- **Le script échoue** si la restauration signale une erreur ou si une table n'a pas le même nombre de lignes des deux côtés. Les erreurs sont toutes listées, la restauration allant au bout.
- Une extension de la source absente de la cible arrête le script avant le dump, sauf si elle figure dans `IGNORED_EXTENSIONS`.
- **Les versions de PostgreSQL peuvent différer** : les outils utilisés sont ceux de la plus récente des deux bases. Une cible plus ancienne que la source est acceptée avec un avertissement, PostgreSQL ne garantissant pas ce sens : ce que la cible ne connaît pas échoue et figure dans les erreurs.
- Tout est restauré au nom du rôle de l'URL cible, qui en devient propriétaire : les propriétaires et les droits de la source ne sont pas repris.
- Seules les tables de l'application sont copiées. Celles des extensions (les systèmes de coordonnées de PostGIS, par exemple) sont créées par l'extension de la cible, sans reprise des lignes de la source : l'application n'y écrit pas.

## Choix

| Choix | Raison |
|---|---|
| Image construite par la CI, pas par Coolify | Rien n'est déployé sans validation, une erreur de build apparaît sur la PR, et les serveurs n'ont pas à absorber les builds |
| Un seul job de CI | Le découpage en jobs parallèles ne faisait pas gagner de temps. L'ordre des étapes suffit à garantir qu'une image publiée est validée |
| Production en deux applications à un seul conteneur | Seul moyen d'obtenir une mise à jour progressive dans Coolify, qui arrête une application Compose avant de la redémarrer et y refuse les réplicas |
| Tag `<hash>-<environnement>` | L'image dépend de son environnement. Une image générique est écartée : Next.js résout au build la différence entre production et hors production (CSP, `noindex`, `robots.txt`) |
| Review apps déclenchées par la CI, pas par le webhook de Coolify | Au moment du webhook, l'image n'existe pas encore |
| Un Postgres partagé hors production, une base clonée par environnement | Un serveur Postgres par review app coûterait trop de mémoire. Le clone est instantané et ne duplique pas les données |
| Postgres 18 hors production | Seule version qui clone une base par SQL en partageant les blocs. La base managée est en 17, la version la plus récente que propose Scaleway |
| Image Postgres Debian, pas Alpine | Alpine (musl) trie le texte par octets, les lettres accentuées après `Z`. Même variante en local, dans la CI et sur les environnements |
| XFS avec reflink | btrfs se fragmente sous une charge de base de données, LVM thin et DBLab demandent des scripts ou un service de plus |
| Base modèle restaurée et anonymisée sur le serveur | Une seule restauration de 60 Go. Anonymiser ailleurs demanderait une seconde restauration. Un outil d'anonymisation au dump (Greenmask, PostgreSQL Anonymizer) doublerait les règles de `anonymize.ts` |
| Dump direct de la base de production, pas l'archive d'une sauvegarde | Le script ne dépend pas de l'hébergeur : seule l'adresse de la base change. En échange, le dump charge la production et y pose des verrous, et le serveur hors production détient les identifiants de la base de production, ceux de l'application |
| Un Mailpit partagé | Une seule interface à surveiller, une étiquette par environnement |
| Branche dans l'adresse d'une review app | Lisible. Le numéro de PR la garde unique |
| Identifiants de production pour les administrateurs | Tester facilement. La clé `ADMIN_MFA_ENCRYPTION_KEY` de production vit donc sur `fcu-preprod` |
| Pas de runner GitHub sur les serveurs | Dépôt public : une PR externe pourrait exécuter du code sur le serveur |

## Reste à faire

Production :

- Premier passage de `pnpm backup:prod` contre Scaleway : la création, l'export et le téléchargement de la sauvegarde n'ont été essayés que contre une CLI simulée.
- Envoi des source maps à Sentry au build.
- Notifications de déploiement : rien n'est en place.

Hors production :

- Planification du rafraîchissement de `fcu_template` (lancé à la main), et remise à zéro de la preprod à chaque rafraîchissement si on la souhaite.
- Build d'une PR qui a une branche publicodes : jamais constaté sur `fcu-preprod`.
