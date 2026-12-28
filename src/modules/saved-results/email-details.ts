import type { SavedResultSnapshot } from './constants';

export function getResultEmailDetails(result: SavedResultSnapshot, reminder = false, isCcrtDemandEligible = false) {
  const prefix = `resultats.demandeur.${reminder ? 'rappel' : 'envoi'}-resultat`;
  const initialSubject = `[France Chaleur Urbaine] Votre résultat pour le ${result.address}`;
  if (result.kind === 'renewable') {
    const variant = isCcrtDemandEligible ? 'renewable_ccrt' : 'renewable_france_renov';
    return {
      campaign: `${prefix}.${reminder ? variant : 'renewable'}`,
      subject: reminder ? '[France Chaleur Urbaine] Où en est votre projet de chauffage renouvelable ?' : initialSubject,
    };
  }
  const reminderSubject =
    result.distanceCategory === 'far'
      ? '[France Chaleur Urbaine] D’autres solutions de chauffage renouvelable pour votre immeuble'
      : '[France Chaleur Urbaine] Où en est votre projet de raccordement ?';
  return {
    campaign: `${prefix}.network_${result.isCity ? 'city' : result.distanceCategory}`,
    subject: reminder ? reminderSubject : initialSubject,
  };
}
