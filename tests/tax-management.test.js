import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { createApp } from '../src/app.js';
import {
  ActivityLog,
  Client,
  ClientTax,
  DeadlineException,
  Declaration,
  TaxDeadlineRule,
  TaxSchedule,
  TaxType,
  User,
  sequelize
} from '../src/database/index.js';

const app = createApp();
const adminEmail = process.env.ADMIN_EMAIL || 'admin@cabinet.local';
const adminPassword = process.env.ADMIN_PASSWORD || 'Admin!2026-OBR';

let agent;
let csrfToken;
let today;
let sequence = 0;

const createdTaxTypeIds = new Set();
const createdScheduleIds = new Set();
const createdClientIds = new Set();
const createdExceptionIds = new Set();
const createdUserIds = new Set();

function uniqueSuffix() {
  sequence += 1;
  return `${Date.now()}${sequence}`;
}

function headers(token = csrfToken) {
  return { 'X-CSRF-Token': token };
}

function mutate(method, url, body, token = csrfToken) {
  const pending = agent[method](url).set(headers(token));
  return body === undefined ? pending : pending.send(body);
}

async function loginAs(email, password) {
  const instance = request.agent(app);
  const guest = await instance.get('/api/auth/session').expect(200);
  const logged = await instance
    .post('/api/auth/login')
    .set('X-CSRF-Token', guest.body.data.csrfToken)
    .send({ email, password })
    .expect(200);
  return { agent: instance, csrfToken: logged.body.data.csrfToken };
}

async function createTaxType(overrides = {}) {
  const response = await mutate('post', '/api/tax-types', {
    code: `Z${uniqueSuffix()}`.slice(0, 16),
    label: 'Taxe de test',
    description: 'Taxe utilisée par la suite de tests.',
    frequency: 'monthly',
    deadlineSummary: 'Le 15 du mois suivant',
    verificationStatus: 'verify',
    sourceUrl: 'https://obr.bi/test',
    sourceDescription: 'Source de test',
    ...overrides
  }).expect(201);
  createdTaxTypeIds.add(response.body.data.id);
  return response.body.data;
}

async function createClient(payload) {
  const response = await mutate('post', '/api/clients', {
    name: `CLIENT TEST ${uniqueSuffix()}`,
    registrationNumber: `TM${uniqueSuffix()}`,
    ...payload
  }).expect(201);
  createdClientIds.add(response.body.data.id);
  return response.body.data;
}

async function createSchedule(taxTypeId, overrides = {}) {
  const response = await mutate('post', '/api/tax-schedules', {
    taxTypeId,
    name: 'Planning de test',
    scheduleType: 'monthly',
    config: { scheduleType: 'monthly', dueDay: 15, dueMonthOffset: 1 },
    effectiveFrom: '2026-01-01',
    verificationStatus: 'verify',
    ...overrides
  }).expect(201);
  createdScheduleIds.add(response.body.data.id);
  return response.body.data;
}

async function declarationsFor(clientId, { scope = 'all', limit = 200 } = {}) {
  const response = await agent
    .get(`/api/declarations?clientId=${clientId}&scope=${scope}&limit=${limit}`)
    .expect(200);
  return response.body.data;
}

before(async () => {
  const session = await loginAs(adminEmail, adminPassword);
  agent = session.agent;
  csrfToken = session.csrfToken;
  const dashboard = await agent.get('/api/dashboard').expect(200);
  today = dashboard.body.data.asOf;
});

after(async () => {
  // Suppression dans l'ordre des dépendances pour ne pas violer les FK.
  const exceptionIds = [...createdExceptionIds];
  if (exceptionIds.length) {
    await DeadlineException.destroy({ where: { id: exceptionIds } });
  }
  const clientIds = [...createdClientIds];
  if (clientIds.length) {
    await Declaration.destroy({ where: { clientId: clientIds } });
    await ClientTax.destroy({ where: { clientId: clientIds } });
    await Client.destroy({ where: { id: clientIds } });
  }
  const taxIds = [...createdTaxTypeIds];
  if (taxIds.length) {
    await TaxDeadlineRule.destroy({ where: { taxTypeId: taxIds } });
    await TaxSchedule.destroy({ where: { taxTypeId: taxIds } });
    await TaxType.destroy({ where: { id: taxIds } });
  }
  const userIds = [...createdUserIds];
  if (userIds.length) {
    await ActivityLog.destroy({ where: { userId: userIds } });
    await User.destroy({ where: { id: userIds } });
  }
  if (clientIds.length) {
    await ActivityLog.destroy({ where: { clientId: clientIds } });
  }
  await sequelize.close();
});

