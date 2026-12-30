import { professionalTools } from '@/components/dashboard/links';
import SimplePage from '@/components/shared/page/SimplePage';
import Image from '@/components/ui/Image';
import Link from '@/components/ui/Link';
import Section from '@/components/ui/Section';
import cx from '@/utils/cx';

const tools = [
  {
    description: 'Vérifiez l’éligibilité de tout un parc de bâtiments et retrouvez vos résultats.',
    href: professionalTools.addresses.href,
    icon: `/icons/dashboard/${professionalTools.addresses.icon}.svg`,
    title: 'Test de raccordement de plusieurs adresses',
  },
  {
    description: 'Comparez le chauffage urbain aux autres modes de chauffage.',
    href: professionalTools.costs.href,
    icon: `/icons/dashboard/${professionalTools.costs.icon}.svg`,
    title: 'Comparateur de coûts et d’émissions',
  },
  {
    description: 'Identifiez les solutions écologiques adaptées à un projet.',
    href: professionalTools.simulation.href,
    icon: '/img/espace-pro/simulation.svg',
    title: 'Simulateur chaleur renouvelable',
  },
  {
    description: 'Consultez et téléchargez les tracés et les caractéristiques des réseaux.',
    href: professionalTools.map.href,
    icon: `/icons/dashboard/${professionalTools.map.icon}.svg`,
    title: 'Carte et données',
  },
  {
    description: 'Générez une carte à afficher sur votre site via une iframe.',
    href: '/collectivites-et-exploitants#iframe-carte',
    icon: `/icons/dashboard/${professionalTools.map.icon}.svg`,
    title: 'Carte à intégrer',
  },
  {
    description: 'Caractéristiques de tous les réseaux de chaleur.',
    href: professionalTools.networks.href,
    icon: `/icons/dashboard/${professionalTools.networks.icon}.svg`,
    title: 'Liste des réseaux',
  },
];

const steps = [
  {
    text: 'Indiquez vos coordonnées et votre structure, puis confirmez votre adresse avec le lien reçu par email.',
    title: 'Créez votre compte',
  },
  { text: 'C’est automatique : tous les outils sont disponibles, sans validation de notre part.', title: 'Accédez aux outils pro' },
  {
    text: 'Pour gérer un réseau ou un territoire, faites-en la demande. Un administrateur la valide et vous prévient par email.',
    title: 'Demandez plus d’accès',
  },
];

/**
 * Public introduction to professional tools and access requests.
 */
export default function ProfessionalSpacePage() {
  return (
    <SimplePage
      title="Espace professionnel"
      description="Découvrez les outils professionnels de France Chaleur Urbaine et les demandes que vous pouvez suivre sur votre périmètre."
    >
      <Section size="compact" className="bg-(--background-alt-blue-cumulus)">
        <div className="grid items-center gap-8 lg:grid-cols-[1.12fr_1fr]">
          <div className="flex flex-col items-start gap-6">
            <span className="fr-badge fr-badge--info fr-badge--no-icon">Espace pro</span>
            <h1 className="text-(--text-title-blue-france) max-w-112 m-0">
              Tous vos outils <br className="hidden sm:block" />
              chaleur renouvelable, <br className="hidden sm:block" />
              avec un seul compte
            </h1>
            <p className="text-lg m-0">
              Testez des adresses en masse, comparez les modes de chauffage, identifiez les solutions adaptées à chaque projet et traitez
              les demandes de chaleur renouvelable ou de raccordement aux réseaux si vous êtes délégataire.
            </p>
            <p className="m-0">
              Pour les bureaux d’études, collectivités, gestionnaires de réseaux, bailleurs sociaux, ALEC et tous les professionnels du
              bâtiment et de l’énergie.
            </p>
            <AccountLinks loginLabel="J’ai déjà un compte" />
          </div>
          <ResultsPreview />
        </div>
      </Section>
      <Section size="compact" className="bg-(--background-alt-beige-gris-galet)">
        <span className="fr-badge fr-badge--success fr-badge--no-icon">Inclus dans tous les comptes</span>
        <h2 className="my-4">Des outils pour tous vos projets</h2>
        <p className="text-lg mb-4">Vous y accédez dès que votre adresse email est confirmée, quel que soit votre métier.</p>
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {tools.map((tool) => (
            <Link
              key={tool.href}
              href={tool.href}
              className="grid grid-cols-[2.5rem_1fr_1.5rem] gap-2 items-start p-4 sm:py-6 sm:px-5 bg-none! bg-(--background-default-grey) hover:bg-(--background-default-grey-hover) border border-(--border-default-grey)"
            >
              <Image src={tool.icon} width={24} height={24} alt="" className="m-2" />
              <span>
                <span className="block text-xl leading-7 font-bold text-(--text-action-high-blue-france)">{tool.title}</span>
                <span className="block mt-2 text-sm leading-6 text-(--text-default-grey)">{tool.description}</span>
              </span>
              <Image src="/img/espace-pro/chevron.svg" width={24} height={24} alt="" />
            </Link>
          ))}
        </div>
      </Section>
      <Section size="compact">
        <div className="grid lg:grid-cols-2 items-center gap-8 lg:gap-16">
          <div className="space-y-6">
            <span className="fr-badge fr-badge--purple-glycine">En option, sur demande</span>
            <h2 className="mb-0">Suivez aussi les demandes d’accompagnement</h2>
            <p className="text-lg">
              Vous gérez un réseau ou accompagnez les projets d’un territoire&nbsp;? Demandez un accès à votre périmètre pour&nbsp;:
            </p>
            <ul className="list-disc pl-7 text-lg [&_li]:pb-0">
              <li>Traiter les demandes d’accompagnement des particuliers et des entreprises et suivre leur avancement&nbsp;;</li>
              <li>Suivre les demandes reçues sur votre territoire&nbsp;;</li>
              <li>Tenir vos réseaux à jour&nbsp;: fiche, tracé et périmètre.</li>
            </ul>
          </div>
          <Image
            src="/img/espace-pro/requests.png"
            width={1322}
            height={1002}
            alt="Aperçu du tableau de suivi des demandes d’accompagnement"
            className="w-full h-auto shadow-md"
          />
        </div>
      </Section>
      <Section size="compact" className="bg-(--background-alt-beige-gris-galet)">
        <h2>Comment ça marche</h2>
        <ol className="grid gap-6 lg:grid-cols-3 list-none p-0 m-0">
          {steps.map(({ title, text }, index) => {
            const optional = index === 2;
            return (
              <li
                key={title}
                className={cx(
                  'flex items-start gap-4 border border-(--border-default-grey) p-5 sm:p-7',
                  !optional && 'bg-(--background-default-grey)'
                )}
              >
                <span
                  aria-hidden="true"
                  className={cx(
                    'grid place-items-center size-10 shrink-0 rounded-full text-xl font-bold',
                    optional
                      ? 'border-2 border-(--border-action-high-blue-france) text-(--text-action-high-blue-france)'
                      : 'bg-(--background-action-high-blue-france) text-(--text-inverted-blue-france)'
                  )}
                >
                  {index + 1}
                </span>
                <div>
                  <h3 className="fr-h5 mb-2">{title}</h3>
                  {optional && <span className="fr-badge fr-badge--sm mb-2">Facultatif</span>}
                  <p className="text-sm leading-6 m-0">{text}</p>
                </div>
              </li>
            );
          })}
        </ol>
      </Section>
      <Section size="compact" className="bg-(--background-contrast-blue-france) md:py-9">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center">
          <div className="grow">
            <h2 className="fr-h4 mb-4">Prêt·e à rejoindre l’espace professionnel&nbsp;?</h2>
            <p className="text-lg m-0">
              Une question sur les accès&nbsp;? <Link href="/contact">Contactez l’équipe</Link>. Vos informations servent uniquement à gérer
              votre compte&nbsp;: <Link href="/politique-de-confidentialite">données personnelles</Link>.
            </p>
          </div>
          <AccountLinks loginLabel="Se connecter" />
        </div>
      </Section>
    </SimplePage>
  );
}

