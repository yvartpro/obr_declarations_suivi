import { Op } from 'sequelize';
import {
  Declaration,
  TaxDeadlineRule,
  TaxSchedule,
  TaxType
} from '../database/index.js';
import { sequelize } from '../config/database.js';
import {
  SCHEDULE_TYPE_VALUES,
  expectedPeriodCount,
  generatePeriods,
  scheduleTypeLabel
} from '../domain/schedules.js';
import { ApiError } from '../utils/ApiError.js';
import { isValidIsoDate, todayInTimeZone } from '../utils/dates.js';
import activityService from './ActivityService.js';
import declarationService from './DeclarationService.js';
import { taxScheduleService } from './TaxScheduleService.js';

const CONFIG_KEYS = Object.freeze([
  'scheduleType',
  'periodUnit',
  'dueDay',
  'dueMonthOffset',
  'dueMonth',
  'fiscalYearOffset',
  'installments',
  'customPeriods',
  'overrides'
]);

const SNAPSHOT_FIELDS = [
  'name',
  'scheduleType',
  'frequency',
  'config',
  'effectiveFrom',
  'effectiveTo',
  'verificationStatus',
  'sourceUrl',
  'sourceDescription',
  'notes',
  'version',
  'isActive',
  'archivedAt'
];

function snapshot(schedule) {
  const data = {};
  for (const field of SNAPSHOT_FIELDS) data[field] = schedule[field] ?? null;
  return data;
}

function statusWhere(status) {
  if (status === 'active') return { isActive: true, archivedAt: null };
  if (status === 'inactive') return { isActive: false, archivedAt: null };
  if (status === 'archived') return { archivedAt: { [Op.ne]: null } };
  return {};
}

function cleanConfig(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw ApiError.unprocessable('Configuration de planning invalide.');
  }
  const cleaned = {};
  for (const key of CONFIG_KEYS) {
    if (config[key] !== undefined && config[key] !== null) cleaned[key] = config[key];
  }
  return cleaned;
}

function validateConfig(scheduleType, config) {
  const safe = { ...config, scheduleType };
  const positiveDay = (value, field) => {
    if (value === undefined) return;
    const day = Number(value);
    if (!Number.isInteger(day) || day < 1 || day > 31) {
      throw ApiError.unprocessable(`Jour ${field} invalide (1 à 31).`);
    }
  };
  positiveDay(safe.dueDay, 'd’échéance');
  positiveDay(safe.dueMonth, 'du mois d’échéance');

  if (scheduleType === 'provisional') {
    if (!Array.isArray(safe.installments) || !safe.installments.length) {
      throw ApiError.unprocessable('Les acomptes doivent définir au moins une échéance.');
    }
    safe.installments.forEach((installment, index) => {
      const number = Number(installment.number ?? index + 1);
      const month = Number(installment.dueMonth);
      const day = Number(installment.dueDay);
      if (!Number.isInteger(number) || number < 1) {
        throw ApiError.unprocessable('Numéro d’acompte invalide.');
      }
      if (!Number.isInteger(month) || month < 1 || month > 12) {
        throw ApiError.unprocessable('Mois d’acompte invalide.');
      }
      if (!Number.isInteger(day) || day < 1 || day > 31) {
        throw ApiError.unprocessable('Jour d’acompte invalide.');
      }
    });
  }

  if (scheduleType === 'custom') {
    if (!Array.isArray(safe.customPeriods) || !safe.customPeriods.length) {
      throw ApiError.unprocessable('Les périodes personnalisées sont obligatoires.');
    }
    safe.customPeriods.forEach((period) => {
      if (!period.periodKey || !period.periodLabel || !isValidIsoDate(period.dueDate)) {
        throw ApiError.unprocessable(
          'Chaque période personnalisée requiert une clé, un libellé et une échéance valide.'
        );
      }
    });
  }

  if (Array.isArray(safe.overrides)) {
    safe.overrides.forEach((override) => {
      if (!isValidIsoDate(override.dueDate)) {
        throw ApiError.unprocessable('Chaque exception de planning requiert une date valide.');
      }
    });
  }
  return safe;
}

function frequencyForScheduleType(scheduleType, fallback) {
  if (scheduleType === 'custom') return fallback ?? 'none';
  return scheduleType;
}