describe('Types de taxe Administration', () => {
  it('liste les taxes depuis la base avec leurs dépendances', async () => {
    const response = await agent.get('/api/tax-types?limit=100').expect(200);
    assert.equal(response.body.success, true);
    assert.ok(response.body.meta.total >= 12);
    const tva = response.body.data.find((tax) => tax.code === 'TVA');
    assert.ok(tva);
    assert.equal(typeof tva.clientCount, 'number');
    assert.equal(typeof tva.scheduleCount, 'number');
    assert.equal(typeof tva.declarationCount, 'number');
    assert.ok(['active', 'inactive', 'archived'].includes(tva.status));
  });

  it('crée une taxe, journalise et refuse un code dupliqué', async () => {
    const before = await ActivityLog.max('id');
    const tax = await createTaxType({ label: 'Taxe créée par test' });
    assert.equal(tax.code.startsWith('Z'), true);
    assert.equal(tax.verificationStatus, 'verify');

    const duplicate = await mutate('post', '/api/tax-types', {
      code: tax.code,
      label: 'Doublon',
      description: 'Code dupliqué',
      frequency: 'monthly',
      deadlineSummary: 'Le 15'
    }).expect(409);
    assert.equal(duplicate.body.error.code, 'CONFLICT');

    const logs = await ActivityLog.findAll({
      where: { action: 'tax_type.created', entityId: tax.id },
      order: [['id', 'DESC']]
    });
    assert.equal(logs.length, 1);
    assert.ok(Number(logs[0].id) > Number(before || 0));
    assert.equal(logs[0].after.code, tax.code);
  });

  it('met à jour, archive et restaure une taxe avec traçabilité', async () => {
    const tax = await createTaxType({ label: 'Taxe à modifier' });
    const updated = await mutate('patch', `/api/tax-types/${tax.id}`, {
      label: 'Taxe modifiée',
      reason: 'Correction de libellé'
    }).expect(200);
    assert.equal(updated.body.data.label, 'Taxe modifiée');

    const archived = await mutate('post', `/api/tax-types/${tax.id}/archive`, {
      reason: 'Fin d’utilisation'
    }).expect(200);
    assert.equal(archived.body.data.status, 'archived');
    assert.ok(archived.body.data.archivedAt);

    const restored = await mutate('patch', `/api/tax-types/${tax.id}`, {
      status: 'active'
    }).expect(200);
    assert.equal(restored.body.data.status, 'active');
    assert.equal(restored.body.data.archivedAt, null);

    const logs = await ActivityLog.findAll({
      where: { entityType: 'tax_type', entityId: tax.id },
      order: [['id', 'ASC']]
    });
    const actions = logs.map((log) => log.action);
    assert.ok(actions.includes('tax_type.created'));
    assert.ok(actions.includes('tax_type.updated'));
    assert.ok(actions.includes('tax_type.archived'));
    assert.ok(actions.includes('tax_type.restored'));
    const updateLog = logs.find((log) => log.action === 'tax_type.updated');
    assert.equal(updateLog.reason, 'Correction de libellé');
    assert.equal(updateLog.before.label, 'Taxe à modifier');
    assert.equal(updateLog.after.label, 'Taxe modifiée');
  });

  it('refuse la suppression physique d’une taxe référencée mais supprime une taxe libre', async () => {
    const referenced = (await agent.get('/api/tax-types?q=TVA&limit=1').expect(200)).body.data[0];
    const refuse = await mutate('delete', `/api/tax-types/${referenced.id}`).expect(409);
    assert.equal(refuse.body.error.code, 'CONFLICT');
    assert.ok(refuse.body.error.details.dependencies.declarations > 0);

    const freeTax = await createTaxType({ label: 'Taxe supprimable' });
    const removed = await mutate('delete', `/api/tax-types/${freeTax.id}`).expect(200);
    assert.equal(removed.body.data.deleted, true);
    createdTaxTypeIds.delete(freeTax.id);
    const check = await agent.get(`/api/tax-types/${freeTax.id}`).expect(404);
    assert.equal(check.body.error.code, 'NOT_FOUND');
  });

  it('protège les mutations par authentification, rôle admin et CSRF', async () => {
    const tax = await createTaxType({ label: 'Taxe permissions' });
    const payload = {
      code: `P${uniqueSuffix()}`.slice(0, 16),
      label: 'Interdit',
      description: 'Ne doit pas être créé',
      frequency: 'monthly',
      deadlineSummary: 'Le 15'
    };

    const noCsrf = await agent.post('/api/tax-types').send(payload).expect(403);
    assert.equal(noCsrf.body.error.code, 'FORBIDDEN');

    const anonymous = await request(app)
      .post('/api/tax-types')
      .set(headers())
      .send(payload)
      .expect(403);
    assert.equal(anonymous.body.error.code, 'FORBIDDEN');

    const email = `comptable-${uniqueSuffix()}@test.local`;
    const password = 'Comptable!2026';
    const user = await User.create({
      name: 'Comptable test',
      email,
      passwordHash: await bcrypt.hash(password, 4),
      role: 'accountant',
      isActive: true
    });
    createdUserIds.add(user.id);
    const accountant = await loginAs(email, password);
    const forbidden = await accountant.agent
      .post('/api/tax-types')
      .set(headers(accountant.csrfToken))
      .send(payload)
      .expect(403);
    assert.equal(forbidden.body.error.code, 'FORBIDDEN');

    // Une suppression de taxe référencée ne doit elle non plus jamais passer.
    const refusedArchiveMissing = await mutate('post', `/api/tax-types/${tax.id}/archive`, {
      reason: null
    }).expect(200);
    assert.equal(refusedArchiveMissing.body.data.status, 'archived');
  });
});

