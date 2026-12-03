import { Op } from 'sequelize';
import {
  ActivityLog,
  Client,
  ClientTax,
  Declaration,
  TaxDeadlineRule,
  TaxType
} from '../database/index.js';
import { sequelize } from '../config/database.js';
import {
  DECLARATION_STATUS,
  DECLARATION_STATUS_LABELS
} from '../domain/declarations.js';
import { ApiError } from '../utils/ApiError.js';
import { todayInTimeZone } from '../utils/dates.js';
import activityService from './ActivityService.js';
import { taxScheduleService } from './TaxScheduleService.js';

const declarationIncludes = [
  { model: Client, as: 'client', attributes: ['id', 'name', 'registrationNumber', 'status'] },
  { model: TaxType, as: 'taxType', attributes: ['id', 'code', 'label', 'paymentRequired'] }
];

class DeclarationService {
  async findById(id, { transaction } = {}) {
    return Declaration.findByPk(id, {
      include: declarationIncludes,
      transaction
    });
  }

  async syncRulesForYear(year, { transaction } = {}) {
    const taxTypes = await TaxType.findAll({ where: { isActive: true }, transaction });
    let rules = 0;

    for (const tax of taxTypes) {
      if (tax.frequency === 'none') continue;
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
          },
          transaction
        });
        if (!created) {
          await rule.update(
            {
              fiscalYear: period.fiscalYear,
              periodLabel: period.periodLabel,
              dueDate: period.dueDate,
              verificationStatus: period.verificationStatus,
              ruleNote: period.ruleNote
            },
            { transaction }
          );
        }
        rules += 1;
      }
    }

    return rules;
  }

  async syncYear(year, { userId } = {}) {
    const before = await Declaration.count();
    let rules = 0;

    await sequelize.transaction(async (transaction) => {
      rules = await this.syncRulesForYear(year, { transaction });

      const clients = await Client.findAll({
        where: { status: 'active' },
        include: [
          {
            model: ClientTax,
            as: 'taxAssignments',
            where: { isActive: true },
            required: true
          },
          { model: TaxType, as: 'taxTypes', through: { attributes: [] }, required: true }
        ],
        transaction
      });

      const rulesByTaxId = new Map();
      const yearRules = await TaxDeadlineRule.findAll({
        where: { scheduleYear: year },
        transaction
      });
      for (const rule of yearRules) {
        if (!rulesByTaxId.has(rule.taxTypeId)) rulesByTaxId.set(rule.taxTypeId, []);
        rulesByTaxId.get(rule.taxTypeId).push(rule);
      }

      const rows = [];
      for (const client of clients) {
        for (const tax of client.taxTypes) {
          for (const rule of rulesByTaxId.get(tax.id) ?? []) {
            rows.push({
              clientId: client.id,
              taxTypeId: tax.id,
              deadlineRuleId: rule.id,
              periodKey: rule.periodKey,
              periodLabel: rule.periodLabel,
              dueDate: rule.dueDate,
              status: DECLARATION_STATUS.A_FAIRE,
              source: 'generated',
              createdBy: userId ?? null,
              updatedBy: userId ?? null
            });
          }
        }
      }

      for (let index = 0; index < rows.length; index += 250) {
        await Declaration.bulkCreate(rows.slice(index, index + 250), {
          ignoreDuplicates: true,
          validate: false,
          transaction
        });
      }
    });

    const after = await Declaration.count();
    const created = Math.max(0, after - before);

    if (userId) {
      await activityService.log({
        userId,
        action: 'schedule.year_generated',
        entityType: 'schedule',
        entityId: year,
        description: `Échéancier ${year} synchronisé : ${created} nouvelle(s) déclaration(s).`,
        metadata: { year, rules, created }
      });
    }

    return { year, rules, created };
  }

  async generateForClient(clientId, { years = null, userId = null, transaction } = {}) {
    const assignments = await ClientTax.findAll({
      where: { clientId, isActive: true },
      include: [{ model: TaxType, as: 'taxType' }],
      transaction
    });
    if (!assignments.length) return { attempted: 0, created: 0 };

    const taxTypeIds = assignments.map((assignment) => assignment.taxTypeId);
    const where = { taxTypeId: { [Op.in]: taxTypeIds } };
    if (years?.length) where.scheduleYear = { [Op.in]: years };

    const rules = await TaxDeadlineRule.findAll({ where, transaction });
    if (!rules.length) return { attempted: 0, created: 0 };

    const rows = rules.map((rule) => ({
      clientId,
      taxTypeId: rule.taxTypeId,
      deadlineRuleId: rule.id,
      periodKey: rule.periodKey,
      periodLabel: rule.periodLabel,
      dueDate: rule.dueDate,
      status: DECLARATION_STATUS.A_FAIRE,
      source: 'generated',
      createdBy: userId,
      updatedBy: userId
    }));

    const existing = await Declaration.findAll({
      attributes: ['taxTypeId', 'periodKey'],
      where: { clientId },
      transaction
    });
    const existingKeys = new Set(existing.map((item) => `${item.taxTypeId}:${item.periodKey}`));
    const missing = rows.filter(
      (row) => !existingKeys.has(`${row.taxTypeId}:${row.periodKey}`)
    );

    if (missing.length) {
      await Declaration.bulkCreate(missing, {
        ignoreDuplicates: true,
        validate: false,
        transaction
      });
    }
    return { attempted: rows.length, created: missing.length };
  }

  async availablePeriods({ clientId, taxTypeId }) {
    const assignment = await ClientTax.findOne({
      where: { clientId, taxTypeId, isActive: true }
    });
    if (!assignment) {
      throw ApiError.unprocessable("Cette taxe n'est pas affectée au client.");
    }

    const rules = await TaxDeadlineRule.findAll({
      where: { taxTypeId },
      order: [['dueDate', 'DESC']]
    });
    const existing = await Declaration.findAll({
      attributes: ['periodKey'],
      where: { clientId, taxTypeId }
    });
    const existingKeys = new Set(existing.map((declaration) => declaration.periodKey));

    return rules.map((rule) => ({
      periodKey: rule.periodKey,
      periodLabel: rule.periodLabel,
      dueDate: rule.dueDate,
      scheduleYear: rule.scheduleYear,
      alreadyRecorded: existingKeys.has(rule.periodKey)
    }));
  }

  async createManual({ clientId, taxTypeId, periodKey, notes }, { userId }) {
    return sequelize.transaction(async (transaction) => {
      const client = await Client.findByPk(clientId, { transaction });
      if (!client) throw ApiError.notFound('Client introuvable.');

      const assignment = await ClientTax.findOne({
        where: { clientId, taxTypeId, isActive: true },
        transaction
      });
      if (!assignment) {
        throw ApiError.unprocessable("Cette taxe n'est pas affectée au client.");
      }

      const rule = await TaxDeadlineRule.findOne({
        where: { taxTypeId, periodKey },
        transaction
      });
      if (!rule) {
        throw ApiError.unprocessable(
          "Période introuvable dans l'échéancier. Utilisez une période officielle."
        );
      }

      const existing = await Declaration.findOne({
        where: { clientId, taxTypeId, periodKey },
        transaction
      });
      if (existing) {
        throw ApiError.conflict('Cette déclaration existe déjà.');
      }

      const declaration = await Declaration.create(
        {
          clientId,
          taxTypeId,
          deadlineRuleId: rule.id,
          periodKey: rule.periodKey,
          periodLabel: rule.periodLabel,
          dueDate: rule.dueDate,
          status: DECLARATION_STATUS.A_FAIRE,
          notes: notes || null,
          source: 'manual',
          createdBy: userId,
          updatedBy: userId
        },
        { transaction }
      );

      await activityService.log(
        {
          userId,
          action: 'declaration.created',
          entityType: 'declaration',
          entityId: declaration.id,
          clientId,
          declarationId: declaration.id,
          description: `Déclaration ajoutée : ${client.name} — ${rule.periodLabel}, échéance ${rule.dueDate}.`,
          metadata: { taxTypeId, periodKey }
        },
        { transaction }
      );

      return Declaration.findByPk(declaration.id, {
        include: declarationIncludes,
        transaction
      });
    });
  }

  async updateStatus(id, { status, declaredAt, paidAt, notes }, { userId }) {
    return sequelize.transaction(async (transaction) => {
      const declaration = await Declaration.findByPk(id, {
        include: declarationIncludes,
        transaction,
        lock: transaction.LOCK.UPDATE
      });
      if (!declaration) throw ApiError.notFound('Déclaration introuvable.');

      const previous = declaration.status;
      const today = todayInTimeZone();

      if (status === DECLARATION_STATUS.A_FAIRE) {
        declaration.declaredAt = null;
        declaration.paidAt = null;
      } else if (status === DECLARATION_STATUS.DECLARE) {
        declaration.declaredAt =
          declaredAt !== undefined ? declaredAt : declaration.declaredAt || today;
        declaration.paidAt = null;
      } else if (status === DECLARATION_STATUS.DECLARE_PAYE) {
        declaration.declaredAt =
          declaredAt !== undefined ? declaredAt : declaration.declaredAt || today;
        declaration.paidAt = paidAt !== undefined ? paidAt : declaration.paidAt || today;
      }

      if (notes !== undefined) declaration.notes = notes;
      declaration.status = status;
      declaration.updatedBy = userId;
      await declaration.save({ transaction });

      if (previous !== status) {
        await activityService.log(
          {
            userId,
            action: 'declaration.status_changed',
            entityType: 'declaration',
            entityId: declaration.id,
            clientId: declaration.clientId,
            declarationId: declaration.id,
            description: `${declaration.client.name} — ${declaration.taxType.label} — ${declaration.periodLabel} : ${DECLARATION_STATUS_LABELS[previous]} → ${DECLARATION_STATUS_LABELS[status]}.`,
            metadata: { from: previous, to: status }
          },
          { transaction }
        );
      }

      return Declaration.findByPk(id, {
        include: declarationIncludes,
        transaction
      });
    });
  }

  async updateDetails(id, { notes, declaredAt, paidAt }, { userId }) {
    const declaration = await Declaration.findByPk(id, { include: declarationIncludes });
    if (!declaration) throw ApiError.notFound('Déclaration introuvable.');

    if (paidAt !== undefined && declaration.status !== DECLARATION_STATUS.DECLARE_PAYE) {
      throw ApiError.unprocessable(
        'La date de paiement ne peut être renseignée que pour une déclaration payée.'
      );
    }

    if (notes !== undefined) declaration.notes = notes;
    if (declaredAt !== undefined) {
      if (
        declaration.status === DECLARATION_STATUS.A_FAIRE &&
        declaredAt !== null
      ) {
        throw ApiError.unprocessable(
          'Une déclaration « À faire » ne peut pas avoir de date de déclaration.'
        );
      }
      declaration.declaredAt = declaredAt;
    }
    if (paidAt !== undefined) declaration.paidAt = paidAt;
    declaration.updatedBy = userId;
    await declaration.save();

    await activityService.log({
      userId,
      action: 'declaration.updated',
      entityType: 'declaration',
      entityId: declaration.id,
      clientId: declaration.clientId,
      declarationId: declaration.id,
      description: `Déclaration mise à jour : ${declaration.client.name} — ${declaration.taxType.label} — ${declaration.periodLabel}.`
    });

    return this.findById(id);
  }

  async setNotes(id, notes, { userId }) {
    return this.updateDetails(id, { notes }, { userId });
  }
}

export default new DeclarationService();
