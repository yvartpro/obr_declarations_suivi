/**
 * Planification fiscale pilotée par les données.
 *
 * Aucune date fiscale n'est codée en dur dans le moteur : chaque taxe reçoit
 * une définition de planning (stockée en base dans `tax_schedules.config`).
 * Le catalogue historique ne sert plus que de source d'amorçage et de repli
 * pour les tests unitaires.
 */

export const SCHEDULE_TYPE = Object.freeze({
  MONTHLY: 'monthly',
  QUARTERLY: 'quarterly',
  ANNUAL: 'annual',
  PROVISIONAL: 'provisional',
  CUSTOM: 'custom',
  NONE: 'none'
});

export const SCHEDULE_TYPE_VALUES = Object.freeze(Object.values(SCHEDULE_TYPE));

export const PERIOD_UNIT = Object.freeze({
  MONTH: 'month',
  QUARTER: 'quarter',
  YEAR: 'year',
  INSTALLMENT: 'installment',
  CUSTOM: 'custom'
});

export const PERIOD_UNIT_VALUES = Object.freeze(Object.values(PERIOD_UNIT));

export const SCHEDULE_TYPE_LABELS = Object.freeze({
  monthly: 'Mensuel',
  quarterly: 'Trimestriel',
  annual: 'Annuel',
  provisional: 'Acomptes provisionnels',
  custom: 'Périodes personnalisées',
  none: 'Non planifié'
});

export const FREQUENCY_LABELS = Object.freeze({
  monthly: 'Mensuel',
  quarterly: 'Trimestriel',
  annual: 'Annuel',
  provisional: 'Acomptes',
  none: 'Non planifié'
});

export const FRENCH_MONTHS = Object.freeze([
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre'
]);

const ORDINALS = ['1er', '2e', '3e', '4e', '5e', '6e'];

export function frequencyLabel(frequency) {
  return FREQUENCY_LABELS[frequency] ?? frequency;
}

export function scheduleTypeLabel(scheduleType) {
  return SCHEDULE_TYPE_LABELS[scheduleType] ?? scheduleType;
}

export function pad2(value) {
  return String(value).padStart(2, '0');
}

export function isoDate(year, month, day) {
  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
}

export function lastDayOfMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function firstDayOfMonth(year, month) {
  return isoDate(year, month, 1);
}

export function monthEnd(year, month) {
  return isoDate(year, month, lastDayOfMonth(year, month));
}