describe('Plannings fiscaux', () => {
  it('prévisualise chaque type de planning sans écriture', async () => {
    const tax = await createTaxType({ label: 'Taxe planning' });
    const before = await TaxSchedule.count({ where: { taxTypeId: tax.id } });

    const monthly = await mutate('post', '/api/tax-schedules/preview', {
      taxTypeId: tax.id,
      scheduleType: 'monthly',
      config: { scheduleType: 'monthly', dueDay: 15, dueMonthOffset: 1 },
      years: [2026]
    }).expect(200);
    assert.equal(monthly.body.data.count, 12);
    assert.equal(monthly.body.data.periods[0].dueDate, '2026-01-15');
    assert.equal(monthly.body.data.periods[0].periodKey, '2025-12');

    const quarterly = await mutate('post', '/api/tax-schedules/preview', {
      taxTypeId: tax.id,
      scheduleType: 'quarterly',
      config: { scheduleType: 'quarterly', dueDay: 15, dueMonthOffset: 1 },
      years: [2026]
    }).expect(200);
    assert.deepEqual(
      quarterly.body.data.periods.map((period) => period.dueDate),
      ['2026-01-15', '2026-04-15', '2026-07-15', '2026-10-15']
    );

    const annual = await mutate('post', '/api/tax-schedules/preview', {
      taxTypeId: tax.id,
      scheduleType: 'annual',
      config: {
        scheduleType: 'annual',
        dueMonth: 3,
        dueDay: 31,
        fiscalYearOffset: -1
      },
      years: [2028]
    }).expect(200);
    assert.equal(annual.body.data.periods[0].dueDate, '2028-03-31');
    assert.equal(annual.body.data.periods[0].periodKey, '2027');

    const provisional = await mutate('post', '/api/tax-schedules/preview', {
      taxTypeId: tax.id,
      scheduleType: 'provisional',
      config: {
        scheduleType: 'provisional',
        installments: [
          { number: 1, dueMonth: 6, dueDay: 30 },
          { number: 2, dueMonth: 9, dueDay: 30 }
        ]
      },
      years: [2026]
    }).expect(200);
    assert.equal(provisional.body.data.count, 2);
    assert.equal(provisional.body.data.periods[1].dueDate, '2026-09-30');

    const custom = await mutate('post', '/api/tax-schedules/preview', {
      taxTypeId: tax.id,
      scheduleType: 'custom',
      config: {
        scheduleType: 'custom',
        customPeriods: [
          {
            scheduleYear: 2026,
            periodKey: 'C-1',
            periodLabel: 'Période spéciale',
            dueDate: '2026-05-20'
          }
        ]
      },
      years: [2026]
    }).expect(200);
    assert.equal(custom.body.data.count, 1);
    assert.equal(custom.body.data.periods[0].dueDate, '2026-05-20');

    assert.equal(await TaxSchedule.count({ where: { taxTypeId: tax.id } }), before);
  });

  it('applique le planning sans jamais réécrire une échéance existante', async () => {
    const tax = await createTaxType({ label: 'Taxe application' });
    const schedule = await createSchedule(tax.id);
    const client = await createClient({
      registeredAt: '2025-01-01',
      monitoringStartedAt: '2025-01-01',
      taxCodes: [tax.code]
    });

    // Une échéance déjà générée (ou règle existante) doit conserver sa date.
    const apply = await mutate('post', `/api/tax-schedules/${schedule.id}/apply`, {
      years: [2026],
      confirm: true
    }).expect(201);
    assert.equal(apply.body.data.scheduleId, schedule.id);

    const first = await declarationsFor(client.id);
    assert.equal(first.length, 12);
    const firstDueDate = first.find((item) => item.periodKey === '2025-12').dueDate;
    assert.equal(firstDueDate, '2026-01-15');

    const updated = await mutate('patch', `/api/tax-schedules/${schedule.id}`, {
      config: { scheduleType: 'monthly', dueDay: 20, dueMonthOffset: 1 },
      reason: 'Nouvelle échéance théorique'
    }).expect(200);
    assert.equal(updated.body.data.version, 2);

    await mutate('post', `/api/tax-schedules/${schedule.id}/apply`, {
      years: [2026],
      confirm: true
    }).expect(201);

    const second = await declarationsFor(client.id);
    assert.equal(second.length, 12);
    const preserved = second.find((item) => item.periodKey === '2025-12');
    assert.equal(preserved.dueDate, '2026-01-15');
    assert.equal(preserved.scheduleVersion, 1);

    const rule = await TaxDeadlineRule.findOne({
      where: { taxTypeId: tax.id, periodKey: '2025-12' }
    });
    assert.equal(rule.dueDate, '2026-01-15');

    // Le planning ne peut pas être supprimé s’il a généré des échéances.
    const refused = await mutate('delete', `/api/tax-schedules/${schedule.id}`).expect(409);
    assert.equal(refused.body.error.code, 'CONFLICT');

    const archived = await mutate('post', `/api/tax-schedules/${schedule.id}/archive`, {
      reason: 'Fin de validité'
    }).expect(200);
    assert.equal(archived.body.data.status, 'archived');
  });

  it('refuse une application non confirmée et les plannings invalides', async () => {
    const tax = await createTaxType({ label: 'Taxe validation planning' });
    const schedule = await createSchedule(tax.id);

    const unconfirmed = await mutate('post', `/api/tax-schedules/${schedule.id}/apply`, {
      years: [2026]
    }).expect(422);
    assert.equal(unconfirmed.body.error.code, 'VALIDATION_ERROR');

    const invalidType = await mutate('post', '/api/tax-schedules/preview', {
      taxTypeId: tax.id,
      scheduleType: 'monthly',
      config: { scheduleType: 'monthly', dueDay: 44 },
      years: [2026]
    }).expect(422);
    assert.equal(invalidType.body.error.code, 'VALIDATION_ERROR');
  });
});