class ScheduleAdminService {
  async list({
    taxTypeId = null,
    q = '',
    status = '',
    page = 1,
    limit = 25
  } = {}) {
    const where = { ...statusWhere(status) };
    if (taxTypeId) where.taxTypeId = taxTypeId;

    const taxInclude = {
      model: TaxType,
      as: 'taxType',
      attributes: ['id', 'code', 'label', 'isActive', 'archivedAt'],
      required: true
    };
    if (String(q || '').trim()) {
      const search = `%${String(q).trim()}%`;
      taxInclude.where = {
        [Op.or]: [{ code: { [Op.like]: search } }, { label: { [Op.like]: search } }]
      };
    }

    const { rows, count } = await TaxSchedule.findAndCountAll({
      where,
      include: [taxInclude],
      order: [
        ['taxTypeId', 'ASC'],
        ['version', 'DESC'],
        ['id', 'DESC']
      ],
      limit,
      offset: (page - 1) * limit,
      distinct: true
    });

    const ids = rows.map((row) => row.id);
    const ruleCounts = ids.length
      ? await TaxDeadlineRule.findAll({
          attributes: [
            'taxScheduleId',
            [TaxDeadlineRule.sequelize.fn('COUNT', TaxDeadlineRule.sequelize.col('id')), 'count']
          ],
          where: { taxScheduleId: { [Op.in]: ids } },
          group: ['taxScheduleId'],
          raw: true
        })
      : [];
    const countBySchedule = new Map(
      ruleCounts.map((row) => [String(row.taxScheduleId), Number(row.count)])
    );

    return {
      rows: rows.map((schedule) => ({
        ...schedule.toJSON(),
        status: schedule.status,
        scheduleTypeLabel: scheduleTypeLabel(schedule.scheduleType),
        expectedPeriods: expectedPeriodCount(schedule.parsedConfig),
        deadlineRuleCount: countBySchedule.get(String(schedule.id)) ?? 0
      })),
      total: count
    };
  }

  async get(id) {
    const schedule = await TaxSchedule.findByPk(id, {
      include: [{ model: TaxType, as: 'taxType' }]
    });
    if (!schedule) throw ApiError.notFound('Planning introuvable.');

    const rules = await TaxDeadlineRule.findAll({
      where: { taxScheduleId: schedule.id },
      attributes: ['id', 'scheduleYear', 'periodKey', 'periodLabel', 'dueDate'],
      order: [['dueDate', 'ASC']]
    });
    const ruleIds = rules.map((rule) => rule.id);
    const declarationCount = ruleIds.length
      ? await Declaration.count({ where: { deadlineRuleId: { [Op.in]: ruleIds } } })
      : 0;
    const completedCount = ruleIds.length
      ? await Declaration.count({
          where: {
            deadlineRuleId: { [Op.in]: ruleIds },
            status: 'declare_paye'
          }
        })
      : 0;

    return {
      ...schedule.toJSON(),
      status: schedule.status,
      scheduleTypeLabel: scheduleTypeLabel(schedule.scheduleType),
      expectedPeriods: expectedPeriodCount(schedule.parsedConfig),
      deadlineRuleCount: rules.length,
      declarationCount,
      completedCount,
      rules
    };
  }

  preview({ taxType, scheduleType, config, effectiveFrom, effectiveTo, years }) {
    if (!SCHEDULE_TYPE_VALUES.includes(scheduleType)) {
      throw ApiError.unprocessable('Type de planning inconnu.');
    }
    const safeConfig = validateConfig(scheduleType, cleanConfig(config));
    const targetYears = (
      Array.isArray(years) && years.length
        ? years
        : [Number(todayInTimeZone().slice(0, 4)), Number(todayInTimeZone().slice(0, 4)) + 1]
    )
      .map(Number)
      .filter((year) => Number.isInteger(year) && year >= 2000 && year <= 2200);

    const periods = targetYears.flatMap((year) =>
      generatePeriods({
        definition: {
          code: taxType.code,
          label: taxType.label,
          notes: taxType.notes ?? '',
          verificationStatus: taxType.verificationStatus ?? 'confirmed'
        },
        config: safeConfig,
        year,
        effective: {
          from: effectiveFrom || undefined,
          to: effectiveTo || undefined
        }
      })
    );

    return {
      scheduleType,
      config: safeConfig,
      years: targetYears,
      periods,
      count: periods.length
    };
  }

  /** Prévisualise une définition non encore enregistrée. */
  async previewDefinition(data) {
    if (!data?.taxTypeId) throw ApiError.unprocessable('Taxe invalide.');
    const tax = await TaxType.findByPk(data.taxTypeId);
    if (!tax) throw ApiError.notFound('Taxe introuvable.');
    return this.preview({
      taxType: tax,
      scheduleType: data.scheduleType,
      config: data.config,
      effectiveFrom: data.effectiveFrom,
      effectiveTo: data.effectiveTo,
      years: data.years
    });
  }