/** Additionne des mois à un couple (année, mois) sans dépendre du fuseau local. */
export function addMonths(year, month, delta) {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

export function clampDay(year, month, day) {
  return Math.min(Math.max(1, Number(day) || 1), lastDayOfMonth(year, month));
}

export function dateAt(year, month, day) {
  return isoDate(year, month, clampDay(year, month, day));
}

function periodKeyForMonth(year, month) {
  return `${year}-${pad2(month)}`;
}

function monthLabel(year, month) {
  return `${FRENCH_MONTHS[month - 1]} ${year}`;
}

function quarterBounds(year, quarter) {
  const startMonth = (quarter - 1) * 3 + 1;
  const endMonth = startMonth + 2;
  return {
    start: firstDayOfMonth(year, startMonth),
    end: monthEnd(year, endMonth)
  };
}

function makePeriod({
  definition,
  scheduleYear,
  fiscalYear,
  periodKey,
  periodLabel,
  periodStart,
  periodEnd,
  dueDate,
  ruleNote = ''
}) {
  const notes = [];
  if (definition.notes) notes.push(definition.notes);
  if (ruleNote && !notes.join(' ').includes(ruleNote)) notes.push(ruleNote);
  return {
    taxTypeCode: definition.code,
    scheduleYear,
    fiscalYear,
    periodKey,
    periodLabel,
    periodStartDate: periodStart,
    periodEndDate: periodEnd,
    dueDate,
    verificationStatus: definition.verificationStatus,
    ruleNote: notes.join(' ')
  };
}

function applyOverride(config, year, installmentNumber, dueDate, ruleNote) {
  const override = (config.overrides ?? []).find(
    (item) =>
      Number(item.year) === Number(year) &&
      (item.number === undefined || Number(item.number) === Number(installmentNumber))
  );
  if (!override) return { dueDate, ruleNote };
  return {
    dueDate: override.dueDate,
    ruleNote: override.note || ruleNote
  };
}

function monthlyPeriods(definition, config, year) {
  const dueDay = Number(config.dueDay ?? 15);
  const dueMonthOffset = Number(config.dueMonthOffset ?? 1);
  // `year` est l'année de l'échéance : les périodes vont de décembre N-1 à
  // novembre N pour un dépôt le 15 du mois suivant. On itère donc sur les mois
  // d'échéance afin que la première période de 2026 soit bien décembre 2025.
  return Array.from({ length: 12 }, (_, index) => {
    const dueMonth = index + 1;
    const previous = addMonths(year, dueMonth, -dueMonthOffset);
    const baseDue = dateAt(year, dueMonth, dueDay);
    const override = applyOverride(config, year, undefined, baseDue, '');
    return makePeriod({
      definition,
      scheduleYear: year,
      fiscalYear: previous.year,
      periodKey: periodKeyForMonth(previous.year, previous.month),
      periodLabel: monthLabel(previous.year, previous.month),
      periodStart: firstDayOfMonth(previous.year, previous.month),
      periodEnd: monthEnd(previous.year, previous.month),
      dueDate: override.dueDate,
      ruleNote: override.ruleNote
    });
  });
}

function quarterlyPeriods(definition, config, year) {
  const dueDay = Number(config.dueDay ?? 15);
  const dueMonthOffset = Number(config.dueMonthOffset ?? 1);
  const quarters = [
    { fiscalYear: year - 1, quarter: 4 },
    { fiscalYear: year, quarter: 1 },
    { fiscalYear: year, quarter: 2 },
    { fiscalYear: year, quarter: 3 }
  ];
  return quarters.map(({ fiscalYear, quarter }) => {
    const bounds = quarterBounds(fiscalYear, quarter);
    const endMonth = quarter * 3;
    const due = addMonths(fiscalYear, endMonth, dueMonthOffset);
    const baseDue = dateAt(due.year, due.month, dueDay);
    const override = applyOverride(config, year, quarter, baseDue, '');
    return makePeriod({
      definition,
      scheduleYear: year,
      fiscalYear,
      periodKey: `${fiscalYear}-T${quarter}`,
      periodLabel: `${ORDINALS[quarter - 1]} trimestre ${fiscalYear}`,
      periodStart: bounds.start,
      periodEnd: bounds.end,
      dueDate: override.dueDate,
      ruleNote: override.ruleNote
    });
  });
}

function annualPeriods(definition, config, year) {
  const fiscalYearOffset = Number(config.fiscalYearOffset ?? -1);
  const fiscalYear = year + fiscalYearOffset;
  const dueMonth = Number(config.dueMonth ?? 3);
  const dueDay = Number(config.dueDay ?? 31);
  const due = applyOverride(
    config,
    year,
    undefined,
    dateAt(year, dueMonth, dueDay),
    ''
  );
  return [
    makePeriod({
      definition,
      scheduleYear: year,
      fiscalYear,
      periodKey: String(fiscalYear),
      periodLabel: `Exercice ${fiscalYear}`,
      periodStart: `${fiscalYear}-01-01`,
      periodEnd: `${fiscalYear}-12-31`,
      dueDate: due.dueDate,
      ruleNote: due.ruleNote
    })
  ];
}

function provisionalPeriods(definition, config, year) {
  const installments = config.installments ?? [];
  return installments.map((installment) => {
    const number = Number(installment.number);
    const dueMonth = Number(installment.dueMonth);
    const dueDay = Number(installment.dueDay);
    const defaultDue = dateAt(year, dueMonth, dueDay);
    const override = applyOverride(config, year, number, defaultDue, '');
    return makePeriod({
      definition,
      scheduleYear: year,
      fiscalYear: year,
      periodKey: `${year}-A${number}`,
      periodLabel: `${ORDINALS[number - 1]} acompte ${year}`,
      periodStart: `${year}-01-01`,
      // Pour les acomptes, la période se referme à l'échéance : un client
      // démarré après une échéance ne doit pas recevoir ce dossier.
      periodEnd: override.dueDate,
      dueDate: override.dueDate,
      ruleNote: override.ruleNote
    });
  });
}

function customPeriods(definition, config, year) {
  return (config.customPeriods ?? [])
    .filter((period) => Number(period.scheduleYear ?? year) === Number(year))
    .map((period) =>
      makePeriod({
        definition,
        scheduleYear: year,
        fiscalYear: Number(period.fiscalYear ?? year),
        periodKey: String(period.periodKey),
        periodLabel: String(period.periodLabel),
        periodStart: period.periodStart ?? `${year}-01-01`,
        periodEnd: period.periodEnd ?? `${year}-12-31`,
        dueDate: period.dueDate,
        ruleNote: period.ruleNote ?? ''
      })
    );
}

/**
 * Génère les périodes d'une définition de planning.
 *
 * @param {Object} input
 * @param {{code:string,label:string,notes?:string,verificationStatus?:string}} input.definition
 * @param {Object} input.config
 * @param {number} input.year
 * @param {{from?:string,to?:string}} [input.effective]
 */
export function generatePeriods({ definition, config, year, effective = {} }) {
  if (!Number.isInteger(year) || year < 2000 || year > 2200) {
    throw new Error(`Année invalide : ${year}`);
  }
  const scheduleType = config.scheduleType ?? 'none';
  let periods;

  switch (scheduleType) {
    case SCHEDULE_TYPE.MONTHLY:
      periods = monthlyPeriods(definition, config, year);
      break;
    case SCHEDULE_TYPE.QUARTERLY:
      periods = quarterlyPeriods(definition, config, year);
      break;
    case SCHEDULE_TYPE.ANNUAL:
      periods = annualPeriods(definition, config, year);
      break;
    case SCHEDULE_TYPE.PROVISIONAL:
      periods = provisionalPeriods(definition, config, year);
      break;
    case SCHEDULE_TYPE.CUSTOM:
      periods = customPeriods(definition, config, year);
      break;
    case SCHEDULE_TYPE.NONE:
      periods = [];
      break;
    default:
      throw new Error(`Type de planification inconnu : ${scheduleType}`);
  }

  return periods
    .filter((period) => {
      if (effective.from && period.dueDate < effective.from) return false;
      if (effective.to && period.dueDate > effective.to) return false;
      return true;
    })
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

export function expectedPeriodCount(config) {
  switch (config.scheduleType) {
    case SCHEDULE_TYPE.MONTHLY:
      return 12;
    case SCHEDULE_TYPE.QUARTERLY:
      return 4;
    case SCHEDULE_TYPE.ANNUAL:
      return 1;
    case SCHEDULE_TYPE.PROVISIONAL:
      return (config.installments ?? []).length;
    case SCHEDULE_TYPE.CUSTOM:
      return (config.customPeriods ?? []).length;
    default:
      return 0;
  }
}

/**
 * Définitions de planning livrées avec le catalogue historique.
 * Elles sont copiées en base par le seeder puis modifiables par l'administrateur.
 */
export const SCHEDULE_CONFIG_BY_CODE = Object.freeze({
  TVA: {
    name: 'TVA — mensuel',
    scheduleType: 'monthly',
    frequency: 'monthly',
    config: { scheduleType: 'monthly', periodUnit: 'month', dueDay: 15, dueMonthOffset: 1 }
  },
  IRE: {
    name: 'IRE — mensuel',
    scheduleType: 'monthly',
    frequency: 'monthly',
    config: { scheduleType: 'monthly', periodUnit: 'month', dueDay: 15, dueMonthOffset: 1 }
  },
  TCH: {
    name: 'TC hébergement — mensuel',
    scheduleType: 'monthly',
    frequency: 'monthly',
    config: { scheduleType: 'monthly', periodUnit: 'month', dueDay: 15, dueMonthOffset: 1 }
  },
  IRPFT: {
    name: 'IRPFT — trimestriel',
    scheduleType: 'quarterly',
    frequency: 'quarterly',
    config: { scheduleType: 'quarterly', periodUnit: 'quarter', dueDay: 15, dueMonthOffset: 1 }
  },
  IRS: {
    name: 'IRS — annuel',
    scheduleType: 'annual',
    frequency: 'annual',
    config: {
      scheduleType: 'annual',
      periodUnit: 'year',
      fiscalYearOffset: -1,
      dueMonth: 3,
      dueDay: 31
    }
  },
  IRPP: {
    name: 'IRPP — annuel',
    scheduleType: 'annual',
    frequency: 'annual',
    config: {
      scheduleType: 'annual',
      periodUnit: 'year',
      fiscalYearOffset: -1,
      dueMonth: 3,
      dueDay: 31
    }
  },
  IRL: {
    name: 'IRL — annuel',
    scheduleType: 'annual',
    frequency: 'annual',
    config: {
      scheduleType: 'annual',
      periodUnit: 'year',
      fiscalYearOffset: -1,
      dueMonth: 3,
      dueDay: 31
    }
  },
  IM: {
    name: 'IM — annuel',
    scheduleType: 'annual',
    frequency: 'annual',
    config: {
      scheduleType: 'annual',
      periodUnit: 'year',
      fiscalYearOffset: -1,
      dueMonth: 3,
      dueDay: 31
    }
  },
  AIRS: {
    name: 'Acomptes IRS — 3 acomptes',
    scheduleType: 'provisional',
    frequency: 'provisional',
    config: {
      scheduleType: 'provisional',
      periodUnit: 'installment',
      installments: [
        { number: 1, dueMonth: 6, dueDay: 30 },
        { number: 2, dueMonth: 9, dueDay: 30 },
        { number: 3, dueMonth: 12, dueDay: 31 }
      ],
      overrides: [
        {
          year: 2026,
          number: 2,
          dueDate: '2026-10-10',
          note: 'Échéance prorogée au 10 octobre 2026 par communiqué de l’OBR.'
        }
      ]
    }
  },
  AIRPP: {
    name: 'Acomptes IRPP — 3 acomptes',
    scheduleType: 'provisional',
    frequency: 'provisional',
    config: {
      scheduleType: 'provisional',
      periodUnit: 'installment',
      installments: [
        { number: 1, dueMonth: 6, dueDay: 30 },
        { number: 2, dueMonth: 9, dueDay: 30 },
        { number: 3, dueMonth: 12, dueDay: 31 }
      ],
      overrides: [
        {
          year: 2026,
          number: 2,
          dueDate: '2026-10-10',
          note: 'Échéance prorogée au 10 octobre 2026 par communiqué de l’OBR.'
        }
      ]
    }
  },
  AIL: {
    name: 'Acomptes IRL — 3 acomptes',
    scheduleType: 'provisional',
    frequency: 'provisional',
    config: {
      scheduleType: 'provisional',
      periodUnit: 'installment',
      installments: [
        { number: 1, dueMonth: 6, dueDay: 30 },
        { number: 2, dueMonth: 9, dueDay: 30 },
        { number: 3, dueMonth: 12, dueDay: 31 }
      ],
      overrides: [
        {
          year: 2026,
          number: 2,
          dueDate: '2026-10-10',
          note: 'Échéance prorogée au 10 octobre 2026 par communiqué de l’OBR.'
        }
      ]
    }
  }
});

export function catalogDefinition(config, code) {
  return {
    code,
    label: code,
    notes: '',
    verificationStatus: 'confirmed',
    ...config
  };
}
