# Infrastructure : Scaleway + Coolify

La preprod et les review apps tournent sur un VPS Scaleway piloté par [Coolify](https://coolify.io). La production servie aux utilisateurs est encore sur Scalingo : sa mise en place sur Coolify est décrite dans « Production ».

Pendant la transition, Scalingo continue de déployer le staging et ses propres review apps (voir `.ai/context/deployment.md`).

## Workflow de développement

| Événement | Ce que fait la CI | Résultat |
|---|---|---|
| PR ouverte ou nouveau commit sur une PR | Valide, construit l'image, la publie, appelle Coolify | Review app sur `https://pr-<numéro>-<branche>.fcu.incubateur.ademe.dev`, avec sa propre base, ses migrations et sa clock |
| PR fermée ou fusionnée | Appelle Coolify | Review app supprimée |
| Push sur `dev` | Valide, construit l'image, la publie, appelle Coolify | Preprod redéployée sur `https://preprod.fcu.incubateur.ademe.dev` |
| Push sur `main` | Valide, construit l'image de production, la publie, appelle Coolify | Production déployée par Scalingo, et sur Coolify en parallèle tant que la bascule n'est pas faite |

À savoir :

- **Rien n'est déployé sans validation.** L'image est publiée par la dernière étape de la CI : un commit dont le lint, les tests ou le build échouent n'a pas d'image, donc Coolify ne peut pas le déployer.
- Une branche poussée sans PR n'est pas validée.
- Pas de review app pour une PR vers `main` (copie de la preprod), ni pour une PR venant d'un fork ou de Dependabot (pas d'accès aux secrets). Elles sont validées quand même.
- La PR affiche un bouton « View deployment » vers sa review app, qui répond une minute ou deux après son apparition. L'adresse figure aussi dans le résumé du passage de CI.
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
| [`refresh-template.sh`](refresh-template.sh) | Remplace la base modèle par une copie anonymisée de la production |
| [`cleanup-review-databases.sh`](cleanup-review-databases.sh) | Nettoyage des bases de PR fermées |
| [`copy-database.sh`](copy-database.sh) | Copie une base dans une autre, pour passer la production sur la base managée |
| [`../.github/workflows/ci.yml`](../.github/workflows/ci.yml) | Validation, image et déploiement |

Le `docker-compose.yml` à la racine du dépôt reste celui du développement local.

## Image et CI

**Une image par commit et par environnement**, publiée sous `ghcr.io/incubateur-ademe/france-chaleur-urbaine:<hash du commit>-<ENV_NAME>`.

