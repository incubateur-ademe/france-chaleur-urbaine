import { fr } from '@codegouvfr/react-dsfr';
import { Footer } from '@codegouvfr/react-dsfr/Footer';
import { type HeaderProps, HeaderQuickAccessItem } from '@codegouvfr/react-dsfr/Header';
import UnstyledMainNavigation, { type MainNavigationProps } from '@codegouvfr/react-dsfr/MainNavigation';
import { SkipLinks } from '@codegouvfr/react-dsfr/SkipLinks';
import { useRouter } from 'next/router';
import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import styled, { css } from 'styled-components';

import AdminPageMenuLabel from '@/components/Admin/AdminPageMenuLabel';
import { adminPageGroups, adminPages } from '@/components/Admin/adminPages';
import { FooterConsentManagementItem } from '@/components/ConsentBanner';
import { tools } from '@/components/dashboard/links';
import { getNewsletterLinkTitle, NEWSLETTER_SIGNUP_URL } from '@/components/Newsletter/constants';
import SEO, { type SEOProps } from '@/components/SEO';
import Box from '@/components/ui/Box';
import Image from '@/components/ui/Image';
import Link from '@/components/ui/Link';
import { useHeaderHeightVar } from '@/hooks/useHeaderHeightVar';
import useRouterReady from '@/hooks/useRouterReady';
import { trackPostHogEvent } from '@/modules/analytics/client';
import { useAuthentication } from '@/modules/auth/client/hooks';
import { DEMAND_TRACKING_PAGE_PATH } from '@/modules/demand-tracking/constants';
import { canViewOwnDemands } from '@/modules/permissions/access';
import trpc from '@/modules/trpc/client';
import cx from '@/utils/cx';
import { popImpostureReturnPath } from '@/utils/imposture';
import { deleteFetchJSON } from '@/utils/network';

import { StyledHeader } from './SimplePage.styles';

type PageMode = 'public' | 'public-fullscreen' | 'authenticated';

type SimplePageProps = {
  children: React.ReactNode;
  mode?: PageMode;
  currentPage?: string;
  includeFooter?: boolean;
  /** `center`: DSFR container (1200px); `wide`: centered, capped at 1440px (wide tables); `large`: full width with 2rem margins; `fluid`: no wrapper. */
  layout?: 'center' | 'wide' | 'fluid' | 'large';
  /** `narrow`: every DSFR container of the page content is capped at 960px instead of 1200px. */
  contentWidth?: 'default' | 'narrow';
  className?: string;
} & SEOProps;

const SimplePage = ({
  mode,
  currentPage,
  children,
  noIndex,
  includeFooter = true,
  layout = 'fluid',
  contentWidth = 'default',
  className,
  ...props
}: SimplePageProps) => {
  // Exposes the real header height as `--header-height` for full-screen layouts.
  useHeaderHeightVar();
  return (
    <>
      <SEO noIndex={mode === 'authenticated' ? true : noIndex} {...props} />
      <SkipLinks
        links={[
          { anchor: '#main-content', label: 'Contenu' },
          { anchor: '#main-header', label: 'Navigation' },
          { anchor: '#main-footer', label: 'Pied de page' },
        ]}
      />
      <PageHeader mode={mode ?? 'public'} currentPage={currentPage} />

      <main
        id="main-content"
        className={cx(
          layout === 'center'
            ? 'fr-container fr-my-2w'
            : layout === 'wide'
              ? 'mx-auto w-full max-w-[90rem] px-6 fr-my-2w'
              : layout === 'large'
                ? 'fr-mx-4w fr-my-2w flex flex-col items-start'
                : '',
          contentWidth === 'narrow' && NARROW_CONTAINER_CLASSES,
          className
        )}
      >
        {children}
      </main>
      {includeFooter && <PageFooter />}
    </>
  );
};

// 960px of content + the 1.5rem DSFR container padding on each side; fluid containers (modals) keep their width
const NARROW_CONTAINER_CLASSES = '[&_.fr-container:not(.fr-container--fluid)]:max-w-[63rem]';

