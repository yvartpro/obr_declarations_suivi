import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Op } from 'sequelize';
import request from 'supertest';
import { createApp } from '../src/app.js';
import {
  ActivityLog,
  Client,
  ClientTax,
  Declaration,
  sequelize
} from '../src/database/index.js';

const app = createApp();
const adminEmail = process.env.ADMIN_EMAIL || 'admin@cabinet.local';
const adminPassword = process.env.ADMIN_PASSWORD || 'Admin!2026-OBR';

let agent;
let csrfToken;
let today;
let testClientId;
let activityWatermark = 0;
let clientSequence = 0;

function registrationNumber() {
  clientSequence += 1;
  return `TEST${Date.now()}${clientSequence}`;
}

function authHeaders() {
  return { 'X-CSRF-Token': csrfToken };
}

function mutate(method, url, body) {
  const pending = agent[method](url).set(authHeaders());
  return body === undefined ? pending : pending.send(body);
}

async function login() {
  const instance = request.agent(app);
  const guest = await instance.get('/api/auth/session').expect(200);
  assert.equal(guest.body.success, true);
  assert.equal(guest.body.data.authenticated, false);

  const logged = await instance
    .post('/api/auth/login')
    .set('X-CSRF-Token', guest.body.data.csrfToken)
    .send({ email: adminEmail, password: adminPassword })
    .expect(200);

  assert.equal(logged.body.success, true);
  assert.equal(logged.body.data.authenticated, true);
  assert.ok(logged.body.data.user.email);

  return { agent: instance, csrfToken: logged.body.data.csrfToken };
}

before(async () => {
  const session = await login();
  agent = session.agent;
  csrfToken = session.csrfToken;

  const [declarationsResponse, latestActivity] = await Promise.all([
    agent.get('/api/declarations?limit=1').expect(200),
    ActivityLog.max('id')
  ]);

  today = declarationsResponse.body.meta.today;
  activityWatermark = Number(latestActivity) || 0;
});

after(async () => {
  try {
    if (testClientId) {
      await ActivityLog.destroy({ where: { client_id: testClientId } });
      await Declaration.destroy({ where: { clientId: testClientId } });
      await ClientTax.destroy({ where: { clientId: testClientId } });
      await Client.destroy({ where: { id: testClientId } });
    }
    if (activityWatermark) {
      await ActivityLog.destroy({ where: { id: { [Op.gt]: activityWatermark } } });
    }
  } catch (error) {
    console.error('Nettoyage des données de test impossible :', error.message);
  } finally {
    await sequelize.close();
  }
});

describe('Sécurité et session', () => {
  it('refuse les API protégées sans session', async () => {
    const response = await request(app).get('/api/dashboard').expect(401);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'UNAUTHORIZED');
  });

  it('protège les pages applicatives côté serveur', async () => {
    const response = await request(app).get('/pages/dashboard.html').expect(302);
    assert.match(response.headers.location, /^\/index\.html\?next=/);
  });

  it('applique les en-têtes de sécurité et le no-store', async () => {
    const response = await request(app).get('/api/health').expect(200);
    assert.equal(response.headers['x-content-type-options'], 'nosniff');
    assert.equal(response.headers['x-frame-options'], 'SAMEORIGIN');
    assert.match(response.headers['content-security-policy'], /default-src 'self'/);
    assert.equal(response.headers['cache-control'], 'no-store');
  });

  it('exige le jeton CSRF sur les mutations', async () => {
    const response = await agent
      .post('/api/clients')
      .send({ name: 'Sans CSRF', registrationNumber: registrationNumber() })
      .expect(403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });

  it('retourne une erreur JSON normalisée pour une route inconnue', async () => {
    const response = await agent.get('/api/inconnue').expect(404);
    assert.deepEqual(Object.keys(response.body), ['success', 'error']);
    assert.equal(response.body.error.code, 'NOT_FOUND');
  });

  it('confirme la session authentifiée et le profil', async () => {
    const response = await agent.get('/api/auth/session').expect(200);
    assert.equal(response.body.data.authenticated, true);
    assert.equal(response.body.data.user.role, 'admin');
    assert.ok(response.body.data.csrfToken);
    assert.ok(response.body.data.expiresAt);
  });
});

