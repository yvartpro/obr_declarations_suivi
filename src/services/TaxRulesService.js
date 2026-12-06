import { ClientTax, TaxSchedule, TaxType } from '../database/index.js';
import { OFFICIAL_SOURCES, TAX_GENERAL_NOTES, TAX_VERIFICATION } from '../domain/taxCatalog.js';

const VERIFICATION_LABELS = {
  confirmed: 'Confirmé',
  verify: 'À vérifier',
  assumption: 'Hypothèse à confirmer'
};

class TaxRulesService {
  async getAll() {
    const taxes = await TaxType.findAll({
      where: { archivedAt: null },
      order: [
        ['sortOrder', 'ASC'],
        ['code', 'ASC']
      ]
    });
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

    const schedules = await TaxSchedule.findAll({
      where: { archivedAt: null },
      attributes: [
        'id',
        'taxTypeId',
        'name',
        'scheduleType',
        'frequency',
        'config',
        'isActive',
        'verificationStatus',
        'effectiveFrom',
        'effectiveTo',
        'version'
      ],
      order: [
        ['taxTypeId', 'ASC'],
        ['version', 'DESC']
      ]
    });
    const schedulesByTax = new Map();
    for (const schedule of schedules) {
      const key = String(schedule.taxTypeId);
      if (!schedulesByTax.has(key)) schedulesByTax.set(key, []);
      schedulesByTax.get(key).push(schedule.toJSON());
    }

    return {
      rules: taxes.map((tax) => {
        const taxSchedules = schedulesByTax.get(String(tax.id)) ?? [];
        const activeSchedules = taxSchedules.filter((schedule) => schedule.isActive);
        return {
          id: tax.id,
          code: tax.code,
          label: tax.label,
          description: tax.description,
          frequency: tax.frequency,
          deadlineSummary: tax.deadlineSummary,
          notes: tax.notes,
          verificationStatus: tax.verificationStatus,
          verificationLabel: VERIFICATION_LABELS[tax.verificationStatus] ?? tax.verificationStatus,
          sourceUrl: tax.sourceUrl,
          sourceDescription: tax.sourceDescription,
          paymentRequired: tax.paymentRequired,
          isActive: tax.isActive,
          isArchived: Boolean(tax.archivedAt),
          scheduled: activeSchedules.length > 0,
          clientCount: countByTax.get(String(tax.id)) ?? 0,
          schedules: taxSchedules
        };
      }),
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
