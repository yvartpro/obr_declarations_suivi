import { api } from '../api.js';
import { initProtectedPage } from '../layout.js';
import { icon } from '../components/icons.js';
import {
  clientStatusBadge,
  escapeHtml,
  formatDate,
  initials,
  pluralize,
  todayIso
} from '../format.js';
import { debounce, emptyState, loadingBlock, openModal, renderPagination, setButtonLoading, setFormErrors, toast } from '../ui.js';
import { updateQuery } from '../router.js';

const tableRoot = document.getElementById('clients-table');
const paginationRoot = document.getElementById('clients-pagination');
const summary = document.getElementById('clients-summary');
const searchInput = document.getElementById('client-search');
const statusSelect = document.getElementById('client-status');
const taxSelect = document.getElementById('client-tax');
const resetButton = document.getElementById('reset-filters');

const params = new URLSearchParams(window.location.search);
const state = {
  page: Math.max(1, Number(params.get('page')) || 1),
  limit: 15,
  q: params.get('q') ?? '',
  status: params.get('status') ?? '',
  taxCode: params.get('taxCode') ?? ''
};
let taxTypes = [];
let requestSequence = 0;

searchInput.value = state.q;
statusSelect.value = state.status;
document.getElementById('search-icon').innerHTML = icon('search', { size: 15 });

function updateUrl() {
  updateQuery({
    page: state.page > 1 ? state.page : null,
    q: state.q || null,
    status: state.status || null,
    taxCode: state.taxCode || null
  });
}

function clientTaxes(client) {
  const taxes = client.taxTypes ?? [];
  if (!taxes.length) return '<span class="tiny text-muted">Aucune taxe</span>';
  const visible = taxes.slice(0, 3).map((tax) => `<span class="chip">${escapeHtml(tax.code)}</span>`).join('');
  return `<div class="chips">${visible}${taxes.length > 3 ? `<span class="chip chip-muted">+${taxes.length - 3}</span>` : ''}</div>`;
}

function dossierCell(counts) {
  const rate = counts.total ? Math.round((counts.paid / counts.total) * 100) : 0;
  return `
    <div class="progress-row" style="min-width:118px">
      <div class="flex-between"><span>${counts.paid}/${counts.total} payées</span><span class="${counts.overdue ? 'text-danger' : ''}">${counts.overdue ? `${counts.overdue} retard` : 'à jour'}</span></div>
      <div class="progress"><span class="${rate >= 75 ? 'ok' : rate >= 40 ? '' : 'warn'}" style="width:${rate}%"></span></div>
    </div>
  `;
}

