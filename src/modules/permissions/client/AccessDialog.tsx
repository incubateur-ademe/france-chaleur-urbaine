import type { ReactNode } from 'react';

import Dialog from '@/components/ui/Dialog';

type AccessDialogProps = {
  title: string;
  description: string;
  onClose: () => void;
  children: ReactNode;
};

/**
 * Shared header and layout for access requests and network referrals.
 */
export function AccessDialog({ title, description, onClose, children }: AccessDialogProps) {
  return (
    <Dialog
      open
      onOpenChange={onClose}
      size="lg"
      className="max-w-240 px-4 sm:px-8 [&_h2]:mb-0"
      title={
        <span className="flex items-start gap-2">
          <span className="fr-icon-user-add-fill fr-icon--lg shrink-0" aria-hidden="true" />
          {title}
        </span>
      }
    >
      <p className="-mt-2 mb-6">{description}</p>
      {children}
    </Dialog>
  );
}
