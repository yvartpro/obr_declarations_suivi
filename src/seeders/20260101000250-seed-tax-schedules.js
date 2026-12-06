import { SCHEDULE_CONFIG_BY_CODE } from '../domain/schedules.js';
import { TaxSchedule, TaxType } from '../database/index.js';

/**
 * Amorce un planning actif par taxe planifiée. Le moteur ne contient aucune
 * date codée en dur : les définitions ci-dessous sont copiées en base puis
 * modifiables par l'administrateur.
 */
export default class SeedTaxSchedules {
  static async up() {
    const taxTypes = await TaxType.findAll();
    const byCode = new Map(taxTypes.map((tax) => [tax.code, tax]));

    for (const [code, definition] of Object.entries(SCHEDULE_CONFIG_BY_CODE)) {
      const tax = byCode.get(code);
      if (!tax) continue;
      const existing = await TaxSchedule.findOne({ where: { taxTypeId: tax.id } });
      if (existing) continue;

      await TaxSchedule.create({
        taxTypeId: tax.id,
        name: definition.name,
        scheduleType: definition.scheduleType,
        frequency: definition.frequency,
        config: definition.config,
        effectiveFrom: '2025-01-01',
        effectiveTo: null,
        verificationStatus: tax.verificationStatus,
        sourceUrl: tax.sourceUrl,
        sourceDescription: tax.sourceDescription ?? 'Source officielle OBR.',
        notes: null,
        version: 1,
        isActive: true
      });
    }
  }

  static async down() {
    await TaxSchedule.destroy({ where: {} });
  }
}