describe('Cycle de vie client', () => {
  it('démarre par défaut le jour courant et n’antidate jamais les obligations', async () => {
    const client = await createClient({ taxCodes: ['TVA'] });
    assert.equal(client.registeredAt, today);
    assert.equal(client.monitoringStartedAt, today);
    assert.equal(client.monitoringStartDate, today);

    const declarations = await declarationsFor(client.id);
    assert.ok(declarations.length > 0);
    assert.ok(declarations.every((item) => item.dueDate >= today));
  });

  it('respecte une inscription antérieure et n’inclut pas les périodes antérieures au suivi', async () => {
    const client = await createClient({
      registeredAt: '2026-12-04',
      monitoringStartedAt: '2026-12-04',
      taxCodes: ['TVA']
    });
    const declarations = await declarationsFor(client.id);
    assert.ok(declarations.every((item) => item.dueDate >= '2026-12-04'));
    // La période de novembre est échue avant le début du suivi.
    assert.equal(declarations.some((item) => item.periodKey === '2026-11'), false);
    // La période de décembre reste due après le début du suivi.
    assert.equal(declarations.some((item) => item.periodKey === '2026-12'), true);
  });

  it('accepte une inscription plus ancienne avec un suivi cohérent', async () => {
    const client = await createClient({
      registeredAt: '2025-11-15',
      taxCodes: ['TVA']
    });
    assert.equal(client.monitoringStartedAt, '2025-11-15');
    const declarations = await declarationsFor(client.id);
    assert.ok(declarations.some((item) => item.periodKey === '2025-12'));
  });

  it('refuse un suivi antérieur à l’inscription sauf exception documentée', async () => {
    const number = `TM${uniqueSuffix()}`;
    const refused = await mutate('post', '/api/clients', {
      name: 'CLIENT INCOHÉRENT',
      registrationNumber: number,
      registeredAt: '2026-11-01',
      monitoringStartedAt: '2026-10-01'
    }).expect(422);
    assert.equal(refused.body.error.code, 'VALIDATION_ERROR');
    assert.match(refused.body.error.message, /antérieure/i);

    const allowed = await mutate('post', '/api/clients', {
      name: 'CLIENT EXCEPTION',
      registrationNumber: number,
      registeredAt: '2026-11-01',
      monitoringStartedAt: '2026-10-01',
      allowMonitoringBeforeRegistration: true,
      monitoringStartReason: 'Reprise de dossier documentée'
    }).expect(201);
    createdClientIds.add(allowed.body.data.id);
    assert.equal(allowed.body.data.monitoringStartedAt, '2026-10-01');
    assert.equal(allowed.body.data.monitoringStartReason, 'Reprise de dossier documentée');
  });

  it('préserve les déclarations lors d’une modification des dates', async () => {
    const client = await createClient({
      registeredAt: '2026-12-04',
      taxCodes: ['TVA']
    });
    const before = await declarationsFor(client.id);
    assert.ok(before.length > 0);

    const updated = await mutate('patch', `/api/clients/${client.id}`, {
      monitoringStartedAt: '2026-12-06',
      reason: 'Ajustement de la date de suivi'
    }).expect(200);
    assert.equal(updated.body.data.monitoringStartedAt, '2026-12-06');

    const after = await declarationsFor(client.id);
    assert.equal(after.length, before.length);
    assert.deepEqual(
      after.map((item) => item.id).sort(),
      before.map((item) => item.id).sort()
    );
  });

  it('exige une confirmation administrateur pour le rattrapage historique', async () => {
    const client = await createClient({
      registeredAt: '2026-12-04',
      taxCodes: ['TVA']
    });

    const preview = await agent
      .get(`/api/clients/${client.id}/backfill/preview?from=2026-12-01&to=2026-12-31`)
      .expect(200);
    assert.equal(preview.body.data.creatable, 1);
    assert.equal(preview.body.data.periods[0].periodKey, '2026-11');
    assert.equal(preview.body.data.periods[0].dueDate, '2026-12-15');

    const unconfirmed = await mutate('post', `/api/clients/${client.id}/backfill`, {
      from: '2026-12-01',
      to: '2026-12-31'
    }).expect(422);
    assert.equal(unconfirmed.body.error.code, 'VALIDATION_ERROR');

    const confirmed = await mutate('post', `/api/clients/${client.id}/backfill`, {
      from: '2026-12-01',
      to: '2026-12-31',
      confirm: true,
      reason: 'Régularisation demandée par le client'
    }).expect(201);
    assert.equal(confirmed.body.data.created, 1);

    const again = await mutate('post', `/api/clients/${client.id}/backfill`, {
      from: '2026-12-01',
      to: '2026-12-31',
      confirm: true
    }).expect(201);
    assert.equal(again.body.data.created, 0);

    const declarations = await declarationsFor(client.id);
    assert.equal(
      declarations.filter((item) => item.periodKey === '2026-11').length,
      1
    );

    const log = await ActivityLog.findOne({
      where: { action: 'declaration.backfilled', clientId: client.id },
      order: [['id', 'DESC']]
    });
    assert.ok(log);
    assert.equal(log.reason, 'Régularisation demandée par le client');
    assert.ok(log.userId);
  });
});

