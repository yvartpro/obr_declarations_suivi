import {
  FRENCH_MONTHS,
  TAX_BY_CODE,
  TAX_FREQUENCY,
  TAX_CATALOG
} from '../domain/taxCatalog.js';
import { isoDate } from '../utils/dates.js';

/**
 * Source de vérité unique pour la génération des échéances fiscales.
 *
 * Les mêmes règles alimentent :
 *  - les règles persistées (tax_deadline_rules) pour l'audit et l'affichage ;
 *  - la génération des déclarations ;
 *  - les tests unitaires.
 *
 * Aucune date limite n'est reçue du navigateur : les contrôleurs utilisent
 * toujours les règles produites ici.
 */
export class TaxScheduleService {
  constructor({ catalog = TAX_BY_CODE, today } = {}) {
    this.catalog = catalog;
    this.today = today;
  }

  getDefinitions() {
    return [...TAX_CATALOG].sort((a, b) => a.sortOrder - b.sortOrder);
  }

  getDefinition(taxTypeCode) {
    return this.catalog[taxTypeCode] ?? null;
  }

  /**
   * Retourne toutes les périodes d'une taxe pour une année de calendrier.
   * @param {string} taxTypeCode
   * @param {number} year
   * @returns {Array<{taxTypeCode:string, fiscalYear:number, periodKey:string, periodLabel:string, dueDate:string, verificationStatus:string, ruleNote:string}>}
   */
  periodsForYear(taxTypeCode, year) {
    const definition = this.getDefinition(taxTypeCode);
    if (!definition) {
      throw new Error(`Taxe inconnue : ${taxTypeCode}`);
    }
    if (!Number.isInteger(year) || year < 2000 || year > 2200) {
      throw new Error(`Année invalide : ${year}`);
    }

    let periods;
    switch (definition.scheduleType) {
      case 'monthly':
        periods = this.#monthlyPeriods(definition, year);
        break;
      case 'quarterly_irpft':
        periods = this.#quarterlyPeriods(definition, year);
        break;
      case 'annual':
        periods = this.#annualPeriods(definition, year);
        break;
      case 'provisional':
        periods = this.#provisionalPeriods(definition, year);
        break;
      case 'none':
        periods = [];
        break;
      default:
        throw new Error(`Type de planification inconnu : ${definition.scheduleType}`);
    }

    return periods.map((period) => ({ ...period, scheduleYear: year }));
  }
  periodsForYears(taxTypeCodes, years) {
    return taxTypeCodes.flatMap((code) =>
      years.flatMap((year) => this.periodsForYear(code, year))
    );
  }

  #basePeriod(definition, fiscalYear, periodKey, periodLabel, dueDate, ruleNote = '') {
    const notes = [];
    if (definition.notes) notes.push(definition.notes);
    if (ruleNote && !definition.notes.includes(ruleNote)) notes.push(ruleNote);
    return {
      taxTypeCode: definition.code,
      fiscalYear,
      periodKey,
      periodLabel,
      dueDate,
      verificationStatus: definition.verificationStatus,
      ruleNote: notes.join(' ')
    };
  }

  #monthlyPeriods(definition, year) {
    return Array.from({ length: 12 }, (_, index) => {
      const month = index + 1;
      const previousMonth = month === 1 ? 12 : month - 1;
      const previousYear = month === 1 ? year - 1 : year;
      return this.#basePeriod(
        definition,
        previousYear,
        `${previousYear}-${String(previousMonth).padStart(2, '0')}`,
        `${FRENCH_MONTHS[previousMonth - 1]} ${previousYear}`,
        isoDate(year, month, 15)
      );
    });
  }

  #quarterlyPeriods(definition, year) {
    const quarters = [
      {
        fiscalYear: year - 1,
        periodKey: `${year - 1}-T4`,
        periodLabel: `4e trimestre ${year - 1}`,
        dueDate: isoDate(year, 1, 15),
        ruleNote: ''
      },
      {
        fiscalYear: year,
        periodKey: `${year}-T1`,
        periodLabel: `1er trimestre ${year}`,
        dueDate: isoDate(year, 4, 15),
        ruleNote: ''
      },
      {
        fiscalYear: year,
        periodKey: `${year}-T2`,
        periodLabel: `2e trimestre ${year}`,
        dueDate: isoDate(year, 7, 15),
        ruleNote: ''
      },
      {
        fiscalYear: year,
        periodKey: `${year}-T3`,
        periodLabel: `3e trimestre ${year}`,
        dueDate: isoDate(year, 10, 15),
        ruleNote: ''
      }
    ];

    return quarters.map((quarter) =>
      this.#basePeriod(
        definition,
        quarter.fiscalYear,
        quarter.periodKey,
        quarter.periodLabel,
        quarter.dueDate,
        quarter.ruleNote
      )
    );
  }

  #annualPeriods(definition, year) {
    return [
      this.#basePeriod(
        definition,
        year - 1,
        String(year - 1),
        `Exercice ${year - 1}`,
        isoDate(year, 3, 31)
      )
    ];
  }

  #provisionalPeriods(definition, year) {
    const installments = [
      { number: 1, dueDate: isoDate(year, 6, 30), ruleNote: '' },
      {
        number: 2,
        dueDate: year === 2026 ? isoDate(2026, 10, 10) : isoDate(year, 9, 30),
        ruleNote: year === 2026 ? 'Échéance prorogée au 10 octobre 2026.' : ''
      },
      { number: 3, dueDate: isoDate(year, 12, 31), ruleNote: '' }
    ];

    const ordinals = ['1er', '2e', '3e'];
    return installments.map((installment) =>
      this.#basePeriod(
        definition,
        year,
        `${year}-A${installment.number}`,
        `${ordinals[installment.number - 1]} acompte ${year}`,
        installment.dueDate,
        installment.ruleNote
      )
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
    switch (definition.frequency) {
      case TAX_FREQUENCY.MONTHLY:
        return 12;
      case TAX_FREQUENCY.QUARTERLY:
        return 4;
      case TAX_FREQUENCY.ANNUAL:
        return 1;
      case TAX_FREQUENCY.PROVISIONAL:
        return 3;
      default:
        return 0;
    }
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

export const taxScheduleService = new TaxScheduleService();
