import { Op } from 'sequelize';
import {
  FRENCH_MONTHS,
  TAX_BY_CODE,
  TAX_CATALOG,
  TAX_FREQUENCY
} from '../domain/taxCatalog.js';
import {
  SCHEDULE_CONFIG_BY_CODE,
  SCHEDULE_TYPE_VALUES,
  expectedPeriodCount as countPeriods,
  generatePeriods
} from '../domain/schedules.js';
import { TaxSchedule } from '../database/index.js';
import { todayInTimeZone } from '../utils/dates.js';

/**
 * Moteur de planification fiscale.
 *
 * La même classe expose :
 *  - une API pure, synchrone, utilisée par les tests et comme repli lorsque
 *    la base n'est pas encore initialisée (`periodsForYear`) ;
 *  - une API asynchrone alimentée par les plannings persistés
 *    (`tax_schedules`), utilisée par la génération d'échéances.
 *
 * Aucune date fiscale n'est codée en dur dans les branches du moteur : les
 * définitions par défaut ne servent qu'à amorcer la base.
 */
export class TaxScheduleService {
  constructor({ catalog = TAX_BY_CODE, defaults = SCHEDULE_CONFIG_BY_CODE, today } = {}) {
    this.catalog = catalog;
    this.defaults = defaults;
    this.today = today;
  }

  getDefinitions() {
    return [...TAX_CATALOG].sort((a, b) => a.sortOrder - b.sortOrder);
  }

  getDefinition(taxTypeCode) {
    const definition = this.catalog[taxTypeCode];
    if (!definition) return null;
    const defaults = this.defaults[taxTypeCode];
    return {
      ...definition,
      verificationStatus: definition.verificationStatus ?? 'confirmed',
      notes: definition.notes ?? '',
      scheduleType: defaults?.scheduleType ?? definition.scheduleType ?? 'none',
      scheduleName: defaults?.name ?? `${definition.label} — planning`
    };
  }

  configurationFor(taxTypeCode) {
    const defaults = this.defaults[taxTypeCode];
    if (defaults?.config) return defaults.config;
    const definition = this.getDefinition(taxTypeCode);
    return { scheduleType: definition?.scheduleType ?? 'none' };
  }

  /**
   * Retourne les périodes d'une taxe pour une année de calendrier à partir
   * des définitions d'amorçage. Méthode synchrone conservée pour les tests et
   * le repli hors base.
   */
  periodsForYear(taxTypeCode, year) {
    const definition = this.getDefinition(taxTypeCode);
    if (!definition) throw new Error(`Taxe inconnue : ${taxTypeCode}`);
    return generatePeriods({
      definition,
      config: this.configurationFor(taxTypeCode),
      year
    }).map((period) => ({ ...period, scheduleYear: year }));
  }

  periodsForYears(taxTypeCodes, years) {
    return taxTypeCodes.flatMap((code) =>
      years.flatMap((year) => this.periodsForYear(code, year))
    );
  }

  /** Périodes d'un planning persisté pour une taxe et une année données. */
  periodsForSchedule(schedule, taxType, year) {
    if (!schedule) return [];
    const config = schedule.parsedConfig ?? schedule.config ?? {};
    const definition = {
      code: taxType.code,
      label: taxType.label,
      notes: taxType.notes ?? '',
      verificationStatus: schedule.verificationStatus ?? taxType.verificationStatus ?? 'confirmed'
    };
    return generatePeriods({
      definition,
      config,
      year,
      effective: {
        from: schedule.effectiveFrom ?? undefined,
        to: schedule.effectiveTo ?? undefined
      }
    }).map((period) => ({ ...period, scheduleYear: year }));
  }

  /** Sélectionne le planning actif applicable à une date. */
  async getActiveScheduleForTax(taxTypeId, { at = null, transaction } = {}) {
    const reference = at ?? this.today ?? todayInTimeZone();
    const schedules = await TaxSchedule.findAll({
      where: {
        taxTypeId,
        isActive: true,
        archivedAt: null,
        effectiveFrom: { [Op.lte]: reference }
      },
      order: [
        ['version', 'DESC'],
        ['id', 'DESC']
      ],
      transaction
    });
    return (
      schedules.find(
        (schedule) => !schedule.effectiveTo || schedule.effectiveTo >= reference
      ) ?? schedules[0] ?? null
    );
  }

  async getScheduleForTaxAt(taxTypeId, date, options = {}) {
    return this.getActiveScheduleForTax(taxTypeId, { ...options, at: date });
  }

  /** Prévisualisation d'une définition avant enregistrement. */
  preview({ taxType, scheduleType, config, effectiveFrom, effectiveTo, years = [] }) {
    const definition = {
      code: taxType.code,
      label: taxType.label,
      notes: taxType.notes ?? '',
      verificationStatus: taxType.verificationStatus ?? 'confirmed'
    };
    const safeConfig = { ...(config ?? {}), scheduleType };
    const targetYears = years.length ? years : [Number(todayInTimeZone().slice(0, 4))];
    return targetYears.flatMap((year) =>
      generatePeriods({
        definition,
        config: safeConfig,
        year,
        effective: { from: effectiveFrom || undefined, to: effectiveTo || undefined }
      }).map((period) => ({ ...period, scheduleYear: year }))
    );
  }

  /** Résumé des règles, utilisé par l'écran « Règles et références ». */
  getRuleSummary() {
    return this.getDefinitions().map((tax) => ({
      code: tax.code,
      label: tax.label,
      description: tax.description,
      frequency: tax.frequency,
      frequencyLabel: frequencyLabel(tax.frequency),
      deadlineSummary: tax.deadlineSummary,
      notes: tax.notes,
      verificationStatus: tax.verificationStatus,
      sourceUrl: tax.sourceUrl,
      scheduled: tax.scheduleType !== 'none'
    }));
  }

  /** Nombre de périodes par année, utile aux contrôles de cohérence. */
  expectedPeriodCount(taxTypeCode) {
    const definition = this.getDefinition(taxTypeCode);
    if (!definition) return 0;
    return countPeriods(this.configurationFor(taxTypeCode));
  }
}

export function frequencyLabel(frequency) {
  return (
    {
      monthly: 'Mensuel',
      quarterly: 'Trimestriel',
      annual: 'Annuel',
      provisional: '3 acomptes par an',
      none: 'Non planifié'
    }[frequency] ?? frequency
  );
}

export function normalizeScheduleType(value) {
  return SCHEDULE_TYPE_VALUES.includes(value) ? value : null;
}

export const taxScheduleService = new TaxScheduleService();