const MainNavigation = styled(UnstyledMainNavigation)<{ $compact?: boolean }>`
  ${({ $compact, theme }) => theme.media.lg`
    .fr-nav__link,
    .fr-nav__btn {
      display: flex;
      align-items: center;
      line-height: 1.25rem;
      ${
        $compact && // to have one line
        css`
          padding-left: 0.5rem;
          padding-right: 0.5rem;
        `
      }
    }
  `}
`;

export default SimplePage;

export const publicNavigationMenu: MainNavigationProps.Item[] = [
  {
    linkProps: {
      href: '/',
      onClick: () => trackPostHogEvent('nav:menu_item_clicked', { item: 'accueil', menu_level: 1 }),
    },
    text: 'Accueil',
  },
  {
    linkProps: {
      href: '/comparateur-couts-performances',
      onClick: () => trackPostHogEvent('nav:menu_item_clicked', { item: 'comparateur', menu_level: 1 }),
    },
    text: 'Combien ça coûte ?',
  },
  {
    linkProps: {
      href: '/carte',
      onClick: () => trackPostHogEvent('nav:menu_item_clicked', { item: 'carte', menu_level: 1 }),
    },
    text: 'Carte des réseaux',
  },
  {
    menuLinks: [
      {
        linkProps: {
          href: '/reseaux',
          onClick: () => trackPostHogEvent('nav:menu_item_clicked', { item: 'liste_reseau', menu_level: 2 }),
        },
        text: 'Liste des réseaux de chaleur',
      },
      {
        linkProps: {
          href: '/actus',
          onClick: () => trackPostHogEvent('nav:menu_item_clicked', { item: 'actus', menu_level: 2 }),
        },
        text: 'Actualités',
      },
      {
        linkProps: {
          href: '/ressources/articles',
          onClick: () => trackPostHogEvent('nav:menu_item_clicked', { item: 'articles', menu_level: 2 }),
        },
        text: 'Articles',
      },
      {
        linkProps: {
          href: '/ressources/supports',
          onClick: () => trackPostHogEvent('nav:menu_item_clicked', { item: 'supports', menu_level: 2 }),
        },
        text: 'Supports pédagogiques',
      },
      {
        linkProps: {
          href: '/ressources/actions-de-communication',
          onClick: () => trackPostHogEvent('nav:menu_item_clicked', { item: 'communication', menu_level: 2 }),
        },
        text: 'Actions de communication',
      },
      {
        linkProps: {
          href: '/webinaires',
          onClick: () => trackPostHogEvent('nav:menu_item_clicked', { item: 'webinaire', menu_level: 2 }),
        },
        text: 'Nos replays et présentations',
      },
      {
        linkProps: {
          href: '/ressources/outils',
          onClick: () => trackPostHogEvent('nav:menu_item_clicked', { item: 'outils', menu_level: 2 }),
        },
        text: 'Outils',
      },
      {
        linkProps: {
          href: DEMAND_TRACKING_PAGE_PATH,
          onClick: () => trackPostHogEvent('nav:menu_item_clicked', { item: 'suivre_ma_demande', menu_level: 2 }),
        },
        text: 'Suivre ma demande',
      },
    ],
    text: 'Ressources et outils',
  },
  {
    menuLinks: [
      {
        linkProps: {
          href: '/collectivites-et-exploitants',
          onClick: () => trackPostHogEvent('nav:menu_item_clicked', { item: 'collectivite', menu_level: 2 }),
        },
        text: 'France Chaleur Urbaine à votre service',
      },
      {
        linkProps: {
          href: '/collectivites-et-exploitants#communiquer',
          onClick: () => trackPostHogEvent('nav:menu_item_clicked', { item: 'collectivite_communiquez', menu_level: 2 }),
        },
        text: 'Communiquez sur votre réseau',
      },
      {
        linkProps: {
          href: '/collectivites-et-exploitants#prospecter',
          onClick: () => trackPostHogEvent('nav:menu_item_clicked', { item: 'collectivite_prospectez', menu_level: 2 }),
        },
        text: 'Trouvez des prospects',
      },
      {
        linkProps: {
          href: '/collectivites-et-exploitants#developper',
          onClick: () => trackPostHogEvent('nav:menu_item_clicked', { item: 'collectivite_developpez', menu_level: 2 }),
        },
        text: 'Développez votre réseau grâce aux données',
      },
      {
        linkProps: {
          href: '/collectivites-et-exploitants/potentiel-creation-reseau',
          onClick: () => trackPostHogEvent('nav:menu_item_clicked', { item: 'collectivite_potentiel', menu_level: 2 }),
        },
        text: 'Pas encore de réseau ? Testez votre potentiel',
      },
    ],
    text: 'Collectivités, exploitants',
  },
  // {
  //   text: 'Professionnels',
  //   menuLinks: [
  //     {
  //       text: 'Nos services pour les professionnels',
  //       linkProps: {
  //         href: '/professionnels',
  //       },
  //     },
  //     {
  //       text: 'Les avantages du chauffage urbain',
  //       linkProps: {
  //         href: '/professionnels#avantages-du-chauffage-urbain',
  //       },
  //     },
  //     {
  //       text: 'Testez une liste d’adresses',
  //       linkProps: {
  //         href: '/professionnels#test-liste',
  //       },
  //     },
  //     {
  //       text: 'Les coûts du chauffage urbain',
  //       linkProps: {
  //         href: '/professionnels#simulateur-aide',
  //       },
  //     },
  //     {
  //       text: 'Le décret tertiaire',
  //       linkProps: {
  //         href: '/professionnels#decrettertiaire',
  //       },
  //     },
  //     {
  //       text: 'Les obligations de raccordement',
  //       linkProps: {
  //         href: '/professionnels#obligations-de-raccordement',
  //       },
  //     },
  //     {
  //       text: 'Simulateur d’émissions de CO2',
  //       linkProps: {
  //         href: '/professionnels#simulateur-co2',
  //       },
  //     },
  //   ],
  // },
  {
    menuLinks: [
      {
        linkProps: {
          href: '/qui-sommes-nous',
          onClick: () => trackPostHogEvent('nav:menu_item_clicked', { item: 'qui_sommes_nous', menu_level: 2 }),
        },
        text: 'Qui sommes-nous ?',
      },
      {
        linkProps: {
          href: '/faq',
          onClick: () => trackPostHogEvent('faq:click', { source: 'menu' }),
        },
        text: 'FAQ',
      },
      {
        linkProps: {
          href: '/contact',
          onClick: () => trackPostHogEvent('nav:menu_item_clicked', { item: 'contact', menu_level: 2 }),
        },
        text: 'Nous contacter',
      },
      {
        linkProps: {
          href: '/stats',
          onClick: () => trackPostHogEvent('nav:menu_item_clicked', { item: 'stats', menu_level: 2 }),
        },
        text: 'Nos statistiques',
      },
    ],
    text: 'Notre service',
  },
];

