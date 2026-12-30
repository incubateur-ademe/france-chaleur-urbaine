import cx from '@/utils/cx';

type PermissionHelpProps = { compact?: boolean };

/**
 * Explains the two access levels before the user chooses permissions.
 */
export function PermissionHelp({ compact }: PermissionHelpProps) {
  const blockClass = compact ? 'bg-(--background-alt-grey) px-4 py-2' : 'bg-(--background-alt-blue-france) p-4';
  const titleClass = cx('flex items-center gap-2', compact ? 'text-sm font-medium' : 'text-(--text-action-high-blue-france)');
  const descriptionClass = compact ? 'mt-1 mb-0 ml-6 text-xs leading-5' : 'mt-2 mb-0 text-sm';
  return (
    <div>
      <p>
        Pour chaque type de demandes, choisissez ce que vous souhaitez faire sur votre périmètre. L’équipe France Chaleur Urbaine vérifiera
        votre demande.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className={blockClass}>
          <strong className={titleClass}>
            <span className={cx('fr-icon-eye-line', compact && 'fr-icon--sm text-(--text-action-high-blue-france)')} aria-hidden="true" />{' '}
            Consulter
          </strong>
          <p className={descriptionClass}>Voir les demandes sans pouvoir y répondre.</p>
        </div>
        <div className={blockClass}>
          <strong className={titleClass}>
            <span
              className={compact ? 'fr-icon-reply-line fr-icon--sm text-(--text-action-high-blue-france)' : 'fr-icon-mail-line'}
              aria-hidden="true"
            />{' '}
            Répondre
          </strong>
          <p className={descriptionClass}>Consulter les demandes et répondre aux usagers.</p>
        </div>
      </div>
    </div>
  );
}
