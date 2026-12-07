import { api } from '../api.js';
import { initProtectedPage } from '../layout.js';
import { icon } from '../components/icons.js';
import {
  escapeHtml,
  formatDate,
  FREQUENCY_LABELS,
  VERIFICATION_BADGES,
  VERIFICATION_LABELS,
  todayIso
} from '../format.js';
import {
  confirmDialog,
  debounce,
  emptyState,
  loadingBlock,
  openModal,
  setButtonLoading,
  setFormErrors,
  toast
} from '../ui.js';

const content = document.getElementById('rules-content');
const searchInput = document.getElementById('rules-search');
const verificationSelect = document.getElementById('rules-verification');
const frequencySelect = document.getElementById('rules-frequency');
const statusSelect = document.getElementById('rules-status');
const resetButton = document.getElementById('rules-reset');

const SCHEDULE_TYPE_LABELS = Object.freeze({
  monthly: 'Mensuel',
  quarterly: 'Trimestriel',
  annual: 'Annuel',
  provisional: 'Acomptes provisionnels',
  custom: 'Périodes personnalisées',
  none: 'Non planifié'
});

const state = {
  q: '',
  verification: '',
  frequency: '',
  status: '',
  scheduleStatus: '',
  scheduleQuery: '',
  exceptionStatus: ''
};

let rulesData = null;
let taxTypes = [];
let schedules = [];
let exceptions = [];
let clients = [];
let currentSession = null;

document.getElementById('rules-search-icon').innerHTML = icon('search', { size: 15 });

function badgeForStatus(status) {
  if (status === 'active') return '<span class="badge badge-ok">Actif</span>';
  if (status === 'inactive') return '<span class="badge badge-warn">Inactif</span>';
  return '<span class="badge badge-neutral">Archivé</span>';
}

function verificationBadge(status) {
  return `<span class="badge ${VERIFICATION_BADGES[status] ?? 'badge-neutral'}">${escapeHtml(
    VERIFICATION_LABELS[status] ?? status ?? 'Non renseigné'
  )}</span>`;
}

