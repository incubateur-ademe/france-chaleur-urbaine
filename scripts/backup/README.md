# Sauvegarde hors hébergeur de la production

Copie manuelle et chiffrée de la production sur un stockage personnel (règle 3-2-1), en complément des sauvegardes
automatiques de Scaleway, qui sont des instantanés du volume gardés 7 jours dans la même région et ne sortent pas de
Scaleway. Lancée de temps en temps, sans rétention automatique.

La base vient d'une sauvegarde logique que le script crée sur l'instance managée (`fcu_prod` sur `fcu-pg-prod`), puis
exporte et télécharge. La base reste en service pendant sa création. Scaleway garde cette sauvegarde 7 jours : un run
relancé dans les 24 heures la reprend au lieu d'en créer une autre.

## Prérequis

- CLI [`scw`](https://www.scaleway.com/en/cli/) configurée sur le poste (`scw init`), avec une clé d'API autorisée sur
  les bases managées du projet : lecture, création et export de sauvegardes. Aucun secret Scaleway n'est écrit dans
  `scripts/backup/.env` ; `FCU_BACKUP_SCW_PROFILE` choisit un autre profil que celui par défaut
- [`age`](https://age-encryption.org) (`mise use -g age` ou `apt install age`), `curl`, `jq`, `git`
- Une paire de clés age (voir ci-dessous)
- `scripts/backup/.env` créé depuis `.env.example` (chemin cible, clé publique, clé API Grist, accès à Coolify)
- Pour les variables d'environnement de la production : un jeton d'API Coolify avec la permission `read:sensitive`,
  créé par un administrateur de l'équipe Coolify, et les identifiants des applications `web` et `clock` (ceux des
  variables `COOLIFY_PROD_WEB_UUID` et `COOLIFY_PROD_CLOCK_UUID` du dépôt GitHub). Sans eux, le script le signale et
  continue : ces variables ne sont alors sauvegardées nulle part ailleurs que dans Coolify

## Générer la clé de chiffrement (une seule fois)

```bash
age-keygen
```

La commande affiche deux lignes, et rien n'est écrit sur disque :

```
# public key: ageXXXXXXXXXXXXXXXXXXXXXXXXXXXX
AGE-SECRET-KEY-XXXXXXXXXXXXXXXXXXXXXXXXXXX
```

1. **Clé publique** (`age1…`) : à copier dans `scripts/backup/.env` (`FCU_BACKUP_AGE_PUBLIC_KEY`). Elle ne sert qu'à chiffrer et n'est pas secrète.
2. **Clé secrète** (`AGE-SECRET-KEY-1…`) : à enregistrer dans un gestionnaire de mots de passe, avec la clé publique à côté pour les retrouver ensemble. Elle ne sert qu'à déchiffrer, elle n'est jamais écrite sur le poste ni dans le dépôt. **Sans elle, aucune sauvegarde n'est déchiffrable.**
3. Fermer le terminal (ou `clear`) une fois la clé enregistrée.

Vérifier que la clé secrète enregistrée correspond bien à la clé publique configurée :

```bash
age-keygen -y <(read -rs -p 'Clé secrète : ' k; echo >&2; printf '%s\n' "$k")
```

Changer de clé plus tard revient à relancer `age-keygen` et mettre à jour `.env` : les sauvegardes déjà faites restent déchiffrables avec l'ancienne clé secrète, à conserver.

## Sauvegarder

```bash
pnpm backup:prod
```

Aucun secret n'est demandé : le chiffrement n'utilise que la clé publique. Un dossier `<date>_<heure>` est créé dans `FCU_BACKUP_DIR` avec :

| Fichier | Contenu |
|---------|---------|
| `db-<id>.dump.age` | Sauvegarde logique de la base exportée par Scaleway (à restaurer avec `pg_restore`), chiffrée en flux : aucun clair sur disque |
| `hebergement-meta.tar.age` | Description de l'instance managée et ses réglages, liste des sauvegardes et des instantanés, hash git déployé, variables d'environnement des applications Coolify (JSON) |
| `grist-<workspace>-<doc>-<id>.grist.age` | Fichier `.grist` complet (SQLite) de chaque doc des workspaces de l'organisation Grist, réimportable dans Grist |
| `repo.bundle.age` | `git bundle` du dépôt, toutes branches et tags (`git clone repo.bundle`) |
| `*.sha256` | Empreinte de chaque fichier chiffré, pour vérifier l'intégrité sans déchiffrer |
| `manifest.json` | En clair : date, id et date de la sauvegarde Scaleway, hash déployé, docs Grist, empreintes |

Run interrompu : `pnpm backup:prod <dossier-du-run>`, dans les 24 heures, reprend dans ce dossier et ne refait pas les fichiers déjà complets
(un fichier n'est renommé sans `.part` qu'à la fin de son écriture). Ne pas modifier le script pendant qu'un run tourne.

## Déchiffrer

```bash
pnpm backup:decrypt <dossier-sauvegarde> <dossier-destination>
```

Vérifie les empreintes puis déchiffre tous les fichiers vers la destination (à choisir sur un disque local, pas sur le stockage de sauvegarde).
La clé secrète est demandée au prompt et ne touche jamais le disque ; `FCU_BACKUP_AGE_IDENTITY_FILE=<fichier>` pour la lire depuis un fichier.
À la main : `age -d -i cle.txt fichier.age > fichier`.

Restauration de la base : extraire l'archive puis `pg_restore` (voir `docker-compose.yml` pour l'image Docker PostGIS utilisée dans le projet).
