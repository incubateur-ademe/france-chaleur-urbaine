import { useEffect, useState } from 'react';

import { EligibilityFormContact } from '@/components/EligibilityForm';
import CallOut from '@/components/ui/CallOut';
import Dialog from '@/components/ui/Dialog';
import Link from '@/components/ui/Link';
import useInitialSearchParam from '@/hooks/useInitialSearchParam';
import useIsMobile from '@/hooks/useIsMobile';
import { trackPostHogEvent } from '@/modules/analytics/client';
import { BatEnrBatimentSelection } from '@/modules/chaleur-renouvelable/client/BatEnrBatimentSelection';
import DemandeFCRForm, { type ContactRecipientId } from '@/modules/chaleur-renouvelable/client/DemandFCRForm';
import { useChoixChauffageResults } from '@/modules/chaleur-renouvelable/client/hooks/useChoixChauffageResults';
import { MethodologyContent } from '@/modules/chaleur-renouvelable/client/MethodologyContent';
import { HeatNetworkContactSteps } from '@/modules/chaleur-renouvelable/client/results/ui/HeatNetworkContactSteps';
import { IncompatibleSolutionsSection } from '@/modules/chaleur-renouvelable/client/results/ui/IncompatibleSolutionsSection';
import { NoResultSection } from '@/modules/chaleur-renouvelable/client/results/ui/NoResultSection';
import { HeatNetworkRecommendedSolutionCard } from '@/modules/chaleur-renouvelable/client/results/ui/RecommendedSolutionCard';
import { ResultsSection } from '@/modules/chaleur-renouvelable/client/results/ui/ResultsSection';
import DemandSubmittedPanel from '@/modules/demands/client/public-forms/DemandSubmittedPanel';
import { ShareResultButton } from '@/modules/saved-results/client/ShareResultButton';
import type { SavedResultInput } from '@/modules/saved-results/constants';
import { useSimulationStartRoute } from '@/modules/simulation-tracking/client/useSimulationTracking';

import { getAlternativeHeatingSolutionLabels } from './heating-modes/selectors';
import { ParamsForm } from './ParamsForm';