function DemandMenuLabel() {
  const { hasRole } = useAuthentication();
  const { data } = trpc.demands.dashboard.useQuery(undefined, { staleTime: 60_000 });
  const count = hasRole('ccrt') ? data?.renewable : (data?.toValidate ?? data?.own ?? data?.groups?.['a-traiter']);
  return (
    <span className="inline-flex items-center gap-2">
      Gestion des demandes
      {count !== undefined && (
        <span className="inline-flex items-center justify-center rounded-full min-w-5 h-5 px-1 text-xs leading-5 text-white bg-(--background-action-high-blue-france) font-bold">
          {count}
        </span>
      )}
    </span>
  );
}

const adminNavigationMenu: MainNavigationProps.Item[] = [
  {
    megaMenu: {
      categories: adminPageGroups.map(({ id, label }) => ({
        categoryMainText: label,
        links: adminPages
          .filter((page) => page.group === id)
          .map((page) => ({
            linkProps: {
              href: page.href,
            },
            text: <AdminPageMenuLabel page={page} />,
          })),
      })),
    },
    text: 'Administration',
  },
];

function markCurrentPageActive(menuItems: MainNavigationProps.Item[], currentUrl: string): MainNavigationProps.Item[] {
  return menuItems.map((item) => {
    if (item.megaMenu) {
      const categories = item.megaMenu.categories.map((category) => ({
        ...category,
        links: category.links.map((link) => ({
          ...link,
          isActive: link.linkProps.href === currentUrl,
        })),
      }));
      return {
        ...item,
        isActive:
          !menuItems.some((entry) => entry.linkProps?.href === currentUrl) &&
          categories.some((category) => category.links.some((link) => link.isActive)),
        megaMenu: { ...item.megaMenu, categories },
      };
    }

    if (item.menuLinks) {
      const subMenu = markCurrentPageActive(item.menuLinks, currentUrl) as MainNavigationProps.Item.Link[];
      return {
        ...item,
        isActive: subMenu.some((child) => child.isActive),
        menuLinks: subMenu,
      };
    }

    return {
      ...item,
      isActive: item.linkProps?.href === currentUrl,
    };
  });
}