function renderTable(clients) {
  if (!clients.length) {
    tableRoot.innerHTML = emptyState({
      title: 'Aucun client trouvé',
      message: 'Modifiez les filtres ou ajoutez un nouveau client au portefeuille.',
      action: '<button type="button" class="btn btn-secondary btn-sm" id="empty-add-client">Ajouter un client</button>',
      iconName: 'clients'
    });
    document.getElementById('empty-add-client')?.addEventListener('click', openCreateModal);
    return;
  }

  tableRoot.innerHTML = `
    <div class="table-wrap flush">
      <table>
        <thead>
          <tr><th>Client</th><th>N° OBR / extranet</th><th>Statut</th><th>Taxes affectées</th><th>Dossiers suivis</th><th></th></tr>
        </thead>
        <tbody>
          ${clients.map((client) => `
            <tr>
              <td>
                <div class="flex">
                  <span class="avatar" aria-hidden="true">${escapeHtml(initials(client.name))}</span>
                  <div class="grow">
                    <a class="table-link" href="/pages/client-details.html?id=${client.id}">${escapeHtml(client.name)}</a>
                    <span class="cell-sub">Inscrit le ${escapeHtml(formatDate(client.registeredAt, { short: true }))}</span>
                    <span class="cell-sub">Suivi depuis le ${escapeHtml(formatDate(client.monitoringStartDate || client.registeredAt, { short: true }))}</span>
                  </div>
                </div>
              </td>
              <td class="mono">${escapeHtml(client.registrationNumber)}</td>
              <td>${clientStatusBadge(client.status)}</td>
              <td>${clientTaxes(client)}</td>
              <td>${dossierCell(client.counts)}</td>
              <td class="actions"><a class="btn btn-secondary btn-sm" href="/pages/client-details.html?id=${client.id}">Ouvrir</a></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

async function load(page = state.page) {
  const sequence = ++requestSequence;
  state.page = page;
  updateUrl();
  tableRoot.innerHTML = loadingBlock('Chargement des clients…');
  summary.textContent = 'Chargement…';

  const query = new URLSearchParams({
    page: String(state.page),
    limit: String(state.limit)
  });
  if (state.q) query.set('q', state.q);
  if (state.status) query.set('status', state.status);
  if (state.taxCode) query.set('taxCode', state.taxCode);

  try {
    const response = await api.getPage(`/clients?${query.toString()}`);
    if (sequence !== requestSequence) return;
    renderTable(response.data);
    const suffix = state.q || state.status || state.taxCode ? ' correspondant aux filtres' : ' au portefeuille';
    summary.textContent = `${pluralize(response.meta.total, 'client')}${suffix} · suivi depuis le ${formatDate(response.meta.monitoringStart)}`;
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
  } catch (error) {
    if (sequence !== requestSequence) return;
    summary.textContent = 'Chargement impossible.';
    tableRoot.innerHTML = emptyState({
      title: 'Clients indisponibles',
      message: error.message || 'Impossible de charger le portefeuille.',
      action: '<button type="button" class="btn btn-secondary btn-sm" id="retry-clients">Réessayer</button>',
      iconName: 'warning'
    });
    document.getElementById('retry-clients')?.addEventListener('click', () => load(state.page));
    toast(error.message || 'Chargement impossible.', { type: 'error' });
  }
}

function taxCheckboxes() {
  return taxTypes
    .filter((tax) => tax.isActive)
    .map((tax) => `
      <label class="check-item">
        <input type="checkbox" name="taxCodes" value="${escapeHtml(tax.code)}">
        <span><strong>${escapeHtml(tax.code)}</strong> — ${escapeHtml(tax.label)}</span>
      </label>
    `).join('');
}

function openCreateModal() {
  const modal = openModal({
    title: 'Ajouter un client',
    subtitle: 'Le client sera suivi à partir de sa date d’inscription.',
    size: 'lg',
    body: `
      <form id="create-client-form" novalidate>
        <div class="form-grid">
          <div class="field">
            <label for="new-name">Nom du client <span class="required">*</span></label>
            <input id="new-name" name="name" type="text" maxlength="190" required autofocus placeholder="Raison sociale ou nom">
          </div>
          <div class="field">
            <label for="new-registration">N° OBR / extranet <span class="required">*</span></label>
            <input id="new-registration" name="registrationNumber" type="text" maxlength="64" required placeholder="Ex. 4143928749041">
          </div>
          <div class="field">
            <label for="new-status">Statut du suivi</label>
            <select id="new-status" name="status">
              <option value="active">Actif</option>
              <option value="suspended">Suspendu</option>
            </select>
          </div>
          <div class="field">
            <label for="new-registered">Date d’inscription</label>
            <input id="new-registered" name="registeredAt" type="date" value="${todayIso()}" max="${todayIso()}">
            <span class="field-hint">Par défaut aujourd’hui. Une date antérieure est autorisée.</span>
          </div>
          <div class="field">
            <label for="new-monitoring">Date de début du suivi</label>
            <input id="new-monitoring" name="monitoringStartedAt" type="date" value="${todayIso()}" max="${todayIso()}">
            <span class="field-hint">Les obligations antérieures à cette date ne sont pas générées automatiquement.</span>
          </div>
          <div class="field span-2" id="new-monitoring-exception" hidden>
            <label class="check-item">
              <input type="checkbox" name="allowMonitoringBeforeRegistration" value="1">
              <span>Autoriser un début de suivi antérieur à l’inscription (exception documentée)</span>
            </label>
            <div style="margin-top:8px">
              <label for="new-monitoring-reason" class="field-label">Motif de l’exception</label>
              <input id="new-monitoring-reason" name="monitoringStartReason" maxlength="2000" placeholder="Ex. Reprise d’un dossier historique documenté">
            </div>
          </div>
          <div class="field span-2">
            <span class="field-label">Taxes affectées</span>
            <div class="check-grid">${taxCheckboxes()}</div>
            <span class="field-hint">Les déclarations sont générées pour les taxes sélectionnées sur les années disponibles.</span>
          </div>
          <div class="field span-2">
            <label for="new-notes">Notes internes</label>
            <textarea id="new-notes" name="notes" maxlength="5000" placeholder="Informations utiles au suivi (facultatif)"></textarea>
          </div>
        </div>
      </form>
    `,
    footer: `
      <button type="button" class="btn btn-secondary" data-close>Annuler</button>
      <button type="submit" class="btn" form="create-client-form" id="create-client-submit">Créer le client</button>
    `,
    onMount({ body, footer, close }) {
      const form = body.querySelector('#create-client-form');
      const registeredInput = form.elements.registeredAt;
      const monitoringInput = form.elements.monitoringStartedAt;
      const exceptionField = form.querySelector('#new-monitoring-exception');
      const exceptionCheckbox = form.elements.allowMonitoringBeforeRegistration;
      const exceptionReason = form.elements.monitoringStartReason;

      const syncLifecycle = () => {
        const beforeRegistration =
          monitoringInput.value && registeredInput.value && monitoringInput.value < registeredInput.value;
        exceptionField.hidden = !beforeRegistration;
        if (!beforeRegistration) {
          exceptionCheckbox.checked = false;
          exceptionReason.value = '';
        }
      };
      registeredInput.addEventListener('change', syncLifecycle);
      monitoringInput.addEventListener('change', syncLifecycle);
      syncLifecycle();

      footer.querySelector('[data-close]').addEventListener('click', close);
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        setFormErrors(form, null);
        const submit = footer.querySelector('#create-client-submit');
        const data = new FormData(form);
        const payload = {
          name: String(data.get('name') || '').trim(),
          registrationNumber: String(data.get('registrationNumber') || '').trim(),
          status: data.get('status'),
          registeredAt: data.get('registeredAt') || todayIso(),
          monitoringStartedAt: data.get('monitoringStartedAt') || data.get('registeredAt') || todayIso(),
          allowMonitoringBeforeRegistration: data.get('allowMonitoringBeforeRegistration') === '1',
          monitoringStartReason: String(data.get('monitoringStartReason') || '').trim() || null,
          notes: String(data.get('notes') || '').trim() || null,
          taxCodes: data.getAll('taxCodes')
        };
        if (!payload.name || !payload.registrationNumber) {
          setFormErrors(form, {
            ...(payload.name ? {} : { name: 'Le nom est obligatoire.' }),
            ...(payload.registrationNumber ? {} : { registrationNumber: 'Le numéro OBR est obligatoire.' })
          });
          return;
        }
        if (
          payload.monitoringStartedAt < payload.registeredAt &&
          !payload.allowMonitoringBeforeRegistration
        ) {
          setFormErrors(form, {
            monitoringStartedAt:
              'Le début du suivi ne peut pas précéder l’inscription sans exception documentée.'
          });
          return;
        }
        if (payload.allowMonitoringBeforeRegistration && !payload.monitoringStartReason) {
          setFormErrors(form, {
            monitoringStartReason: 'Documentez le motif de cette exception.'
          });
          return;
        }

        setButtonLoading(submit, true, 'Création…');
        try {
          const client = await api.post('/clients', payload);
          close();
          toast(`${client.name} a été ajouté au portefeuille.`, { type: 'success', title: 'Client créé' });
          window.location.assign(`/pages/client-details.html?id=${client.id}`);
        } catch (error) {
          if (error.details && typeof error.details === 'object') setFormErrors(form, error.details);
          toast(error.message || 'Création impossible.', { type: 'error' });
          setButtonLoading(submit, false);
        }
      });
    }
  });
  return modal;
}

