import { TAX_CATALOG } from '../domain/taxCatalog.js';
import { TaxType } from '../database/index.js';

export default class SeedTaxTypes {
  static async up() {
    for (const tax of TAX_CATALOG) {
      const [record] = await TaxType.findOrCreate({
        where: { code: tax.code },
        defaults: {
          code: tax.code,
          label: tax.label,
          description: tax.description,
          frequency: tax.frequency,
          deadlineSummary: tax.deadlineSummary,
          notes: tax.notes,
          verificationStatus: tax.verificationStatus,
          sourceUrl: tax.sourceUrl,
          sourceDescription: tax.sourceDescription ?? 'Source officielle OBR.',
          paymentRequired: tax.paymentRequired,
          sortOrder: tax.sortOrder,
          isActive: true
        }
      });
      // Ne jamais écraser une configuration validée par le cabinet : on ne
      // complète que les champs encore vides.
      if (!record.sourceDescription) {
        await record.update({
          sourceDescription: tax.sourceDescription ?? 'Source officielle OBR.'
        });
      }
    }
  }

  static async down() {
    await TaxType.destroy({ where: { code: TAX_CATALOG.map((tax) => tax.code) } });
  }
}