function numeric(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function formatPeriodDate(value) {
  return value ? formatDate(value, { short: true }) : '—';
}

function sourceLink(url, label = 'Source') {
  if (!url) return '<span class="tiny text-muted">—</span>';
  return `<a class="btn btn-ghost btn-sm" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(label)}">${icon('external', { size: 14 })} ${escapeHtml(label)}</a>`;
}

function selectOptions(values, labels, selected) {
  return values
    .map(
      (value) =>
        `<option value="${escapeHtml(value)}" ${String(selected) === String(value) ? 'selected' : ''}>${escapeHtml(
          labels[value] ?? value
        )}</option>`
    )
    .join('');
}

function askReason({
  title,
  message,
  label = 'Motif',
  confirmLabel = 'Confirmer',
  danger = false,
  required = false
}) {
  return new Promise((resolve) => {
    const modal = openModal({
      title,
      body: `
        <p class="small text-muted">${escapeHtml(message)}</p>
        <div class="field">
          <label for="audit-reason">${escapeHtml(label)}${required ? ' <span class="required">*</span>' : ''}</label>
          <textarea id="audit-reason" rows="3" maxlength="2000" placeholder="Précisez la raison de cette action pour le journal d’audit."></textarea>
          <span class="field-error" id="audit-reason-error"></span>
        </div>
      `,
      footer: `
        <button type="button" class="btn btn-secondary" data-cancel>Annuler</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : ''}" data-confirm>${escapeHtml(confirmLabel)}</button>
      `,
      onMount({ body, footer, close }) {
        footer.querySelector('[data-cancel]').addEventListener('click', () => {
          close();
          resolve(null);
        });
        footer.querySelector('[data-confirm]').addEventListener('click', () => {
          const value = String(body.querySelector('#audit-reason').value || '').trim();
          if (required && !value) {
            body.querySelector('#audit-reason-error').textContent = 'Le motif est obligatoire.';
            body.querySelector('#audit-reason').focus();
            return;
          }
          close();
          resolve(value || null);
        });
      }
    });
    modal.root.addEventListener('mousedown', (event) => {
      if (event.target === modal.root) resolve(null);
    });
  });
}

function summaryCards() {
  const activeTaxes = taxTypes.filter((tax) => tax.status === 'active').length;
  const unverified = taxTypes.filter(
    (tax) => tax.verificationStatus !== 'confirmed' && tax.status !== 'archived'
  ).length;
  const activeSchedules = schedules.filter((schedule) => schedule.status === 'active').length;
  const activeExceptions = exceptions.filter((exception) => exception.status === 'active').length;
  return `
    <div class="kpi-grid">
      <article class="kpi">
        <span class="kpi-label">Types de taxe</span>
        <div class="kpi-value">${taxTypes.length}</div>
        <div class="kpi-meta">${activeTaxes} actif(s) · ${taxTypes.length - activeTaxes} à gérer</div>
        <span class="kpi-icon">${icon('rules', { size: 16 })}</span>
      </article>
      <article class="kpi">
        <span class="kpi-label">Plannings actifs</span>
        <div class="kpi-value accent">${activeSchedules}</div>
        <div class="kpi-meta">${schedules.length} définition(s) enregistrée(s)</div>
        <span class="kpi-icon">${icon('calendar', { size: 16 })}</span>
      </article>
      <article class="kpi">
        <span class="kpi-label">À vérifier</span>
        <div class="kpi-value ${unverified ? 'warn' : 'ok'}">${unverified}</div>
        <div class="kpi-meta">source ou hypothèse à confirmer</div>
        <span class="kpi-icon ${unverified ? 'warn' : 'ok'}">${icon('warning', { size: 16 })}</span>
      </article>
      <article class="kpi">
        <span class="kpi-label">Prorogations actives</span>
        <div class="kpi-value ${activeExceptions ? 'warn' : ''}">${activeExceptions}</div>
        <div class="kpi-meta">${exceptions.length} report(s) journalisé(s)</div>
        <span class="kpi-icon ${activeExceptions ? 'warn' : ''}">${icon('clock', { size: 16 })}</span>
      </article>
    </div>
  `;
}

function ruleMatches(tax) {
  if (state.verification && tax.verificationStatus !== state.verification) return false;
  if (state.frequency && tax.frequency !== state.frequency) return false;
  if (state.status && tax.status !== state.status) return false;
  if (!state.q) return true;
  const haystack = [
    tax.code,
    tax.label,
    tax.deadlineSummary,
    tax.notes,
    tax.description,
    tax.sourceDescription
  ]
    .join(' ')
    .toLocaleLowerCase('fr');
  return haystack.includes(state.q.toLocaleLowerCase('fr'));
}

function taxTable(taxes) {
  if (!taxes.length) {
    return emptyState({
      title: 'Aucun type de taxe trouvé',
      message: 'Ajustez la recherche ou les filtres de statut, de vérification et de périodicité.',
      iconName: 'rules'
    });
  }
  return `
    <div class="table-wrap flush table-scroll">
      <table>
        <thead>
          <tr>
            <th>Taxe</th>
            <th>Périodicité</th>
            <th>Échéance</th>
            <th>Vérification</th>
            <th>Dépendances</th>
            <th>Statut</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          ${taxes
            .map(
              (tax) => `
            <tr>
              <td>
                <span class="cell-title">${escapeHtml(tax.code)}</span>
                <span class="cell-sub">${escapeHtml(tax.label)}</span>
              </td>
              <td><span class="badge badge-neutral">${escapeHtml(
                FREQUENCY_LABELS[tax.frequency] ?? tax.frequency ?? '—'
              )}</span></td>
              <td>
                <span class="rule-deadline">${escapeHtml(tax.deadlineSummary || '—')}</span>
                ${tax.notes ? `<span class="cell-sub">${escapeHtml(tax.notes)}</span>` : ''}
              </td>
              <td>${verificationBadge(tax.verificationStatus)}</td>
              <td>
                <span class="tiny text-muted">${numeric(tax.clientCount)} client(s) · ${numeric(
                  tax.scheduleCount
                )} planning(s) · ${numeric(tax.declarationCount)} déclaration(s)</span>
              </td>
              <td>${badgeForStatus(tax.status)}</td>
              <td class="actions">
                <button type="button" class="btn btn-secondary btn-sm" data-tax-details="${tax.id}">Détails</button>
                ${
                  currentSession?.user?.role === 'admin'
                    ? `<button type="button" class="btn btn-ghost btn-sm" data-tax-edit="${tax.id}">Modifier</button>`
                    : ''
                }
              </td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

function scheduleMatches(schedule) {
  if (state.scheduleStatus && schedule.status !== state.scheduleStatus) return false;
  if (!state.scheduleQuery) return true;
  const haystack = [
    schedule.name,
    schedule.taxType?.code,
    schedule.taxType?.label,
    SCHEDULE_TYPE_LABELS[schedule.scheduleType],
    schedule.notes,
    schedule.sourceDescription
  ]
    .join(' ')
    .toLocaleLowerCase('fr');
  return haystack.includes(state.scheduleQuery.toLocaleLowerCase('fr'));
}

function schedulesTable() {
  const filtered = schedules.filter(scheduleMatches);
  if (!filtered.length) {
    return emptyState({
      title: 'Aucun planning trouvé',
      message: 'Créez une définition de calendrier ou ajustez les filtres.',
      iconName: 'calendar'
    });
  }
  return `
    <div class="table-wrap flush table-scroll">
      <table>
        <thead>
          <tr>
            <th>Planning</th>
            <th>Taxe</th>
            <th>Périodes</th>
            <th>Effectif</th>
            <th>Vérification</th>
            <th>Statut</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          ${filtered
            .map(
              (schedule) => `
            <tr>
              <td>
                <span class="cell-title">${escapeHtml(schedule.name)}</span>
                <span class="cell-sub">${escapeHtml(
                  SCHEDULE_TYPE_LABELS[schedule.scheduleType] ?? schedule.scheduleType
                )} · v${numeric(schedule.version, 1)}</span>
              </td>
              <td>
                <span class="chip">${escapeHtml(schedule.taxType?.code ?? '—')}</span>
                <span class="cell-sub">${escapeHtml(schedule.taxType?.label ?? '')}</span>
              </td>
              <td>
                <span class="mono tiny">${numeric(schedule.expectedPeriods)}/an</span>
                <span class="cell-sub">${numeric(schedule.deadlineRuleCount)} échéance(s) générée(s)</span>
              </td>
              <td class="tiny text-muted">
                ${escapeHtml(formatPeriodDate(schedule.effectiveFrom))} → ${escapeHtml(
                  formatPeriodDate(schedule.effectiveTo)
                )}
              </td>
              <td>${verificationBadge(schedule.verificationStatus)}</td>
              <td>${badgeForStatus(schedule.status)}</td>
              <td class="actions">
                <button type="button" class="btn btn-secondary btn-sm" data-schedule-preview="${schedule.id}">Aperçu</button>
                ${
                  schedule.status !== 'archived'
                    ? `<button type="button" class="btn btn-secondary btn-sm" data-schedule-apply="${schedule.id}">Appliquer</button>`
                    : ''
                }
                ${
                  currentSession?.user?.role === 'admin'
                    ? `<button type="button" class="btn btn-ghost btn-sm" data-schedule-edit="${schedule.id}">Modifier</button>`
                    : ''
                }
              </td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

function exceptionsTable() {
  const filtered = exceptions.filter(
    (exception) => !state.exceptionStatus || exception.status === state.exceptionStatus
  );
  if (!filtered.length) {
    return emptyState({
      title: 'Aucune prorogation enregistrée',
      message: 'Les reports exceptionnels (communiqués OBR) apparaîtront ici avec leur source et leur impact.',
      iconName: 'clock'
    });
  }
  return `
    <div class="table-wrap flush table-scroll">
      <table>
        <thead>
          <tr>
            <th>Taxe</th>
            <th>Client</th>
            <th>Échéance</th>
            <th>Périodes</th>
            <th>Impact</th>
            <th>Statut</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          ${filtered
            .map(
              (exception) => `
            <tr>
              <td>
                <span class="cell-title">${escapeHtml(exception.taxType?.code ?? '—')}</span>
                <span class="cell-sub">${escapeHtml(exception.taxType?.label ?? '')}</span>
              </td>
              <td>
                ${
                  exception.client
                    ? `<span class="small">${escapeHtml(exception.client.name)}</span><span class="cell-sub mono">${escapeHtml(
                        exception.client.registrationNumber
                      )}</span>`
                    : '<span class="badge badge-neutral">Tous les clients</span>'
                }
              </td>
              <td class="mono tiny">
                ${escapeHtml(formatPeriodDate(exception.originalDueDate))}<br>
                <span class="text-muted">→ ${escapeHtml(formatPeriodDate(exception.newDueDate))}</span>
              </td>
              <td class="tiny text-muted">
                ${escapeHtml(
                  Array.isArray(exception.periodKeys) && exception.periodKeys.length
                    ? exception.periodKeys.join(', ')
                    : 'Selon filtre'
                )}
              </td>
              <td>
                <span class="mono">${numeric(exception.appliedCount)}</span>
                <span class="cell-sub">obligation(s)</span>
              </td>
              <td>
                ${
                  exception.status === 'active'
                    ? '<span class="badge badge-ok">Active</span>'
                    : '<span class="badge badge-neutral">Annulée</span>'
                }
              </td>
              <td class="actions">
                <button type="button" class="btn btn-secondary btn-sm" data-exception-details="${exception.id}">Détails</button>
                ${
                  exception.status === 'active' && currentSession?.user?.role === 'admin'
                    ? `<button type="button" class="btn btn-ghost btn-sm text-danger" data-exception-cancel="${exception.id}">Annuler</button>`
                    : ''
                }
              </td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

function catalogueCard() {
  const visible = taxTypes.filter(ruleMatches);
  const admin = currentSession?.user?.role === 'admin';
  return `
    <div class="card" id="catalogue">
      <div class="card-header">
        <div>
          <h2>Types de taxe</h2>
          <p>${visible.length} affiché(s) sur ${taxTypes.length}. Les hypothèses et dates non vérifiées restent signalées.</p>
        </div>
        ${
          admin
            ? `<button type="button" class="btn btn-secondary btn-sm" id="add-tax-type">${icon(
                'plus',
                { size: 14 }
              )} Nouvelle taxe</button>`
            : ''
        }
      </div>
      ${taxTable(visible)}
    </div>
  `;
}

function schedulesCard() {
  const admin = currentSession?.user?.role === 'admin';
  return `
    <div class="card section-gap" id="plannings">
      <div class="card-header">
        <div>
          <h2>Plannings fiscaux</h2>
          <p>Définitions stockées en base. Une modification ne réécrit jamais les échéances déjà générées.</p>
        </div>
        ${
          admin
            ? `<button type="button" class="btn btn-secondary btn-sm" id="add-schedule">${icon(
                'calendar',
                { size: 14 }
              )} Nouveau planning</button>`
            : ''
        }
      </div>
      <div class="card-body compact">
        <div class="toolbar" style="margin:0 0 10px">
          <div class="field search-field">
            <label for="schedule-search">Rechercher un planning</label>
            <div class="search-wrap">
              <span>${icon('search', { size: 14 })}</span>
              <input id="schedule-search" type="search" value="${escapeHtml(
                state.scheduleQuery
              )}" placeholder="Nom, taxe, type…" autocomplete="off">
            </div>
          </div>
          <div class="field">
            <label for="schedule-status">Statut</label>
            <select id="schedule-status">
              ${selectOptions(
                ['', 'active', 'inactive', 'archived'],
                { '': 'Tous les statuts', active: 'Actifs', inactive: 'Inactifs', archived: 'Archivés' },
                state.scheduleStatus
              )}
            </select>
          </div>
        </div>
      </div>
      ${schedulesTable()}
    </div>
  `;
}

function exceptionsCard() {
  const admin = currentSession?.user?.role === 'admin';
  return `
    <div class="card section-gap" id="prorogations">
      <div class="card-header">
        <div>
          <h2>Prorogations exceptionnelles</h2>
          <p>Reports documentés (ex. communiqué OBR) appliqués uniquement aux obligations ouvertes concernées.</p>
        </div>
        ${
          admin
            ? `<button type="button" class="btn btn-secondary btn-sm" id="add-exception">${icon(
                'clock',
                { size: 14 }
              )} Nouveau report</button>`
            : ''
        }
      </div>
      <div class="card-body compact">
        <div class="toolbar" style="margin:0 0 10px">
          <div class="field">
            <label for="exception-status">Statut</label>
            <select id="exception-status">
              ${selectOptions(
                ['', 'active', 'cancelled'],
                { '': 'Toutes les prorogations', active: 'Actives', cancelled: 'Annulées' },
                state.exceptionStatus
              )}
            </select>
          </div>
        </div>
      </div>
      ${exceptionsTable()}
    </div>
  `;
}

function verificationPanel() {
  const required = rulesData?.requiredVerification ?? [];
  return `
    <div class="card">
      <div class="card-header">
        <div><h2>Points à vérifier</h2><p>Règles non confirmées, conservées telles quelles.</p></div>
      </div>
      <div class="card-body">
        ${
          required.length
            ? required
                .map(
                  (rule) => `
          <div class="verification-item">
            <strong>${escapeHtml(rule.code)} ${verificationBadge(rule.status)}</strong>
            <p>${escapeHtml(rule.note || 'Aucune précision complémentaire.')}</p>
          </div>
        `
                )
                .join('')
            : '<p class="small text-muted mb-0">Toutes les règles sont confirmées.</p>'
        }
      </div>
    </div>
  `;
}

function sourcesPanel() {
  const sources = rulesData?.sources ?? [];
  return `
    <div class="card section-gap" id="sources">
      <div class="card-header"><div><h2>Sources officielles</h2><p>Liens conservés depuis le catalogue d’origine.</p></div></div>
      <div class="card-body">
        <div class="source-list">
          ${sources
            .map(
              (source) => `
            <div class="source-item">
              ${icon('external', { size: 15 })}
              <div>
                <strong><a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(
                  source.label
                )}</a></strong>
                <span>${escapeHtml(source.url)}</span>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    </div>
  `;
}

function generalNotes() {
  const notes = rulesData?.generalNotes ?? [];
  return `
    <div class="card section-gap">
      <div class="card-header"><div><h2>Notes générales</h2><p>Rappels applicables à la déclaration et au paiement.</p></div></div>
      <div class="card-body">
        <ul class="general-notes">${notes.map((note) => `<li>${escapeHtml(note)}</li>`).join('')}</ul>
      </div>
    </div>
  `;
}

function render() {
  content.innerHTML = `
    ${summaryCards()}
    <div class="rules-layout">
      <div class="stack">
        ${catalogueCard()}
        ${schedulesCard()}
        ${exceptionsCard()}
      </div>
      <div class="stack">
        ${verificationPanel()}
        ${sourcesPanel()}
        ${generalNotes()}
      </div>
    </div>
  `;

  content.querySelectorAll('[data-tax-details]').forEach((button) => {
    button.addEventListener('click', () => openTaxDetails(Number(button.dataset.taxDetails)));
  });
  content.querySelectorAll('[data-tax-edit]').forEach((button) => {
    button.addEventListener('click', () => {
      const tax = taxTypes.find((item) => item.id === Number(button.dataset.taxEdit));
      if (tax) openTaxTypeModal(tax);
    });
  });
  content.querySelectorAll('[data-schedule-preview]').forEach((button) => {
    button.addEventListener('click', () =>
      openSchedulePreview(Number(button.dataset.schedulePreview))
    );
  });
  content.querySelectorAll('[data-schedule-apply]').forEach((button) => {
    button.addEventListener('click', () => openApplyModal(Number(button.dataset.scheduleApply)));
  });
  content.querySelectorAll('[data-schedule-edit]').forEach((button) => {
    button.addEventListener('click', () => {
      const schedule = schedules.find((item) => item.id === Number(button.dataset.scheduleEdit));
      if (schedule) openScheduleModal(schedule);
    });
  });
  content.querySelectorAll('[data-exception-details]').forEach((button) => {
    button.addEventListener('click', () =>
      openExceptionDetails(Number(button.dataset.exceptionDetails))
    );
  });
  content.querySelectorAll('[data-exception-cancel]').forEach((button) => {
    button.addEventListener('click', () =>
      openCancelException(Number(button.dataset.exceptionCancel))
    );
  });

  document
    .getElementById('add-tax-type')
    ?.addEventListener('click', () => openTaxTypeModal(null));
  document
    .getElementById('add-schedule')
    ?.addEventListener('click', () => openScheduleModal(null));
  document.getElementById('add-exception')?.addEventListener('click', openExceptionModal);

  const scheduleSearch = document.getElementById('schedule-search');
  scheduleSearch?.addEventListener(
    'input',
    debounce(() => {
      state.scheduleQuery = scheduleSearch.value.trim();
      render();
      document.getElementById('schedule-search')?.focus();
    }, 220)
  );
  document.getElementById('schedule-status')?.addEventListener('change', (event) => {
    state.scheduleStatus = event.target.value;
    render();
  });
  document.getElementById('exception-status')?.addEventListener('change', (event) => {
    state.exceptionStatus = event.target.value;
    render();
  });
}

/* ------------------------------------------------------------------------- */
/* Types de taxe                                                             */
/* ------------------------------------------------------------------------- */

function taxTypeFormValues(form) {
  const fd = new FormData(form);
  return {
    code: String(fd.get('code') || '').trim().toUpperCase(),
    label: String(fd.get('label') || '').trim(),
    description: String(fd.get('description') || '').trim(),
    frequency: fd.get('frequency'),
    deadlineSummary: String(fd.get('deadlineSummary') || '').trim(),
    notes: String(fd.get('notes') || '').trim() || null,
    verificationStatus: fd.get('verificationStatus'),
    sourceUrl: String(fd.get('sourceUrl') || '').trim() || null,
    sourceDescription: String(fd.get('sourceDescription') || '').trim() || null,
    paymentRequired: fd.get('paymentRequired') === '1',
    isActive: fd.get('isActive') === '1',
    sortOrder: Number(fd.get('sortOrder') || 0),
    reason: String(fd.get('reason') || '').trim() || null
  };
}

function openTaxTypeModal(tax = null) {
  const isEdit = Boolean(tax);
  openModal({
    title: isEdit ? `Modifier la taxe ${tax.code}` : 'Ajouter un type de taxe',
    subtitle:
      'Le catalogue est stocké en base. Les déclarations existantes conservent leurs dates et leurs statuts.',
    size: 'lg',
    body: `
      <form id="tax-type-form" novalidate>
        <div class="form-grid">
          <div class="field">
            <label for="tt-code">Code <span class="required">*</span></label>
            <input id="tt-code" name="code" maxlength="16" value="${escapeHtml(
              tax?.code || ''
            )}" ${isEdit ? 'readonly' : ''} required placeholder="TVA">
            <span class="field-hint">Lettres, chiffres, tirets et underscores.</span>
          </div>
          <div class="field">
            <label for="tt-label">Libellé <span class="required">*</span></label>
            <input id="tt-label" name="label" maxlength="80" value="${escapeHtml(
              tax?.label || ''
            )}" required>
          </div>
          <div class="field span-2">
            <label for="tt-desc">Description <span class="required">*</span></label>
            <textarea id="tt-desc" name="description" rows="2" required>${escapeHtml(
              tax?.description || ''
            )}</textarea>
          </div>
          <div class="field">
            <label for="tt-freq">Fréquence</label>
            <select id="tt-freq" name="frequency">
              ${selectOptions(
                ['monthly', 'quarterly', 'annual', 'provisional', 'none'],
                FREQUENCY_LABELS,
                tax?.frequency || 'monthly'
              )}
            </select>
          </div>
          <div class="field">
            <label for="tt-verif">Vérification</label>
            <select id="tt-verif" name="verificationStatus">
              ${selectOptions(
                ['confirmed', 'verify', 'assumption'],
                VERIFICATION_LABELS,
                tax?.verificationStatus || 'verify'
              )}
            </select>
          </div>
          <div class="field span-2">
            <label for="tt-deadline">Résumé d’échéance <span class="required">*</span></label>
            <input id="tt-deadline" name="deadlineSummary" maxlength="255" value="${escapeHtml(
              tax?.deadlineSummary || ''
            )}" placeholder="Ex. Le 15 du mois suivant" required>
          </div>
          <div class="field">
            <label for="tt-source">URL source officielle</label>
            <input id="tt-source" name="sourceUrl" value="${escapeHtml(tax?.sourceUrl || '')}" placeholder="https://…">
          </div>
          <div class="field">
            <label for="tt-source-desc">Description de la source</label>
            <input id="tt-source-desc" name="sourceDescription" value="${escapeHtml(
              tax?.sourceDescription || ''
            )}">
          </div>
          <div class="field">
            <label for="tt-order">Ordre d’affichage</label>
            <input id="tt-order" name="sortOrder" type="number" min="0" value="${numeric(
              tax?.sortOrder
            )}">
          </div>
          <div class="field">
            <label for="tt-payment">Paiement requis</label>
            <select id="tt-payment" name="paymentRequired">
              <option value="1" ${(tax?.paymentRequired ?? true) ? 'selected' : ''}>Oui</option>
              <option value="0" ${tax && !tax.paymentRequired ? 'selected' : ''}>Non</option>
            </select>
          </div>
          <div class="field">
            <label for="tt-active">Actif</label>
            <select id="tt-active" name="isActive">
              <option value="1" ${(tax?.isActive ?? true) ? 'selected' : ''}>Oui</option>
              <option value="0" ${tax && !tax.isActive ? 'selected' : ''}>Non</option>
            </select>
          </div>
          <div class="field">
            <label for="tt-reason">Motif de modification</label>
            <input id="tt-reason" name="reason" maxlength="2000" placeholder="Traçabilité (facultatif)">
          </div>
          <div class="field span-2">
            <label for="tt-notes">Notes / hypothèses</label>
            <textarea id="tt-notes" name="notes" rows="3">${escapeHtml(tax?.notes || '')}</textarea>
          </div>
        </div>
      </form>
    `,
    footer: `
      ${
        isEdit
          ? '<button type="button" class="btn btn-ghost text-danger" id="archive-tax-type">Archiver</button>'
          : ''
      }
      <button type="button" class="btn btn-secondary" data-close>Annuler</button>
      <button type="submit" class="btn" form="tax-type-form" id="tax-type-submit">${
        isEdit ? 'Enregistrer' : 'Créer la taxe'
      }</button>
    `,
    onMount({ body, footer, close }) {
      footer.querySelector('[data-close]').addEventListener('click', close);
      footer.querySelector('#archive-tax-type')?.addEventListener('click', async () => {
        const reason = await askReason({
          title: 'Archiver cette taxe',
          message: `La taxe ${tax.code} sera archivée et désactivée. Les déclarations et plannings existants sont conservés.`,
          label: 'Motif de l’archivage',
          confirmLabel: 'Archiver',
          danger: true
        });
        if (reason === null) return;
        try {
          await api.post(`/tax-types/${tax.id}/archive`, { reason });
          toast('Taxe archivée.', { type: 'success' });
          close();
          await reloadAll();
        } catch (error) {
          toast(error.message || 'Archivage impossible.', { type: 'error' });
        }
      });

      body.querySelector('#tax-type-form').addEventListener('submit', async (event) => {
        event.preventDefault();
        const submit = footer.querySelector('#tax-type-submit');
        const payload = taxTypeFormValues(event.target);
        const errors = {};
        if (!payload.code) errors.code = 'Le code est obligatoire.';
        if (!payload.label) errors.label = 'Le libellé est obligatoire.';
        if (!payload.description) errors.description = 'La description est obligatoire.';
        if (!payload.deadlineSummary) errors.deadlineSummary = 'Le résumé d’échéance est obligatoire.';
        if (Object.keys(errors).length) {
          setFormErrors(event.target, errors);
          return;
        }
        setButtonLoading(submit, true);
        try {
          if (isEdit) await api.patch(`/tax-types/${tax.id}`, payload);
          else await api.post('/tax-types', payload);
          toast(isEdit ? 'Taxe mise à jour.' : 'Taxe créée.', { type: 'success' });
          close();
          await reloadAll();
        } catch (error) {
          if (error.details && typeof error.details === 'object') {
            setFormErrors(event.target, error.details);
          }
          toast(error.message || 'Enregistrement impossible.', { type: 'error' });
          setButtonLoading(submit, false);
        }
      });
    }
  });
}

async function openTaxDetails(id) {
  let tax;
  try {
    tax = await api.get(`/tax-types/${id}`);
  } catch (error) {
    toast(error.message || 'Détails indisponibles.', { type: 'error' });
    return;
  }
  const dependencies = tax.dependencies ?? {};
  const dependencyTotal = Object.values(dependencies).reduce(
    (sum, value) => sum + Number(value || 0),
    0
  );
  const admin = currentSession?.user?.role === 'admin';
  const archived = tax.status === 'archived';

  openModal({
    title: `${tax.code} — ${tax.label}`,
    subtitle: FREQUENCY_LABELS[tax.frequency] ?? tax.frequency,
    size: 'lg',
    body: `
      <div class="split-2 mb-2">
        <div class="note-box">
          <p class="tiny text-muted">Échéance documentée</p>
          <strong>${escapeHtml(tax.deadlineSummary || '—')}</strong>
          <p class="small text-muted mt-1">${escapeHtml(tax.notes || 'Aucune note complémentaire.')}</p>
        </div>
        <div class="note-box">
          <p class="tiny text-muted">Vérification</p>
          ${verificationBadge(tax.verificationStatus)}
          <p class="small text-muted mt-1">${escapeHtml(
            tax.sourceDescription || 'Source non documentée.'
          )}</p>
        </div>
      </div>
      <div class="field mb-2">
        <span class="field-label">Description</span>
        <p class="small text-muted mb-0">${escapeHtml(tax.description || '—')}</p>
      </div>
      ${
        tax.verificationStatus !== 'confirmed'
          ? `<div class="alert alert-warn mb-2">${icon(
              'warning',
              { size: 16 }
            )}<div><strong>Information non confirmée.</strong> Ne présentez pas cette date comme certaine tant que la source officielle n’a pas été vérifiée.</div></div>`
          : ''
      }
      <div class="info-list">
        <div class="info-row"><span>Statut</span><span>${badgeForStatus(tax.status)}</span></div>
        <div class="info-row"><span>Paiement distinct</span><span>${
          tax.paymentRequired ? 'Oui' : 'Non applicable'
        }</span></div>
        <div class="info-row"><span>Source</span><span>${
          tax.sourceUrl
            ? `<a href="${escapeHtml(tax.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(
                tax.sourceDescription || 'Consulter la source'
              )} ${icon('external', { size: 12 })}</a>`
            : '—'
        }</span></div>
        <div class="info-row"><span>Clients affectés</span><span>${numeric(
          dependencies.clientAssignments
        )}</span></div>
        <div class="info-row"><span>Plannings</span><span>${numeric(dependencies.schedules)}</span></div>
        <div class="info-row"><span>Échéances générées</span><span>${numeric(
          dependencies.deadlineRules
        )}</span></div>
        <div class="info-row"><span>Déclarations</span><span>${numeric(
          dependencies.declarations
        )}</span></div>
        <div class="info-row"><span>Prorogations</span><span>${numeric(
          dependencies.exceptions
        )}</span></div>
      </div>
      ${
        Array.isArray(tax.schedules) && tax.schedules.length
          ? `<div class="mt-2"><p class="tiny text-muted mb-1">Plannings configurés</p>${tax.schedules
              .map(
                (schedule) => `
            <div class="info-row">
              <span>${escapeHtml(schedule.name)} <span class="tiny text-muted">v${numeric(
                  schedule.version,
                  1
                )}</span></span>
              <span>${badgeForStatus(
                schedule.archivedAt ? 'archived' : schedule.isActive ? 'active' : 'inactive'
              )}</span>
            </div>
          `
              )
              .join('')}</div>`
          : ''
      }
    `,
    footer: `
      ${
        admin
          ? `<button type="button" class="btn btn-ghost text-danger" id="detail-delete-tax" ${
              dependencyTotal || archived ? 'disabled title="Référencée ou archivée"' : ''
            }>Supprimer</button>`
          : ''
      }
      ${
        admin
          ? `<button type="button" class="btn btn-secondary" id="detail-archive-tax">${
              archived ? 'Restaurer' : 'Archiver'
            }</button>`
          : ''
      }
      <button type="button" class="btn btn-secondary" data-close>Fermer</button>
      ${
        admin
          ? '<button type="button" class="btn" id="detail-edit-tax">Modifier</button>'
          : ''
      }
    `,
    onMount({ footer, close }) {
      footer.querySelector('[data-close]').addEventListener('click', close);
      footer.querySelector('#detail-edit-tax')?.addEventListener('click', () => {
        close();
        openTaxTypeModal(tax);
      });
      footer.querySelector('#detail-archive-tax')?.addEventListener('click', async () => {
        const reason = await askReason({
          title: archived ? 'Restaurer cette taxe' : 'Archiver cette taxe',
          message: archived
            ? `La taxe ${tax.code} sera réactivée.`
            : `La taxe ${tax.code} sera archivée et désactivée. L’historique reste conservé.`,
          confirmLabel: archived ? 'Restaurer' : 'Archiver',
          danger: !archived
        });
        if (reason === null) return;
        try {
          if (archived) {
            await api.patch(`/tax-types/${tax.id}`, { status: 'active', reason });
          } else {
            await api.post(`/tax-types/${tax.id}/archive`, { reason });
          }
          toast(archived ? 'Taxe restaurée.' : 'Taxe archivée.', { type: 'success' });
          close();
          await reloadAll();
        } catch (error) {
          toast(error.message || 'Opération impossible.', { type: 'error' });
        }
      });
      footer.querySelector('#detail-delete-tax')?.addEventListener('click', async () => {
        const reason = await askReason({
          title: 'Supprimer définitivement cette taxe',
          message: `La taxe ${tax.code} ne sera supprimée que si elle n’est référencée par aucune donnée. Cette action est irréversible.`,
          label: 'Motif de la suppression',
          confirmLabel: 'Supprimer',
          danger: true,
          required: true
        });
        if (reason === null) return;
        try {
          await api.request(`/tax-types/${tax.id}`, { method: 'DELETE', body: { reason } });
          toast('Taxe supprimée.', { type: 'success' });
          close();
          await reloadAll();
        } catch (error) {
          toast(error.message || 'Suppression impossible.', { type: 'error' });
        }
      });
    }
  });
}

/* ------------------------------------------------------------------------- */
/* Plannings fiscaux                                                         */
/* ------------------------------------------------------------------------- */

function defaultScheduleConfig(type) {
  const year = Number(todayIso().slice(0, 4));
  switch (type) {
    case 'monthly':
      return { scheduleType: 'monthly', periodUnit: 'month', dueDay: 15, dueMonthOffset: 1 };
    case 'quarterly':
      return { scheduleType: 'quarterly', periodUnit: 'quarter', dueDay: 15, dueMonthOffset: 1 };
    case 'annual':
      return {
        scheduleType: 'annual',
        periodUnit: 'year',
        fiscalYearOffset: -1,
        dueMonth: 3,
        dueDay: 31
      };
    case 'provisional':
      return {
        scheduleType: 'provisional',
        periodUnit: 'installment',
        installments: [
          { number: 1, dueMonth: 6, dueDay: 30 },
          { number: 2, dueMonth: 9, dueDay: 30 },
          { number: 3, dueMonth: 12, dueDay: 31 }
        ]
      };
    case 'custom':
      return {
        scheduleType: 'custom',
        periodUnit: 'custom',
        customPeriods: [
          {
            scheduleYear: year,
            periodKey: `${year}-P1`,
            periodLabel: `Période 1 ${year}`,
            periodStart: `${year}-01-01`,
            periodEnd: `${year}-01-31`,
            dueDate: `${year}-02-15`
          }
        ]
      };
    default:
      return { scheduleType: 'none' };
  }
}

function scheduleConfigFields(type, config) {
  const value = { ...defaultScheduleConfig(type), ...(config || {}) };
  if (type === 'monthly' || type === 'quarterly') {
    return `
      <div class="split-2">
        <div class="field">
          <label for="sc-due-day">Jour d’échéance</label>
          <input id="sc-due-day" name="dueDay" type="number" min="1" max="31" value="${numeric(
            value.dueDay,
            15
          )}" required>
          <span class="field-hint">Ex. 15 = le 15 du mois d’échéance.</span>
        </div>
        <div class="field">
          <label for="sc-due-offset">Décalage en mois</label>
          <input id="sc-due-offset" name="dueMonthOffset" type="number" min="0" max="6" value="${numeric(
            value.dueMonthOffset,
            1
          )}" required>
          <span class="field-hint">1 = mois suivant la fin de période.</span>
        </div>
      </div>
    `;
  }
  if (type === 'annual') {
    return `
      <div class="split-3">
        <div class="field">
          <label for="sc-due-month">Mois d’échéance</label>
          <input id="sc-due-month" name="dueMonth" type="number" min="1" max="12" value="${numeric(
            value.dueMonth,
            3
          )}" required>
        </div>
        <div class="field">
          <label for="sc-due-day">Jour d’échéance</label>
          <input id="sc-due-day" name="dueDay" type="number" min="1" max="31" value="${numeric(
            value.dueDay,
            31
          )}" required>
        </div>
        <div class="field">
          <label for="sc-fiscal-offset">Décalage exercice</label>
          <input id="sc-fiscal-offset" name="fiscalYearOffset" type="number" min="-5" max="0" value="${numeric(
            value.fiscalYearOffset,
            -1
          )}">
          <span class="field-hint">-1 = exercice précédent.</span>
        </div>
      </div>
    `;
  }
  if (type === 'provisional') {
    return `
      <div class="field">
        <label for="sc-installments">Acomptes (JSON)</label>
        <textarea id="sc-installments" name="installments" rows="7" style="font-family:var(--mono);font-size:0.857rem">${escapeHtml(
          JSON.stringify(value.installments ?? [], null, 2)
        )}</textarea>
        <span class="field-hint">Tableau d’objets { number, dueMonth, dueDay }. Les échéances sont calculées pour chaque année.</span>
      </div>
    `;
  }
  if (type === 'custom') {
    return `
      <div class="field">
        <label for="sc-custom-periods">Périodes personnalisées (JSON)</label>
        <textarea id="sc-custom-periods" name="customPeriods" rows="9" style="font-family:var(--mono);font-size:0.857rem">${escapeHtml(
          JSON.stringify(value.customPeriods ?? [], null, 2)
        )}</textarea>
        <span class="field-hint">Chaque période requiert scheduleYear, periodKey, periodLabel et dueDate. periodStart/periodEnd sont optionnels.</span>
      </div>
    `;
  }
  return `
    <div class="alert alert-warn">
      ${icon('warning', { size: 16 })}
      <div><strong>Aucune échéance automatique.</strong> Cette taxe reste au catalogue et n’est pas incluse dans le calendrier généré.</div>
    </div>
  `;
}

function scheduleConfigFromForm(form, type) {
  const fd = new FormData(form);
  const config = { scheduleType: type };
  if (type === 'monthly' || type === 'quarterly') {
    config.periodUnit = type === 'monthly' ? 'month' : 'quarter';
    config.dueDay = Number(fd.get('dueDay'));
    config.dueMonthOffset = Number(fd.get('dueMonthOffset'));
  } else if (type === 'annual') {
    config.periodUnit = 'year';
    config.dueMonth = Number(fd.get('dueMonth'));
    config.dueDay = Number(fd.get('dueDay'));
    config.fiscalYearOffset = Number(fd.get('fiscalYearOffset') || -1);
  } else if (type === 'provisional') {
    config.periodUnit = 'installment';
    config.installments = parseJsonField(fd.get('installments'), 'acomptes');
  } else if (type === 'custom') {
    config.periodUnit = 'custom';
    config.customPeriods = parseJsonField(fd.get('customPeriods'), 'périodes personnalisées');
  }

  const overridesText = String(fd.get('overrides') || '').trim();
  if (overridesText) {
    const overrides = parseJsonField(overridesText, 'exceptions ponctuelles');
    if (!Array.isArray(overrides)) {
      throw new Error('Les exceptions ponctuelles doivent être un tableau JSON.');
    }
    if (overrides.length) config.overrides = overrides;
  }
  return config;
}

function parseJsonField(raw, label) {
  const text = String(raw ?? '').trim();
  if (!text) return [];
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`La configuration des ${label} n’est pas un JSON valide.`);
  }
  if (!Array.isArray(parsed)) {
    throw new Error(`La configuration des ${label} doit être un tableau JSON.`);
  }
  return parsed;
}

function schedulePayloadFromForm(form) {
  const fd = new FormData(form);
  const type = String(fd.get('scheduleType') || 'monthly');
  return {
    taxTypeId: Number(fd.get('taxTypeId')),
    name: String(fd.get('name') || '').trim(),
    scheduleType: type,
    config: scheduleConfigFromForm(form, type),
    effectiveFrom: String(fd.get('effectiveFrom') || '').trim(),
    effectiveTo: String(fd.get('effectiveTo') || '').trim() || null,
    verificationStatus: fd.get('verificationStatus'),
    sourceUrl: String(fd.get('sourceUrl') || '').trim() || null,
    sourceDescription: String(fd.get('sourceDescription') || '').trim() || null,
    notes: String(fd.get('notes') || '').trim() || null,
    isActive: fd.get('isActive') === '1',
    reason: String(fd.get('reason') || '').trim() || null
  };
}

function previewPeriodsTable(periods) {
  if (!periods.length) {
    return '<p class="small text-muted mb-0">Aucune période pour cette sélection.</p>';
  }
  return `
    <div class="table-wrap flush table-scroll">
      <table>
        <thead><tr><th>Période</th><th>Libellé</th><th>Début</th><th>Fin</th><th>Échéance</th><th>Note</th></tr></thead>
        <tbody>
          ${periods
            .map(
              (period) => `
            <tr>
              <td class="mono tiny">${escapeHtml(period.periodKey)}</td>
              <td>${escapeHtml(period.periodLabel)}</td>
              <td class="mono tiny">${escapeHtml(formatPeriodDate(period.periodStartDate))}</td>
              <td class="mono tiny">${escapeHtml(formatPeriodDate(period.periodEndDate))}</td>
              <td class="mono tiny"><strong>${escapeHtml(formatPeriodDate(period.dueDate))}</strong></td>
              <td class="tiny text-muted">${escapeHtml(period.ruleNote || '')}</td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

function openScheduleModal(schedule = null) {
  const isEdit = Boolean(schedule);
  const initialType = schedule?.scheduleType || 'monthly';
  const initialConfig = schedule?.config || defaultScheduleConfig(initialType);
  const taxOptions = taxTypes
    .filter((tax) => tax.status !== 'archived' || tax.id === schedule?.taxTypeId)
    .map(
      (tax) =>
        `<option value="${tax.id}" ${
          Number(schedule?.taxTypeId) === Number(tax.id) ? 'selected' : ''
        }>${escapeHtml(tax.code)} — ${escapeHtml(tax.label)}</option>`
    )
    .join('');

  openModal({
    title: isEdit ? 'Modifier le planning' : 'Ajouter un planning fiscal',
    subtitle:
      'Définition du calendrier. Les échéances déjà générées conservent leur date jusqu’à une re-planification explicite.',
    size: 'lg',
    body: `
      <form id="schedule-form" novalidate>
        <div class="form-grid">
          <div class="field span-2">
            <label for="sc-name">Nom <span class="required">*</span></label>
            <input id="sc-name" name="name" maxlength="120" value="${escapeHtml(
              schedule?.name || ''
            )}" required placeholder="Ex. TVA mensuelle — 15 du mois suivant">
          </div>
          <div class="field">
            <label for="sc-tax">Taxe <span class="required">*</span></label>
            <select id="sc-tax" name="taxTypeId" required>${taxOptions}</select>
          </div>
          <div class="field">
            <label for="sc-type">Type de planning</label>
            <select id="sc-type" name="scheduleType">
              ${selectOptions(
                ['monthly', 'quarterly', 'annual', 'provisional', 'custom', 'none'],
                SCHEDULE_TYPE_LABELS,
                initialType
              )}
            </select>
          </div>
          <div class="field">
            <label for="sc-from">Effectif du <span class="required">*</span></label>
            <input id="sc-from" name="effectiveFrom" type="date" value="${escapeHtml(
              schedule?.effectiveFrom || todayIso()
            )}" required>
          </div>
          <div class="field">
            <label for="sc-to">Effectif au</label>
            <input id="sc-to" name="effectiveTo" type="date" value="${escapeHtml(
              schedule?.effectiveTo || ''
            )}">
          </div>
          <div class="field">
            <label for="sc-verif">Vérification</label>
            <select id="sc-verif" name="verificationStatus">
              ${selectOptions(
                ['confirmed', 'verify', 'assumption'],
                VERIFICATION_LABELS,
                schedule?.verificationStatus || 'verify'
              )}
            </select>
          </div>
          <div class="field">
            <label for="sc-active">Statut</label>
            <select id="sc-active" name="isActive">
              <option value="1" ${(schedule?.isActive ?? true) ? 'selected' : ''}>Actif</option>
              <option value="0" ${schedule && !schedule.isActive ? 'selected' : ''}>Inactif</option>
            </select>
          </div>
          <div class="field">
            <label for="sc-source">URL source officielle</label>
            <input id="sc-source" name="sourceUrl" value="${escapeHtml(schedule?.sourceUrl || '')}">
          </div>
          <div class="field">
            <label for="sc-source-desc">Description de la source</label>
            <input id="sc-source-desc" name="sourceDescription" value="${escapeHtml(
              schedule?.sourceDescription || ''
            )}">
          </div>
          <div class="field span-2">
            <span class="field-label">Règle de calcul</span>
            <div id="schedule-config-fields">${scheduleConfigFields(initialType, initialConfig)}</div>
          </div>
          <div class="field span-2">
            <label for="sc-overrides">Exceptions ponctuelles (JSON, optionnel)</label>
            <textarea id="sc-overrides" name="overrides" rows="3" style="font-family:var(--mono);font-size:0.857rem">${escapeHtml(
              JSON.stringify(initialConfig.overrides ?? [], null, 2)
            )}</textarea>
            <span class="field-hint">Ex. { "year": 2026, "number": 2, "dueDate": "2026-10-10", "note": "Communiqué OBR" }.</span>
          </div>
          <div class="field span-2">
            <label for="sc-notes">Notes</label>
            <textarea id="sc-notes" name="notes" rows="2">${escapeHtml(schedule?.notes || '')}</textarea>
          </div>
          <div class="field span-2">
            <label for="sc-reason">Motif de modification</label>
            <input id="sc-reason" name="reason" maxlength="2000" placeholder="Traçabilité (facultatif)">
          </div>
          <div class="field span-2">
            <label for="sc-years">Années d’aperçu</label>
            <input id="sc-years" name="years" value="${Number(todayIso().slice(0, 4))},${
              Number(todayIso().slice(0, 4)) + 1
            }">
          </div>
        </div>
        <div id="schedule-preview" class="mt-2"></div>
      </form>
    `,
    footer: `
      ${
        isEdit
          ? '<button type="button" class="btn btn-ghost text-danger" id="archive-schedule">Archiver</button>'
          : ''
      }
      <button type="button" class="btn btn-secondary" id="preview-schedule">Prévisualiser</button>
      <button type="button" class="btn btn-secondary" data-close>Annuler</button>
      <button type="submit" class="btn" form="schedule-form" id="schedule-submit">${
        isEdit ? 'Enregistrer' : 'Créer le planning'
      }</button>
    `,
    onMount({ body, footer, close }) {
      const form = body.querySelector('#schedule-form');
      const typeSelect = body.querySelector('#sc-type');
      const configContainer = body.querySelector('#schedule-config-fields');
      const previewRoot = body.querySelector('#schedule-preview');
      const submit = footer.querySelector('#schedule-submit');

      const yearsFromForm = () =>
        String(body.querySelector('#sc-years').value || '')
          .split(',')
          .map((value) => Number(value.trim()))
          .filter((value) => Number.isInteger(value) && value >= 2000 && value <= 2200);

      typeSelect.addEventListener('change', () => {
        const type = typeSelect.value;
        configContainer.innerHTML = scheduleConfigFields(type, defaultScheduleConfig(type));
        body.querySelector('#sc-overrides').value = '[]';
        previewRoot.innerHTML = '';
      });

      footer.querySelector('[data-close]').addEventListener('click', close);

      footer.querySelector('#archive-schedule')?.addEventListener('click', async () => {
        const reason = await askReason({
          title: 'Archiver ce planning',
          message:
            'Les échéances déjà générées et les déclarations existantes sont conservées. Le planning ne sera plus utilisé pour les nouvelles générations.',
          confirmLabel: 'Archiver',
          danger: true
        });
        if (reason === null) return;
        try {
          await api.post(`/tax-schedules/${schedule.id}/archive`, { reason });
          toast('Planning archivé.', { type: 'success' });
          close();
          await reloadAll();
        } catch (error) {
          toast(error.message || 'Archivage impossible.', { type: 'error' });
        }
      });

      footer.querySelector('#preview-schedule').addEventListener('click', async () => {
        previewRoot.innerHTML = loadingBlock('Calcul de l’aperçu…');
        try {
          const payload = schedulePayloadFromForm(form);
          const preview = await api.post('/tax-schedules/preview', {
            taxTypeId: payload.taxTypeId,
            scheduleType: payload.scheduleType,
            config: payload.config,
            effectiveFrom: payload.effectiveFrom,
            effectiveTo: payload.effectiveTo,
            years: yearsFromForm()
          });
          previewRoot.innerHTML = `
            <div class="alert alert-accent mb-2">${icon('calendar', {
              size: 16
            })}<div><strong>${preview.count} période(s)</strong> pour ${preview.years.join(
              ', '
            )}. Aucune écriture n’a été effectuée.</div></div>
            ${previewPeriodsTable(preview.periods)}
          `;
        } catch (error) {
          previewRoot.innerHTML = `<div class="alert alert-danger">${icon('warning', {
            size: 16
          })}<div>${escapeHtml(error.message || 'Aperçu impossible.')}</div></div>`;
        }
      });

      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        let payload;
        try {
          payload = schedulePayloadFromForm(form);
        } catch (error) {
          toast(error.message, { type: 'error' });
          return;
        }
        const errors = {};
        if (!payload.taxTypeId) errors.taxTypeId = 'La taxe est obligatoire.';
        if (!payload.name) errors.name = 'Le nom est obligatoire.';
        if (!payload.effectiveFrom) errors.effectiveFrom = 'La date d’effet est obligatoire.';
        if (Object.keys(errors).length) {
          setFormErrors(form, errors);
          return;
        }
        setButtonLoading(submit, true);
        try {
          if (isEdit) await api.patch(`/tax-schedules/${schedule.id}`, payload);
          else await api.post('/tax-schedules', payload);
          toast(isEdit ? 'Planning mis à jour.' : 'Planning créé.', { type: 'success' });
          close();
          await reloadAll();
        } catch (error) {
          if (error.details && typeof error.details === 'object') {
            setFormErrors(form, error.details);
          }
          toast(error.message || 'Enregistrement impossible.', { type: 'error' });
          setButtonLoading(submit, false);
        }
      });
    }
  });
}

async function openSchedulePreview(id) {
  const schedule = schedules.find((item) => item.id === id);
  try {
    const years = [Number(todayIso().slice(0, 4)), Number(todayIso().slice(0, 4)) + 1];
    const preview = await api.get(
      `/tax-schedules/${id}/preview?years=${encodeURIComponent(years.join(','))}`
    );
    openModal({
      title: `Aperçu — ${schedule?.name || 'Planning'}`,
      subtitle: `Lecture seule · ${preview.count} période(s) calculée(s)`,
      size: 'lg',
      body: `
        <div class="alert alert-accent mb-2">${icon('calendar', {
          size: 16
        })}<div>Aucune écriture. Les échéances déjà générées ne sont pas modifiées par cet aperçu.</div></div>
        ${previewPeriodsTable(preview.periods)}
      `,
      footer: '<button type="button" class="btn btn-secondary" data-close>Fermer</button>',
      onMount({ footer, close }) {
        footer.querySelector('[data-close]').addEventListener('click', close);
      }
    });
  } catch (error) {
    toast(error.message || 'Aperçu impossible.', { type: 'error' });
  }
}

async function openApplyModal(id) {
  const schedule = schedules.find((item) => item.id === id);
  if (!schedule) return;
  const currentYear = Number(todayIso().slice(0, 4));
  let preview = null;

  openModal({
    title: 'Appliquer le planning',
    subtitle: `${schedule.name} · ${schedule.taxType?.code || ''}`,
    size: 'lg',
    body: `
      <div class="alert alert-warn mb-2">
        ${icon('warning', { size: 16 })}
        <div><strong>Opération explicite.</strong> Seules les échéances manquantes sont créées. Aucune date existante n’est déplacée ; utilisez une prorogation exceptionnelle pour reporter une obligation ouverte.</div>
      </div>
      <div class="form-grid mb-2">
        <div class="field">
          <label for="apply-years">Années à générer</label>
          <input id="apply-years" value="${currentYear},${currentYear + 1}">
          <span class="field-hint">Séparez les années par une virgule.</span>
        </div>
        <div class="field">
          <label for="apply-reason">Motif</label>
          <input id="apply-reason" maxlength="2000" placeholder="Traçabilité (facultatif)">
        </div>
      </div>
      <div id="apply-preview">${loadingBlock('Chargement de l’aperçu…')}</div>
      <label class="check-item mt-2">
        <input type="checkbox" id="apply-confirm">
        <span>Je confirme avoir vérifié les périodes et souhaite générer les échéances manquantes.</span>
      </label>
    `,
    footer: `
      <button type="button" class="btn btn-secondary" id="apply-refresh">Actualiser l’aperçu</button>
      <button type="button" class="btn btn-secondary" data-close>Annuler</button>
      <button type="button" class="btn" id="apply-submit" disabled>Appliquer</button>
    `,
    onMount({ body, footer, close }) {
      const previewRoot = body.querySelector('#apply-preview');
      const yearsInput = body.querySelector('#apply-years');
      const confirmInput = body.querySelector('#apply-confirm');
      const submit = footer.querySelector('#apply-submit');

      const loadPreview = async () => {
        previewRoot.innerHTML = loadingBlock('Chargement de l’aperçu…');
        try {
          const years = String(yearsInput.value || '')
            .split(',')
            .map((value) => Number(value.trim()))
            .filter((value) => Number.isInteger(value) && value >= 2000 && value <= 2200);
          preview = await api.get(
            `/tax-schedules/${id}/preview?years=${encodeURIComponent(years.join(','))}`
          );
          previewRoot.innerHTML = `
            <div class="alert alert-accent mb-2">${icon('calendar', {
              size: 16
            })}<div><strong>${preview.count} période(s)</strong> seront prises en compte. Les échéances déjà présentes sont conservées.</div></div>
            ${previewPeriodsTable(preview.periods)}
          `;
        } catch (error) {
          preview = null;
          previewRoot.innerHTML = `<div class="alert alert-danger">${icon('warning', {
            size: 16
          })}<div>${escapeHtml(error.message || 'Aperçu impossible.')}</div></div>`;
        }
      };

      confirmInput.addEventListener('change', () => {
        submit.disabled = !confirmInput.checked;
      });
      footer.querySelector('#apply-refresh').addEventListener('click', loadPreview);
      footer.querySelector('[data-close]').addEventListener('click', close);
      submit.addEventListener('click', async () => {
        if (!preview) return;
        setButtonLoading(submit, true, 'Application…');
        try {
          const years = String(yearsInput.value || '')
            .split(',')
            .map((value) => Number(value.trim()))
            .filter((value) => Number.isInteger(value) && value >= 2000 && value <= 2200);
          const result = await api.post(`/tax-schedules/${id}/apply`, {
            years,
            confirm: true,
            reason: String(body.querySelector('#apply-reason').value || '').trim() || null
          });
          const created = (result.results ?? []).reduce(
            (sum, entry) => sum + Number(entry.created || 0),
            0
          );
          toast(
            `Planning appliqué : ${created} déclaration(s) créée(s), dates existantes préservées.`,
            { type: 'success' }
          );
          close();
          await reloadAll();
        } catch (error) {
          toast(error.message || 'Application impossible.', { type: 'error' });
          setButtonLoading(submit, false);
        }
      });

      loadPreview();
    }
  });
}

/* ------------------------------------------------------------------------- */
/* Prorogations exceptionnelles                                              */
/* ------------------------------------------------------------------------- */

async function loadClientsForExceptions() {
  if (clients.length) return clients;
  try {
    clients = await api.get('/clients?limit=100');
  } catch {
    clients = [];
  }
  return clients;
}

function exceptionPeriodsFromForm(form) {
  const fd = new FormData(form);
  return String(fd.get('periodKeys') || '')
    .split(/[\s,;]+/)
    .map((value) => value.trim())
    .filter(Boolean);
}

function exceptionPayloadFromForm(form) {
  const fd = new FormData(form);
  const periodKeys = exceptionPeriodsFromForm(form);
  return {
    taxTypeId: Number(fd.get('taxTypeId')),
    clientId: fd.get('clientId') ? Number(fd.get('clientId')) : null,
    periodKeys: periodKeys.length ? periodKeys : undefined,
    originalDueDate: String(fd.get('originalDueDate') || '').trim() || null,
    newDueDate: String(fd.get('newDueDate') || '').trim(),
    effectiveFrom: String(fd.get('effectiveFrom') || '').trim() || null,
    effectiveTo: String(fd.get('effectiveTo') || '').trim() || null,
    reason: String(fd.get('reason') || '').trim(),
    sourceUrl: String(fd.get('sourceUrl') || '').trim() || null
  };
}

function exceptionPreviewTable(preview) {
  if (!preview.count) {
    return `<div class="alert alert-warn">${icon('warning', {
      size: 16
    })}<div>Aucune obligation ouverte ne correspond à ces critères. Les déclarations déjà payées ne sont jamais réécrites.</div></div>`;
  }
  return `
    <div class="alert alert-accent mb-2">${icon('clock', {
      size: 16
    })}<div><strong>${preview.count} obligation(s)</strong> ouverte(s) seront reportées de ${escapeHtml(
      formatPeriodDate(preview.originalDueDate)
    )} à ${escapeHtml(formatPeriodDate(preview.newDueDate))}.</div></div>
    ${
      preview.alreadyRescheduled?.length
        ? `<p class="small text-muted">${preview.alreadyRescheduled.length} obligation(s) déjà reportée(s) sont exclues.</p>`
        : ''
    }
    <div class="table-wrap flush table-scroll">
      <table>
        <thead><tr><th>Client</th><th>Période</th><th>Échéance actuelle</th><th>Statut</th></tr></thead>
        <tbody>
          ${preview.affected
            .map(
              (item) => `
            <tr>
              <td>${escapeHtml(item.clientName || '—')}</td>
              <td>${escapeHtml(item.periodLabel || item.periodKey)}</td>
              <td class="mono tiny">${escapeHtml(formatPeriodDate(item.dueDate))}</td>
              <td>${escapeHtml(item.status)}</td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

async function openExceptionModal() {
  const availableTaxes = taxTypes.filter((tax) => tax.status !== 'archived');
  if (!availableTaxes.length) {
    toast('Créez d’abord un type de taxe.', { type: 'warn' });
    return;
  }
  const clientList = await loadClientsForExceptions();

  openModal({
    title: 'Nouvelle prorogation exceptionnelle',
    subtitle:
      'Report documenté (ex. communiqué OBR). Les déclarations réglées ne sont jamais modifiées.',
    size: 'lg',
    body: `
      <form id="exception-form" novalidate>
        <div class="form-grid">
          <div class="field">
            <label for="ex-tax">Taxe <span class="required">*</span></label>
            <select id="ex-tax" name="taxTypeId" required>
              ${availableTaxes
                .map(
                  (tax) =>
                    `<option value="${tax.id}">${escapeHtml(tax.code)} — ${escapeHtml(
                      tax.label
                    )}</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="field">
            <label for="ex-client">Client</label>
            <select id="ex-client" name="clientId">
              <option value="">Tous les clients concernés</option>
              ${clientList
                .map(
                  (client) =>
                    `<option value="${client.id}">${escapeHtml(client.name)} — ${escapeHtml(
                      client.registrationNumber
                    )}</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="field">
            <label for="ex-original">Échéance d’origine</label>
            <input id="ex-original" name="originalDueDate" type="date">
            <span class="field-hint">Facultative : les obligations correspondantes sont sélectionnées par période ou par plage.</span>
          </div>
          <div class="field">
            <label for="ex-new">Nouvelle échéance <span class="required">*</span></label>
            <input id="ex-new" name="newDueDate" type="date" required>
          </div>
          <div class="field">
            <label for="ex-periods">Périodes concernées</label>
            <input id="ex-periods" name="periodKeys" placeholder="Ex. 2026-A2, 2026-A3">
            <span class="field-hint">Séparées par des virgules. Vide = selon la plage ou l’échéance d’origine.</span>
          </div>
          <div class="field">
            <label for="ex-effective-from">Plage — du</label>
            <input id="ex-effective-from" name="effectiveFrom" type="date">
          </div>
          <div class="field">
            <label for="ex-effective-to">Plage — au</label>
            <input id="ex-effective-to" name="effectiveTo" type="date">
          </div>
          <div class="field">
            <label for="ex-url">URL de la source</label>
            <input id="ex-url" name="sourceUrl" placeholder="https://obr.bi/…">
          </div>
          <div class="field span-2">
            <label for="ex-reason">Motif <span class="required">*</span></label>
            <textarea id="ex-reason" name="reason" rows="2" maxlength="2000" required placeholder="Ex. Communiqué OBR prorogeant le délai du 2e acompte…"></textarea>
          </div>
        </div>
        <div id="exception-preview" class="mt-2"></div>
      </form>
    `,
    footer: `
      <button type="button" class="btn btn-secondary" id="preview-exception">Prévisualiser</button>
      <button type="button" class="btn btn-secondary" data-close>Annuler</button>
      <button type="button" class="btn" id="exception-submit" disabled>Appliquer le report</button>
    `,
    onMount({ body, footer, close }) {
      const form = body.querySelector('#exception-form');
      const previewRoot = body.querySelector('#exception-preview');
      const submit = footer.querySelector('#exception-submit');
      let preview = null;

      const buildPreview = async () => {
        let payload;
        try {
          payload = exceptionPayloadFromForm(form);
        } catch (error) {
          toast(error.message, { type: 'error' });
          return;
        }
        if (!payload.taxTypeId || !payload.newDueDate) {
          toast('La taxe et la nouvelle échéance sont obligatoires.', { type: 'error' });
          return;
        }
        previewRoot.innerHTML = loadingBlock('Recherche des obligations concernées…');
        submit.disabled = true;
        try {
          preview = await api.post('/deadline-exceptions/preview', payload);
          previewRoot.innerHTML = exceptionPreviewTable(preview);
          submit.disabled = !preview.count;
        } catch (error) {
          preview = null;
          submit.disabled = true;
          previewRoot.innerHTML = `<div class="alert alert-danger">${icon('warning', {
            size: 16
          })}<div>${escapeHtml(error.message || 'Prévisualisation impossible.')}</div></div>`;
        }
      };

      footer.querySelector('[data-close]').addEventListener('click', close);
      footer.querySelector('#preview-exception').addEventListener('click', buildPreview);

      submit.addEventListener('click', async () => {
        if (!preview?.count) return;
        let payload;
        try {
          payload = exceptionPayloadFromForm(form);
        } catch (error) {
          toast(error.message, { type: 'error' });
          return;
        }
        if (!payload.reason) {
          toast('Le motif est obligatoire.', { type: 'error' });
          return;
        }
        const confirmed = await confirmDialog({
          title: 'Confirmer la prorogation',
          message: `${preview.count} obligation(s) ouverte(s) passeront de ${formatPeriodDate(
            preview.originalDueDate
          )} à ${formatPeriodDate(payload.newDueDate)}. Les déclarations payées ne seront pas modifiées.`,
          confirmLabel: 'Appliquer',
          danger: false
        });
        if (!confirmed) return;
        setButtonLoading(submit, true);
        try {
          const result = await api.post('/deadline-exceptions', payload);
          toast(
            `Report appliqué : ${result.affected} obligation(s) mise(s) à jour.`,
            { type: 'success' }
          );
          close();
          await reloadAll();
        } catch (error) {
          toast(error.message || 'Report impossible.', { type: 'error' });
          setButtonLoading(submit, false);
        }
      });
    }
  });
}

async function openExceptionDetails(id) {
  let exception;
  try {
    exception = await api.get(`/deadline-exceptions/${id}`);
  } catch (error) {
    toast(error.message || 'Détails indisponibles.', { type: 'error' });
    return;
  }
  openModal({
    title: `Prorogation ${exception.taxType?.code ?? ''}`,
    subtitle: `${formatPeriodDate(exception.originalDueDate)} → ${formatPeriodDate(
      exception.newDueDate
    )}`,
    size: 'lg',
    body: `
      <div class="info-list">
        <div class="info-row"><span>Client</span><span>${escapeHtml(
          exception.client?.name || 'Tous les clients'
        )}</span></div>
        <div class="info-row"><span>Périodes</span><span>${escapeHtml(
          Array.isArray(exception.periodKeys) && exception.periodKeys.length
            ? exception.periodKeys.join(', ')
            : 'Selon filtre'
        )}</span></div>
        <div class="info-row"><span>Impact</span><span>${numeric(
          exception.appliedCount
        )} obligation(s)</span></div>
        <div class="info-row"><span>Statut</span><span>${
          exception.status === 'active'
            ? '<span class="badge badge-ok">Active</span>'
            : '<span class="badge badge-neutral">Annulée</span>'
        }</span></div>
        <div class="info-row"><span>Source</span><span>${
          exception.sourceUrl
            ? `<a href="${escapeHtml(
                exception.sourceUrl
              )}" target="_blank" rel="noopener noreferrer">Consulter ${icon('external', {
                size: 12
              })}</a>`
            : '—'
        }</span></div>
      </div>
      <div class="field mt-2"><span class="field-label">Motif</span><p class="small mb-0">${escapeHtml(
        exception.reason
      )}</p></div>
      ${
        exception.declarations?.length
          ? `<div class="mt-2"><p class="tiny text-muted mb-1">Obligations reportées</p><div class="table-wrap flush table-scroll"><table><thead><tr><th>Client</th><th>Période</th><th>Échéance</th><th>Statut</th></tr></thead><tbody>${exception.declarations
              .map(
                (declaration) => `
            <tr>
              <td class="mono tiny">${declaration.clientId}</td>
              <td>${escapeHtml(declaration.periodLabel || declaration.periodKey)}</td>
              <td class="mono tiny">${escapeHtml(formatPeriodDate(declaration.dueDate))}</td>
              <td>${escapeHtml(declaration.status)}</td>
            </tr>
          `
              )
              .join('')}</tbody></table></div></div>`
          : ''
      }
    `,
    footer: '<button type="button" class="btn btn-secondary" data-close>Fermer</button>',
    onMount({ footer, close }) {
      footer.querySelector('[data-close]').addEventListener('click', close);
    }
  });
}

async function openCancelException(id) {
  const exception = exceptions.find((item) => item.id === id);
  const reason = await askReason({
    title: 'Annuler cette prorogation',
    message: `Les obligations encore ouvertes reviendront à leur échéance d’origine (${formatPeriodDate(
      exception?.originalDueDate
    )}). Les obligations déjà payées restent inchangées.`,
    label: 'Motif de l’annulation',
    confirmLabel: 'Annuler le report',
    danger: true
  });
  if (reason === null) return;
  try {
    const result = await api.post(`/deadline-exceptions/${id}/cancel`, { reason });
    toast(`Prorogation annulée : ${result.reverted} obligation(s) restaurée(s).`, {
      type: 'success'
    });
    await reloadAll();
  } catch (error) {
    toast(error.message || 'Annulation impossible.', { type: 'error' });
  }
}

/* ------------------------------------------------------------------------- */
/* Chargement et filtres                                                     */
/* ------------------------------------------------------------------------- */

async function reloadAll() {
  try {
    const [rules, taxes, scheduleRows, exceptionRows] = await Promise.all([
      api.get('/tax-rules'),
      api.get('/tax-types?limit=100&sort=sortOrder'),
      api.get('/tax-schedules?limit=100'),
      api.get('/deadline-exceptions?limit=100')
    ]);
    rulesData = rules;
    taxTypes = Array.isArray(taxes) ? taxes : [];
    schedules = Array.isArray(scheduleRows) ? scheduleRows : [];
    exceptions = Array.isArray(exceptionRows) ? exceptionRows : [];
    render();
  } catch (error) {
    toast(error.message || 'Rechargement impossible.', { type: 'error' });
  }
}

searchInput.addEventListener(
  'input',
  debounce(() => {
    state.q = searchInput.value.trim();
    render();
  }, 220)
);

verificationSelect.addEventListener('change', () => {
  state.verification = verificationSelect.value;
  render();
});

frequencySelect.addEventListener('change', () => {
  state.frequency = frequencySelect.value;
  render();
});

statusSelect?.addEventListener('change', () => {
  state.status = statusSelect.value;
  render();
});

resetButton.addEventListener('click', () => {
  state.q = '';
  state.verification = '';
  state.frequency = '';
  state.status = '';
  searchInput.value = '';
  verificationSelect.value = '';
  frequencySelect.value = '';
  if (statusSelect) statusSelect.value = '';
  render();
});

(async function init() {
  const session = await initProtectedPage({
    active: 'taxRules',
    eyebrow: 'Références',
    title: 'Gestion fiscale',
    subtitle:
      'Catalogue des taxes, plannings configurables, prorogations documentées et sources officielles.',
    actions: [
      { label: 'Calendrier fiscal', href: '/pages/calendar.html', icon: 'calendar', variant: 'secondary' }
    ]
  });
  if (!session) return;
  currentSession = session;

  content.innerHTML = loadingBlock('Chargement du catalogue fiscal…');
  try {
    await reloadAll();
  } catch (error) {
    content.innerHTML = `<div class="card">${emptyState({
      title: 'Catalogue indisponible',
      message: error.message || 'Impossible de charger le catalogue fiscal.',
      action:
        '<button type="button" class="btn btn-secondary btn-sm" id="retry-rules">Réessayer</button>',
      iconName: 'warning'
    })}</div>`;
    document
      .getElementById('retry-rules')
      ?.addEventListener('click', () => window.location.reload());
  }
})();