  async create(data, { userId } = {}) {    const tax = await TaxType.findByPk(data.taxTypeId);
    if (!tax) throw ApiError.notFound('Taxe introuvable.');
    if (tax.archivedAt) throw ApiError.unprocessable('Cette taxe est archivée.');
    if (!SCHEDULE_TYPE_VALUES.includes(data.scheduleType)) {
      throw ApiError.unprocessable('Type de planning inconnu.');
    }
    if (!isValidIsoDate(data.effectiveFrom)) {
      throw ApiError.unprocessable('La date d’effet du planning est invalide.');
    }
    if (data.effectiveTo && !isValidIsoDate(data.effectiveTo)) {
      throw ApiError.unprocessable('La date de fin du planning est invalide.');
    }
    if (data.effectiveTo && data.effectiveTo < data.effectiveFrom) {
      throw ApiError.unprocessable('La fin du planning précède sa date d’effet.');
    }

    const config = validateConfig(data.scheduleType, cleanConfig(data.config));
    const latest = await TaxSchedule.max('version', {
      where: { taxTypeId: tax.id }
    });

    return sequelize.transaction(async (transaction) => {
      const schedule = await TaxSchedule.create(
        {
          taxTypeId: tax.id,
          name: String(data.name ?? '').trim() || `${tax.label} — planning`,
          scheduleType: data.scheduleType,
          frequency: frequencyForScheduleType(data.scheduleType, data.frequency),
          config,
          effectiveFrom: data.effectiveFrom,
          effectiveTo: data.effectiveTo || null,
          verificationStatus: data.verificationStatus ?? tax.verificationStatus ?? 'confirmed',
          sourceUrl: data.sourceUrl || null,
          sourceDescription: data.sourceDescription || null,
          notes: data.notes || null,
          version: (Number(latest) || 0) + 1,
          isActive: data.isActive !== false,
          createdBy: userId ?? null,
          updatedBy: userId ?? null
        },
        { transaction }
      );

      await activityService.log(
        {
          userId,
          action: 'schedule.created',
          entityType: 'tax_schedule',
          entityId: schedule.id,
          description: `Planning créé pour ${tax.code} : ${schedule.name} (v${schedule.version}).`,
          after: snapshot(schedule),
          metadata: { taxTypeId: tax.id, scheduleType: schedule.scheduleType }
        },
        { transaction }
      );

      return schedule;
    });
  }

  async update(id, data, { userId, reason } = {}) {
    return sequelize.transaction(async (transaction) => {
      const schedule = await TaxSchedule.findByPk(id, {
        transaction,
        lock: transaction.LOCK.UPDATE
      });
      if (!schedule) throw ApiError.notFound('Planning introuvable.');

      const before = snapshot(schedule);
      const patch = {};

      if (data.name !== undefined) patch.name = String(data.name ?? '').trim();
      if (data.notes !== undefined) patch.notes = data.notes || null;
      if (data.sourceUrl !== undefined) patch.sourceUrl = data.sourceUrl || null;
      if (data.sourceDescription !== undefined) {
        patch.sourceDescription = data.sourceDescription || null;
      }
      if (data.verificationStatus !== undefined) {
        patch.verificationStatus = data.verificationStatus;
      }

      const nextType = data.scheduleType ?? schedule.scheduleType;
      const configChanged =
        data.config !== undefined || data.scheduleType !== undefined;
      if (configChanged) {
        if (!SCHEDULE_TYPE_VALUES.includes(nextType)) {
          throw ApiError.unprocessable('Type de planning inconnu.');
        }
        const baseConfig =
          data.config !== undefined ? cleanConfig(data.config) : schedule.parsedConfig;
        patch.config = validateConfig(nextType, baseConfig);
        patch.scheduleType = nextType;
        patch.frequency = frequencyForScheduleType(nextType, data.frequency ?? schedule.frequency);
      } else if (data.frequency !== undefined) {
        patch.frequency = data.frequency;
      }

      if (data.effectiveFrom !== undefined) {
        if (!isValidIsoDate(data.effectiveFrom)) {
          throw ApiError.unprocessable('La date d’effet du planning est invalide.');
        }
        patch.effectiveFrom = data.effectiveFrom;
      }
      if (data.effectiveTo !== undefined) {
        if (data.effectiveTo && !isValidIsoDate(data.effectiveTo)) {
          throw ApiError.unprocessable('La date de fin du planning est invalide.');
        }
        patch.effectiveTo = data.effectiveTo || null;
      }
      const nextFrom = patch.effectiveFrom ?? schedule.effectiveFrom;
      const nextTo =
        patch.effectiveTo !== undefined ? patch.effectiveTo : schedule.effectiveTo;
      if (nextTo && nextFrom && nextTo < nextFrom) {
        throw ApiError.unprocessable('La fin du planning précède sa date d’effet.');
      }

      if (data.status !== undefined) {
        if (!['active', 'inactive', 'archived'].includes(data.status)) {
          throw ApiError.unprocessable('Statut de planning invalide.');
        }
        if (data.status === 'archived') {
          patch.isActive = false;
          patch.archivedAt = todayInTimeZone();
        } else {
          patch.isActive = data.status === 'active';
          patch.archivedAt = null;
        }
      } else if (data.isActive !== undefined) {
        patch.isActive = Boolean(data.isActive);
        if (patch.isActive) patch.archivedAt = null;
      }

      const definitionChanged =
        configChanged ||
        patch.effectiveFrom !== undefined ||
        patch.effectiveTo !== undefined ||
        data.scheduleType !== undefined;
      if (definitionChanged) patch.version = (Number(schedule.version) || 1) + 1;
      patch.updatedBy = userId ?? null;

      await schedule.update(patch, { transaction });

      await activityService.log(
        {
          userId,
          action:
            data.status === 'archived'
              ? 'schedule.archived'
              : data.status === 'active' && before.archivedAt
                ? 'schedule.restored'
                : 'schedule.updated',
          entityType: 'tax_schedule',
          entityId: schedule.id,
          description: `Planning mis à jour : ${schedule.name} (v${schedule.version}).`,
          reason: reason || null,
          before,
          after: snapshot(schedule),
          metadata: { taxTypeId: schedule.taxTypeId, definitionChanged }
        },
        { transaction }
      );

      return schedule;
    });
  }