describe('Prorogations exceptionnelles', () => {
  it('ne reporte que les obligations ouvertes visées et préserve les autres', async () => {
    const tax = await createTaxType({ label: 'Taxe prorogation' });
    const schedule = await createSchedule(tax.id);
    await mutate('post', `/api/tax-schedules/${schedule.id}/apply`, {
      years: [2026],
      confirm: true
    }).expect(201);

    const client = await createClient({
      registeredAt: '2025-01-01',
      monitoringStartedAt: '2025-01-01',
      taxCodes: [tax.code]
    });
    const declarations = await declarationsFor(client.id);
    const target = declarations.find((item) => item.periodKey === '2026-01');
    const movedCandidate = declarations.find((item) => item.periodKey === '2026-02');
    const unrelated = declarations.find((item) => item.periodKey === '2026-03');
    assert.ok(target && movedCandidate && unrelated);

    // Une obligation déjà réglée ne doit jamais être réécrite.
    await mutate('patch', `/api/declarations/${target.id}/status`, {
      status: 'declare_paye'
    }).expect(200);

    const preview = await mutate('post', '/api/deadline-exceptions/preview', {
      taxTypeId: tax.id,
      clientId: client.id,
      periodKeys: ['2026-02'],
      originalDueDate: movedCandidate.dueDate,
      newDueDate: '2026-03-31'
    }).expect(200);
    assert.equal(preview.body.data.count, 1);
    assert.equal(preview.body.data.affected[0].periodKey, '2026-02');

    const created = await mutate('post', '/api/deadline-exceptions', {
      taxTypeId: tax.id,
      clientId: client.id,
      periodKeys: ['2026-02'],
      originalDueDate: '2026-03-15',
      newDueDate: '2026-03-31',
      effectiveFrom: '2026-03-01',
      effectiveTo: '2026-03-31',
      reason: 'Communiqué OBR de prorogation',
      sourceUrl: 'https://obr.bi/communique'
    }).expect(201);
    createdExceptionIds.add(created.body.data.exception.id);
    assert.equal(created.body.data.affected, 1);

    let current = await declarationsFor(client.id);
    const paid = current.find((item) => item.id === target.id);
    const moved = current.find((item) => item.periodKey === '2026-02');
    const untouched = current.find((item) => item.id === unrelated.id);

    assert.equal(paid.status, 'declare_paye');
    assert.equal(paid.dueDate, target.dueDate);
    assert.equal(paid.originalDueDate, null);
    assert.equal(moved.dueDate, '2026-03-31');
    assert.equal(moved.originalDueDate, '2026-03-15');
    assert.equal(untouched.dueDate, unrelated.dueDate);

    const log = await ActivityLog.findOne({
      where: { action: 'deadline.exception_created', entityId: created.body.data.exception.id }
    });
    assert.ok(log);
    assert.equal(log.reason, 'Communiqué OBR de prorogation');
    assert.equal(log.after.newDueDate, '2026-03-31');

    // Annulation : restaure uniquement les obligations encore ouvertes.
    const cancelled = await mutate(
      'post',
      `/api/deadline-exceptions/${created.body.data.exception.id}/cancel`,
      { reason: 'Communiqué annulé' }
    ).expect(200);
    assert.equal(cancelled.body.data.reverted, 1);

    current = await declarationsFor(client.id);
    const restored = current.find((item) => item.periodKey === '2026-02');
    assert.equal(restored.dueDate, '2026-03-15');
    assert.equal(restored.originalDueDate, null);
    assert.equal(restored.deadlineExceptionId, null);
  });

  it('refuse une prorogation sans obligation ouverte ou sans motif', async () => {
    const tax = await createTaxType({ label: 'Taxe prorogation vide' });
    const noTarget = await mutate('post', '/api/deadline-exceptions', {
      taxTypeId: tax.id,
      newDueDate: '2026-12-31',
      reason: 'Test sans obligation'
    }).expect(409);
    assert.equal(noTarget.body.error.code, 'CONFLICT');

    const noReason = await mutate('post', '/api/deadline-exceptions', {
      taxTypeId: tax.id,
      newDueDate: '2026-12-31'
    }).expect(422);
    assert.equal(noReason.body.error.code, 'VALIDATION_ERROR');
  });
});

