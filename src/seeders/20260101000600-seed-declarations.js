import {
  ActivityLog,
  Client,
  ClientTax,
  Declaration,
  TaxDeadlineRule,
  TaxType,
  User
} from '../database/index.js';
import { CLIENT_STATUS } from '../domain/declarations.js';

/**
 * Génère l'historique initial des déclarations à partir des affectations
 * client ↔ taxe et des règles d'échéance persistées. Aucune obligation
 * antérieure à la date de suivi du client n'est créée.
 */
export default class SeedDeclarations {
  static async up() {
    const admin = await User.findOne({ where: { role: 'admin' } });
    const clients = await Client.findAll({
      where: { status: CLIENT_STATUS.ACTIVE },
      include: [
        { model: ClientTax, as: 'taxAssignments', where: { isActive: true }, required: true },
        { model: TaxType, as: 'taxTypes', through: { attributes: [] }, required: true }
      ]
    });

    const rules = await TaxDeadlineRule.findAll({
      include: [{ model: TaxType, as: 'taxType' }]
    });

    const rulesByTaxId = new Map();
    for (const rule of rules) {
      if (!rulesByTaxId.has(rule.taxTypeId)) rulesByTaxId.set(rule.taxTypeId, []);
      rulesByTaxId.get(rule.taxTypeId).push(rule);
    }

    const rows = [];
    for (const client of clients) {
      const start = client.monitoringStartedAt ?? client.registeredAt;
      for (const tax of client.taxTypes) {
        for (const rule of rulesByTaxId.get(tax.id) ?? []) {
          const periodEnd = rule.periodEndDate ?? rule.dueDate;
          if (start && periodEnd < start) continue;
          rows.push({
            clientId: client.id,
            taxTypeId: tax.id,
            deadlineRuleId: rule.id,
            scheduleVersion: rule.scheduleVersion,
            periodKey: rule.periodKey,
            periodLabel: rule.periodLabel,
            dueDate: rule.dueDate,
            status: 'a_faire',
            source: 'generated',
            createdBy: admin?.id ?? null,
            updatedBy: admin?.id ?? null
          });
        }
      }
    }

    for (let index = 0; index < rows.length; index += 250) {
      await Declaration.bulkCreate(rows.slice(index, index + 250), {
        ignoreDuplicates: true,
        validate: false
      });
    }

    const existingLog = await ActivityLog.findOne({
      where: { action: 'seed.declarations_generated' }
    });
    if (!existingLog) {
      await ActivityLog.create({
        userId: admin?.id ?? null,
        action: 'seed.declarations_generated',
        entityType: 'system',
        description: `Échéancier initial généré : ${rows.length} déclarations pour 2026–2027.`,
        metadata: { count: rows.length }
      });
    }
  }

  static async down() {
    await Declaration.destroy({ where: { source: 'generated' } });
  }
}
