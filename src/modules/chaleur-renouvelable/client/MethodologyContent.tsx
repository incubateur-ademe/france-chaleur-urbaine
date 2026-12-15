import Image from '@/components/ui/Image';
import { businessRules } from '@/modules/app/business-rules';

/**
 * Shared methodology copy for the standalone page and the results dialog.
 */
export function MethodologyContent() {
  return (
    <>
      <h2>1. Pourquoi un simulateur pour le chauffage écologique&nbsp;?</h2>
      <p>
        Changer de système de chauffage est un projet complexe&nbsp;:{' '}
        <strong>coût, aides financières, économies réalisables, durée des travaux, confort, réglementation…</strong> Autant de questions qui
        peuvent freiner votre décision. Pourtant, des solutions écologiques (énergies renouvelables, dites “ENR”) existent pour presque tous
        les logements.
      </p>
      <p>
        Aujourd’hui, un accompagnement neutre et gratuit est proposé par les <strong>espaces France Rénov’</strong>, mais beaucoup de
        propriétaires ne savent pas vers qui se tourner en amont. <strong>Ce simulateur se positionne comme une première étape</strong>
        &nbsp;: il vous donne une estimation personnalisée, technique et chiffrée, pour vous aider à vous projeter et à préparer votre
        projet avant de contacter des professionnels.
      </p>
      <p>
        <strong>Objectif</strong>&nbsp;: Vous montrer quelles solutions ENR pourraient être adaptées à votre logement, et vous aider à
        passer à l’action en vous outillant d’informations claires.
      </p>
      <hr />
      <h2>2. Comment fonctionne le simulateur&nbsp;? 3 questions pour des réponses sur mesure</h2>
      <p>
        Le simulateur vous pose <strong>3 questions simples</strong> pour affiner ses propositions&nbsp;:
        <ol>
          <li>
            <strong>Votre adresse</strong>&nbsp;: Pour connaître les contraintes locales (distance au réseau de chaleur, réglementation,
            etc.).
          </li>
          <li>
            <strong>Votre type de bâtiment</strong>&nbsp;:
            <ul className="fr-my-0">
              <li>Immeuble à chauffage collectif</li>
              <li>Immeuble à chauffage individuel</li>
              <li>Maison individuelle</li>
            </ul>
          </li>
          <li>
            <strong>Votre espace extérieur disponible</strong>&nbsp;: Jardin, cour, balcon, terrasse…
          </li>
        </ol>
      </p>
      <p>
        À partir de ces informations, le simulateur&nbsp;:
        <ul>
          <li>
            <strong>Exclut les solutions incompatibles</strong> (ex.&nbsp;: pas de pompe à chaleur sans espace extérieur).
          </li>
          <li>
            <strong>Classe les solutions par ordre de pertinence</strong>, en suivant les recommandations de l’ADEME et la logique “ENR
            choix”.
          </li>
          <li>
            <strong>Estime le coût d’installation, les économies réalisables et le gain sur votre DPE</strong>.
          </li>
        </ul>
      </p>
      <hr />
      <h2>3. Quelles données sont utilisées pour personnaliser les résultats&nbsp;?</h2>
      <p>
        À partir de l’adresse du bâtiment, le simulateur interroge automatiquement deux bases de données officielles pour récupérer des
        informations utiles.
        <ul>
          <li>
            La première (API FCU) détermine l’éligibilité au réseau de chaleur selon la proximité et les périmètres de raccordement. Le
            simulateur exige aussi une distance strictement inférieure à {businessRules.fcrHeatNetworkMaxDistanceMeters.display}. Au-delà de
            cette distance, le bâtiment est considéré comme trop éloigné d’un réseau de chaleur.
          </li>
          <li>
            La seconde (API Bat-ENR) fournit des informations sur les contraintes environnementales de la parcelle&nbsp;: zonages de
            géothermie de minime importance (GMI) sur nappe et sur sondes, existence d’un plan de protection de l’atmosphère, ou encore
            présence de contraintes patrimoniales.
          </li>
        </ul>
      </p>
      <p>
        Ces résultats sont donnés à titre indicatif et à confirmer par un expert. Les données permettent d’estimer si votre bâtiment
        pourrait être adapté à la géothermie, sans garantir la faisabilité du projet&nbsp;:
      </p>
      <ul>
        <li>Zone GMI verte&nbsp;: forage soumis à une simple déclaration — critère favorable.</li>
        <li>Zone GMI orange&nbsp;: forage conditionné à l’avis d’un géologue agréé — critère contraignant.</li>
        <li>Zone GMI rouge&nbsp;: risques géologiques élevés — critère défavorable pour la technique concernée.</li>
      </ul>
      <p>
        La place pour l’implantation de sondes ou de puits géothermiques est estimée à partir des données disponibles. Une place estimée
        suffisante ou insuffisante doit être confirmée par un expert. Pour le solaire thermique, une couverture estimée insuffisante peut
        indiquer que la place disponible en toiture semble insuffisante ou l’orientation peu idéale.
      </p>
      <p>
        À partir de ces éléments, le simulateur propose les solutions à étudier&nbsp;:
        <ul>
          <li>
            Le raccordement au réseau de chaleur est recommandé si le bâtiment est en chauffage collectif, éligible selon FCU, équipé de
            radiateurs à eau, à moins de {businessRules.fcrHeatNetworkMaxDistanceMeters.display} du réseau et sans refus de raccordement
            identifié,
          </li>
          <li>
            La géothermie nécessite au moins un zonage GMI vert ou orange (nappe ou sondes). Il faut également un taux de couverture des
            besoins en chaleur par les sondes supérieur à {businessRules.fcrGeothermalMinCoveragePercent.display} ou une place estimée
            suffisante pour deux puits sur nappe. Une zone rouge pour l’une des techniques n’exclut pas l’autre technique si son zonage est
            vert ou orange.
          </li>
          <li>La biomasse est écartée en cas de plan de protection de l’atmosphère,</li>
          <li>Et les contraintes patrimoniales sont signalées, notamment si une pompe à chaleur aérothermique est envisagée.</li>
        </ul>
      </p>
      <hr />
      <h2>4. Quelles solutions écologiques sont proposées&nbsp;?</h2>
      <p>
        Le simulateur ne propose <strong>que des solutions écologiques</strong> (pas de gaz, fioul ou radiateurs électriques). Voici les
        principales options, détaillées et classées selon votre type de logement&nbsp;:
      </p>
      <h3>🏢 Immeuble avec chauffage collectif</h3>
      <p>
        Les solutions sont classées par ordre de pertinence, selon la logique “ENR choix”&nbsp;:
        <ol>
          <li>
            <strong>Réseau de chaleur</strong> (si le bâtiment est éligible à moins de{' '}
            {businessRules.fcrHeatNetworkMaxDistanceMeters.display}, équipé de radiateurs à eau et sans refus identifié)&nbsp;: chaleur
            produite à partir de biomasse, géothermie ou chaleur fatale (récupération de chaleur industrielle), distribuée via un réseau.
          </li>
          <li>
            <strong>Géothermie</strong> (si le sous-sol est adapté)&nbsp;: exploitation de la chaleur naturelle du sous-sol.
          </li>
          <li>
            <strong>Solaire thermique</strong> utilisation du rayonnement solaire pour produire de la chaleur (eau chaude sanitaire).
          </li>
          <li>
            <strong>Biomasse</strong> (si pas de plan de protection de l’atmosphère)&nbsp;: combustion ou transformation de matières
            organiques (déchets forestiers, agricoles…).
          </li>
          <li>
            <strong>Pompe à chaleur aérothermique</strong> (si espace extérieur disponible)&nbsp;: récupération de la chaleur présente dans
            l’air extérieur.
          </li>
          <li>
            <strong>Solution hybride</strong> (pompe à chaleur air/eau collective et chaudière au gaz)
          </li>
        </ol>
      </p>
      <h3>🏠 Maison individuelle</h3>
      <p>
        Les solutions sont classées par ordre de pertinence&nbsp;:
        <ol>
          <li>
            <strong>Pompe à chaleur eau/eau géothermique</strong> (si le terrain le permet)
          </li>
          <li>
            <strong>Solaire thermique</strong> (pour l’eau chaude et/ou le chauffage)
          </li>
          <li>
            <strong>Poêle,&nbsp;insert, foyer fermé&nbsp;ou chaudière</strong> (à bûches ou&nbsp;à granulés)
          </li>
          <li>
            <strong>Pompe à chaleur air/eau</strong> (si espace extérieur)
          </li>
          <li>
            <strong>Pompe à chaleur air/air</strong> (si espace extérieur)
          </li>
        </ol>
      </p>
      <h3>🏢 Immeuble avec chauffage individuel</h3>
      <ul>
        <li>
          <strong>Pompe à chaleur air/eau</strong> (si espace extérieur)
        </li>
        <li>
          <strong>Pompe à chaleur air/air</strong> (si espace extérieur)
        </li>
      </ul>
      <Image
        src="/img/demarche_enr_choix.webp"
        caption="Démarche ENR Choix&nbsp;: Hiérarchie des solutions"
        alt="Image représentant l'ENR choix"
        width={1400}
        height={474}
      />
      <h2 className="fr-mt-3w">5. Que vous dit le simulateur pour chaque solution&nbsp;?</h2>
      <p>
        Pour chaque option compatible, vous obtiendrez&nbsp;:
        <ul>
          <li>
            <strong>Un coût estimé d’installation</strong> (par logement, fourchette non contractuelle).
          </li>
          <li>
            <strong>Une estimation de votre facture annuelle</strong> (comparée au gaz, hors abonnement).
          </li>
          <li>
            <strong>Le gain attendu sur votre DPE</strong> (ex.&nbsp;: passage de D à C).
          </li>
          <li>
            <strong>Les avantages et inconvénients</strong> (entretien, espace nécessaire, réglementation…).
          </li>
        </ul>
      </p>
      <p>
        <strong>Les calculs sont basés sur des données par défaut (DPE E, 70&nbsp;m², 2 personnes par logement)</strong>, mais vous pouvez
        les ajuster pour affiner les résultats.
      </p>
      <hr />
      <h2>6. Pourquoi ce classement des solutions&nbsp;?</h2>
      <p>
        Le simulateur suit la logique <strong>"ENR choix"</strong>, qui privilégie&nbsp;:
        <ul>
          <li>
            <strong>Les énergies renouvelables les plus durables</strong> (géothermie, solaire, biomasse).
          </li>
          <li>
            <strong>Les solutions collectives</strong> quand c’est possible (réseaux de chaleur, géothermie collective).
          </li>
          <li>
            <strong>Les économies d’échelle</strong> (meilleur rapport coût/efficacité pour les immeubles).
          </li>
          <li>
            <strong>L’adéquation avec les contraintes locales</strong> (réglementation, espace, ressources disponibles).
          </li>
        </ul>
      </p>
      <p>
        <strong>Attention</strong>&nbsp;: Le simulateur donne une première estimation, mais la faisabilité technique et économique réelle
        devra être étudiée plus finement avec un professionnel. Certaines solutions peuvent être exclues en raison de contraintes
        d’intégration (visuelle, encombrement, accès, réglementation…).
      </p>
      <hr />
      <h2>7. Et après&nbsp;? Comment concrétiser votre projet&nbsp;?</h2>
      <p>
        Le simulateur vous donne une <strong>première estimation</strong>, mais chaque projet est unique. Pour aller plus loin&nbsp;:
        <ul>
          <li>
            <strong>Contactez un·e conseiller·ère chaleur renouvelable de votre territoire</strong> si le formulaire d’accompagnement est
            proposé, ou un·e conseiller·ère France Rénov’ pour un conseil personnalisé et neutre. Le formulaire précise les structures des
            conseillers de votre territoire, lorsque leurs noms sont renseignés.
          </li>
          <li>
            <strong>Comparez les devis</strong> de plusieurs professionnels qualifiés RGE.
          </li>
          <li>
            <strong>Vérifiez les aides financières</strong> disponibles (MaPrimeRénov’, CEE, primes locales…).
          </li>
        </ul>
      </p>
    </>
  );
}
