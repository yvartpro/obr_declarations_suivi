import { DEFAULT_SCHEDULE_YEARS } from '../domain/declarations.js';
import declarationService from '../services/DeclarationService.js';

/**
 * Génère les règles d'échéance à partir des plannings persistés. Le seeder ne
 * réécrit jamais une échéance existante : une prorogation ou un ajustement
 * validé est donc préservé lors d'un nouveau passage.
 */
export default class SeedDeadlineRules {
  static async up() {
    for (const year of DEFAULT_SCHEDULE_YEARS) {
      await declarationService.syncRulesForYear(year);
    }
  }

  static async down() {
    const { TaxDeadlineRule } = await import('../database/index.js');
    await TaxDeadlineRule.destroy({ where: {} });
  }
}
