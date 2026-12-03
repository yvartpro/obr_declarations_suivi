import { Op } from 'sequelize';
import { ClientTax, TaxType } from '../database/index.js';
import {
  OFFICIAL_SOURCES,
  TAX_GENERAL_NOTES,
  TAX_VERIFICATION
} from '../domain/taxCatalog.js';

const VERIFICATION_LABELS = {
  confirmed: 'Confirmé',
  verify: 'À vérifier',
  assumption: 'Hypothèse à confirmer'
};

class TaxRulesService {
  async getAll() {
    const taxes = await TaxType.findAll({ order: [['sortOrder', 'ASC']] });
    const counts = await ClientTax.findAll({
      attributes: [
        'taxTypeId',
        [ClientTax.sequelize.fn('COUNT', ClientTax.sequelize.col('ClientTax.id')), 'count']
      ],
      where: { isActive: true },
      group: ['tax_type_id'],
      raw: true
    });
    const countByTax = new Map(counts.map((row) => [String(row.taxTypeId), Number(row.count)]));

    return {
      rules: taxes.map((tax) => ({
        id: tax.id,
        code: tax.code,
        label: tax.label,
        description: tax.description,
        frequency: tax.frequency,
        deadlineSummary: tax.deadlineSummary,
        notes: tax.notes,
        verificationStatus: tax.verificationStatus,
        verificationLabel:
          VERIFICATION_LABELS[tax.verificationStatus] ?? tax.verificationStatus,
        sourceUrl: tax.sourceUrl,
        paymentRequired: tax.paymentRequired,
        scheduled: tax.frequency !== 'none',
        clientCount: countByTax.get(String(tax.id)) ?? 0
      })),
      sources: OFFICIAL_SOURCES,
      generalNotes: TAX_GENERAL_NOTES,
      requiredVerification: taxes
        .filter((tax) => tax.verificationStatus !== TAX_VERIFICATION.CONFIRMED)
        .map((tax) => ({
          code: tax.code,
          label: tax.label,
          status: tax.verificationStatus,
          note: tax.notes
        }))
    };
  }
}

export default new TaxRulesService();
