import { TAX_CATALOG } from '../domain/taxCatalog.js';
import { TaxType } from '../database/index.js';

export default class SeedTaxTypes {
  static async up() {
    for (const tax of TAX_CATALOG) {
      await TaxType.upsert({
        code: tax.code,
        label: tax.label,
        description: tax.description,
        frequency: tax.frequency,
        deadlineSummary: tax.deadlineSummary,
        notes: tax.notes,
        verificationStatus: tax.verificationStatus,
        sourceUrl: tax.sourceUrl,
        paymentRequired: tax.paymentRequired,
        sortOrder: tax.sortOrder,
        isActive: true
      });
    }
  }

  static async down() {
    await TaxType.destroy({ where: { code: TAX_CATALOG.map((tax) => tax.code) } });
  }
}
