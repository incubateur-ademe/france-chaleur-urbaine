import { Fragment } from 'react';

import Image from '@/components/ui/Image';
import Link from '@/components/ui/Link';
import cx from '@/utils/cx';

import type { DashboardLink } from './links';

export function DashboardPanel({ title, links }: { title: string; links: DashboardLink[] }) {
  return (
    <section className="min-w-0 border border-(--border-default-grey) px-4 sm:px-6 pt-4 pb-2">
      <h2 className="mb-2 text-lg leading-7 text-(--text-default-grey)">{title}</h2>
      {links.map(({ href, label, subtitle, icon, badge, section }) => (
        <Fragment key={href}>
          {section && (
            <h3 className="mb-0 pt-9 pb-3 border-t border-(--border-default-grey) text-xs leading-5 text-(--text-default-grey)">
              {section}
            </h3>
          )}
          <Link
            href={href}
            className={cx(
              'flex items-center gap-2 py-2 bg-none! hover:bg-(--background-alt-grey) text-(--text-action-high-blue-france)',
              !section && 'border-t border-(--border-default-grey)'
            )}
          >
            {icon && (
              <span className="flex items-center justify-center self-stretch w-10 shrink-0 bg-(--background-contrast-blue-france)">
                <Image alt="" width={24} height={24} src={`/icons/dashboard/${icon}.svg`} />
              </span>
            )}
            <span className="flex flex-col gap-2 grow min-w-0">
              <span className="text-lg font-medium leading-7">{label}</span>
              <span className="text-sm leading-6 text-(--text-default-grey)">{subtitle}</span>
            </span>
            {badge !== undefined && (
              <span
                className={cx(
                  'inline-flex items-center justify-center shrink-0 min-w-[33px] h-[33px] px-1 text-sm font-bold',
                  badge === 'OK'
                    ? 'bg-(--background-alt-green-emeraude) text-(--text-default-success)'
                    : 'bg-(--background-alt-yellow-moutarde) text-(--text-default-warning)'
                )}
              >
                {badge}
              </span>
            )}
            <Image alt="" src="/icons/dashboard/chevron.svg" width={20} height={20} className="shrink-0" />
          </Link>
        </Fragment>
      ))}
    </section>
  );
}

export type DashboardCard = { count?: number; href: string; label: string; action: string; warning?: boolean };
export function DashboardCards({ title = 'À traiter', cards }: { title?: string; cards: DashboardCard[] }) {
  return (
    <section>
      <h2 className="text-lg leading-7 mb-2 text-(--text-default-grey)">{title}</h2>
      <div className="grid gap-3 sm:gap-6 min-[370px]:grid-cols-2 lg:grid-cols-4">
        {cards.map(({ href, count, label, action, warning }) => (
          <Link
            key={href}
            href={href}
            className="flex flex-col items-start gap-1 bg-(--background-alt-blue-france) hover:bg-(--background-alt-blue-france-hover) bg-none! px-3 sm:px-6 py-4 text-(--text-action-high-blue-france)"
          >
            <strong className="flex items-center gap-2 text-[28px] leading-9">
              {count ?? '…'}
              {warning && !!count && <span className="fr-icon-warning-fill text-[#fc0]" aria-hidden />}
            </strong>
            <span className="font-medium text-base leading-6">{label}</span>
            <span className="text-sm leading-6">
              {action}
              <span aria-hidden>&nbsp;→</span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
