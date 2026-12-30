import dynamic from 'next/dynamic';

import Image from '@/components/ui/Image';

import type { Row } from './demand-list';

const ButtonExport = dynamic(() => import('@/components/ui/ButtonExport'), { ssr: false });
export function DemandExport({ visible, admin = false }: { visible: Row[]; admin?: boolean }) {
  return (
    <ButtonExport
      priority={admin ? 'tertiary' : 'secondary'}
      iconId={admin ? undefined : 'fr-icon-download-line'}
      className={admin ? 'h-12 px-4! min-w-[176px] gap-2 text-lg! justify-center' : undefined}
      filename="demandes.xlsx"
      sheets={() => [
        {
          columns: [
            'Nom',
            'Prénom',
            'Mail',
            'Téléphone',
            'Adresse',
            'Date de la demande',
            'Structure',
            'Syndic',
            'SIRET',
            'network_name',
            'Status',
            'comment_user',
          ].map((key) => ({
            accessorKey: key,
            name: key === 'network_name' ? 'Réseau' : key === 'Status' ? 'Statut' : key === 'comment_user' ? 'Message' : key,
          })),
          data: visible,
          name: 'Demandes',
        },
      ]}
    >
      Télécharger {admin && <Image alt="" width={24} height={24} src="/icons/demands/download.svg" />}
    </ButtonExport>
  );
}
