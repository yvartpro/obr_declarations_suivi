import { Op } from 'sequelize';
import {
  Client,
  DeadlineException,
  Declaration,
  TaxDeadlineRule,
  TaxType
} from '../database/index.js';
import { sequelize } from '../config/database.js';
import { DECLARATION_STATUS } from '../domain/declarations.js';
import { ApiError } from '../utils/ApiError.js';
import { isValidIsoDate, todayInTimeZone } from '../utils/dates.js';
import activityService from './ActivityService.js';

const SNAPSHOT_FIELDS = [
  'taxTypeId',
  'deadlineRuleId',
  'clientId',
  'periodKeys',
  'originalDueDate',
  'newDueDate',
  'effectiveFrom',
  'effectiveTo',
  'reason',
  'sourceUrl',
  'status',
  'appliedCount'
];

function snapshot(exception) {
  const data = {};
  for (const field of SNAPSHOT_FIELDS) data[field] = exception[field] ?? null;
  return data;
}

class DeadlineExceptionService {
  async list({ taxTypeId = null, clientId = null, status = '', page = 1, limit = 25 } = {}) {
    const where = {};
    if (taxTypeId) where.taxTypeId = taxTypeId;
    if (clientId) where.clientId = clientId;
    if (status) where.status = status;

    const { rows, count } = await DeadlineException.findAndCountAll({
      where,
      include: [
        { model: TaxType, as: 'taxType', attributes: ['id', 'code', 'label'] },
        { model: Client, as: 'client', attributes: ['id', 'name', 'registrationNumber'] }
      ],
      order: [
        ['createdAt', 'DESC'],
        ['id', 'DESC']
      ],
      limit,
      offset: (page - 1) * limit,
      distinct: true
    });

    return { rows, total: count };
  }

  async getById(id) {
    const exception = await DeadlineException.findByPk(id, {
      include: [
        { model: TaxType, as: 'taxType', attributes: ['id', 'code', 'label'] },
        { model: Client, as: 'client', attributes: ['id', 'name', 'registrationNumber'] },
        { model: TaxDeadlineRule, as: 'deadlineRule' }
      ]
    });
    if (!exception) throw ApiError.notFound('Exception de délai introuvable.');
    const declarations = await Declaration.findAll({
      where: { deadlineExceptionId: exception.id },
      attributes: ['id', 'clientId', 'periodKey', 'periodLabel', 'dueDate', 'originalDueDate', 'status'],
      order: [['dueDate', 'ASC']]
    });
    return { ...exception.toJSON(), declarations };
  }

  /**
   * Sélectionne les obligations ouvertes concernées par une exception.
   * Les déclarations déjà réglées ne sont jamais réécrites.
   */
  async selectTargets(data, { transaction, lock = false } = {}) {
    const where = {
      taxTypeId: data.taxTypeId,
      status: { [Op.ne]: DECLARATION_STATUS.DECLARE_PAYE }
    };
    if (data.clientId) where.clientId = data.clientId;
    if (data.deadlineRuleId) where.deadlineRuleId = data.deadlineRuleId;
    if (Array.isArray(data.periodKeys) && data.periodKeys.length) {
      where.periodKey = { [Op.in]: data.periodKeys };
    } else if (data.effectiveFrom || data.effectiveTo) {
      where.dueDate = {};
      if (data.effectiveFrom) where.dueDate[Op.gte] = data.effectiveFrom;
      if (data.effectiveTo) where.dueDate[Op.lte] = data.effectiveTo;
    } else if (data.originalDueDate) {
      where.dueDate = data.originalDueDate;
    }

    return Declaration.findAll({
      where,
      include: [
        { model: Client, as: 'client', attributes: ['id', 'name'] },
        { model: TaxType, as: 'taxType', attributes: ['id', 'code', 'label'] }
      ],
      order: [
        ['dueDate', 'ASC'],
        ['id', 'ASC']
      ],
      transaction,
      ...(lock && transaction ? { lock: transaction.LOCK.UPDATE } : {})
    });
  }

  async preview(data) {
    const targetTax = await TaxType.findByPk(data.taxTypeId);
    if (!targetTax) throw ApiError.notFound('Taxe introuvable.');
    const declarations = await this.selectTargets(data);
    const available = declarations.filter(
      (declaration) => !declaration.deadlineExceptionId
    );
    return {
      taxType: { id: targetTax.id, code: targetTax.code, label: targetTax.label },
      originalDueDate: data.originalDueDate ?? available[0]?.dueDate ?? null,
      newDueDate: data.newDueDate,
      affected: available.map((declaration) => ({
        id: declaration.id,
        clientId: declaration.clientId,
        clientName: declaration.client?.name ?? null,
        periodKey: declaration.periodKey,
        periodLabel: declaration.periodLabel,
        dueDate: declaration.dueDate,
        status: declaration.status
      })),
      alreadyRescheduled: declarations
        .filter((declaration) => declaration.deadlineExceptionId)
        .map((declaration) => declaration.id),
      count: available.length
    };
  }