interface PageHeaderProps {
  mode: PageMode;
  currentPage?: string;
}

/**
 * The navbar and toolbar are hidden automatically when <= 992px by the DSFR component because they are moved in
 * a modal, behind a hamburger menu.
 *
 * When in fullscreen:
 * - the first line is hidden automatically when >= 992px, and is displayed otherwise because the hamburger menu appears
 * - the service (title and description) is hidden (useful when < 992px)
 * - the second line takes more elements:
 *   - a logo at the left
 *   - tool links at the right
 */
const PageHeader = (props: PageHeaderProps) => {
  const router = useRouter();
  const isRouterReady = useRouterReady();
  const { session, hasRole, signOut, isAuthenticated } = useAuthentication();

  // Use state to track authentication status after hydration to avoid hydration mismatch
  const [isAuthenticatedClient, setIsAuthenticatedClient] = useState(false);

  useEffect(() => {
    setIsAuthenticatedClient(isAuthenticated);
  }, [isAuthenticated]);

  const isFullScreenMode = props.mode === 'public-fullscreen';
  const pro = props.mode === 'authenticated';

  // Compute navigation menu based on user role (useMemo to avoid infinite loops with hasRole function reference)
  const navigationMenuItems = useMemo<MainNavigationProps.Item[]>(() => {
    if (props.mode === 'authenticated') {
      return [
        { linkProps: { href: '/pro/tableau-de-bord' }, text: 'Tableau de bord' },
        ...(session?.user && canViewOwnDemands(session.user)
          ? [
              {
                linkProps: {
                  href: hasRole('admin')
                    ? '/admin/demandes'
                    : hasRole('professionnel')
                      ? '/pro/mes-demandes'
                      : hasRole('ccrt')
                        ? '/pro/demandes-chaleur-renouvelable'
                        : '/pro/demandes',
                },
                text: <DemandMenuLabel />,
              },
            ]
          : []),
        {
          menuLinks: [
            ...tools.map(({ href, label }) => ({ linkProps: { href }, text: label })),

            ...(hasRole('gestionnaire') || hasRole('alec') || hasRole('collectivite')
              ? [{ linkProps: { href: '/pro/aide' }, text: 'Aide' }]
              : []),
          ],
          text: 'Outils',
        },
        ...(hasRole('admin') ? adminNavigationMenu : []),
        { linkProps: { href: '/pro/mon-compte' }, text: 'Mon compte' },
      ];
    }
    return publicNavigationMenu;
  }, [props.mode, session?.user?.role, session?.user?.structure_type]);

  // Use useRouterReady hook to ensure stable path during hydration
  // Always use empty string on server to prevent hydration mismatch
  const currentPath = props.currentPage ?? (typeof window !== 'undefined' && isRouterReady ? router.pathname : '');

  const publicQuickAccess: HeaderProps.QuickAccessItem[] = [
    {
      iconId: isAuthenticatedClient ? 'fr-icon-account-circle-fill' : 'fr-icon-account-circle-line',
      linkProps: { href: '/connexion', onClick: () => trackPostHogEvent('global:login_cta_clicked', { is_auth: isAuthenticatedClient }) },
      text: isAuthenticatedClient ? 'Espace connecté' : 'Connectez-vous',
    },
  ];
  const quickAccessItems: HeaderProps['quickAccessItems'] = pro
    ? [
        <Link
          key="public"
          href="/"
          className="fr-btn gap-2"
          onClick={() => trackPostHogEvent('nav:menu_item_clicked', { item: 'pro_accueil', menu_level: 1 })}
        >
          <Image alt="" width={18} height={18} src="/icons/dashboard/back.svg" />
          Site public
        </Link>,
        <Link key="profile" href="/pro/mon-compte" className="fr-btn gap-2">
          <Image alt="" width={24} height={24} src="/icons/dashboard/account.svg" />
          Mon compte
        </Link>,
        session?.impersonating ? (
          <button
            type="button"
            className="fr-btn bg-(--background-flat-error) text-white"
            key="impersonation"
            onClick={async () => {
              await deleteFetchJSON('/api/admin/impersonate');
              location.href = popImpostureReturnPath();
            }}
          >
            Imposture en cours
          </button>
        ) : null,
        <button type="button" key="logout" className="fr-btn" onClick={() => signOut({ callbackUrl: '/' })}>
          Se déconnecter
        </button>,
      ]
    : publicQuickAccess;

  return (
    <StyledHeader
      id="main-header"
      disableDisplay
      $isFullScreenMode={isFullScreenMode}
      classes={
        pro
          ? {
              body: 'bg-(--background-default-grey)!',
              bodyRow: 'lg:min-h-[122px]',
              brand: 'bg-(--background-default-grey)!',
              brandTop: 'shrink-0!',
              operator: 'shrink-0! [&_img]:w-20!',
              root: '[&_nav>ul>li]:ml-0!',
              service: 'xl:flex xl:items-center xl:gap-12',
              serviceTitle: 'text-[#009081]! text-xl leading-7',
              toolsLinks: '[&_.fr-btn]:whitespace-nowrap [&_li:empty]:hidden',
            }
          : undefined
      }
      brandTop={
        <>
          République
          <br />
          Française
        </>
      }
      homeLinkProps={{
        href: '/',
        title: "Revenir à l'accueil",
      }}
      operatorLogo={{
        alt: 'Logo France Chaleur Urbaine',
        imgUrl: pro ? '/icons/dashboard/monogram.svg' : '/FCU_logo_Monogramme.svg',
        orientation: 'horizontal',
      }}
      serviceTagline={
        pro ? (
          <span className="fr-badge fr-badge--info fr-badge--no-icon whitespace-nowrap">Espace pro</span>
        ) : (
          'Trouvez votre solution de chauffage écologique'
        )
      }
      serviceTitle={
        pro ? (
          <>
            France Chaleur Urbaine
            <span className="block text-sm leading-6 font-normal text-(--text-default-grey)">
              Un chauffage écologique pour votre bâtiment
            </span>
          </>
        ) : (
          'France Chaleur Urbaine'
        )
      }
      quickAccessItems={quickAccessItems}
      navigation={
        isFullScreenMode ? (
          <Box display="flex">
            <Link
              href="/"
              className="fcu-navigation-logo min-w-12 max-w-20"
              variant="tertiaryNoOutline"
              title="Revenir à la page d'accueil"
              p="0"
              mr="3w"
            >
              <Image height={50} width={70} src="/logo-fcu.png" alt="Logo France Chaleur Urbaine" priority />
            </Link>
            <MainNavigation items={markCurrentPageActive(navigationMenuItems, currentPath)} className="fr-col" $compact />
            <Box className={fr.cx('fr-header__tools-links')}>
              <ul className={fr.cx('fr-btns-group', 'fr-col--middle')}>
                {publicQuickAccess.map((quickAccessItem, index) => (
                  <li key={index}>
                    <HeaderQuickAccessItem quickAccessItem={quickAccessItem} />
                  </li>
                ))}
              </ul>
            </Box>
          </Box>
        ) : (
          markCurrentPageActive(navigationMenuItems, currentPath)
        )
      }
    />
  );
};