describe('Tableau de bord, calendrier et référentiels', () => {
  it('retourne les indicateurs du tableau de bord', async () => {
    const response = await agent.get('/api/dashboard').expect(200);
    const data = response.body.data;
    assert.ok(data.asOf);
    assert.ok(data.monitoringStart);
    assert.ok(data.counts.totalClients >= 28);
    assert.ok(data.counts.activeClients >= 27);
    assert.equal(
      data.counts.totalClients,
      data.counts.activeClients + data.counts.suspendedClients
    );
    assert.equal(typeof data.counts.overdue, 'number');
    assert.ok(Array.isArray(data.upcoming));
    assert.ok(Array.isArray(data.recentActivity));
    assert.ok(data.upcoming.every((item) => item.dueDate));
    const dueDates = data.upcoming.map((item) => item.dueDate);
    assert.deepEqual(dueDates, [...dueDates].sort((a, b) => a.localeCompare(b)));
  });

  it('retourne le calendrier filtré et sa synthèse', async () => {
    const response = await agent
      .get('/api/calendar?from=2026-12-01&to=2026-12-31')
      .expect(200);
    const data = response.body.data;
    assert.equal(data.from, '2026-12-01');
    assert.equal(data.to, '2026-12-31');
    assert.ok(data.summary);
    assert.equal(typeof data.summary.overdue, 'number');
    assert.ok(data.items.every((item) => item.dueDate >= data.from && item.dueDate <= data.to));
    assert.ok(data.items.every((item) => item.client?.name && item.taxType?.code));
  });

  it('valide les paramètres du calendrier', async () => {
    const response = await agent.get('/api/calendar?from=2026-13-01').expect(400);
    assert.equal(response.body.success, false);
  });

  it('expose les règles, hypothèses et sources officielles', async () => {
    const response = await agent.get('/api/tax-rules').expect(200);
    const data = response.body.data;
    assert.ok(data.rules.length >= 12);
    assert.ok(data.sources.length >= 4);
    assert.ok(data.generalNotes.length >= 1);
    assert.ok(data.requiredVerification.length >= 1);

    const landTax = data.rules.find((rule) => rule.code === 'IF');
    assert.ok(landTax);
    assert.equal(landTax.scheduled, false);
    assert.equal(landTax.verificationStatus, 'verify');
    assert.ok(data.sources.every((source) => /^https?:\/\//.test(source.url)));
  });

  it('conserve des points de vérification explicites', async () => {
    const response = await agent.get('/api/tax-rules').expect(200);
    const uncertain = response.body.data.rules.filter(
      (rule) => rule.verificationStatus !== 'confirmed'
    );
    assert.ok(uncertain.length >= 1);
    assert.ok(uncertain.every((rule) => rule.verificationStatus && rule.verificationLabel));
  });
});

describe('Clients', () => {
  it('pagine et filtre la liste des clients', async () => {
    const response = await agent.get('/api/clients?page=1&limit=3').expect(200);
    assert.equal(response.body.data.length, 3);
    assert.equal(response.body.meta.page, 1);
    assert.equal(response.body.meta.limit, 3);
    assert.ok(response.body.meta.total >= 28);
    assert.ok(response.body.meta.monitoringStart);

    const filtered = await agent.get('/api/clients?q=AS&status=active').expect(200);
    assert.ok(filtered.body.data.some((client) => client.name === 'AS TRANSPORT'));
    assert.ok(filtered.body.data.every((client) => client.status === 'active'));
  });

  it('retourne la fiche complète et ses déclarations', async () => {
    const response = await agent.get('/api/clients/1').expect(200);
    const data = response.body.data;
    assert.equal(data.client.id, 1);
    assert.ok(data.stats.total >= 1);
    assert.equal(typeof data.stats.overdue, 'number');
    assert.ok(Array.isArray(data.declarations));
    assert.ok(data.declarations.every((item) => item.taxType?.code));
    assert.ok(data.declarations.every((item) => item.clientId === data.client.id));
  });

  it('crée, modifie et suspend un client', async () => {
    const number = registrationNumber();
    const created = await mutate('post', '/api/clients', {
      name: 'CLIENT TEST INTÉGRATION',
      registrationNumber: number,
      notes: 'Créé par le test API.'
    }).expect(201);

    testClientId = created.body.data.id;
    assert.equal(created.body.data.name, 'CLIENT TEST INTÉGRATION');
    assert.equal(created.body.data.status, 'active');
    assert.equal(created.body.data.registrationNumber, number);

    const duplicate = await mutate('post', '/api/clients', {
      name: 'DOUBLON TEST',
      registrationNumber: number
    }).expect(409);
    assert.equal(duplicate.body.error.code, 'CONFLICT');

    const invalid = await mutate('post', '/api/clients', {
      name: '',
      registrationNumber: number
    }).expect(422);
    assert.equal(invalid.body.error.code, 'VALIDATION_ERROR');

    const updated = await mutate('patch', `/api/clients/${testClientId}`, {
      name: 'CLIENT TEST MODIFIÉ',
      notes: 'Fiche mise à jour par le test.'
    }).expect(200);
    assert.equal(updated.body.data.name, 'CLIENT TEST MODIFIÉ');

    const suspended = await mutate('patch', `/api/clients/${testClientId}/status`, {
      status: 'suspended'
    }).expect(200);
    assert.equal(suspended.body.data.status, 'suspended');

    const reactivated = await mutate('patch', `/api/clients/${testClientId}/status`, {
      status: 'active'
    }).expect(200);
    assert.equal(reactivated.body.data.status, 'active');

    const persisted = await agent.get(`/api/clients/${testClientId}`).expect(200);
    assert.equal(persisted.body.data.client.name, 'CLIENT TEST MODIFIÉ');
  });
});

describe('Déclarations et échéancier', () => {
  it('assigne une taxe et génère les échéances manquantes', async () => {
    const response = await mutate('patch', `/api/clients/${testClientId}`, {
      taxCodes: ['TVA']
    }).expect(200);
    assert.ok(response.body.data.taxTypes.some((tax) => tax.code === 'TVA'));

    const declarations = await agent
      .get(`/api/declarations?clientId=${testClientId}&scope=all&limit=100`)
      .expect(200);
    assert.ok(declarations.body.meta.total > 0);
    const generated = declarations.body.data[0];
    assert.equal(generated.source, 'generated');
    assert.equal(generated.status, 'a_faire');
    assert.equal(generated.client.id, testClientId);

    const calendar = await agent
      .get(`/api/calendar?from=2026-01-01&to=2027-12-31&clientId=${testClientId}`)
      .expect(200);
    assert.ok(calendar.body.data.items.length > 0);
  });

  it('filtre, trie et pagine les déclarations', async () => {
    const base = await agent
      .get(`/api/declarations?clientId=${testClientId}&scope=all&limit=100`)
      .expect(200);
    const taxId = base.body.data[0].taxTypeId;

    const filtered = await agent
      .get(
        `/api/declarations?clientId=${testClientId}&scope=all&taxTypeId=${taxId}&status=a_faire&limit=5`
      )
      .expect(200);
    assert.ok(filtered.body.data.length <= 5);
    assert.ok(filtered.body.data.every((item) => item.status === 'a_faire'));
    assert.ok(filtered.body.data.every((item) => item.taxTypeId === taxId));
    assert.equal(filtered.body.meta.counts.total, filtered.body.meta.total);

    const searched = await agent
      .get(`/api/declarations?clientId=${testClientId}&scope=all&q=${encodeURIComponent('CLIENT TEST')}`)
      .expect(200);
    assert.ok(searched.body.meta.total > 0);

    const sorted = await agent
      .get(`/api/declarations?clientId=${testClientId}&scope=all&sort=due_desc&limit=100`)
      .expect(200);
    const dates = sorted.body.data.map((item) => item.dueDate);
    assert.deepEqual(dates, [...dates].sort((a, b) => b.localeCompare(a)));

    const invalidStatus = await agent
      .get('/api/declarations?status=inconnu')
      .expect(400);
    assert.equal(invalidStatus.body.error.code, 'BAD_REQUEST');
  });

  it('met à jour le statut, les dates et les notes', async () => {
    const list = await agent
      .get(`/api/declarations?clientId=${testClientId}&scope=all&limit=100`)
      .expect(200);
    const declaration = list.body.data.find((item) => item.status === 'a_faire');

    const declared = await mutate('patch', `/api/declarations/${declaration.id}/status`, {
      status: 'declare'
    }).expect(200);
    assert.equal(declared.body.data.status, 'declare');
    assert.ok(declared.body.data.declaredAt);
    assert.equal(declared.body.data.paidAt, null);

    const paid = await mutate('patch', `/api/declarations/${declaration.id}/status`, {
      status: 'declare_paye'
    }).expect(200);
    assert.equal(paid.body.data.status, 'declare_paye');
    assert.ok(paid.body.data.declaredAt);
    assert.ok(paid.body.data.paidAt);

    const detailed = await mutate('patch', `/api/declarations/${declaration.id}`, {
      notes: 'Note de test intégration.'
    }).expect(200);
    assert.equal(detailed.body.data.notes, 'Note de test intégration.');

    const restored = await mutate('patch', `/api/declarations/${declaration.id}/status`, {
      status: 'a_faire'
    }).expect(200);
    assert.equal(restored.body.data.status, 'a_faire');
    assert.equal(restored.body.data.declaredAt, null);
    assert.equal(restored.body.data.paidAt, null);

    const invalid = await mutate('patch', `/api/declarations/${declaration.id}/status`, {
      status: 'paye'
    }).expect(422);
    assert.equal(invalid.body.error.code, 'VALIDATION_ERROR');

    const notFound = await mutate('patch', '/api/declarations/999999999/status', {
      status: 'declare'
    }).expect(404);
    assert.equal(notFound.body.error.code, 'NOT_FOUND');
  });

  it('refuse une date de déclaration sur un dossier à faire', async () => {
    const list = await agent
      .get(`/api/declarations?clientId=${testClientId}&scope=all&status=a_faire&limit=1`)
      .expect(200);
    const declaration = list.body.data[0];
    const response = await mutate('patch', `/api/declarations/${declaration.id}`, {
      declaredAt: today
    }).expect(422);
    assert.equal(response.body.error.code, 'VALIDATION_ERROR');
  });

  it('crée manuellement une déclaration et refuse les doublons', async () => {
    const list = await agent
      .get(`/api/declarations?clientId=${testClientId}&scope=all&limit=100`)
      .expect(200);
    const candidate = list.body.data[0];

    // Supprime une échéance générée pour tester la création manuelle de la même période.
    await Declaration.destroy({ where: { id: candidate.id } });

    const created = await mutate('post', '/api/declarations', {
      clientId: testClientId,
      taxTypeId: candidate.taxTypeId,
      periodKey: candidate.periodKey,
      notes: 'Création manuelle de test.'
    }).expect(201);

    assert.equal(created.body.data.source, 'manual');
    assert.equal(created.body.data.status, 'a_faire');
    assert.equal(created.body.data.periodKey, candidate.periodKey);

    const duplicate = await mutate('post', '/api/declarations', {
      clientId: testClientId,
      taxTypeId: candidate.taxTypeId,
      periodKey: candidate.periodKey
    }).expect(409);
    assert.equal(duplicate.body.error.code, 'CONFLICT');

    const invalidPeriod = await mutate('post', '/api/declarations', {
      clientId: testClientId,
      taxTypeId: candidate.taxTypeId,
      periodKey: 'PÉRIODE-INEXISTANTE'
    }).expect(422);
    assert.equal(invalidPeriod.body.error.code, 'VALIDATION_ERROR');

    const periods = await agent
      .get(`/api/declarations/available-periods?clientId=${testClientId}&taxTypeId=${candidate.taxTypeId}`)
      .expect(200);
    assert.ok(periods.body.data.length > 0);
    assert.ok(periods.body.data.some((period) => period.alreadyRecorded));
  });

  it('exporte les déclarations filtrées en CSV', async () => {
    const response = await agent
      .get(`/api/declarations/export?clientId=${testClientId}&scope=all`)
      .expect(200);
    assert.match(response.headers['content-type'], /text\/csv/);
    assert.match(response.headers['content-disposition'], /attachment/);
    const csv = response.text;
    assert.match(csv, /CLIENT TEST MODIFIÉ/);
    assert.match(csv, /N° OBR\/extranet/);
  });

  it('garde l’échéancier idempotent', async () => {
    const response = await mutate('post', '/api/settings/schedule', { year: 2027 }).expect(201);
    assert.equal(response.body.data.year, 2027);
    assert.equal(response.body.data.created, 0);
    assert.ok(response.body.data.rules > 0);

    const invalid = await mutate('post', '/api/settings/schedule', { year: 1200 }).expect(422);
    assert.equal(invalid.body.error.code, 'VALIDATION_ERROR');
  });
});

describe('Rapports', () => {
  it('agrège les déclarations par taxe, mois et client', async () => {
    const response = await agent.get('/api/reports/summary?year=2026').expect(200);
    const data = response.body.data;
    assert.equal(data.year, 2026);
    assert.ok(data.from <= data.to);
    assert.equal(typeof data.totals.total, 'number');
    assert.equal(data.monthly.length, 12);
    assert.ok(data.byTax.length >= 10);
    assert.ok(data.clients.length >= 28);
    assert.equal(
      data.totals.todo + data.totals.declared + data.totals.paid,
      data.totals.total
    );
  });

  it('distingue le périmètre suivi de l’année civile', async () => {
    const monitored = await agent
      .get('/api/reports/summary?year=2026&scope=monitored')
      .expect(200);
    const year = await agent.get('/api/reports/summary?year=2026&scope=year').expect(200);
    assert.equal(monitored.body.data.scope, 'monitored');
    assert.equal(year.body.data.scope, 'year');
    assert.ok(year.body.data.from <= monitored.body.data.from);
  });

  it('exporte chaque rapport en CSV', async () => {
    for (const type of ['clients', 'by-tax', 'outstanding', 'overdue', 'completed']) {
      const response = await agent
        .get(`/api/reports/export/${type}?year=2026`)
        .expect(200);
      assert.match(response.headers['content-type'], /text\/csv/);
      assert.match(response.text, /"Client"|"Taxe"/);
    }

    const invalid = await agent.get('/api/reports/export/inconnu?year=2026').expect(404);
    assert.equal(invalid.body.error.code, 'NOT_FOUND');
  });
});

describe('Paramètres et administration', () => {
  it('retourne les paramètres, la session et les années planifiées', async () => {
    const response = await agent.get('/api/settings').expect(200);
    const data = response.body.data;
    assert.ok(data.monitoringStartDate);
    assert.ok(Array.isArray(data.scheduleYears));
    assert.ok(data.scheduleYears.includes(2026));
    assert.ok(data.scheduleYears.includes(2027));
    assert.equal(data.profile.role, 'admin');
    assert.ok(data.session.csrfToken);
    assert.ok(data.taxTypesCount >= 12);
    assert.ok(Array.isArray(data.settings));
  });

  it('refuse une date de suivi future', async () => {
    const response = await mutate('patch', '/api/settings', {
      monitoringStartDate: '2999-01-01'
    }).expect(422);
    assert.equal(response.body.error.code, 'VALIDATION_ERROR');
  });

  it('met à jour la date de suivi sans perdre les historiques', async () => {
    const before = await agent.get('/api/declarations?scope=all&limit=1').expect(200);
    const response = await mutate('patch', '/api/settings', {
      monitoringStartDate: '2026-11-01'
    }).expect(200);
    assert.equal(response.body.data.monitoringStartDate, '2026-11-01');
    const after = await agent.get('/api/declarations?scope=all&limit=1').expect(200);
    assert.equal(after.body.meta.total, before.body.meta.total);
  });

  it('journalise les actions récentes pour les administrateurs', async () => {
    const response = await agent.get('/api/settings/activity?limit=10').expect(200);
    assert.ok(Array.isArray(response.body.data));
    assert.ok(response.body.data.length > 0);
    assert.ok(response.body.data.every((entry) => entry.description && entry.createdAt));
  });
});

describe('Déconnexion', () => {
  it('détruit la session et bloque à nouveau les API', async () => {
    const response = await mutate('post', '/api/auth/logout').expect(200);
    assert.equal(response.body.data.loggedOut, true);

    await agent.get('/api/dashboard').expect(401);
    await agent.get('/pages/dashboard.html').expect(302);
  });
});