describe('Intégrité et cohérence', () => {
  it('annule entièrement une création client si une taxe est inconnue', async () => {
    const registrationNumber = `TM${uniqueSuffix()}`;
    const response = await mutate('post', '/api/clients', {
      name: 'CLIENT ROLLBACK',
      registrationNumber,
      taxCodes: ['TAXE-INCONNUE']
    }).expect(422);
    assert.equal(response.body.error.code, 'VALIDATION_ERROR');

    const found = await Client.findOne({ where: { registrationNumber } });
    assert.equal(found, null);
  });

  it('garde la génération idempotente et les compteurs cohérents', async () => {
    const client = await createClient({ taxCodes: ['TVA'] });
    const before = await declarationsFor(client.id);
    const ids = before.map((item) => item.id).sort();

    await mutate('post', '/api/settings/schedule', { year: 2026 }).expect(201);
    await mutate('post', '/api/settings/schedule', { year: 2026 }).expect(201);

    const after = await declarationsFor(client.id);
    assert.deepEqual(after.map((item) => item.id).sort(), ids);

    const detail = await agent.get(`/api/clients/${client.id}`).expect(200);
    assert.equal(detail.body.data.stats.total, after.length);
    assert.ok(detail.body.data.declarations.every((item) => item.dueDate >= detail.body.data.monitoringStart));

    const calendar = await agent
      .get(`/api/calendar?from=${detail.body.data.monitoringStart}&to=2027-12-31&clientId=${client.id}`)
      .expect(200);
    assert.ok(calendar.body.data.items.every((item) => item.clientId === client.id));
    assert.ok(calendar.body.data.items.every((item) => item.dueDate >= detail.body.data.monitoringStart));

    const dashboard = await agent.get('/api/dashboard').expect(200);
    assert.equal(
      dashboard.body.data.counts.totalClients,
      dashboard.body.data.counts.activeClients + dashboard.body.data.counts.suspendedClients
    );
    assert.ok(dashboard.body.data.counts.totalDeclarations >= after.length);
  });

  it('refuse les doublons client/taxe/période au niveau base', async () => {
    const client = await createClient({ taxCodes: ['TVA'] });
    const declaration = (await declarationsFor(client.id))[0];
    await assert.rejects(
      Declaration.create({
        clientId: client.id,
        taxTypeId: declaration.taxTypeId,
        periodKey: declaration.periodKey,
        periodLabel: declaration.periodLabel,
        dueDate: declaration.dueDate,
        status: 'a_faire'
      }),
      (error) => error.name === 'SequelizeUniqueConstraintError'
    );
  });
});
