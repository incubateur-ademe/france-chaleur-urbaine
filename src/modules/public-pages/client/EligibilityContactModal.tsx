import { EligibilityFormContact } from '@/components/EligibilityForm';
import Modal, { createModal } from '@/components/ui/Modal';
import { AnalyticsFormId } from '@/modules/analytics/client';
import type { TypeLogement } from '@/modules/chaleur-renouvelable/constants';
import DemandSubmittedPanel from '@/modules/demands/client/public-forms/DemandSubmittedPanel';

import type { useEligibilityTest } from './hooks/useEligibilityTest';

const eligibilityContactModal = createModal({
  id: 'home-eligibility-contact-modal',
  isOpenedByDefault: false,
});

type EligibilityContactModalProps = Pick<
  ReturnType<typeof useEligibilityTest>,
  'addressData' | 'contactReady' | 'handleOnSubmitContact' | 'handleResetFormContact' | 'isLoading' | 'messageReceived'
> & { buildingType?: TypeLogement };

/**
 * Modal opened after an eligibility test: the contact form with the result, then the
 * confirmation panel once the demand is submitted.
 */
export function EligibilityContactModal({
  addressData,
  contactReady,
  handleOnSubmitContact,
  handleResetFormContact,
  isLoading,
  messageReceived,
  buildingType,
}: EligibilityContactModalProps) {
  return (
    <Modal
      modal={eligibilityContactModal}
      title=""
      open={contactReady}
      size="custom"
      onClose={handleResetFormContact}
      loading={isLoading}
      onOpen={() => {
        if (window.location.hash === '#demande-etude') {
          document.getElementById(AnalyticsFormId.form_contact)?.scrollIntoView({ block: 'start' });
        }
      }}
    >
      <div>
        {contactReady && !messageReceived && (
          <EligibilityFormContact buildingType={buildingType} addressData={addressData} onSubmit={handleOnSubmitContact} className="p-0" />
        )}
        {messageReceived && addressData.submissionResult && <DemandSubmittedPanel submissionResult={addressData.submissionResult} />}
      </div>
    </Modal>
  );
}
