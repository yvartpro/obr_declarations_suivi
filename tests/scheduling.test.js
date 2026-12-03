import assert from 'node:assert/strict';
import test from 'node:test';
import { TaxScheduleService } from '../src/services/TaxScheduleService.js';
import { TAX_CATALOG, TAX_CODES_IN_ORDER } from '../src/domain/taxCatalog.js';
import { addDays, diffInDays, isValidIsoDate, todayInTimeZone } from '../src/utils/dates.js';

const schedule = new TaxScheduleService();

test('les dates et utilitaires restent valides autour des fins de mois et années bissextiles', () => {
  assert.equal(addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(addDays('2024-02-29', 1), '2024-03-01');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(diffInDays('2027-01-01', '2026-12-31'), 1);
  assert.equal(isValidIsoDate('2026-02-29'), false);
  assert.equal(isValidIsoDate('2028-02-29'), true);
  assert.match(todayInTimeZone(), /^\d{4}-\d{2}-\d{2}$/);
});

test('les taxes mensuelles sont dues le 15 du mois suivant', () => {
  const january = schedule.periodsForYear('TVA', 2026)[0];
  assert.equal(january.periodKey, '2025-12');
  assert.equal(january.periodLabel, 'décembre 2025');
  assert.equal(january.dueDate, '2026-01-15');

  const december = schedule.periodsForYear('TVA', 2027).at(-1);
  assert.equal(december.periodKey, '2027-11');
  assert.equal(december.dueDate, '2027-12-15');

  const februaryLeap = schedule.periodsForYear('IRE', 2028)[1];
  assert.equal(februaryLeap.periodKey, '2028-01');
  assert.equal(februaryLeap.dueDate, '2028-02-15');
});

test('IRPFT génère quatre trimestres avec les bonnes échéances', () => {
  const periods = schedule.periodsForYear('IRPFT', 2026);
  assert.deepEqual(
    periods.map((period) => [period.periodKey, period.dueDate]),
    [
      ['2025-T4', '2026-01-15'],
      ['2026-T1', '2026-04-15'],
      ['2026-T2', '2026-07-15'],
      ['2026-T3', '2026-10-15']
    ]
  );
});

test('les déclarations annuelles portent sur l’exercice précédent au 31 mars', () => {
  for (const code of ['IRS', 'IRPP', 'IRL', 'IM']) {
    const [period] = schedule.periodsForYear(code, 2026);
    assert.equal(period.periodKey, '2025');
    assert.equal(period.periodLabel, 'Exercice 2025');
    assert.equal(period.dueDate, '2026-03-31');
  }

  const [leapYearPeriod] = schedule.periodsForYear('IRS', 2028);
  assert.equal(leapYearPeriod.periodKey, '2027');
  assert.equal(leapYearPeriod.dueDate, '2028-03-31');
});

test('les acomptes 2026 appliquent la prorogation du 2e acompte au 10 octobre', () => {
  const p2026 = schedule.periodsForYear('AIRS', 2026);
  assert.deepEqual(
    p2026.map((period) => [period.periodKey, period.dueDate]),
    [
      ['2026-A1', '2026-06-30'],
      ['2026-A2', '2026-10-10'],
      ['2026-A3', '2026-12-31']
    ]
  );
  assert.match(p2026[1].ruleNote, /prorogé/);

  const p2027 = schedule.periodsForYear('AIRS', 2027);
  assert.deepEqual(
    p2027.map((period) => [period.periodKey, period.dueDate]),
    [
      ['2027-A1', '2027-06-30'],
      ['2027-A2', '2027-09-30'],
      ['2027-A3', '2027-12-31']
    ]
  );
});

test("l'impôt foncier reste hors échéancier tant que sa date n'est pas confirmée", () => {
  assert.deepEqual(schedule.periodsForYear('IF', 2026), []);
  assert.equal(schedule.getDefinition('IF').verificationStatus, 'verify');
});

test('chaque taxe génère des périodes uniques et des dates valides pour 2026 et 2027', () => {
  for (const code of TAX_CODES_IN_ORDER) {
    for (const year of [2026, 2027]) {
      const periods = schedule.periodsForYear(code, year);
      assert.equal(
        periods.length,
        schedule.expectedPeriodCount(code),
        `${code} ${year} : nombre de périodes inattendu`
      );
      const keys = new Set();
      for (const period of periods) {
        assert.equal(isValidIsoDate(period.dueDate), true, `${code} ${year} : ${period.dueDate}`);
        assert.equal(keys.has(period.periodKey), false, `${code} ${year} : clé dupliquée`);
        keys.add(period.periodKey);
        assert.ok(period.periodLabel.length > 0);
      }
    }
  }
});

test('le catalogue contient exactement les taxes historiques', () => {
  assert.deepEqual(
    TAX_CATALOG.map((tax) => tax.code),
    ['TVA', 'IRE', 'TCH', 'IRPFT', 'IRS', 'IRPP', 'IRL', 'IM', 'AIRS', 'AIRPP', 'AIL', 'IF']
  );
});

test('une année hors limites est refusée', () => {
  assert.throws(() => schedule.periodsForYear('TVA', 1999));
  assert.throws(() => schedule.periodsForYear('TVA', 2201));
  assert.throws(() => schedule.periodsForYear('UNKNOWN', 2026));
});