- La même image sert au web, à la clock et aux migrations : seule la commande change. Elle contient Node 24, `gdal-bin`, `tippecanoe`, les dépendances, les sources et le résultat de `next build`, et tourne sous l'utilisateur `node`.
- Elle est construite pour un seul environnement : Next.js inscrit `NEXT_PUBLIC_SITE_URL` dans le code au build. Le Dockerfile y inscrit aussi `NEXTAUTH_URL` (même valeur) et `MAIL_USER` (l'étiquette Mailpit). D'où le nom de l'environnement dans le tag.
- Pas de tag mouvant (`latest`) : un tag ne change jamais de contenu, revenir en arrière consiste à redéployer un ancien commit.
- Sur une PR, la branche publicodes du même nom est utilisée si elle existe (`scripts/fetch-publicodes-branch.sh`).

**La CI est un seul job linéaire** : installation, audit, lint, migrations, tests (sur Postgres 16, la version de la production), build de l'image, publication, appel de Coolify. Le build de l'image est aussi le contrôle du build et des types. Trois caches le raccourcissent : dépendances pnpm, couches de l'image, cache de `next build`. Seule `dev` enregistre les deux derniers, les pull requests et `main` relisent les siens sans rien écrire.

Déploiement, par l'API de Coolify :

- **Preprod** : un appel, qui déploie le dernier commit de `dev`.
- **Review app** : trois appels, rejoués à chaque commit. Création de la preview sans la déployer, domaine `pr-<numéro>-<branche>` (Coolify ne sait nommer une preview que par son numéro), puis déploiement du commit.
- **Fermeture de la PR** : suppression de la preview.
- **Lien vers l'environnement** : après l'appel à Coolify, la CI enregistre un déploiement GitHub qui porte l'adresse de l'environnement (`review-app`, `preprod` ou `prod`). Il est retiré à la fermeture de la PR.

Réglages du dépôt GitHub :

| Nom | Type | Valeur |
|---|---|---|
| `ENVIRONMENTS_DOMAIN` | Variable | `fcu.incubateur.ademe.dev`. Vide : l'image est construite mais pas publiée |
| `COOLIFY_URL` | Variable | Adresse de Coolify. Vide : rien n'est déployé |
| `COOLIFY_PREPROD_UUID` | Variable | Identifiant de l'application FCU dans Coolify |
| `COOLIFY_TOKEN` | Secret | Jeton d'API Coolify avec droits d'écriture. Il équivaut à un accès root aux serveurs que Coolify pilote, celui de la production compris |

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
- **À ne pas saisir dans Coolify** : `SOURCE_COMMIT` et `SERVICE_NAME_WEB` (fournies par Coolify), `MAIL_USER` et `NEXTAUTH_URL` (dans l'image), `DATABASE_URL`, `SCW_SECRET_KEY`, `SCW_DEFAULT_PROJECT_ID`, `SCW_TEM_DOMAIN_ID`, `IS_REVIEW_APP`.
- Les `NEXT_PUBLIC_*` de mesure d'audience et de Sentry ne sont pas fournies au build : Matomo, PostHog et Sentry sont inactifs hors production.

Limites connues :

- **Pas de déploiement sans interruption**, ce qui est accepté hors production : Coolify arrête les anciens conteneurs puis démarre les nouveaux, soit quelques secondes de coupure. Si le démarrage échoue, l'environnement reste arrêté jusqu'au déploiement suivant.
- Une review app utilise le fichier Compose de `dev`, pas celui de sa PR.
- Rien ne limite le nombre de review apps ouvertes, alors que le serveur en tient environ quatre avec la preprod.

## Services partagés

### Postgres

Un seul serveur Postgres 18 avec PostGIS 3.7 ([`postgres.yml`](postgres.yml)), sans port publié : on s'y connecte par un tunnel SSH.

- **Une base par environnement, clonée par une instruction SQL** : `CREATE DATABASE … TEMPLATE fcu_template STRATEGY FILE_COPY`. Avec `file_copy_method=clone` sur XFS, le clone est instantané et ne consomme que ce qu'il modifie.
- **`fcu_template`** est la base modèle. Elle refuse toute connexion, parce qu'une session ouverte empêche de la cloner. Tant que les données de production n'y sont pas chargées (voir « Rafraîchissement de la base modèle »), elle ne contient que les extensions et ce sont les migrations qui construisent le schéma.
- **Un rôle `fcu`** possède toutes les bases et peut en créer. Il n'est pas superutilisateur : les extensions sont créées dans le modèle par [`postgres-init.sql`](postgres-init.sql).
- **La séparation entre environnements est une convention, pas une barrière** : tous utilisent le même rôle et le même mot de passe. Accepté tant que le serveur ne porte que du hors production.
- `max_connections=300` pour 9 environnements de 2 processus à 10 connexions.
- **Les réglages du planificateur, de la mémoire et des points de contrôle sont ceux de la base de production** (voir « Base de données managée ») : `random_page_cost`, `effective_cache_size`, `effective_io_concurrency`, `work_mem`, `maintenance_work_mem`, `max_parallel_workers`, `max_parallel_workers_per_gather`, `jit`, `max_wal_size`, `checkpoint_timeout`. Un plan de requête observé ici diffère de celui de la production par la version de PostgreSQL (18 ici, 17 en production) et par les données, pas par la configuration. `track_io_timing=on` s'y ajoute : le temps de lecture disque apparaît dans les plans relevés par `pnpm bench sql`.
- **Les administrateurs gardent dans le modèle leur e-mail, leur mot de passe et leur second facteur de production**, pour tester comme en production. Les autres comptes sont anonymisés et perdent leur mot de passe (`pnpm cli db:anonymize`).

### Nettoyage des bases des review apps

À la fermeture d'une PR, la CI supprime la review app dans Coolify, mais sa base reste dans Postgres. [`cleanup-review-databases.sh`](cleanup-review-databases.sh) supprime les bases dont le nom correspond exactement à `fcu_web-pr-<numéro>` et dont la PR est **explicitement fermée** dans GitHub (fusionnée ou non). Une PR ouverte, même inactive ou en brouillon, garde sa base. La preprod et les bases modèles sont exclues.

Le script tourne en root sur le serveur **hors production**, avec Bash, Docker, `curl`, `jq` et `flock`. Il utilise le conteneur Postgres local : aucun accès à la base n'est donné à la CI, aucun port n'est publié. L'API du dépôt public est consultée sans jeton, une fois par base et une seconde fois avant chaque suppression ; sa limite anonyme peut interrompre un gros nettoyage, auquel cas il faudra le reprendre après réinitialisation du quota.

Toutes les réponses GitHub sont validées avant la première suppression. Une erreur HTTP, une PR introuvable, un quota dépassé ou une réponse invalide arrête le script. L'état est revérifié juste avant chaque suppression pour conserver une PR rouverte entre-temps. Un échec pendant cette seconde passe arrête les suppressions restantes, sans annuler celles déjà faites. GitHub et Postgres ne partagent pas de transaction : éviter de rouvrir une PR pendant un nettoyage ; si sa base vient d'être supprimée, redéployer sa review app pour la recréer depuis le modèle.

La suppression ne force aucune déconnexion : si une session utilise encore une base, Postgres refuse et le script sort en erreur. Vérifier alors que Coolify a bien supprimé la review app. Un verrou empêche deux nettoyages simultanés.

```bash
ssh root@preprod.fcu.incubateur.ademe.dev 'bash -s --' < infra/cleanup-review-databases.sh
```

Installation de la tâche nocturne systemd : copier le script et les fichiers `fcu-cleanup-review-databases.service` et `fcu-cleanup-review-databases.timer` sur le serveur hors production, puis, sur ce serveur :

```bash
install --owner=root --group=root --mode=755 cleanup-review-databases.sh /usr/local/sbin/fcu-cleanup-review-databases
install --owner=root --group=root --mode=644 fcu-cleanup-review-databases.service fcu-cleanup-review-databases.timer /etc/systemd/system/
systemd-analyze verify /etc/systemd/system/fcu-cleanup-review-databases.service /etc/systemd/system/fcu-cleanup-review-databases.timer
systemctl daemon-reload
systemctl enable --now fcu-cleanup-review-databases.timer
systemctl list-timers fcu-cleanup-review-databases.timer
```

Le timer lance le nettoyage chaque nuit à 03 h 30, heure du serveur. Il ne rattrape pas une exécution manquée lorsque le serveur était arrêté. Activer le timer ne lance pas immédiatement le nettoyage. Les sorties et erreurs sont consultables avec `journalctl -u fcu-cleanup-review-databases.service`. Le conteneur est détecté comme dans `refresh-template.sh`. Les mises à jour du script doivent être recopiées dans `/usr/local/sbin/` ; après une modification des unités, lancer `systemctl daemon-reload` et `systemctl restart fcu-cleanup-review-databases.timer`. Si l'ancien cron a été installé, supprimer `/etc/cron.d/fcu-cleanup-review-databases` avant d'activer le timer pour éviter une double planification.

### Rafraîchissement de la base modèle

`fcu_template` est remplacée, à la demande, par une copie anonymisée de la production. Le script [`refresh-template.sh`](refresh-template.sh) tourne sur le serveur, en root, et lit lui-même la base de production :

```bash
ssh root@preprod.fcu.incubateur.ademe.dev 'bash -s' < infra/refresh-template.sh
```

Rien n'est installé sur le serveur, sauf sa configuration, `/etc/fcu/refresh-template.env`, réservée à root (`chmod 600`) :

```bash
SOURCE_DATABASE_URL='postgres://<utilisateur>:<mot de passe>@<hôte>:<port>/<base>?sslmode=require'
```

Changer d'hébergeur pour la production revient à changer cette adresse.

À mettre en place avant le premier lancement :

| Quoi | Comment |
|---|---|
| L'adresse de la base de production | Scalingo : celle de l'application, `scalingo --app france-chaleur-urbaine env-get SCALINGO_POSTGRESQL_URL`. Scaleway : celle de l'application avec `sslmode=require`, sans `sslrootcert` ni `sslmode=no-verify`, que `pg_dump` ne connaît pas |
| La base joignable depuis le serveur | Scalingo : « Force TLS » puis « Internet Access » dans les réglages de la base, à refermer ensuite. « Force TLS » refuse toute connexion sans TLS, celles de l'application comprises : vérifier d'abord qu'elle se connecte en TLS. Scaleway : IP du serveur dans les adresses autorisées, ou réseau privé |
| L'image de production | `<dernier commit de main>-prod`, publiée par la CI de `main` dès que `PRODUCTION_URL` est renseignée (voir « Production »), que le serveur doit pouvoir tirer de ghcr.io |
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
ssh root@preprod.fcu.incubateur.ademe.dev 'rm --recursive /mnt/fcu-data/postgres/refresh-template'
```

Pourquoi les deux `VACUUM` :

- Un `UPDATE` laisse l'ancienne version de chaque ligne dans les fichiers de la table, et un `VACUUM` simple ne l'efface pas. Sans `VACUUM FULL`, chaque clone embarquerait les données d'origine, invisibles en SQL mais lisibles dans les fichiers.
- Une restauration ne calcule pas les statistiques du planificateur et ne marque aucune page comme visible par tous. L'autovacuum ne le fera jamais : il n'entre pas dans une base qui refuse les connexions. Sans `VACUUM (FREEZE, ANALYZE)`, chaque clone démarre sans statistiques, et son premier `VACUUM` d'une table en réécrit toutes les pages, qu'il cesse alors de partager avec le modèle.

Ce qui change pour les environnements :

- **Une nouvelle review app** part des nouvelles données, puis joue les migrations de sa branche.
- **La preprod et les review apps déjà créées gardent leur base.** Pour repartir du modèle : supprimer la base, puis redéployer l'environnement dans Coolify (`db-init` la reclone, `migrate` rejoue les migrations).

  ```bash
  ssh root@preprod.fcu.incubateur.ademe.dev "docker exec <conteneur postgres> psql --username=postgres --command='DROP DATABASE fcu_preprod WITH (FORCE)'"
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
- **Une table sans règle d'anonymisation ne compile pas** (`AnonymizationReport` dans `anonymize.ts`). Une nouvelle colonne d'une table existante, ou une nouvelle clé dans les données d'un événement, n'est pas détectée : l'ajouter à `anonymize.ts` reste à la charge de la PR qui la crée.
- Les adresses, les fichiers déposés (`files`) et le contenu des tests d'éligibilité sont conservés tels quels.
- Toute erreur de `pg_dump` ou de `pg_restore` arrête le script, même bénigne. Une extension ignorée dont le schéma de l'application dépend fait échouer la restauration de ce qui en dépend.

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
| Postgres | Service « Docker Compose Empty », [`postgres.yml`](postgres.yml) collé dans la console | « Connect to predefined network ». Puis, une fois : `ssh root@preprod.fcu.incubateur.ademe.dev "docker exec --interactive <conteneur> psql --username=postgres --set=fcu_password='…'" < infra/postgres-init.sql` |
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

## Production

**En cours de mise en place.** La même instance Coolify pilote deux serveurs : celui du hors production, et un serveur réservé aux conteneurs `web` et `clock` de la production. Tant que la bascule n'est pas faite, la production servie aux utilisateurs reste celle de Scalingo.

| | Hors production | Production |
|---|---|---|
| Ressource Coolify | Une application Compose : `migrate`, `web`, `clock` | Deux applications à un seul conteneur, `web` et `clock`, construites depuis [`prod/Dockerfile`](prod/Dockerfile) |
| Mise à jour | Arrêt puis redémarrage, quelques secondes de coupure | Progressive pour `web` : le nouveau conteneur démarre à côté de l'ancien, qui n'est retiré qu'une fois le nouveau sain |
| Image | `<hash>-preprod`, construite sur `dev` | `<hash>-prod`, construite sur `main` avec l'URL de production |
| Migrations | Service `migrate` | Étape de pré-déploiement de [`prod/Dockerfile`](prod/Dockerfile), jouée avant tout remplacement de conteneur |
| Base | Postgres 18 en conteneur, une base clonée par environnement | PostgreSQL managé Scaleway |
| E-mails | Mailpit | Scaleway Transactional Email, en SMTP |

Coolify ne sait remplacer sans interruption qu'une application à un seul conteneur : c'est la raison des deux applications. [`prod/Dockerfile`](prod/Dockerfile) ne construit pas l'application : il reprend l'image publiée par la CI pour le commit déployé, joue les migrations, puis fixe le rôle du conteneur.

À savoir :

- **Les migrations sont une étape du build**, avec le code de la nouvelle version, pendant que les conteneurs de la précédente tournent encore. Si elles échouent, le déploiement échoue et rien n'est remplacé, ni `web` ni `clock`. La commande de pré-déploiement de Coolify ne convient pas : elle s'exécute dans le conteneur de l'ancienne version.
- **Une migration doit rester compatible avec le code de la version précédente**, qui sert encore pendant et juste après.
- Redéployer le même commit ne rejoue pas les migrations, l'étape étant en cache. Après une restauration de la base, forcer un build sans cache.
- **Une seule instance `web`** pour l'instant. La seconde, permanente, reste à mettre en place sur le serveur de production.
- **Jusqu'à la bascule**, `CLOCK_CRONS_ENABLE=false` : avec une copie des données réelles, les crons enverraient les relances aux utilisateurs en double de Scalingo.

### Configuration dans Coolify

Les deux applications se créent sur le serveur de production, comme celle de la preprod : « + New », puis la source git du dépôt, et non la ressource « Dockerfile », qui attend un Dockerfile collé, sans dépôt ni commit. Branche `main`, build pack « Dockerfile », « Base Directory » `/`, « Dockerfile Location » `/infra/prod/Dockerfile`. Déploiements automatiques et previews désactivés : c'est la CI qui déclenche.

| Réglage | `web` | `clock` |
|---|---|---|
| Docker Build Stage Target | `web` | `clock` |
| Domaine | `https://prod.fcu.incubateur.ademe.dev`, port exposé `3000`, sans redirection `www` | Aucun |
| Contrôle de santé de Coolify | Désactivé : celui du Dockerfile s'applique | Désactivé |
| Consistent Container Names | Désactivé, sinon pas de mise à jour progressive | **Activé** : l'ancienne clock est arrêtée avant la nouvelle, jamais deux en même temps |
| Port publié sur l'hôte | Aucun | Aucun |
| Source commit availability | « Available during build » : `SOURCE_COMMIT` désigne l'image à reprendre | Idem |
| Build secrets | **Désactivés** : activés, Coolify transmet aussi `SOURCE_COMMIT` comme secret, illisible par le `FROM` | Idem |
| Variables disponibles au build | `DATABASE_URL` seulement, pour les migrations. Toutes les autres : à l'exécution uniquement, sinon elles entrent dans l'historique de l'image | Idem |
| Predefined network | Non connecté | Idem |

Variables, communes aux deux applications :

| Variable | Valeur |
|---|---|
| `APP` | `france-chaleur-urbaine` : étiquette des métriques, et rend le second facteur des administrateurs obligatoire |
| `DATABASE_URL` | Adresse privée de la base managée, avec `?sslmode=verify-full&sslrootcert=<certificat de l'instance>`, ou à défaut `?sslmode=no-verify` |
| `DATABASE_POOL_MAX` | Trois processus pendant une mise à jour : leur total doit rester sous le `max_connections` de l'offre |
| `MAIL_HOST`, `MAIL_PORT` | `smtp.tem.scaleway.com`, `587` |
| `MAIL_USER`, `MAIL_PASS` | Identifiant du projet Scaleway, et clé secrète d'API autorisée sur Transactional Email |
| `SCW_DEFAULT_PROJECT_ID`, `SCW_SECRET_KEY` | Mêmes identifiants que `MAIL_USER` et `MAIL_PASS`, pour le suivi de délivrabilité |
| `SCW_TEM_DOMAIN_ID` | Identifiant du domaine d'expédition TEM validé, rattaché à ce projet (région `fr-par`) |
| `SCW_TEM_ALLOW_WRITES` | `false` jusqu'à la bascule, puis `true` uniquement en production pour permettre le déblocage des destinataires |
| `NEXTAUTH_SECRET` | Celui de la production Scalingo, pour ne déconnecter personne à la bascule |
| `ADMIN_MFA_ENCRYPTION_KEY` | Celle de la production |
| `CLOCK_CRONS_ENABLE` | `false` jusqu'à la bascule |
| `NEXT_PUBLIC_SENTRY_DSN` | Celui de la production : la clock le lit au démarrage, pas dans l'image |
| Autres | Reprises de la production Scalingo : `MATOMO_TOKEN`, `METRICS_AUTH_TOKEN`, `GRIST_API_KEY`, `DATA_GOUV_FR_*`, `ADEME_CONNECT_*`. `GRIST_ALLOW_WRITES` seulement à la bascule |

Pour la liste locale d’exclusion des emails, appliquer la migration `20261216120000_email_delivery_events` au déploiement, puis configurer `SCW_SECRET_KEY`, `SCW_DEFAULT_PROJECT_ID` et `SCW_TEM_DOMAIN_ID` dans le conteneur applicatif de production (par exemple la clock). Les mêmes variables sur le web permettent le diagnostic et le déblocage par les admins. Le contrôle avant SMTP utilise la base partagée, sans appel API par envoi. Référence&nbsp;: [liste des emails et indicateurs de rejet](https://www.scaleway.com/en/developers/api/transactional-email/emails).

La collecte est lancée par **systemd sur le serveur de production**, indépendamment des crons applicatifs&nbsp;: [`fcu-email-delivery.timer`](fcu-email-delivery.timer) active [`fcu-email-delivery.service`](fcu-email-delivery.service) chaque jour à 7h00, heure de Paris. `Persistent=true` rattrape un passage manqué pendant l’arrêt du serveur. L’horaire est défini uniquement dans `OnCalendar` du timer. Les sorties et erreurs vont dans journald. Le service ne lance pas une seconde instance tant que la précédente tourne, et un verrou protège aussi les lancements directs du script.

Le service appelle [`collect-email-delivery-failures.sh`](collect-email-delivery-failures.sh), qui sélectionne le conteneur en cours avec un filtre Docker stable, puis exécute `pnpm exec tsx src/modules/email/server/collect-delivery-failures.ts` dans `/app`. Le script refuse zéro ou plusieurs conteneurs correspondants&nbsp;: il ne choisit jamais arbitrairement une instance pendant un déploiement. Les identifiants restent dans le conteneur, aucun secret applicatif n’est copié sur l’hôte. L’entrée ponctuelle n’utilise pas la CLI interactive générale et ferme la connexion à la base après exécution. Une configuration TEM manquante ou une erreur API produit un échec du service.

Installation, après déploiement de l’image contenant cette entrée ponctuelle&nbsp;: copier les trois fichiers `collect-email-delivery-failures.sh`, `fcu-email-delivery.service` et `fcu-email-delivery.timer` sur le serveur de production, puis exécuter en root depuis leur dossier&nbsp;:

```bash
install --owner=root --group=root --mode=755 collect-email-delivery-failures.sh /usr/local/sbin/fcu-collect-email-delivery-failures
install --owner=root --group=root --mode=644 fcu-email-delivery.service fcu-email-delivery.timer /etc/systemd/system/
install --directory --owner=root --group=root --mode=700 /etc/fcu
```

Créer `/etc/fcu/email-delivery.env` (root, mode `600`) avec un filtre qui correspond **uniquement à l’application de production sélectionnée**, par exemple `EMAIL_DELIVERY_CONTAINER_FILTER=label=coolify.applicationId=<identifiant-de-l-application-clock>`. Relever la clé et sa valeur dans les labels du conteneur avec `docker inspect --format '{{json .Config.Labels}}' <conteneur>`, sans afficher son environnement. L’identifiant du label est celui réellement présent dans Docker, pas nécessairement l’UUID de l’interface Coolify. Vérifier qu’un seul identifiant ressort avec `docker ps --quiet --filter status=running --filter 'label=coolify.applicationId=<identifiant>'`, puis activer le timer&nbsp;:

```bash
systemd-analyze verify /etc/systemd/system/fcu-email-delivery.service /etc/systemd/system/fcu-email-delivery.timer
systemctl daemon-reload
systemctl enable --now fcu-email-delivery.timer
systemctl list-timers fcu-email-delivery.timer
```

Contrôle du dernier passage et lancement manuel&nbsp;:

```bash
journalctl --unit=fcu-email-delivery.service --since=today
systemctl start fcu-email-delivery.service
```

Un lancement manuel applique réellement les exclusions. Installer le timer uniquement sur le serveur de production. Aucun webhook ni abonnement Topics and Events n’est utilisé. Les mises à jour des fichiers d’infrastructure doivent être recopiées sur le serveur, suivies de `systemctl daemon-reload` et `systemctl restart fcu-email-delivery.timer`&nbsp;; le code applicatif utilisé est celui du conteneur déployé.

La collecte ajoute des exclusions permanentes et ne retire jamais les anciennes. Elle relit l’historique encore conservé par le fournisseur pour détecter les échecs tardifs et reprendre après une indisponibilité. Les identifiants des emails déjà traités sont conservés dans `email_delivery_events`&nbsp;: un déblocage explicite reste valable lors des passages suivants pour ce même incident. Surveiller les échecs du service dans journald et le statut du timer&nbsp;; une indisponibilité allonge le délai de détection. Après un échec, corriger la cause et relancer le service, ou attendre le prochain passage quotidien. Les incidents sortis de la conservation Scaleway ne peuvent pas être repris.

Le serveur de production construit lui-même l'image finale : il doit être connecté à ghcr.io (`docker login`), et l'enregistrement DNS du domaine doit pointer sur lui, pas sur le serveur du hors production que désigne le DNS générique.

Côté Scaleway : la base est rattachée au réseau privé du serveur de production, sans accès public. Le domaine d'expédition `france-chaleur-urbaine.beta.gouv.fr` doit être validé dans Transactional Email (SPF, DKIM), et les ports SMTP ouverts sur le serveur, fermés par défaut. Sur `fcu-app`, les sorties SMTP sont autorisées dans le groupe `fcu-app-sg` (`disable-default-rules=true`, règles entrantes conservées). L’authentification TEM avec STARTTLS sur le port 587 a été vérifiée depuis le conteneur web, sans envoi de message.

Réglages du dépôt GitHub :

| Nom | Type | Valeur |
|---|---|---|
| `PRODUCTION_URL` | Variable | `https://prod.fcu.incubateur.ademe.dev`, puis l'adresse définitive à la bascule. Vide : `main` ne publie rien |
| `PRODUCTION_BUILD_ENV` | Variable | Les `NEXT_PUBLIC_*` de la production (Matomo, PostHog, Google Tag Manager, Sentry), une ligne `CLÉ=valeur` chacune. À laisser vide avant la bascule |
| `COOLIFY_PROD_WEB_UUID`, `COOLIFY_PROD_CLOCK_UUID` | Variables | Identifiants des deux applications. Vides : rien n'est déployé |

`COOLIFY_URL` et `COOLIFY_TOKEN` sont ceux du hors production : un jeton Coolify vaut pour toute l'instance, donc pour les deux serveurs.

L'URL étant inscrite au build, l'image du domaine provisoire n'est pas celle de la production : elle garde l'en-tête `noindex` et une CSP hors production. La bascule consiste à changer `PRODUCTION_URL` et le domaine de `web`, puis à repousser `main`.

### Base de données managée

Instance Scaleway `fcu-pg-prod` (région `fr-par`), créée ainsi :

| Caractéristique | Valeur |
|---|---|
| Moteur | PostgreSQL 17, la version la plus récente proposée par Scaleway (pas de 18) |
| Offre | `db-pop2-2c-8g` : 2 vCPU, 8 Go |
| Stockage | Block Storage `sbs_15k`, 100 Go |
| Haute disponibilité | Non : une seule instance |
| Accès | Réseau privé du serveur de production uniquement, aucun accès public |
| Sauvegardes automatiques | Toutes les 24 heures, conservées 7 jours, dans la même région |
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
| `jit` | off | on | La compilation à la volée coûtait 2 s par liste de demandes (mesuré sur la production Scalingo : 2,2 s avec, 0,37 s sans) |
| `effective_io_concurrency` | 32 | 1 | Lectures anticipées sur un stockage réseau. 32 est le maximum accepté par Scaleway |
| `max_wal_size` | 4096 (Mo) | 1024 | Moins de points de contrôle forcés pendant les gros chargements (import de tuiles, tests d'adresses en masse), chacun étant un pic d'écritures disque |
| `checkpoint_timeout` | 900 (s) | 30 | Un point de contrôle toutes les 15 minutes au plus tard. Avec `max_wal_size`, le prix est un redémarrage plus long après un crash : plus de journal à rejouer |

Tous sont en place depuis le 2026-12-10. Les cinq derniers ont été ajoutés ainsi, sans redémarrage :

```bash
scw rdb setting add instance-id=<identifiant de l'instance> region=fr-par \
  settings.0.name=random_page_cost settings.0.value=1.1 \
  settings.1.name=jit settings.1.value=off \
  settings.2.name=effective_io_concurrency settings.2.value=32 \
  settings.3.name=max_wal_size settings.3.value=4096 \
  settings.4.name=checkpoint_timeout settings.4.value=900

# Réglages en place, et réglages qu'accepte le moteur avec leurs bornes
scw rdb instance get <identifiant de l'instance> region=fr-par -o json | jq .settings
scw rdb engine settings name=PostgreSQL version=17
```

`scw rdb setting add` ajoute des réglages à ceux en place. `scw rdb instance list` donne l'identifiant de l'instance.

### Copie de la base

[`copy-database.sh`](copy-database.sh) copie une base PostgreSQL dans une autre : dump de la source, restauration dans la cible, puis comparaison du nombre de lignes de chaque table. Il tourne sur toute machine qui joint les deux bases et dispose de Docker, le serveur de production en premier lieu :

```bash
ssh root@<serveur de production> 'bash -s' < infra/copy-database.sh
```

Sa configuration est `/etc/fcu/copy-database.env` (`chmod 600`), ou le fichier passé en argument quand le script est lancé sur place :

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

- **La source n'est que lue, et rien ne la fige.** Pour la bascule, arrêter d'abord ce qui y écrit (application et clock) : sinon ce qui est écrit après le début du dump manque dans la cible, et la comparaison le signale.
- **La cible n'est jamais vidée** : une base qui contient déjà des tables est refusée. Pour rejouer, ou après une copie interrompue, la recréer vide.
- **Le script échoue** si la restauration signale une erreur ou si une table n'a pas le même nombre de lignes des deux côtés. Les erreurs sont toutes listées, la restauration allant au bout.
- Une extension de la source absente de la cible arrête le script avant le dump, sauf si elle figure dans `IGNORED_EXTENSIONS`.
- **Les versions de PostgreSQL peuvent différer** : les outils utilisés sont ceux de la plus récente des deux bases. Une cible plus ancienne que la source est acceptée avec un avertissement, PostgreSQL ne garantissant pas ce sens : ce que la cible ne connaît pas échoue et figure dans les erreurs.
- Tout est restauré au nom du rôle de l'URL cible, qui en devient propriétaire : les propriétaires et les droits de la source ne sont pas repris.
- Seules les tables de l'application sont copiées. Celles des extensions (les systèmes de coordonnées de PostGIS, par exemple) sont créées par l'extension de la cible, sans reprise des lignes de la source : l'application n'y écrit pas.
- Pour une source chez Scalingo, la base doit être joignable depuis la machine (voir « Rafraîchissement de la base modèle »).

### À valider avant la bascule

Ce montage repose sur la documentation de Coolify, pas sur un essai. Il se répète sans toucher à `main` : une application sur la branche `dev`, cible `web`, avec la variable de build `IMAGE_ENVIRONMENT=preprod` et la base de la preprod. Ou, avant toute fusion, sur la branche d'une PR, avec `IMAGE_ENVIRONMENT=web-pr-<numéro>` et la base de sa review app.

1. `SOURCE_COMMIT` arrive bien au build de [`prod/Dockerfile`](prod/Dockerfile), `DATABASE_URL` aussi, et la base est joignable pendant le build.
2. Le journal de déploiement de `web` affiche « Rolling update started », « New container is healthy », « Rolling update completed ».
3. Aucune requête perdue pendant un déploiement :

   ```bash
   while true; do curl --silent --output /dev/null --max-time 2 --write-out '%{http_code}\n' https://prod.fcu.incubateur.ademe.dev/api/health; sleep 0.2; done | uniq --count
   ```

4. La clock est bien arrêtée avant le démarrage de la nouvelle.
5. Connexion à la base managée avec vérification du certificat. La base est en PostgreSQL 17, Scaleway ne proposant pas la 18 : les plans de requête sont à contrôler sur cette version avec `pnpm bench sql`, la preprod (18) et la production Scalingo (16) n'en étant pas représentatives.
6. Envoi d'un e-mail par Scaleway depuis le serveur.
7. Copie de la production vers la base managée par [`copy-database.sh`](copy-database.sh), qui n'a tourné qu'en local, entre deux Postgres en conteneur : durée et espace à volumétrie réelle, extensions que Scaleway propose, erreurs de restauration propres à un rôle sans droits de superutilisateur.

Restent hors de ce périmètre : l'envoi des source maps à Sentry au build, la planification du rafraîchissement de `fcu_template` depuis la production (lancé à la main, voir « Rafraîchissement de la base modèle »), et l'environnement « publicodes dev », encore sur Scalingo.

## Choix

| Choix | Raison |
|---|---|
| Image construite par la CI, pas par Coolify | Rien n'est déployé sans validation, une erreur de build apparaît sur la PR, et le serveur n'a pas à absorber les builds |
| Un seul job de CI | Le découpage en jobs parallèles ne faisait pas gagner de temps. L'ordre des étapes suffit à garantir qu'une image publiée est validée |
| Production en deux applications à un seul conteneur | Seul moyen d'obtenir une mise à jour progressive dans Coolify, qui arrête une application Compose avant de la redémarrer et y refuse les réplicas |
| Tag `<hash>-<environnement>` | L'image dépend de son environnement. Une image générique est écartée : Next.js résout au build la différence entre production et hors production (CSP, `noindex`, `robots.txt`) |
| Review apps déclenchées par la CI, pas par le webhook de Coolify | Au moment du webhook, l'image n'existe pas encore |
| Un Postgres partagé, une base clonée par environnement | Un serveur Postgres par review app coûterait trop de mémoire. Le clone est instantané et ne duplique pas les données |
| Postgres 18 | Seule version qui clone une base par SQL en partageant les blocs. La production reste en 16 jusqu'à sa migration, d'où les tests de la CI en 16 |
| Image Postgres Debian, pas Alpine | Alpine (musl) trie le texte par octets, les lettres accentuées après `Z`. Même variante en local, dans la CI et sur les environnements |
| XFS avec reflink | btrfs se fragmente sous une charge de base de données, LVM thin et DBLab demandent des scripts ou un service de plus |
| Base modèle restaurée et anonymisée sur le serveur | Une seule restauration de 60 Go. Anonymiser ailleurs demanderait une seconde restauration. Un outil d'anonymisation au dump (Greenmask, PostgreSQL Anonymizer) doublerait les règles de `anonymize.ts` |
| Dump direct de la base de production, pas l'archive d'une sauvegarde | Le même script pour Scalingo puis Scaleway : seule l'adresse de la base change. En échange, le dump charge la production et y pose des verrous, et le serveur hors production détient les identifiants de la base de production, ceux de l'application |
| Un Mailpit partagé | Une seule interface à surveiller, une étiquette par environnement |
| Branche dans l'adresse d'une review app | Lisible. Le numéro de PR la garde unique |
| Identifiants de production pour les administrateurs | Tester facilement. La clé `ADMIN_MFA_ENCRYPTION_KEY` de production vit donc sur ce serveur |
| Pas de runner GitHub sur le VPS | Dépôt public : une PR externe pourrait exécuter du code sur le serveur |

## Reste à faire

- Installation et activation du nettoyage nocturne des bases de PR fermées sur le serveur hors production (voir « Nettoyage des bases des review apps »). Le script et le fichier cron sont prêts dans le dépôt.

- Premier rafraîchissement de la base modèle sur le serveur : le premier essai s'est arrêté sur l'extension `postgis_tiger_geocoder`, absente de l'image Postgres, ignorée depuis. La suite n'a tourné qu'en local (Postgres 16 vers Postgres 18, base de développement sans les grosses tables, avec les extensions de la production). À valider : les autres erreurs que `pg_restore` peut rencontrer sur la vraie base, la durée et l'espace consommé à volumétrie réelle.
- Planification du rafraîchissement (script copié sur le serveur et lancé par cron), et remise à zéro de la preprod à chaque rafraîchissement si on la souhaite.
- À valider sur le serveur : premier passage du workflow en un seul job et du tag `<hash>-<ENV_NAME>`, suppression d'une review app à la fermeture de sa PR, clonage sans copie sur le volume Block Storage, build d'une PR qui a une branche publicodes.