  async create(data, { userId } = {}) {
    if (!isValidIsoDate(data.newDueDate)) {
      throw ApiError.unprocessable('La nouvelle échéance est invalide.');
    }
    const reason = String(data.reason ?? '').trim();
    if (!reason) {
      throw ApiError.unprocessable('Le motif de la prorogation est obligatoire.');
    }
    for (const field of ['originalDueDate', 'effectiveFrom', 'effectiveTo']) {
      if (data[field] && !isValidIsoDate(data[field])) {
        throw ApiError.unprocessable('Une date de l’exception est invalide.');
      }
    }

    return sequelize.transaction(async (transaction) => {
      const tax = await TaxType.findByPk(data.taxTypeId, { transaction });
      if (!tax) throw ApiError.notFound('Taxe introuvable.');

      const declarations = await this.selectTargets(data, { transaction, lock: true });
      const eligible = declarations.filter((declaration) => !declaration.deadlineExceptionId);
      if (!eligible.length) {
        throw ApiError.conflict(
          'Aucune obligation ouverte à proroger. Les déclarations réglées ne sont jamais réécrites.',
          { matched: declarations.length }
        );
      }

      let originalDueDate = data.originalDueDate;
      if (!originalDueDate) {
        originalDueDate = eligible[0].dueDate;
      }

      const exception = await DeadlineException.create(
        {
          taxTypeId: tax.id,
          deadlineRuleId: data.deadlineRuleId ?? null,
          clientId: data.clientId ?? null,
          periodKeys: data.periodKeys?.length
            ? data.periodKeys
            : [...new Set(eligible.map((declaration) => declaration.periodKey))],
          originalDueDate,
          newDueDate: data.newDueDate,
          effectiveFrom: data.effectiveFrom ?? null,
          effectiveTo: data.effectiveTo ?? null,
          reason,
          sourceUrl: data.sourceUrl || null,
          status: 'active',
          appliedCount: eligible.length,
          createdBy: userId ?? null
        },
        { transaction }
      );

      const today = todayInTimeZone();
      for (const declaration of eligible) {
        declaration.originalDueDate = declaration.originalDueDate ?? declaration.dueDate;
        declaration.dueDate = data.newDueDate;
        declaration.deadlineExceptionId = exception.id;
        declaration.rescheduledAt = today;
        declaration.rescheduledBy = userId ?? null;
        declaration.updatedBy = userId ?? null;
        await declaration.save({ transaction });
      }

      await activityService.log(
        {
          userId,
          action: 'deadline.exception_created',
          entityType: 'deadline_exception',
          entityId: exception.id,
          clientId: data.clientId ?? null,
          description: `Prorogation ${tax.code} : ${originalDueDate} → ${data.newDueDate} pour ${eligible.length} obligation(s).`,
          reason,
          after: snapshot(exception),
          metadata: {
            taxTypeId: tax.id,
            declarations: eligible.map((declaration) => declaration.id)
          }
        },
        { transaction }
      );

      return { exception, affected: eligible.length };
    });
  }

  async cancel(id, { userId, reason } = {}) {
    return sequelize.transaction(async (transaction) => {
      const exception = await DeadlineException.findByPk(id, {
        transaction,
        lock: transaction.LOCK.UPDATE
      });
      if (!exception) throw ApiError.notFound('Exception de délai introuvable.');
      if (exception.status === 'cancelled') {
        throw ApiError.conflict('Cette exception est déjà annulée.');
      }

      const declarations = await Declaration.findAll({
        where: {
          deadlineExceptionId: exception.id,
          status: { [Op.ne]: DECLARATION_STATUS.DECLARE_PAYE }
        },
        transaction,
        lock: transaction.LOCK.UPDATE
      });

      let reverted = 0;
      for (const declaration of declarations) {
        if (declaration.dueDate !== exception.newDueDate) continue;
        declaration.dueDate = declaration.originalDueDate ?? exception.originalDueDate;
        declaration.originalDueDate = null;
        declaration.deadlineExceptionId = null;
        declaration.rescheduledAt = null;
        declaration.rescheduledBy = null;
        declaration.updatedBy = userId ?? null;
        await declaration.save({ transaction });
        reverted += 1;
      }

      const before = snapshot(exception);
      await exception.update(
        {
          status: 'cancelled',
          cancelledBy: userId ?? null,
          cancelledAt: new Date()
        },
        { transaction }
      );

      await activityService.log(
        {
          userId,
          action: 'deadline.exception_cancelled',
          entityType: 'deadline_exception',
          entityId: exception.id,
          clientId: exception.clientId,
          description: `Prorogation annulée : ${exception.originalDueDate} → ${exception.newDueDate}. ${reverted} obligation(s) restaurée(s).`,
          reason: reason || null,
          before,
          after: snapshot(exception),
          metadata: { reverted }
        },
        { transaction }
      );

      return { exception, reverted };
    });
  }
}

export default new DeadlineExceptionService();