const PageFooter = () => (
  <Footer
    id="main-footer"
    contentDescription={
      <>
        France Chaleur Urbaine est un service public numérique de l'ADEME qui aide les copropriétés et les bâtiments tertiaires à trouver
        leur solution de chauffage écologique&nbsp;: raccordement à un réseau de chaleur en priorité, ou autre énergie renouvelable.
        <br />
        <br />
        <span className="font-bold">
          Faites nous part de vos propositions pour améliorer ce service via notre&nbsp;<Link href="/contact">formulaire de contact</Link>.
        </span>
      </>
    }
    domains={[]}
    operatorLogo={{
      alt: 'ADEME',
      imgUrl: '/logo-ADEME.svg',
      orientation: 'horizontal',
    }}
    homeLinkProps={{
      className: '[&_img]:!h-[120px] [&_img]:!max-h-[120px]', // agrandit et surcharge le style DSFR qui limite la hauteur
      href: 'https://ademe.fr',
      title: 'ADEME',
    }}
    license=""
    accessibility="non compliant"
    accessibilityLinkProps={{
      href: '/accessibilite',
      onClick: () => trackPostHogEvent('global:footer_link_clicked', { link_name: 'accessibilite' }),
    }}
    termsLinkProps={{
      href: '/mentions-legales',
    }}
    bottomItems={[
      {
        linkProps: {
          href: '/cgu',
          onClick: () => trackPostHogEvent('global:footer_link_clicked', { link_name: 'cgu' }),
        },
        text: 'CGU',
      },
      {
        linkProps: {
          href: '/donnees',
          onClick: () => trackPostHogEvent('global:footer_link_clicked', { link_name: 'donnees' }),
        },
        text: 'Données et sources',
      },
      {
        linkProps: {
          href: '/politique-de-confidentialite',
          onClick: () => trackPostHogEvent('global:footer_link_clicked', { link_name: 'politique_de_confidentialite' }),
        },
        text: 'Données personnelles',
      },
      <FooterConsentManagementItem key="consent-management" />,
      {
        linkProps: {
          href: '/stats',
          onClick: () => trackPostHogEvent('global:footer_link_clicked', { link_name: 'stat' }),
        },
        text: 'Statistiques',
      },
      {
        linkProps: {
          href: '/faq',
          onClick: () => trackPostHogEvent('faq:click', { source: 'footer' }),
        },
        text: 'FAQ',
      },
      {
        linkProps: {
          href: '/contact',
          onClick: () => trackPostHogEvent('global:footer_link_clicked', { link_name: 'contact' }),
        },
        text: 'Contact',
      },
      {
        linkProps: {
          href: DEMAND_TRACKING_PAGE_PATH,
          onClick: () => trackPostHogEvent('global:footer_link_clicked', { link_name: 'suivre_ma_demande' }),
        },
        text: 'Suivre ma demande',
      },
      {
        linkProps: {
          href: NEWSLETTER_SIGNUP_URL,
          onClick: () => trackPostHogEvent('newsletter:signup_link_clicked', { source: 'footer' }),
          rel: 'noopener noreferrer',
          target: '_blank',
          title: getNewsletterLinkTitle('Newsletter'),
        },
        text: 'Newsletter',
      },
      {
        linkProps: {
          href: '/plan-du-site',
          onClick: () => trackPostHogEvent('global:footer_link_clicked', { link_name: 'plan_du_site' }),
        },
        text: 'Plan du site',
      },
      {
        iconId: 'fr-icon-github-fill',
        linkProps: {
          href: 'https://github.com/incubateur-ademe/france-chaleur-urbaine',
          onClick: () => trackPostHogEvent('global:footer_link_clicked', { link_name: 'github' }),
        },
        text: 'Code source',
      },
    ]}
  />
);
