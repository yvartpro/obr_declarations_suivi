import { api } from '../api.js';
import { initProtectedPage } from '../layout.js';
import { icon } from '../components/icons.js';
import { openDeclarationDialog } from '../components/declaration-dialog.js';
import {
  escapeHtml,
  formatDate,
  formatShortDate,
  pluralize,
  relativeDay,
  relativeDayClass,
  STATUS_LABELS,
  statusBadge,
  todayIso
} from '../format.js';
import {
  debounce,
  emptyState,
  loadingBlock,
  openModal,
  renderPagination,
  setButtonLoading,
  setFormErrors,
  toast
} from '../ui.js';
import { updateQuery } from '../router.js';

const tableRoot = document.getElementById('declarations-table');
const paginationRoot = document.getElementById('declarations-pagination');
const summaryRoot = document.getElementById('declaration-summary');
const kpiRoot = document.getElementById('declaration-kpis');
const bannerRoot = document.getElementById('client-filter-banner');
const searchInput = document.getElementById('declaration-search');
const statusSelect = document.getElementById('declaration-status');
const taxSelect = document.getElementById('declaration-tax');
const yearSelect = document.getElementById('declaration-year');
const scopeSelect = document.getElementById('declaration-scope');
const sortSelect = document.getElementById('declaration-sort');
const resetButton = document.getElementById('declaration-reset');

const params = new URLSearchParams(window.location.search);
const state = {
  page: Math.max(1, Number(params.get('page')) || 1),
  limit: 25,
  q: params.get('q') ?? '',
  status: params.get('status') ?? '',
  taxTypeId: params.get('taxTypeId') ?? '',
  periodYear: params.get('periodYear') ?? '',
  scope: params.get('scope') === 'all' ? 'all' : 'monitored',
  sort: params.get('sort') ?? 'due_asc',
  clientId: params.get('clientId') ?? ''
};
let taxTypes = [];
let scheduleYears = [];
let clientFilterName = '';
let requestSequence = 0;
let currentRows = [];
const busyDeclarations = new Set();

searchInput.value = state.q;
statusSelect.value = state.status;
scopeSelect.value = state.scope;
sortSelect.value = state.sort;
document.getElementById('declaration-search-icon').innerHTML = icon('search', { size: 15 });

function filterParams({ includePage = true } = {}) {
  const query = new URLSearchParams();
  if (includePage) {
    query.set('page', String(state.page));
    query.set('limit', String(state.limit));
  }
  if (state.q) query.set('q', state.q);
  if (state.status) query.set('status', state.status);
  if (state.taxTypeId) query.set('taxTypeId', state.taxTypeId);
  if (state.periodYear) query.set('periodYear', state.periodYear);
  if (state.scope !== 'monitored') query.set('scope', state.scope);
  if (state.sort !== 'due_asc') query.set('sort', state.sort);
  if (state.clientId) query.set('clientId', state.clientId);
  return query;
}

function updateUrl() {
  updateQuery({
    page: state.page > 1 ? state.page : null,
    q: state.q || null,
    status: state.status || null,
    taxTypeId: state.taxTypeId || null,
    periodYear: state.periodYear || null,
    scope: state.scope !== 'monitored' ? state.scope : null,
    sort: state.sort !== 'due_asc' ? state.sort : null,
    clientId: state.clientId || null
  });
}

function statusButtons(declaration) {
  return `
    <div class="segmented" data-declaration-status="${declaration.id}" role="group" aria-label="Statut de ${escapeHtml(declaration.client.name)}">
      <button type="button" data-status="a_faire" aria-pressed="${declaration.status === 'a_faire'}">À faire</button>
      <button type="button" data-status="declare" aria-pressed="${declaration.status === 'declare'}">Déclaré</button>
      <button type="button" data-status="declare_paye" aria-pressed="${declaration.status === 'declare_paye'}">Payé</button>
    </div>
  `;
}