export default function ChoixChauffageResults() {
  const isMobile = useIsMobile();
  const startRoute = useSimulationStartRoute();
  const contact = useInitialSearchParam('contact');
  const [selectedContactRecipientId, setSelectedContactRecipientId] = useState<ContactRecipientId>(
    contact === 'conseiller' ? 'public-advisor' : 'network-manager'
  );
  const {
    batEnrBatiments,
    ccrtStructureNames,
    contactForm,
    coutParAnGaz,
    coutParAnGazHotWaterOnly,
    effectiveTypeLogement,
    geoAddress,
    handleAccordionOpenChange,
    handleEditHotWaterParamsClick,
    handleSelectBatEnrBatiment,
    handleSelectGeoAddress,
    incompatibleSolutionRows,
    isCcrtDemandEligible,
    isEligibilityLoading,
    isHeatNetworkEligible,
    isParamsOpen,
    isSimulationReady,
    modesEnriched,
    openAccordionId,
    setGeoAddress,
    setIsParamsOpen,
    selectedBatEnrBatiment,
    shouldSelectBatEnrBatiment,
    simulationId,
    situation,
    urlParams,
  } = useChoixChauffageResults();
  const params = urlParams.params;
  // The target does not exist until the simulation and its contact section have rendered.
  useEffect(() => {
    if (isMobile !== null && isSimulationReady && window.location.hash === '#help-ademe') {
      document.getElementById('help-ademe')?.scrollIntoView({ block: 'start' });
    }
  }, [isMobile, isSimulationReady]);
  const sharedResult: SavedResultInput | null =
    geoAddress && params.typeLogement && isSimulationReady
      ? {
          address: geoAddress.properties.label,
          buildingType: params.typeLogement,
          cityCode: geoAddress.properties.citycode,
          kind: 'renewable',
          latitude: geoAddress.geometry.coordinates[1],
          longitude: geoAddress.geometry.coordinates[0],
          parameters: urlParams.shareParameters,
          solutionIds: modesEnriched.slice(0, 3).map((mode) => mode.id),
        }
      : null;
  const heatNetworkSolution = situation.eligibiliteReseauChaleur
    ? modesEnriched.find((modeDeChauffage) => modeDeChauffage.id === 'collective-heat-network')
    : undefined;
  const displayedSolutions = heatNetworkSolution
    ? modesEnriched.filter((modeDeChauffage) => modeDeChauffage.id !== heatNetworkSolution.id)
    : modesEnriched;
  const alternativeHeatingSolutionLabels = getAlternativeHeatingSolutionLabels(modesEnriched);

  const handleSelectContactRecipient = (recipientId: ContactRecipientId) => {
    if (recipientId === 'public-advisor') {
      trackPostHogEvent('fcr_results:ccrt_contact_cta_clicked');
    }

    setSelectedContactRecipientId(recipientId);
    requestAnimationFrame(() => {
      document.getElementById('help-ademe')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  if (isMobile === null) {
    return null;
  }

  return (
    <>
      <div className="mb-6 flex justify-between">
        <Link variant="secondary" href={startRoute === '/' ? '/?mode=comparateur' : '/chaleur-renouvelable'}>
          <span className="fr-icon-arrow-left-line mr-2" aria-hidden /> Retour
        </Link>
        <ShareResultButton result={sharedResult} parameters={isSimulationReady ? urlParams.shareParameters : null} />
      </div>
      <h2>Résultats&nbsp;: Vos solutions de chauffage écologique</h2>
      <ParamsForm
        batiments={batEnrBatiments}
        isOpen={isParamsOpen}
        setIsOpen={setIsParamsOpen}
        values={urlParams.params}
        paramSources={urlParams.paramSources}
        onSave={urlParams.setParams}
        geoAddress={geoAddress}
        setGeoAddress={setGeoAddress}
        onSelectGeoAddress={handleSelectGeoAddress}
        onAddressError={() => {}}
        selectedBatiment={selectedBatEnrBatiment}
      />
      <Dialog title="" open={shouldSelectBatEnrBatiment} size="lg">
        <BatEnrBatimentSelection
          batiments={batEnrBatiments}
          initialCenter={geoAddress?.geometry.coordinates}
          onSelect={handleSelectBatEnrBatiment}
          selectedBatiment={selectedBatEnrBatiment}
        />
      </Dialog>
      {isEligibilityLoading ? (
        <div className="mt-6 border border-gray-200 bg-white px-5 py-6 md:px-10">Chargement des résultats...</div>
      ) : modesEnriched.length > 0 ? (
        <>
          <EnergySobrietyCallout />
          {heatNetworkSolution && (
            <>
              <HeatNetworkRecommendedSolutionCard
                item={heatNetworkSolution}
                coutParAnGaz={coutParAnGaz}
                dpeFrom={params.dpe}
                geoAddress={geoAddress}
                isOpen={openAccordionId === undefined || openAccordionId === heatNetworkSolution.id}
                onOpenChange={(expanded) => {
                  if (expanded) {
                    trackPostHogEvent('fcr_results:recommended_solution_expanded', { solution_type: heatNetworkSolution.label });
                  }
                  handleAccordionOpenChange(heatNetworkSolution.id, expanded);
                }}
                selectedBatiment={selectedBatEnrBatiment}
                situation={situation}
              />
              <HeatNetworkContactSteps isCcrtDemandEligible={isCcrtDemandEligible} onSelectRecipient={handleSelectContactRecipient} />
            </>
          )}
          <ResultsSection
            items={displayedSolutions}
            coutParAnGaz={coutParAnGaz}
            coutParAnGazHotWaterOnly={coutParAnGazHotWaterOnly}
            dpeFrom={params.dpe}
            openAccordionId={openAccordionId}
            shouldOpenFirstItemByDefault={!heatNetworkSolution}
            situation={situation}
            title={heatNetworkSolution ? undefined : 'Solutions à étudier'}
            typeLogement={effectiveTypeLogement}
            onEditParamsClick={handleEditHotWaterParamsClick}
            onOpenChange={handleAccordionOpenChange}
          />
          <IncompatibleSolutionsSection rows={incompatibleSolutionRows} typeLogement={effectiveTypeLogement} />
          <DemandeFCRForm
            ccrtStructureNames={ccrtStructureNames}
            alternativeHeatingSolutionLabels={alternativeHeatingSolutionLabels}
            eligibiliteReseauChaleur={situation.eligibiliteReseauChaleur}
            geoAddress={geoAddress}
            isCcrtDemandEligible={isCcrtDemandEligible}
            isHeatNetworkEligible={isHeatNetworkEligible}
            selectedRecipientId={selectedContactRecipientId}
            onSelectedRecipientChange={setSelectedContactRecipientId}
            simulationId={simulationId}
            topSolution={heatNetworkSolution?.label ?? modesEnriched[0]?.label ?? ''}
          />
          <CallOut
            title={
              <>
                <span className="fr-icon-lightbulb-line fr-mr-1w" />
                Comment sont calculés ces résultats&nbsp;?
              </>
            }
            size="lg"
            colorVariant="blue-ecume"
            className="mt-6"
          >
            Nos recommandations sont calculées à partir des informations que vous avez fournies&nbsp;: mode de chauffage, surface moyenne,
            classe DPE, disponibilité d’espaces extérieurs… Ces critères permettent d’estimer les coûts et contraintes techniques propres à
            votre situation.
            <div className="fr-mt-3w">
              <Dialog
                title="Simulateur de chauffage écologique et économique&nbsp;: comment ça marche&nbsp;?"
                size="xl"
                trigger={
                  <button type="button" className="fr-link" onClick={() => trackPostHogEvent('fcr_results:methodology_link_clicked')}>
                    En savoir plus
                    <span className="fr-icon--sm fr-icon-arrow-right-up-line" />
                  </button>
                }
              >
                <MethodologyContent />
              </Dialog>
            </div>
          </CallOut>
          <Dialog
            title=""
            open={contactForm.contactReady}
            size="lg"
            onOpenChange={(open) => {
              if (!open) {
                contactForm.handleResetFormContact();
              }
            }}
          >
            <div>
              {contactForm.contactReady && !contactForm.messageReceived && (
                <EligibilityFormContact
                  addressData={contactForm.addressData}
                  className="p-0"
                  onSubmit={(data) => contactForm.handleOnSubmitContact(data, 'choix-chauffage')}
                />
              )}
              {contactForm.messageReceived && contactForm.addressData.submissionResult && (
                <DemandSubmittedPanel submissionResult={contactForm.addressData.submissionResult} />
              )}
            </div>
          </Dialog>
        </>
      ) : (
        <NoResultSection
          simulationId={simulationId}
          espaceExterieur={params.espaceExterieur}
          onOutdoorSpaceChange={(value) => {
            trackPostHogEvent('fcr_simulator:outdoor_space_selected', {
              heating_mode: effectiveTypeLogement,
              outdoor_space: value,
              source: 'no_results',
            });
            void urlParams.setParams({ espaceExterieur: value });
          }}
        />
      )}
    </>
  );
}

function EnergySobrietyCallout() {
  return (
    <div className="my-6 border border-dotted border-[#00a95f] bg-[#e3fdeb] px-4 py-4 text-[#161616] md:px-5">
      <p className="mb-4 flex items-start gap-3 font-bold">
        <span className="fr-icon-sparkling-2-line mt-0.5 shrink-0" aria-hidden="true" />
        <span>Le saviez-vous&nbsp;? Avant de changer votre chauffage, réduisez vos besoins en chaleur</span>
      </p>
      <p className="mb-0">
        Les travaux de sobriété énergétique et d'isolation permettent de réduire durablement les besoins en chauffage d'un bâtiment, avant
        même de changer l'équipement. <strong>Ils diminuent aussi la puissance à installer, et donc le coût</strong> de consommation
        ci-dessous.
      </p>
    </div>
  );
}