type AccountLinksProps = { loginLabel: string };
/**
 * Registration and login actions shared by the introductory and closing sections.
 */
function AccountLinks({ loginLabel }: AccountLinksProps) {
  return (
    <div className="flex flex-wrap gap-4 shrink-0">
      <Link variant="primary" className="fr-btn--lg" href="/inscription">
        Créer un compte
      </Link>
      <Link variant="secondary" className="fr-btn--lg" href="/connexion">
        {loginLabel}
      </Link>
    </div>
  );
}

const examples = [
  ['3 rue Jean Chevailler, Vénissieux', 'Réseau du Grand Lyon, à 74 m', 'Réseau à proximité', 'fr-badge--success'],
  ['5 avenue Carnot, Nantes', 'Réseau de Nantes, à 61 m', 'Réseau à proximité', 'fr-badge--success'],
  ['21 boulevard des Brotteaux, Lyon', 'Réseau Terra Confort, à 15 m', 'Réseau en construction', 'fr-badge--info'],
  ['12 chemin des Vignes, Chablis', 'Autres solutions renouvelables à étudier', 'Pas de réseau proche', 'fr-badge--error'],
];

/**
 * Illustrates the bulk test and heating comparison with the examples from the design.
 */
function ResultsPreview() {
  return (
    <div className="w-full max-w-135 mx-auto py-3">
      <div className="sm:ml-3 sm:max-w-112 border border-(--border-default-grey) bg-white text-black shadow-md p-4">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <strong className="text-sm text-[#000091]">Test de plusieurs adresses</strong>
          <span className="text-xs">Exemple de résultats</span>
        </div>
        {examples.map(([address, detail, status, color], index) => (
          <div key={address}>
            {index > 0 && <Image src="/img/espace-pro/line.svg" alt="" width={413} height={1} className="w-full h-px" />}
            <div className="flex flex-wrap items-center justify-between gap-1 py-1">
              <div className="text-xs leading-4">
                {address}
                <div className="text-[11px]">{detail}</div>
              </div>
              <span className={cx('fr-badge fr-badge--sm fr-badge--no-icon text-[10px]', color)}>{status}</span>
            </div>
          </div>
        ))}
      </div>
      <Image
        priority
        src="/img/espace-pro/comparison.png"
        width={1622}
        height={1036}
        alt="Exemple de comparaison des coûts et des émissions de CO₂ par mode de chauffage"
        className="relative w-full sm:w-[73%] sm:ml-[21%] h-auto mt-3 sm:-mt-3 border border-(--border-default-grey) shadow-md"
      />
    </div>
  );
}