function renderKpis(counts) {
  kpiRoot.innerHTML = `
    <article class="kpi"><span class="kpi-label">Déclarations filtrées</span><div class="kpi-value">${counts.total}</div><div class="kpi-meta">${state.scope === 'all' ? 'tout l’historique' : 'depuis le début du suivi'}</div><span class="kpi-icon">${icon('declarations', { size: 16 })}</span></article>    <article class="kpi"><span class="kpi-label">En retard</span><div class="kpi-value ${counts.overdue ? 'danger' : 'ok'}">${counts.overdue}</div><div class="kpi-meta">à traiter en priorité</div><span class="kpi-icon ${counts.overdue ? 'danger' : 'ok'}">${icon('warning', { size: 16 })}</span></article>
    <article class="kpi"><span class="kpi-label">À faire</span><div class="kpi-value warn">${counts.todo}</div><div class="kpi-meta">${counts.dueWithin7Days} dans les 7 jours</div><span class="kpi-icon warn">${icon('clock', { size: 16 })}</span></article>
    <article class="kpi"><span class="kpi-label">Déclarées et payées</span><div class="kpi-value ok">${counts.paid}</div><div class="kpi-meta">${counts.declared} déclarée(s) non payée(s)</div><span class="kpi-icon ok">${icon('check', { size: 16 })}</span></article>
  `;
}

function renderTable(rows) {
  if (!rows.length) {
    tableRoot.innerHTML = emptyState({
      title: 'Aucune déclaration trouvée',
      message: 'Ajustez les filtres ou ajoutez une déclaration manuellement.',
      action: '<button type="button" class="btn btn-secondary btn-sm" id="empty-add-declaration">Nouvelle déclaration</button>',
      iconName: 'declarations'
    });
    document.getElementById('empty-add-declaration')?.addEventListener('click', openCreateModal);
    return;
  }

  tableRoot.innerHTML = `
    <div class="table-wrap flush">
      <table>
        <thead><tr><th>Client</th><th>Taxe</th><th>Période</th><th>Échéance</th><th>Statut</th><th>Déclarée le</th><th>Payée le</th><th></th></tr></thead>
        <tbody>
          ${rows.map((declaration) => `
            <tr class="${declaration.status !== 'declare_paye' && relativeDayClass(declaration.dueDate) === 'danger' ? 'row-overdue' : ''}">
              <td>
                <a class="table-link" href="/pages/client-details.html?id=${declaration.client.id}">${escapeHtml(declaration.client.name)}</a>
                <span class="cell-sub mono">${escapeHtml(declaration.client.registrationNumber)}</span>
              </td>
              <td><span class="chip">${escapeHtml(declaration.taxType.code)}</span><span class="cell-sub">${escapeHtml(declaration.taxType.label)}</span></td>
              <td>${escapeHtml(declaration.periodLabel)}<span class="cell-sub">${escapeHtml(declaration.periodKey.slice(0, 4))}</span></td>
              <td><span class="mono tiny">${escapeHtml(formatShortDate(declaration.dueDate))}</span><span class="cell-sub ${declaration.status !== 'declare_paye' && relativeDayClass(declaration.dueDate) === 'danger' ? 'text-danger' : ''}">${escapeHtml(relativeDay(declaration.dueDate))}</span></td>
              <td>${statusButtons(declaration)}</td>
              <td><span class="mono tiny">${declaration.declaredAt ? escapeHtml(formatShortDate(declaration.declaredAt)) : '—'}</span></td>
              <td><span class="mono tiny">${declaration.paidAt ? escapeHtml(formatShortDate(declaration.paidAt)) : '—'}</span></td>
              <td class="actions"><button type="button" class="btn btn-secondary btn-sm" data-details="${declaration.id}">Détails</button></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;

  tableRoot.querySelectorAll('[data-details]').forEach((button) => {
    button.addEventListener('click', () => {
      const declaration = currentRows.find((item) => item.id === Number(button.dataset.details));
      if (declaration) {
        openDeclarationDialog({
          declaration,
          onUpdated: () => load(state.page, { silent: true })
        });
      }
    });
  });

  tableRoot.querySelectorAll('[data-declaration-status]').forEach((control) => {
    control.querySelectorAll('[data-status]').forEach((button) => {
      button.addEventListener('click', () => quickStatus(Number(control.dataset.declarationStatus), button.dataset.status, control));
    });
  });
}

