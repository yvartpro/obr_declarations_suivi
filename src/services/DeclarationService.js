import { Op } from 'sequelize';
import {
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
import { isValidIsoDate, todayInTimeZone } from '../utils/dates.js';
import activityService from './ActivityService.js';
import { taxScheduleService } from './TaxScheduleService.js';

const declarationIncludes = [
  { model: Client, as: 'client', attributes: ['id', 'name', 'registrationNumber', 'status'] },
  { model: TaxType, as: 'taxType', attributes: ['id', 'code', 'label', 'paymentRequired'] }
];

function clientMonitoringStart(client) {
  return client.monitoringStartedAt ?? client.registeredAt;
}

function rulePeriodEnd(rule) {
  return rule.periodEndDate ?? rule.dueDate;
}

function ruleBelongsToMonitoring(rule, start) {
  if (!start) return true;
  return rulePeriodEnd(rule) >= start;
}

function sortByDueDate(a, b) {
  return String(a.dueDate).localeCompare(String(b.dueDate));
}

class DeclarationService {
  async findById(id, { transaction } = {}) {
    return Declaration.findByPk(id, {
      include: declarationIncludes,
      transaction
    });
  }

  /**
   * Crée les règles d'échéance manquantes à partir des plannings actifs.
   * Les règles existantes ne sont jamais réécrites : une modification de
   * planning ne déplace donc pas silencieusement une obligation historique.
   */
  async syncRulesForYear(year, { transaction } = {}) {
    const taxTypes = await TaxType.findAll({
      where: { isActive: true, archivedAt: null },
      transaction
    });
    let rules = 0;
    let created = 0;

    for (const tax of taxTypes) {
      const schedule = await taxScheduleService.getActiveScheduleForTax(tax.id, {
        at: `${year}-12-31`,
        transaction
      });
      if (!schedule) continue;

      const periods = taxScheduleService.periodsForSchedule(schedule, tax, year);
      for (const period of periods) {
        const [rule, wasCreated] = await TaxDeadlineRule.findOrCreate({
          where: {
            taxTypeId: tax.id,
            scheduleYear: period.scheduleYear,
            periodKey: period.periodKey
          },
          defaults: {
            taxTypeId: tax.id,
            taxScheduleId: schedule.id,
            scheduleVersion: schedule.version,
            scheduleYear: period.scheduleYear,
            fiscalYear: period.fiscalYear,
            periodKey: period.periodKey,
            periodLabel: period.periodLabel,
            periodStartDate: period.periodStartDate,
            periodEndDate: period.periodEndDate,
            dueDate: period.dueDate,
            verificationStatus: period.verificationStatus,
            ruleNote: period.ruleNote
          },
          transaction
        });
        if (wasCreated) created += 1;
        else {
          const patch = {};
          if (!rule.taxScheduleId) patch.taxScheduleId = schedule.id;
          if (!rule.scheduleVersion) patch.scheduleVersion = schedule.version;
          if (!rule.periodStartDate) patch.periodStartDate = period.periodStartDate;
          if (!rule.periodEndDate) patch.periodEndDate = period.periodEndDate;
          if (Object.keys(patch).length) await rule.update(patch, { transaction });
        }
        rules += 1;
      }
    }

    return { rules, created };
  }

  async syncYear(year, { userId } = {}) {
    if (!Number.isInteger(year) || year < 2000 || year > 2200) {
      throw ApiError.unprocessable('Année invalide.');
    }

    return sequelize.transaction(async (transaction) => {
      const ruleResult = await this.syncRulesForYear(year, { transaction });

      const clients = await Client.findAll({
        where: { status: 'active' },
        include: [
          {
            model: TaxType,
            as: 'taxTypes',
            through: { attributes: [] },
            where: { isActive: true, archivedAt: null },
            required: true
          }
        ],
        transaction
      });

      const yearRules = await TaxDeadlineRule.findAll({
        where: { scheduleYear: year },
        transaction
      });
      const rulesByTaxId = new Map();
      for (const rule of yearRules) {
        if (!rulesByTaxId.has(rule.taxTypeId)) rulesByTaxId.set(rule.taxTypeId, []);
        rulesByTaxId.get(rule.taxTypeId).push(rule);
      }

      const existing = await Declaration.findAll({
        attributes: ['clientId', 'taxTypeId', 'periodKey'],
        transaction
      });
      const existingKeys = new Set(
        existing.map((item) => `${item.clientId}:${item.taxTypeId}:${item.periodKey}`)
      );

      const rows = [];
      let skippedBeforeMonitoring = 0;
      for (const client of clients) {
        const start = clientMonitoringStart(client);
        for (const tax of client.taxTypes) {
          for (const rule of rulesByTaxId.get(tax.id) ?? []) {
            if (!ruleBelongsToMonitoring(rule, start)) {
              skippedBeforeMonitoring += 1;
              continue;
            }
            const key = `${client.id}:${tax.id}:${rule.periodKey}`;
            if (existingKeys.has(key)) continue;
            rows.push({
              clientId: client.id,
              taxTypeId: tax.id,
              deadlineRuleId: rule.id,
              scheduleVersion: rule.scheduleVersion,
              periodKey: rule.periodKey,
              periodLabel: rule.periodLabel,
              dueDate: rule.dueDate,
              status: DECLARATION_STATUS.A_FAIRE,
              source: 'generated',
              createdBy: userId ?? null,
              updatedBy: userId ?? null
            });
            existingKeys.add(key);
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

      const created = rows.length;
      if (userId) {
        await activityService.log(
          {
            userId,
            action: 'schedule.year_generated',
            entityType: 'schedule',
            entityId: year,
            description: `Échéancier ${year} synchronisé : ${created} nouvelle(s) déclaration(s).`,
            after: { year, rules: ruleResult.rules, created },
            metadata: { year, rules: ruleResult.rules, created, skippedBeforeMonitoring }
          },
          { transaction }
        );
      }

      return {
        year,
        rules: ruleResult.rules,
        created,
        skippedBeforeMonitoring
      };
    });
  }

  async generateForClient(
    clientId,
    { years = null, userId = null, transaction, fromDate = null, toDate = null } = {}
  ) {
    const client = await Client.findByPk(clientId, { transaction });
    if (!client) return { attempted: 0, created: 0, skipped: 0 };
    const start = clientMonitoringStart(client);

    const assignments = await ClientTax.findAll({
      where: { clientId, isActive: true },
      include: [{ model: TaxType, as: 'taxType' }],
      transaction
    });
    if (!assignments.length) return { attempted: 0, created: 0, skipped: 0 };

    const taxTypeIds = assignments.map((assignment) => assignment.taxTypeId);
    const where = { taxTypeId: { [Op.in]: taxTypeIds } };
    if (years?.length) where.scheduleYear = { [Op.in]: years };
    if (fromDate) where.dueDate = { [Op.gte]: fromDate };
    if (toDate) where.dueDate = { ...(where.dueDate ?? {}), [Op.lte]: toDate };

    const rules = await TaxDeadlineRule.findAll({ where, transaction });
    if (!rules.length) return { attempted: 0, created: 0, skipped: 0 };

    const eligible = rules.filter((rule) => {
      if (!fromDate && !ruleBelongsToMonitoring(rule, start)) return false;
      return true;
    });
    const rows = eligible.map((rule) => ({
      clientId,
      taxTypeId: rule.taxTypeId,
      deadlineRuleId: rule.id,
      scheduleVersion: rule.scheduleVersion,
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
    return {
      attempted: rows.length,
      created: missing.length,
      skipped: rows.length - missing.length
    };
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
      periodStartDate: rule.periodStartDate,
      periodEndDate: rule.periodEndDate,
      scheduleYear: rule.scheduleYear,
      alreadyRecorded: existingKeys.has(rule.periodKey)
    }));
  }

  /** Prévisualise un rattrapage historique sans rien écrire. */
  async previewBackfill({ clientId, taxTypeId = null, from, to }) {
    if (!isValidIsoDate(from) || !isValidIsoDate(to)) {
      throw ApiError.unprocessable('Période de rattrapage invalide.');
    }
    if (from > to) throw ApiError.unprocessable('La date de début dépasse la date de fin.');

    const client = await Client.findByPk(clientId);
    if (!client) throw ApiError.notFound('Client introuvable.');

    const assignments = await ClientTax.findAll({
      where: { clientId, isActive: true },
      include: [{ model: TaxType, as: 'taxType' }]
    });
    const selected = taxTypeId
      ? assignments.filter((assignment) => assignment.taxTypeId === Number(taxTypeId))
      : assignments;
    if (!selected.length) {
      throw ApiError.unprocessable("Aucune taxe active ne correspond à ce rattrapage.");
    }

    const rules = await TaxDeadlineRule.findAll({
      where: {
        taxTypeId: { [Op.in]: selected.map((assignment) => assignment.taxTypeId) },
        dueDate: { [Op.gte]: from, [Op.lte]: to }
      },
      include: [{ model: TaxType, as: 'taxType', attributes: ['id', 'code', 'label'] }],
      order: [
        ['dueDate', 'ASC'],
        ['id', 'ASC']
      ]
    });

    const existing = await Declaration.findAll({
      attributes: ['taxTypeId', 'periodKey'],
      where: { clientId }
    });
    const existingKeys = new Set(existing.map((item) => `${item.taxTypeId}:${item.periodKey}`));

    const periods = rules.map((rule) => ({
      deadlineRuleId: rule.id,
      taxTypeId: rule.taxTypeId,
      taxCode: rule.taxType?.code,
      taxLabel: rule.taxType?.label,
      periodKey: rule.periodKey,
      periodLabel: rule.periodLabel,
      periodStartDate: rule.periodStartDate,
      periodEndDate: rule.periodEndDate,
      dueDate: rule.dueDate,
      scheduleVersion: rule.scheduleVersion,
      alreadyRecorded: existingKeys.has(`${rule.taxTypeId}:${rule.periodKey}`)
    }));

    return {
      clientId: client.id,
      clientName: client.name,
      monitoringStartedAt: clientMonitoringStart(client),
      from,
      to,
      periods,
      creatable: periods.filter((period) => !period.alreadyRecorded).length,
      alreadyRecorded: periods.filter((period) => period.alreadyRecorded).length
    };
  }

  /** Rattrapage historique explicitement confirmé et journalisé. */
  async backfill({ clientId, taxTypeId = null, from, to, confirm, reason }, { userId }) {
    if (confirm !== true) {
      throw ApiError.unprocessable(
        'Le rattrapage historique doit être confirmé explicitement.',
        { confirm: 'Confirmez le rattrapage après avoir vérifié les périodes.' }
      );
    }
    const preview = await this.previewBackfill({ clientId, taxTypeId, from, to });
    const toCreate = preview.periods.filter((period) => !period.alreadyRecorded);
    if (!toCreate.length) {
      return { ...preview, created: 0 };
    }

    await sequelize.transaction(async (transaction) => {
      const rows = toCreate.map((period) => ({
        clientId,
        taxTypeId: period.taxTypeId,
        deadlineRuleId: period.deadlineRuleId,
        scheduleVersion: period.scheduleVersion ?? null,
        periodKey: period.periodKey,
        periodLabel: period.periodLabel,
        dueDate: period.dueDate,
        status: DECLARATION_STATUS.A_FAIRE,
        source: 'backfill',
        createdBy: userId,
        updatedBy: userId
      }));
      await Declaration.bulkCreate(rows, {
        ignoreDuplicates: true,
        validate: false,
        transaction
      });
      await activityService.log(
        {
          userId,
          action: 'declaration.backfilled',
          entityType: 'client',
          entityId: clientId,
          clientId,
          description: `Rattrapage historique pour ${preview.clientName} : ${rows.length} déclaration(s) de ${from} à ${to}.`,
          reason: reason || null,
          after: { from, to, periods: rows.map((row) => row.periodKey) },
          metadata: { from, to, taxTypeId, count: rows.length }
        },
        { transaction }
      );
    });

    return { ...preview, created: toCreate.length };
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
      if (existing) throw ApiError.conflict('Cette déclaration existe déjà.');

      const declaration = await Declaration.create(
        {
          clientId,
          taxTypeId,
          deadlineRuleId: rule.id,
          scheduleVersion: rule.scheduleVersion,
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
          after: {
            taxTypeId,
            periodKey,
            dueDate: rule.dueDate,
            status: DECLARATION_STATUS.A_FAIRE
          },
          metadata: { taxTypeId, periodKey, dueDate: rule.dueDate, ruleId: rule.id }
        },
        { transaction }
      );

      return Declaration.findByPk(declaration.id, {
        include: declarationIncludes,
        transaction
      });
    });
  }

  async updateStatus(id, { status, declaredAt, paidAt, notes, reason }, { userId }) {
    return sequelize.transaction(async (transaction) => {
      const declaration = await Declaration.findByPk(id, {
        include: declarationIncludes,
        transaction,
        lock: transaction.LOCK.UPDATE
      });
      if (!declaration) throw ApiError.notFound('Déclaration introuvable.');

      const before = {
        status: declaration.status,
        declaredAt: declaration.declaredAt,
        paidAt: declaration.paidAt,
        notes: declaration.notes
      };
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

      if (before.status !== status || before.declaredAt !== declaration.declaredAt || before.paidAt !== declaration.paidAt) {
        await activityService.log(
          {
            userId,
            action: 'declaration.status_changed',
            entityType: 'declaration',
            entityId: declaration.id,
            clientId: declaration.clientId,
            declarationId: declaration.id,
            description: `${declaration.client.name} — ${declaration.taxType.label} — ${declaration.periodLabel} : ${DECLARATION_STATUS_LABELS[before.status]} → ${DECLARATION_STATUS_LABELS[status]}.`,
            reason: reason || null,
            before,
            after: {
              status: declaration.status,
              declaredAt: declaration.declaredAt,
              paidAt: declaration.paidAt,
              notes: declaration.notes
            },
            metadata: { from: before.status, to: status }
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

  async updateDetails(id, { notes, declaredAt, paidAt, reason }, { userId }) {
    return sequelize.transaction(async (transaction) => {
      const declaration = await Declaration.findByPk(id, {
        include: declarationIncludes,
        transaction,
        lock: transaction.LOCK.UPDATE
      });
      if (!declaration) throw ApiError.notFound('Déclaration introuvable.');

      if (paidAt !== undefined && declaration.status !== DECLARATION_STATUS.DECLARE_PAYE) {
        throw ApiError.unprocessable(
          'La date de paiement ne peut être renseignée que pour une déclaration payée.'
        );
      }

      const before = {
        notes: declaration.notes,
        declaredAt: declaration.declaredAt,
        paidAt: declaration.paidAt
      };
      if (notes !== undefined) declaration.notes = notes;
      if (declaredAt !== undefined) {
        if (declaration.status === DECLARATION_STATUS.A_FAIRE && declaredAt !== null) {
          throw ApiError.unprocessable(
            'Une déclaration « À faire » ne peut pas avoir de date de déclaration.'
          );
        }
        declaration.declaredAt = declaredAt;
      }
      if (paidAt !== undefined) declaration.paidAt = paidAt;
      declaration.updatedBy = userId;
      await declaration.save({ transaction });

      await activityService.log(
        {
          userId,
          action: 'declaration.updated',
          entityType: 'declaration',
          entityId: declaration.id,
          clientId: declaration.clientId,
          declarationId: declaration.id,
          description: `Déclaration mise à jour : ${declaration.client.name} — ${declaration.taxType.label} — ${declaration.periodLabel}.`,
          reason: reason || null,
          before,
          after: {
            notes: declaration.notes,
            declaredAt: declaration.declaredAt,
            paidAt: declaration.paidAt
          }
        },
        { transaction }
      );

      return Declaration.findByPk(id, { include: declarationIncludes, transaction });
    });
  }

  async setNotes(id, notes, { userId }) {
    return this.updateDetails(id, { notes }, { userId });
  }

  /** Utilitaire public pour les tests et les rapports. */
  async rulesForClient(clientId) {
    const client = await Client.findByPk(clientId);
    if (!client) return [];
    const assignments = await ClientTax.findAll({
      where: { clientId, isActive: true },
      attributes: ['taxTypeId']
    });
    const rules = await TaxDeadlineRule.findAll({
      where: { taxTypeId: { [Op.in]: assignments.map((row) => row.taxTypeId) } }
    });
    return rules
      .filter((rule) => ruleBelongsToMonitoring(rule, clientMonitoringStart(client)))
      .sort(sortByDueDate);
  }
}

export default new DeclarationService();
