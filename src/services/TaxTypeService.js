import { Op } from 'sequelize';
import {
  ClientTax,
  DeadlineException,
  Declaration,
  TaxDeadlineRule,
  TaxSchedule,
  TaxType
} from '../database/index.js';
import { sequelize } from '../config/database.js';
import { ApiError } from '../utils/ApiError.js';
import { isValidIsoDate, todayInTimeZone } from '../utils/dates.js';
import activityService from './ActivityService.js';

export const TAX_FREQUENCIES = Object.freeze([
  'monthly',
  'quarterly',
  'annual',
  'provisional',
  'none'
]);
export const TAX_VERIFICATION_STATUSES = Object.freeze([
  'confirmed',
  'verify',
  'assumption'
]);

const SORTABLE = Object.freeze({
  code: ['code', 'ASC'],
  label: ['label', 'ASC'],
  frequency: ['frequency', 'ASC'],
  sortOrder: ['sortOrder', 'ASC'],
  createdAt: ['createdAt', 'DESC'],
  updatedAt: ['updatedAt', 'DESC']
});

const SNAPSHOT_FIELDS = [
  'code',
  'label',
  'description',
  'frequency',
  'deadlineSummary',
  'notes',
  'verificationStatus',
  'sourceUrl',
  'sourceDescription',
  'paymentRequired',
  'sortOrder',
  'isActive',
  'archivedAt'
];

function normalizeCode(value) {
  return String(value ?? '')
    .trim()
    .toUpperCase();
}

function normalizeText(value) {
  return value === null || value === undefined ? null : String(value).trim() || null;
}

function snapshot(tax) {
  const data = {};
  for (const field of SNAPSHOT_FIELDS) data[field] = tax[field] ?? null;
  return data;
}

function statusWhere(status) {
  if (status === 'active') return { isActive: true, archivedAt: null };
  if (status === 'inactive') return { isActive: false, archivedAt: null };
  if (status === 'archived') return { archivedAt: { [Op.ne]: null } };
  return {};
}

class TaxTypeService {
  async list({
    q = '',
    status = '',
    verification = '',
    frequency = '',
    page = 1,
    limit = 25,
    sort = 'sortOrder'
  } = {}) {
    const where = { ...statusWhere(status) };
    if (verification) where.verificationStatus = verification;
    if (frequency) where.frequency = frequency;
    const search = String(q || '').trim();
    if (search) {
      where[Op.or] = [
        { code: { [Op.like]: `%${search}%` } },
        { label: { [Op.like]: `%${search}%` } },
        { description: { [Op.like]: `%${search}%` } },
        { deadlineSummary: { [Op.like]: `%${search}%` } }
      ];
    }

    const order = SORTABLE[sort] ?? SORTABLE.sortOrder;
    const offset = (page - 1) * limit;
    const { rows, count } = await TaxType.findAndCountAll({
      where,
      order: [order, ['id', 'ASC']],
      limit,
      offset
    });

    const ids = rows.map((row) => row.id);
    const [clientCounts, scheduleCounts, declarationCounts] = ids.length
      ? await Promise.all([
          ClientTax.findAll({
            attributes: [
              'taxTypeId',
              [ClientTax.sequelize.fn('COUNT', ClientTax.sequelize.col('id')), 'count']
            ],
            where: { taxTypeId: { [Op.in]: ids }, isActive: true },
            group: ['taxTypeId'],
            raw: true
          }),
          TaxSchedule.findAll({
            attributes: [
              'taxTypeId',
              [TaxSchedule.sequelize.fn('COUNT', TaxSchedule.sequelize.col('id')), 'count']
            ],
            where: { taxTypeId: { [Op.in]: ids }, archivedAt: null },
            group: ['taxTypeId'],
            raw: true
          }),
          Declaration.findAll({
            attributes: [
              'taxTypeId',
              [Declaration.sequelize.fn('COUNT', Declaration.sequelize.col('id')), 'count']
            ],
            where: { taxTypeId: { [Op.in]: ids } },
            group: ['taxTypeId'],
            raw: true
          })
        ])
      : [[], [], []];

    const asMap = (source) =>
      new Map(source.map((row) => [String(row.taxTypeId), Number(row.count)]));
    const clientCountByTax = asMap(clientCounts);
    const scheduleCountByTax = asMap(scheduleCounts);
    const declarationCountByTax = asMap(declarationCounts);

    return {
      rows: rows.map((tax) => ({
        ...tax.toJSON(),
        status: tax.status,
        clientCount: clientCountByTax.get(String(tax.id)) ?? 0,
        scheduleCount: scheduleCountByTax.get(String(tax.id)) ?? 0,
        declarationCount: declarationCountByTax.get(String(tax.id)) ?? 0
      })),
      total: count
    };
  }