function renderBanner() {
  if (!state.clientId) {
    bannerRoot.innerHTML = '';
    return;
  }
  bannerRoot.innerHTML = `
    <div class="alert alert-accent mb-2">
      ${icon('clients', { size: 17 })}
      <div class="flex-between grow">
        <span>Filtré sur le client <strong>${escapeHtml(clientFilterName || `#${state.clientId}`)}</strong>.</span>
        <button type="button" class="btn btn-ghost btn-sm" id="clear-client-filter">Retirer le filtre</button>
      </div>
    </div>
  `;
  document.getElementById('clear-client-filter')?.addEventListener('click', () => {
    state.clientId = '';
    state.page = 1;
    clientFilterName = '';
    renderBanner();
    load(1);
  });
}

async function load(page = state.page, { silent = false } = {}) {
  const sequence = ++requestSequence;
  state.page = page;
  updateUrl();
  if (!silent) {
    tableRoot.innerHTML = loadingBlock('Chargement des déclarations…');
    summaryRoot.textContent = 'Chargement…';
  }
  try {
    const response = await api.getPage(`/declarations?${filterParams().toString()}`);
    if (sequence !== requestSequence) return;
    currentRows = response.data;
    renderKpis(response.meta.counts);
    renderTable(response.data);
    const scopeLabel = state.scope === 'all' ? 'tout l’historique' : 'depuis le début du suivi';
    summaryRoot.textContent = `${pluralize(response.meta.total, 'déclaration')} · ${scopeLabel} · ${state.sort === 'due_asc' ? 'échéance la plus proche' : 'tri sélectionné'}`;
    renderPagination(paginationRoot, {
      page: response.meta.page,
      pages: response.meta.pages,
      total: response.meta.total,
      limit: response.meta.limit,
      onPage: (nextPage) => {
        load(nextPage);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
    renderBanner();
  } catch (error) {
    if (sequence !== requestSequence) return;
    summaryRoot.textContent = 'Chargement impossible.';
    kpiRoot.innerHTML = '';
    tableRoot.innerHTML = emptyState({
      title: 'Déclarations indisponibles',
      message: error.message || 'Impossible de charger le suivi.',
      action: '<button type="button" class="btn btn-secondary btn-sm" id="retry-declarations">Réessayer</button>',
      iconName: 'warning'
    });
    document.getElementById('retry-declarations')?.addEventListener('click', () => load(state.page));
    toast(error.message || 'Chargement impossible.', { type: 'error' });
  }
}

async function quickStatus(declarationId, status, control) {
  if (busyDeclarations.has(declarationId)) return;
  busyDeclarations.add(declarationId);
  const buttons = control.querySelectorAll('button');
  buttons.forEach((button) => { button.disabled = true; });
  try {
    await api.patch(`/declarations/${declarationId}/status`, { status });
    control.querySelectorAll('button').forEach((button) => {
      button.setAttribute('aria-pressed', button.dataset.status === status ? 'true' : 'false');
    });
    toast(`Statut mis à jour : ${STATUS_LABELS[status]}.`, { type: 'success' });
    await load(state.page, { silent: true });
  } catch (error) {
    toast(error.message || 'Mise à jour impossible.', { type: 'error' });
    buttons.forEach((button) => { button.disabled = false; });
  } finally {
    busyDeclarations.delete(declarationId);
  }
}

function exportCsv() {
  const query = filterParams({ includePage: false });
  api.download(`/declarations/export?${query.toString()}`)
    .then(() => toast('L’export CSV a été téléchargé.', { type: 'success' }))
    .catch((error) => toast(error.message || 'Export impossible.', { type: 'error' }));
}

function fillFilters() {
  taxSelect.innerHTML = `<option value="">Toutes les taxes</option>${taxTypes.filter((tax) => tax.isActive).map((tax) => `<option value="${tax.id}">${escapeHtml(tax.code)} — ${escapeHtml(tax.label)}</option>`).join('')}`;
  taxSelect.value = state.taxTypeId;
  const currentYear = Number(todayIso().slice(0, 4));
  const years = [...new Set([...(scheduleYears.length ? scheduleYears : [currentYear, currentYear + 1]), currentYear])].sort((a, b) => b - a);
  yearSelect.innerHTML = `<option value="">Toutes les années</option>${years.map((year) => `<option value="${year}">${year}</option>`).join('')}`;
  yearSelect.value = state.periodYear;
}

async function loadReferenceData() {
  const [typesResult, settingsResult] = await Promise.allSettled([
    api.get('/tax-types'),
    api.get('/settings')
  ]);
  if (typesResult.status === 'fulfilled') taxTypes = typesResult.value;
  if (settingsResult.status === 'fulfilled') scheduleYears = settingsResult.value.scheduleYears ?? [];
  fillFilters();
}

function openCreateModal() {
  const modal = openModal({
    title: 'Nouvelle déclaration',
    subtitle: 'Ajoutez une période officielle à un dossier client.',
    size: 'lg',
    body: `
      <form id="new-declaration-form" novalidate>
        <div class="form-grid">
          <div class="field">
            <label for="new-declaration-client">Client <span class="required">*</span></label>
            <select id="new-declaration-client" name="clientId" required disabled>
              <option value="">Chargement des clients…</option>
            </select>
          </div>
          <div class="field">
            <label for="new-declaration-tax">Taxe <span class="required">*</span></label>
            <select id="new-declaration-tax" name="taxTypeId" required disabled>
              <option value="">Sélectionnez d’abord un client</option>
            </select>
          </div>
          <div class="field span-2">
            <label for="new-declaration-period">Période officielle <span class="required">*</span></label>
            <select id="new-declaration-period" name="periodKey" required disabled>
              <option value="">Sélectionnez d’abord une taxe</option>
            </select>
            <span class="field-hint" id="new-period-hint">La déclaration doit correspondre à une période de l’échéancier officiel.</span>
          </div>
          <div class="field span-2">
            <label for="new-declaration-notes">Notes</label>
            <textarea id="new-declaration-notes" name="notes" maxlength="5000" placeholder="Référence de dépôt ou observation (facultatif)"></textarea>
          </div>
        </div>
      </form>
    `,
    footer: `
      <button type="button" class="btn btn-secondary" data-close>Annuler</button>
      <button type="submit" class="btn" form="new-declaration-form" id="new-declaration-submit" disabled>Ajouter la déclaration</button>
    `,
    onMount({ body, footer, close }) {
      const form = body.querySelector('#new-declaration-form');
      const clientSelect = form.elements.clientId;
      const taxFormSelect = form.elements.taxTypeId;
      const periodSelect = form.elements.periodKey;
      const hint = body.querySelector('#new-period-hint');
      const submit = footer.querySelector('#new-declaration-submit');
      footer.querySelector('[data-close]').addEventListener('click', close);

      const resetTax = (message = 'Sélectionnez d’abord un client') => {
        taxFormSelect.innerHTML = `<option value="">${message}</option>`;
        taxFormSelect.disabled = true;
        periodSelect.innerHTML = '<option value="">Sélectionnez d’abord une taxe</option>';
        periodSelect.disabled = true;
        submit.disabled = true;
      };

      const resetPeriod = (message = 'Sélectionnez d’abord une taxe') => {
        periodSelect.innerHTML = `<option value="">${message}</option>`;
        periodSelect.disabled = true;
        submit.disabled = true;
      };

      clientSelect.addEventListener('change', async () => {
        resetTax();
        resetPeriod();
        if (!clientSelect.value) return;
        taxFormSelect.innerHTML = '<option value="">Chargement des taxes…</option>';
        try {
          const detail = await api.get(`/clients/${clientSelect.value}`);
          const taxes = (detail.client.taxTypes ?? []).filter((tax) => tax.isActive);
          if (!taxes.length) {
            taxFormSelect.innerHTML = '<option value="">Aucune taxe active</option>';
            return;
          }
          taxFormSelect.innerHTML = `<option value="">Choisir une taxe…</option>${taxes.map((tax) => `<option value="${tax.id}">${escapeHtml(tax.code)} — ${escapeHtml(tax.label)}</option>`).join('')}`;
          taxFormSelect.disabled = false;
        } catch (error) {
          taxFormSelect.innerHTML = '<option value="">Taxes indisponibles</option>';
          toast(error.message || 'Chargement du client impossible.', { type: 'error' });
        }
      });

      taxFormSelect.addEventListener('change', async () => {
        resetPeriod();
        if (!taxFormSelect.value || !clientSelect.value) return;
        periodSelect.innerHTML = '<option value="">Chargement des périodes…</option>';
        try {
          const periods = await api.get(`/declarations/available-periods?clientId=${clientSelect.value}&taxTypeId=${taxFormSelect.value}`);
          const available = periods.filter((period) => !period.alreadyRecorded);
          if (!available.length) {
            periodSelect.innerHTML = '<option value="">Toutes les périodes sont déjà enregistrées</option>';
            hint.textContent = 'Aucune période non enregistrée pour cette taxe.';
            return;
          }
          periodSelect.innerHTML = `<option value="">Choisir une période…</option>${available.map((period) => `<option value="${escapeHtml(period.periodKey)}">${escapeHtml(period.periodLabel)} — ${escapeHtml(formatDate(period.dueDate, { short: true }))}</option>`).join('')}`;
          periodSelect.disabled = false;
          hint.textContent = `${available.length} période(s) officielle(s) disponible(s).`;
        } catch (error) {
          periodSelect.innerHTML = '<option value="">Périodes indisponibles</option>';
          hint.textContent = error.message || 'Impossible de charger les périodes.';
          toast(error.message || 'Périodes indisponibles.', { type: 'error' });
        }
      });

      periodSelect.addEventListener('change', () => {
        submit.disabled = !periodSelect.value;
      });

      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        setFormErrors(form, null);
        if (!clientSelect.value || !taxFormSelect.value || !periodSelect.value) {
          setFormErrors(form, {
            ...(clientSelect.value ? {} : { clientId: 'Choisissez un client.' }),
            ...(taxFormSelect.value ? {} : { taxTypeId: 'Choisissez une taxe.' }),
            ...(periodSelect.value ? {} : { periodKey: 'Choisissez une période.' })
          });
          return;
        }
        setButtonLoading(submit, true, 'Ajout…');
        try {
          await api.post('/declarations', {
            clientId: Number(clientSelect.value),
            taxTypeId: Number(taxFormSelect.value),
            periodKey: periodSelect.value,
            notes: form.elements.notes.value.trim() || null
          });
          close();
          toast('La déclaration a été ajoutée.', { type: 'success' });
          await load(state.page, { silent: true });
        } catch (error) {
          if (error.details && typeof error.details === 'object') setFormErrors(form, error.details);
          toast(error.message || 'Ajout impossible.', { type: 'error' });
          setButtonLoading(submit, false);
        }
      });

      api.getPage('/clients?limit=100&status=active')
        .then((response) => {
          const clients = response.data;
          if (!clients.length) {
            clientSelect.innerHTML = '<option value="">Aucun client actif</option>';
            return;
          }
          clientSelect.innerHTML = `<option value="">Choisir un client…</option>${clients.map((client) => `<option value="${client.id}">${escapeHtml(client.name)} — ${escapeHtml(client.registrationNumber)}</option>`).join('')}`;
          clientSelect.disabled = false;
        })
        .catch((error) => {
          clientSelect.innerHTML = '<option value="">Clients indisponibles</option>';
          toast(error.message || 'Chargement des clients impossible.', { type: 'error' });
        });
    }
  });
  return modal;
}

function resetFilters() {
  state.q = '';
  state.status = '';
  state.taxTypeId = '';
  state.periodYear = '';
  state.scope = 'monitored';
  state.sort = 'due_asc';
  state.clientId = '';
  state.page = 1;
  searchInput.value = '';
  statusSelect.value = '';
  taxSelect.value = '';
  yearSelect.value = '';
  scopeSelect.value = 'monitored';
  sortSelect.value = 'due_asc';
  clientFilterName = '';
  renderBanner();
  load(1);
}

searchInput.addEventListener('input', debounce(() => {
  state.q = searchInput.value.trim();
  state.page = 1;
  load(1);
}, 300));

for (const [element, key] of [[statusSelect, 'status'], [taxSelect, 'taxTypeId'], [yearSelect, 'periodYear']]) {
  element.addEventListener('change', () => {
    state[key] = element.value;
    state.page = 1;
    load(1);
  });
}

scopeSelect.addEventListener('change', () => {
  state.scope = scopeSelect.value;
  state.page = 1;
  load(1);
});

sortSelect.addEventListener('change', () => {
  state.sort = sortSelect.value;
  state.page = 1;
  load(1);
});

resetButton.addEventListener('click', resetFilters);

(async function init() {
  const session = await initProtectedPage({
    active: 'declarations',
    eyebrow: 'Suivi fiscal',
    title: 'Déclarations',
    subtitle: 'Suivez séparément la déclaration et le paiement de chaque échéance.',
    actions: [
      { label: 'Exporter CSV', icon: 'download', variant: 'secondary', onClick: exportCsv },
      { label: 'Nouvelle déclaration', icon: 'plus', onClick: openCreateModal }
    ]
  });
  if (!session) return;

  await loadReferenceData();
  if (state.clientId) {
    try {
      const detail = await api.get(`/clients/${state.clientId}`);
      clientFilterName = detail.client.name;
    } catch {
      clientFilterName = `#${state.clientId}`;
    }
  }
  await load(state.page);

  if (params.get('new') === '1') {
    openCreateModal();
    const url = new URL(window.location.href);
    url.searchParams.delete('new');
    window.history.replaceState({}, '', url.pathname + (url.search || ''));
  }
})();