  async remove(id, { userId, reason } = {}) {
    return sequelize.transaction(async (transaction) => {
      const schedule = await TaxSchedule.findByPk(id, {
        transaction,
        lock: transaction.LOCK.UPDATE
      });
      if (!schedule) throw ApiError.notFound('Planning introuvable.');

      const ruleCount = await TaxDeadlineRule.count({
        where: { taxScheduleId: schedule.id },
        transaction
      });
      if (ruleCount > 0) {
        throw ApiError.conflict(
          'Ce planning a généré des échéances et ne peut pas être supprimé. Archivez-le pour préserver l’historique.',
          { deadlineRules: ruleCount }
        );
      }

      const before = snapshot(schedule);
      await schedule.destroy({ transaction });
      await activityService.log(
        {
          userId,
          action: 'schedule.deleted',
          entityType: 'tax_schedule',
          entityId: null,
          description: `Planning supprimé définitivement : ${before.name}.`,
          reason: reason || null,
          before
        },
        { transaction }
      );
      return { deleted: true };
    });
  }

  /**
   * Applique explicitement un planning : crée seulement les échéances
   * manquantes. Aucune échéance existante n'est déplacée ; une prorogation
   * passe obligatoirement par une exception de délai.
   */
  async apply(id, { years, confirm, userId, reason } = {}) {
    if (confirm !== true) {
      throw ApiError.unprocessable(
        'L’application du planning doit être confirmée explicitement.',
        { confirm: 'Confirmez après avoir vérifié l’aperçu des périodes.' }
      );
    }
    const schedule = await TaxSchedule.findByPk(id);
    if (!schedule) throw ApiError.notFound('Planning introuvable.');
    if (schedule.archivedAt) throw ApiError.unprocessable('Ce planning est archivé.');

    const targetYears = (
      Array.isArray(years) && years.length
        ? years
        : [Number(todayInTimeZone().slice(0, 4)), Number(todayInTimeZone().slice(0, 4)) + 1]
    )
      .map(Number)
      .filter((year) => Number.isInteger(year) && year >= 2000 && year <= 2200);
    if (!targetYears.length) throw ApiError.unprocessable('Aucune année valide fournie.');

    const results = [];
    for (const year of targetYears) {
      results.push(await declarationService.syncYear(year, { userId }));
    }

    await activityService.log({
      userId,
      action: 'schedule.applied',
      entityType: 'tax_schedule',
      entityId: schedule.id,
      description: `Planning appliqué : ${schedule.name}, années ${targetYears.join(', ')}.`,
      reason: reason || null,
      after: { years: targetYears, results },
      metadata: { taxTypeId: schedule.taxTypeId, scheduleId: schedule.id }
    });

    return { scheduleId: schedule.id, years: targetYears, results };
  }

  /** Aperçu des périodes produites par le planning persisté. */
  async previewForSchedule(id, { years } = {}) {
    const schedule = await TaxSchedule.findByPk(id, {
      include: [{ model: TaxType, as: 'taxType' }]
    });
    if (!schedule) throw ApiError.notFound('Planning introuvable.');
    return this.preview({
      taxType: schedule.taxType,
      scheduleType: schedule.scheduleType,
      config: schedule.parsedConfig,
      effectiveFrom: schedule.effectiveFrom,
      effectiveTo: schedule.effectiveTo,
      years
    });
  }

  async activeScheduleForTax(taxTypeId) {
    return taxScheduleService.getActiveScheduleForTax(taxTypeId);
  }
}

export default new ScheduleAdminService();
