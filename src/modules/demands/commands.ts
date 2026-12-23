import type { Command } from '@commander-js/extra-typings';

import { businessRules } from '@/modules/app/business-rules';

import { notifyGestionnairesOfStuckDemands } from './server/manager-notifications';

export function registerDemandsCommands(parentProgram: Command) {
  parentProgram
    .command('demands:send-stuck-demands-overview')
    .description(
      `Envoie aux gestionnaires l'état des lieux de leurs demandes sans évolution (en cours, statut inchangé depuis plus de ${businessRules.stuckDemandMonths.display}). À lancer une seule fois, à la mise en place de la relance trimestrielle`
    )
    .option('--dry-run', 'Compte les comptes et les demandes concernés sans rien envoyer', false)
    .action(async ({ dryRun }) => {
      await notifyGestionnairesOfStuckDemands({ dryRun, overview: true }); // logs its own statistics
    });
}