async function loadTaxTypes() {
  try {
    taxTypes = await api.get('/tax-types');
    const options = taxTypes
      .filter((tax) => tax.isActive)
      .map((tax) => `<option value="${escapeHtml(tax.code)}">${escapeHtml(tax.code)} — ${escapeHtml(tax.label)}</option>`)
      .join('');
    taxSelect.innerHTML = `<option value="">Toutes les taxes</option>${options}`;
    taxSelect.value = state.taxCode;
  } catch {
    taxSelect.innerHTML = '<option value="">Taxes indisponibles</option>';
    toast('Les taxes n’ont pas pu être chargées.', { type: 'warn' });
  }
}

searchInput.addEventListener('input', debounce(() => {
  state.q = searchInput.value.trim();
  state.page = 1;
  load(1);
}, 280));

statusSelect.addEventListener('change', () => {
  state.status = statusSelect.value;
  state.page = 1;
  load(1);
});

taxSelect.addEventListener('change', () => {
  state.taxCode = taxSelect.value;
  state.page = 1;
  load(1);
});

resetButton.addEventListener('click', () => {
  state.q = '';
  state.status = '';
  state.taxCode = '';
  state.page = 1;
  searchInput.value = '';
  statusSelect.value = '';
  taxSelect.value = '';
  load(1);
});

(async function init() {
  const session = await initProtectedPage({
    active: 'clients',
    eyebrow: 'Portefeuille',
    title: 'Clients',
    subtitle: 'Consultez les dossiers, les taxes affectées et l’avancement des déclarations.',
    actions: [{ label: 'Ajouter un client', icon: 'plus', onClick: openCreateModal, id: 'add-client' }]
  });
  if (!session) return;
  document.getElementById('add-client')?.addEventListener('click', openCreateModal);
  await loadTaxTypes();
  await load(state.page);
  if (params.get('new') === '1') {
    openCreateModal();
    const url = new URL(window.location.href);
    url.searchParams.delete('new');
    window.history.replaceState({}, '', url.pathname + (url.search || ''));
  }
})();
