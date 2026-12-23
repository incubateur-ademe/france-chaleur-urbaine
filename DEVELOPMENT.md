# Développement

## Procédure de mise à jour des statistiques mensuelles

Chaque mois, il est nécessaire de mettre à jour manuellement les données utilisées pour la page [/stats](https://france-chaleur-urbaine.beta.gouv.fr/stats).
Pour ce faire, il faut récupérer les tables à jour en local puis lancer un script

- Récupérer les données à jour des réseaux et demandes. (A noter, que no-contraints évite de récupérer tout ce qui est lié aux demandes, mais pourra provoquer des incohérences dans la BDD future)
```sh
pnpm cli db:copy prod local --no-constraints reseaux_de_chaleur reseaux_de_froid zone_de_developpement_prioritaire zones_et_reseaux_en_construction demands
```
- Lancer le script pour mettre à jour le fichier `src/data/statistics.ts`.
```sh
pnpm cli stats:refresh
```
- Vérifier que les chiffres semblent cohérents et en légère augmentation.
- Commiter et pousser le fichier sur dev et main.


## API

Un schéma OpenAPI a été initialisé manuellement en yaml à partir du [Swagger Editor](https://editor-next.swagger.io/), et est référencé depuis la [plateforme data.gouv.fr](https://www.data.gouv.fr/fr/dataservices/api-france-chaleur-urbaine/).
Il se trouve dans `public/openapi-schema.yaml`.

Voici les routes publiques qui y sont présentes :
- GET /api/v1/eligibility : tester l'éligibilité d'un point géographique
- GET /api/v1/networks : télécharger les réseaux de chaleur


## Intégration bibliothèque DSFR

L'intégration du DSFR ne semble pas complète et certaines icônes sont introuvables, notamment les checkbox des tags.

```sh
mkdir -p public/icons/system
cp -a node_modules/@gouvfr/dsfr/dist/icons/system/checkbox-circle-line.svg public/icons/system/checkbox-circle-line.svg
```

## Utilitaires de manipulation géographique

Afin de pouvoir lancer les commandes de manipulation de fichier géographiques, nous avons besoin de `ogr2ogr` / `ogrinfo` qui sont fournis par [GDAL](https://gdal.org/en/stable/download.html) et de [tippecanoe](https://github.com/felt/tippecanoe), installés nativement (ex. `brew install gdal tippecanoe` ou `apt install gdal-bin` + tippecanoe compilé depuis les sources).

Les environnements déployés les reçoivent de l'image Docker ([`infra/Dockerfile`](infra/Dockerfile)).

## Ajout d'utilisateurs de test

Pour créer des utilisateurs de chaque rôle :
```sh
pnpm cli users:add admin@fcu.local 'MON MDP SECURE' admin
pnpm cli users:add professionnel@fcu.local 'MON MDP SECURE' professionnel
pnpm cli users:add gestionnaire@fcu.local 'MON MDP SECURE' gestionnaire ENGIE_2407C,ENGIE_2305C,ENGIE_7615C,ENGIE_6105C
```