  async getById(id, { transaction } = {}) {
    const tax = await TaxType.findByPk(id, {
      include: [
        {
          model: TaxSchedule,
          as: 'schedules',
          required: false,
          separate: true,
          order: [
            ['version', 'DESC'],
            ['id', 'DESC']
          ]
        }
      ],
      transaction
    });
    if (!tax) throw ApiError.notFound('Taxe introuvable.');
    return tax;
  }

  async create(data, { userId } = {}) {
    const code = normalizeCode(data.code);
    if (!code) throw ApiError.unprocessable('Le code de la taxe est obligatoire.');

    const existing = await TaxType.findOne({ where: { code } });
    if (existing) {
      throw ApiError.conflict('Ce code de taxe est déjà utilisé.', {
        code: 'Ce code existe déjà.'
      });
    }

    try {
      return await sequelize.transaction(async (transaction) => {
        const tax = await TaxType.create(
          {
            code,
            label: String(data.label ?? '').trim(),
            description: String(data.description ?? '').trim(),
            frequency: data.frequency ?? 'none',
            deadlineSummary: String(data.deadlineSummary ?? '').trim(),
            notes: normalizeText(data.notes),
            verificationStatus: data.verificationStatus ?? 'confirmed',
            sourceUrl: normalizeText(data.sourceUrl),
            sourceDescription: normalizeText(data.sourceDescription),
            paymentRequired: data.paymentRequired !== false,
            sortOrder: Number.isFinite(Number(data.sortOrder))
              ? Number(data.sortOrder)
              : 0,
            isActive: data.isActive !== false,
            createdBy: userId ?? null,
            updatedBy: userId ?? null
          },
          { transaction }
        );

        await activityService.log(
          {
            userId,
            action: 'tax_type.created',
            entityType: 'tax_type',
            entityId: tax.id,
            description: `Taxe créée : ${tax.code} — ${tax.label}.`,
            after: snapshot(tax),
            metadata: { code: tax.code }
          },
          { transaction }
        );

        return tax;
      });
    } catch (error) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        throw ApiError.conflict('Ce code de taxe est déjà utilisé.');
      }
      throw error;
    }
  }

  async update(id, data, { userId, reason } = {}) {
    return sequelize.transaction(async (transaction) => {
      const tax = await TaxType.findByPk(id, {
        transaction,
        lock: transaction.LOCK.UPDATE
      });
      if (!tax) throw ApiError.notFound('Taxe introuvable.');

      const before = snapshot(tax);
      const patch = {};

      if (data.code !== undefined) {
        const code = normalizeCode(data.code);
        if (!code) throw ApiError.unprocessable('Le code de la taxe est obligatoire.');
        if (code !== tax.code) {
          const duplicate = await TaxType.findOne({
            where: { code, id: { [Op.ne]: tax.id } },
            transaction
          });
          if (duplicate) throw ApiError.conflict('Ce code de taxe est déjà utilisé.');
          patch.code = code;
        }
      }
      for (const field of [
        'label',
        'description',
        'frequency',
        'deadlineSummary',
        'verificationStatus'
      ]) {
        if (data[field] !== undefined) patch[field] = String(data[field] ?? '').trim();
      }
      for (const field of ['notes', 'sourceUrl', 'sourceDescription']) {
        if (data[field] !== undefined) patch[field] = normalizeText(data[field]);
      }
      if (data.paymentRequired !== undefined) {
        patch.paymentRequired = Boolean(data.paymentRequired);
      }
      if (data.sortOrder !== undefined) {
        patch.sortOrder = Number(data.sortOrder) || 0;
      }

      const status = data.status ?? null;
      if (status) {
        if (!['active', 'inactive', 'archived'].includes(status)) {
          throw ApiError.unprocessable('Statut de taxe invalide.');
        }
        if (status === 'archived') {
          patch.isActive = false;
          patch.archivedAt = todayInTimeZone();
          patch.archivedBy = userId ?? null;
        } else {
          patch.isActive = status === 'active';
          patch.archivedAt = null;
          patch.archivedBy = null;
        }
      } else if (data.isActive !== undefined) {
        patch.isActive = Boolean(data.isActive);
      }
      if (data.archivedAt !== undefined) {
        patch.archivedAt = data.archivedAt;
        if (data.archivedAt) patch.isActive = false;
      }

      patch.updatedBy = userId ?? null;
      await tax.update(patch, { transaction });

      await activityService.log(
        {
          userId,
          action:
            status === 'archived'
              ? 'tax_type.archived'
              : status === 'active' && before.archivedAt
                ? 'tax_type.restored'
                : 'tax_type.updated',
          entityType: 'tax_type',
          entityId: tax.id,
          description: `Taxe mise à jour : ${tax.code} — ${tax.label}.`,
          reason: reason || null,
          before,
          after: snapshot(tax),
          metadata: { code: tax.code, status: tax.status }
        },
        { transaction }
      );

      return tax;
    });
  }

  async dependencies(id) {
    const [clientAssignments, schedules, deadlineRules, declarations, exceptions] =
      await Promise.all([
        ClientTax.count({ where: { taxTypeId: id } }),
        TaxSchedule.count({ where: { taxTypeId: id } }),
        TaxDeadlineRule.count({ where: { taxTypeId: id } }),
        Declaration.count({ where: { taxTypeId: id } }),
        DeadlineException.count({ where: { taxTypeId: id } })
      ]);
    return { clientAssignments, schedules, deadlineRules, declarations, exceptions };
  }

  async remove(id, { userId, reason } = {}) {
    return sequelize.transaction(async (transaction) => {
      const tax = await TaxType.findByPk(id, {
        transaction,
        lock: transaction.LOCK.UPDATE
      });
      if (!tax) throw ApiError.notFound('Taxe introuvable.');

      const dependencies = await this.dependencies(id);
      const total = Object.values(dependencies).reduce((sum, value) => sum + value, 0);
      if (total > 0) {
        throw ApiError.conflict(
          'Cette taxe est référencée et ne peut pas être supprimée. Archivez-la pour préserver l’historique.',
          { dependencies }
        );
      }

      const before = snapshot(tax);
      await tax.destroy({ transaction });
      await activityService.log(
        {
          userId,
          action: 'tax_type.deleted',
          entityType: 'tax_type',
          entityId: null,
          description: `Taxe supprimée définitivement : ${before.code} — ${before.label}.`,
          reason: reason || null,
          before
        },
        { transaction }
      );
      return { deleted: true, dependencies };
    });
  }

  async assertUsable(id, { transaction } = {}) {
    const tax = await TaxType.findByPk(id, { transaction });
    if (!tax) throw ApiError.notFound('Taxe introuvable.');
    if (tax.archivedAt) throw ApiError.unprocessable('Cette taxe est archivée.');
    return tax;
  }
}

export default new TaxTypeService();
export { isValidIsoDate };
