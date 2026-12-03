import { TaxDeadlineRule, TaxType } from '../database/index.js';
import { DEFAULT_SCHEDULE_YEARS } from '../domain/declarations.js';
import { taxScheduleService } from '../services/TaxScheduleService.js';

export default class SeedDeadlineRules {
  static async up() {
    const taxTypes = await TaxType.findAll();

    for (const year of DEFAULT_SCHEDULE_YEARS) {
      for (const tax of taxTypes) {
        const periods = taxScheduleService.periodsForYear(tax.code, year);
        for (const period of periods) {
          const [rule, created] = await TaxDeadlineRule.findOrCreate({
            where: {
              taxTypeId: tax.id,
              scheduleYear: period.scheduleYear,
              periodKey: period.periodKey
            },
            defaults: {
              taxTypeId: tax.id,
              scheduleYear: period.scheduleYear,
              fiscalYear: period.fiscalYear,
              periodKey: period.periodKey,
              periodLabel: period.periodLabel,
              dueDate: period.dueDate,
              verificationStatus: period.verificationStatus,
              ruleNote: period.ruleNote
            }
          });
          if (!created) {
            await rule.update({
              periodLabel: period.periodLabel,
              dueDate: period.dueDate,
              verificationStatus: period.verificationStatus,
              ruleNote: period.ruleNote
            });
          }
        }
      }
    }
  }

  static async down() {
    await TaxDeadlineRule.destroy({ where: {} });
  }
}
