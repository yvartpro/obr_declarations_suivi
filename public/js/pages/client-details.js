import { api } from '../api.js';
import { initProtectedPage, updatePageHeader } from '../layout.js';
import { icon } from '../components/icons.js';
import { openDeclarationDialog } from '../components/declaration-dialog.js';
import {
  clientStatusBadge,
  escapeHtml,
  formatDate,
  formatShortDate,
  initials,
  pluralize,
  relativeDay,
  relativeDayClass,
  STATUS_LABELS,
  statusBadge,
  todayIso
} from '../format.js';
import {
  confirmDialog,
  emptyState,
  loadingBlock,
  openModal,
  setButtonLoading,
  setFormErrors,
  toast
} from '../ui.js';

const content = document.getElementById('client-content');
const clientId = Number.parseInt(new URLSearchParams(window.location.search).get('id'), 10);
let data = null;
let taxTypes = [];
let busy = false;
let currentUser = null;

function activeTaxes() {
  return (data?.client?.taxTypes ?? []).filter((tax) => tax.isActive);
}

function shortDateCell(value) {
  return value ? `<span class="mono tiny">${escapeHtml(formatShortDate(value))}</span>` : '<span class="tiny text-muted">—</span>';
}

function statusButtons(declaration) {
  return `
    <div class="segmented" data-declaration-status="${declaration.id}" role="group" aria-label="Changer le statut">
      ${Object.entries(STATUS_LABELS).map(([value, label]) => `
        <button type="button" data-status="${value}" aria-pressed="${declaration.status === value}">${escapeHtml(label.replace('Déclaré et payé', 'Payé'))}</button>
      `).join('')}
    </div>
  `;
}

function upcomingRows(declarations) {
  if (!declarations.length) {
    return emptyState({
      title: 'Aucune échéance ouverte',
      message: 'Toutes les déclarations connues pour ce client sont soldées.',
      iconName: 'check'
    });
  }
  return `<div class="list">${declarations.map((declaration) => {
    const late = relativeDayClass(declaration.dueDate) === 'danger';
    return `
      <div class="list-row ${late ? 'row-overdue' : ''}">
        <span class="list-date" aria-hidden="true"><span class="d">${Number(declaration.dueDate.slice(8, 10))}</span><span class="m">${escapeHtml(formatDate(declaration.dueDate, { short: true }).split(' ')[1] ?? '')}</span></span>
        <div class="list-main">
          <span class="list-title">${escapeHtml(declaration.taxType.label)} <span class="text-muted">· ${escapeHtml(declaration.periodLabel)}</span></span>
          <span class="list-sub">${statusBadge(declaration.status)} <span>${escapeHtml(formatDate(declaration.dueDate, { short: true }))}</span></span>
        </div>
        <div class="list-meta"><span class="small ${late ? 'text-danger' : 'text-muted'}">${escapeHtml(relativeDay(declaration.dueDate))}</span></div>
      </div>
    `;
  }).join('')}</div>`;
}

function declarationsTable(declarations) {
  if (!declarations.length) {
    return emptyState({
      title: 'Aucune déclaration',
      message: 'Ajoutez une déclaration si une échéance doit être suivie manuellement.',
      action: '<button type="button" class="btn btn-secondary btn-sm" id="empty-add-declaration">Ajouter une déclaration</button>',
      iconName: 'declarations'
    });
  }
  return `
    <div class="table-wrap flush">
      <table>
        <thead><tr><th>Taxe</th><th>Période</th><th>Échéance</th><th>Statut</th><th>Déclarée le</th><th>Payée le</th><th></th></tr></thead>
        <tbody>
          ${declarations.map((declaration) => `
            <tr class="${declaration.status !== 'declare_paye' && relativeDayClass(declaration.dueDate) === 'danger' ? 'row-overdue' : ''}">
              <td><span class="chip">${escapeHtml(declaration.taxType.code)}</span><span class="cell-sub">${escapeHtml(declaration.taxType.label)}</span></td>
              <td>${escapeHtml(declaration.periodLabel)}</td>
              <td><span class="mono tiny">${escapeHtml(formatShortDate(declaration.dueDate))}</span><span class="cell-sub ${relativeDayClass(declaration.dueDate) === 'danger' && declaration.status !== 'declare_paye' ? 'text-danger' : ''}">${escapeHtml(relativeDay(declaration.dueDate))}</span></td>
              <td>${statusButtons(declaration)}</td>
              <td>${shortDateCell(declaration.declaredAt)}</td>
              <td>${shortDateCell(declaration.paidAt)}</td>
              <td class="actions"><button type="button" class="btn btn-secondary btn-sm" data-details="${declaration.id}">Détails</button></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function taxesCard() {
  const taxes = data.client.taxTypes ?? [];
  return `
    <div class="card">
      <div class="card-header"><div><h3>Taxes affectées</h3><p>${taxes.filter((tax) => tax.isActive).length} active(s) sur ${taxes.length}</p></div></div>
      <div class="card-body">
        ${taxes.length ? `<div class="chips">${taxes.map((tax) => `
          <span class="badge ${tax.isActive ? 'badge-accent' : 'badge-neutral'}" title="${escapeHtml(tax.label)}">${escapeHtml(tax.code)}${tax.isActive ? '' : ' · inactif'}</span>
        `).join('')}</div>` : '<p class="small text-muted mb-0">Aucune taxe affectée.</p>'}
        <div class="alert alert-warn mt-2">
          ${icon('warning', { size: 15 })}
          <span>L’impôt foncier (IF) n’a pas de date annuelle confirmée et reste hors échéancier.</span>
        </div>
      </div>
    </div>
  `;
}

function profileCard() {
  const client = data.client;
  const statusAction = client.status === 'active'
    ? `<button type="button" class="btn btn-secondary btn-sm" id="toggle-client-status">Suspendre le suivi</button>`
    : `<button type="button" class="btn btn-sm" id="toggle-client-status">Réactiver le suivi</button>`;
  return `
    <div class="card">
      <div class="card-header"><div><h3>Fiche client</h3><p>Informations administratives</p></div></div>
      <div class="card-body stack-sm">
        <div class="flex-between"><span class="small text-muted">N° OBR / extranet</span><span class="mono small">${escapeHtml(client.registrationNumber)}</span></div>
        <div class="flex-between"><span class="small text-muted">Date d’inscription</span><span class="small">${escapeHtml(formatDate(client.registeredAt))}</span></div>
        <div class="flex-between"><span class="small text-muted">Suivi depuis</span><span class="small">${escapeHtml(formatDate(data.monitoringStart))}</span></div>
        <div class="flex-between"><span class="small text-muted">Créé par</span><span class="small">${escapeHtml(client.creator?.name ?? 'Système')}</span></div>
        <div class="flex-between"><span class="small text-muted">Statut</span>${clientStatusBadge(client.status)}</div>
        ${client.monitoringStartReason ? `<div class="alert alert-warn" style="margin:0">${icon('warning', { size: 14 })}<span class="tiny">Exception documentée : ${escapeHtml(client.monitoringStartReason)}</span></div>` : ''}
        ${client.notes ? `<div><span class="small text-muted">Notes</span><p class="small mb-0">${escapeHtml(client.notes)}</p></div>` : ''}
      </div>
      <div class="card-footer flex-between">
        <button type="button" class="btn btn-ghost btn-sm" id="edit-client">${icon('edit', { size: 14 })} Modifier</button>
        ${currentUser?.role === 'admin' ? `<button type="button" class="btn btn-ghost btn-sm" id="backfill-client">${icon('clock', { size: 14 })} Rattrapage</button>` : ''}
        ${statusAction}
      </div>
    </div>
  `;
}

function render() {
  const { client, stats } = data;
  const suspended = client.status === 'suspended';
  content.innerHTML = `
    ${suspended ? `<div class="alert alert-warn mb-2">${icon('warning', { size: 17 })}<div><strong>Suivi suspendu.</strong> Les déclarations historiques restent visibles, mais ce client est exclu du tableau de bord et du calendrier actif.</div></div>` : ''}
    <div class="kpi-grid">
      <article class="kpi"><span class="kpi-label">Dossiers suivis</span><div class="kpi-value">${stats.total}</div><div class="kpi-meta">depuis le ${escapeHtml(formatDate(data.monitoringStart, { short: true }))}</div></article>
      <article class="kpi"><span class="kpi-label">Dossiers ouverts</span><div class="kpi-value accent">${stats.open}</div><div class="kpi-meta">${stats.taxes} taxe(s) active(s)</div></article>
      <article class="kpi"><span class="kpi-label">En retard</span><div class="kpi-value ${stats.overdue ? 'danger' : 'ok'}">${stats.overdue}</div><div class="kpi-meta">${stats.overdue ? 'à traiter en priorité' : 'aucun retard'}</div></article>
      <article class="kpi"><span class="kpi-label">Dossiers payés</span><div class="kpi-value ok">${stats.paid}</div><div class="kpi-meta">sur ${stats.total} suivis</div></article>
    </div>

    <div class="content-grid">
      <div class="stack">
        <div class="card">
          <div class="card-header"><div><h2>Échéances ouvertes</h2><p>${pluralize(stats.open, 'déclaration ouverte')}</p></div><a class="btn btn-secondary btn-sm" href="/pages/declarations.html?clientId=${client.id}">Voir le suivi</a></div>
          ${upcomingRows((data.outstanding ?? []).slice(0, 8))}
        </div>
        <div class="card">
          <div class="card-header"><div><h2>Historique des déclarations</h2><p>${pluralize(stats.total, 'déclaration suivie')} depuis le début du suivi.</p></div></div>
          ${declarationsTable(data.declarations ?? [])}
        </div>
      </div>
      <div class="stack">
        ${profileCard()}
        ${taxesCard()}
      </div>
    </div>
  `;

  document.getElementById('edit-client')?.addEventListener('click', openEditModal);
  document.getElementById('backfill-client')?.addEventListener('click', openBackfillModal);
  document.getElementById('toggle-client-status')?.addEventListener('click', toggleStatus);
  document.getElementById('empty-add-declaration')?.addEventListener('click', openAddDeclarationModal);
  content.querySelectorAll('[data-details]').forEach((button) => {
    button.addEventListener('click', () => {
      const declaration = (data.declarations ?? []).find((item) => item.id === Number(button.dataset.details));
      if (declaration) {
        openDeclarationDialog({
          declaration,
          onUpdated: () => load({ silent: true })
        });
      }
    });
  });
  content.querySelectorAll('[data-declaration-status]').forEach((control) => {
    control.querySelectorAll('[data-status]').forEach((button) => {
      button.addEventListener('click', () => updateDeclarationStatus(Number(control.dataset.declarationStatus), button.dataset.status, control));
    });
  });
}

function setHeader() {
  if (!data) return;
  updatePageHeader({
    eyebrow: 'Clients / Fiche',
    title: data.client.name,
    subtitle: `N° ${data.client.registrationNumber} · inscription du ${formatDate(data.client.registeredAt)} · suivi depuis le ${formatDate(data.monitoringStart)}`,
    actions: [
      { label: 'Retour aux clients', href: '/pages/clients.html', variant: 'secondary', icon: 'chevronLeft' },
      ...(currentUser?.role === 'admin'
        ? [{ label: 'Rattrapage historique', icon: 'clock', variant: 'secondary', onClick: openBackfillModal }]
        : []),
      { label: 'Ajouter une déclaration', icon: 'plus', onClick: openAddDeclarationModal }
    ]
  });
}

async function load({ silent = false } = {}) {
  if (!silent) {
    content.innerHTML = loadingBlock('Chargement du dossier client…');
  }
  try {
    data = await api.get(`/clients/${clientId}`);
    document.title = `${data.client.name} — OBR Suivi`;
    setHeader();
    render();
  } catch (error) {
    content.innerHTML = `<div class="card">${emptyState({
      title: 'Dossier client indisponible',
      message: error.message || 'Impossible de charger ce client.',
      action: '<a class="btn btn-secondary btn-sm" href="/pages/clients.html">Retour aux clients</a>',
      iconName: 'warning'
    })}</div>`;
    toast(error.message || 'Chargement impossible.', { type: 'error' });
  }
}

async function updateDeclarationStatus(declarationId, status, control) {
  if (busy) return;
  busy = true;
  const buttons = control.querySelectorAll('button');
  buttons.forEach((button) => { button.disabled = true; });
  try {
    await api.patch(`/declarations/${declarationId}/status`, { status });
    toast(`Statut mis à jour : ${STATUS_LABELS[status]}.`, { type: 'success' });
    await load({ silent: true });
  } catch (error) {
    toast(error.message || 'Mise à jour impossible.', { type: 'error' });
    buttons.forEach((button) => { button.disabled = false; });
  } finally {
    busy = false;
  }
}

async function toggleStatus() {
  if (!data || busy) return;
  const activating = data.client.status === 'suspended';
  const confirmed = await confirmDialog({
    title: activating ? 'Réactiver le suivi' : 'Suspendre le suivi',
    message: activating
      ? 'Le client réapparaîtra dans le tableau de bord et le calendrier fiscal. Ses déclarations seront générées si nécessaire.'
      : 'Le client sera exclu des vues actives. Son historique et ses déclarations seront conservés.',
    confirmLabel: activating ? 'Réactiver' : 'Suspendre',
    danger: !activating
  });
  if (!confirmed) return;

  busy = true;
  try {
    await api.patch(`/clients/${clientId}/status`, { status: activating ? 'active' : 'suspended' });
    toast(activating ? 'Le suivi du client est réactivé.' : 'Le suivi du client est suspendu.', { type: 'success' });
    await load({ silent: true });
  } catch (error) {
    toast(error.message || 'Mise à jour impossible.', { type: 'error' });
  } finally {
    busy = false;
  }
}

function taxCheckboxes(selectedCodes) {
  const selected = new Set(selectedCodes);
  return taxTypes
    .filter((tax) => tax.isActive)
    .map((tax) => `
      <label class="check-item">
        <input type="checkbox" name="taxCodes" value="${escapeHtml(tax.code)}" ${selected.has(tax.code) ? 'checked' : ''}>
        <span><strong>${escapeHtml(tax.code)}</strong> — ${escapeHtml(tax.label)}</span>
      </label>
    `).join('');
}

function openEditModal() {
  if (!data) return;
  const client = data.client;
  const selectedCodes = (client.taxTypes ?? []).filter((tax) => tax.isActive).map((tax) => tax.code);
  openModal({
    title: 'Modifier le client',
    subtitle: 'Modifiez les informations administratives et les taxes affectées.',
    size: 'lg',
    body: `
      <form id="edit-client-form" novalidate>
        <div class="form-grid">
          <div class="field">
            <label for="edit-name">Nom du client <span class="required">*</span></label>
            <input id="edit-name" name="name" type="text" maxlength="190" required value="${escapeHtml(client.name)}">
          </div>
          <div class="field">
            <label for="edit-registration">N° OBR / extranet <span class="required">*</span></label>
            <input id="edit-registration" name="registrationNumber" type="text" maxlength="64" required value="${escapeHtml(client.registrationNumber)}">
          </div>
          <div class="field">
            <label for="edit-registered">Date d’inscription</label>
            <input id="edit-registered" name="registeredAt" type="date" value="${escapeHtml(client.registeredAt)}" max="${todayIso()}">
          </div>
          <div class="field">
            <label for="edit-monitoring">Date de début du suivi</label>
            <input id="edit-monitoring" name="monitoringStartedAt" type="date" value="${escapeHtml(client.monitoringStartedAt || client.monitoringStartDate || client.registeredAt)}" max="${todayIso()}">
            <span class="field-hint">Les déclarations avant cette date ne sont pas générées automatiquement. Les obligations existantes sont conservées.</span>
          </div>
          <div class="field span-2" id="edit-monitoring-exception" hidden>
            <label class="check-item">
              <input type="checkbox" name="allowMonitoringBeforeRegistration" value="1" ${client.monitoringStartReason ? 'checked' : ''}>
              <span>Autoriser un début de suivi antérieur à l’inscription (exception documentée)</span>
            </label>
            <div style="margin-top:8px">
              <label for="edit-monitoring-reason" class="field-label">Motif de l’exception</label>
              <input id="edit-monitoring-reason" name="monitoringStartReason" maxlength="2000" value="${escapeHtml(client.monitoringStartReason || '')}" placeholder="Ex. Reprise d’un dossier historique documenté">
            </div>
          </div>
          <div class="field">
            <span class="field-label">Statut</span>
            <div class="note-box" style="padding:8px 10px">${clientStatusBadge(client.status)} <span class="tiny text-muted">utilisez l’action de la fiche pour changer le statut</span></div>
          </div>
          <div class="field span-2">
            <span class="field-label">Taxes affectées</span>
            <div class="check-grid">${taxCheckboxes(selectedCodes)}</div>
            <span class="field-hint">Décocher une taxe suspend son suivi sans supprimer les déclarations déjà enregistrées.</span>
          </div>
          <div class="field span-2">
            <label for="edit-notes">Notes internes</label>
            <textarea id="edit-notes" name="notes" maxlength="5000">${escapeHtml(client.notes ?? '')}</textarea>
          </div>
          <div class="field span-2">
            <label for="edit-reason">Motif de modification</label>
            <input id="edit-reason" name="reason" maxlength="2000" placeholder="Traçabilité (facultatif)">
          </div>
        </div>
      </form>
    `,
    footer: `
      <button type="button" class="btn btn-secondary" data-close>Annuler</button>
      <button type="submit" class="btn" form="edit-client-form" id="edit-client-submit">Enregistrer</button>
    `,
    onMount({ body, footer, close }) {
      const form = body.querySelector('#edit-client-form');
      const registeredInput = form.elements.registeredAt;
      const monitoringInput = form.elements.monitoringStartedAt;
      const exceptionField = form.querySelector('#edit-monitoring-exception');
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
        const submit = footer.querySelector('#edit-client-submit');
        const formData = new FormData(form);
        const payload = {
          name: String(formData.get('name') || '').trim(),
          registrationNumber: String(formData.get('registrationNumber') || '').trim(),
          registeredAt: formData.get('registeredAt') || client.registeredAt,
          monitoringStartedAt: formData.get('monitoringStartedAt') || client.monitoringStartedAt || client.registeredAt,
          allowMonitoringBeforeRegistration: formData.get('allowMonitoringBeforeRegistration') === '1',
          monitoringStartReason: String(formData.get('monitoringStartReason') || '').trim() || null,
          reason: String(formData.get('reason') || '').trim() || null,
          notes: String(formData.get('notes') || '').trim() || null,
          taxCodes: formData.getAll('taxCodes')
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
        setButtonLoading(submit, true);
        try {
          await api.patch(`/clients/${clientId}`, payload);
          close();
          toast('Le dossier client a été mis à jour.', { type: 'success' });
          await load({ silent: true });
        } catch (error) {
          if (error.details && typeof error.details === 'object') setFormErrors(form, error.details);
          toast(error.message || 'Mise à jour impossible.', { type: 'error' });
          setButtonLoading(submit, false);
        }
      });
    }
  });
}

function openBackfillModal() {
  if (!data) return;
  const client = data.client;
  if (client.status === 'suspended') {
    toast('Réactivez le suivi du client avant un rattrapage historique.', { type: 'warn' });
    return;
  }
  const activeTaxes = (client.taxTypes ?? []).filter((tax) => tax.isActive);
  const defaultFrom = client.registeredAt
    ? `${client.registeredAt.slice(0, 4)}-01-01`
    : todayIso();

  openModal({
    title: 'Rattrapage historique',
    subtitle: `${client.name} · action explicite, journalisée et limitée aux périodes manquantes.`,
    size: 'lg',
    body: `
      <div class="alert alert-warn mb-2">
        ${icon('warning', { size: 16 })}
        <div><strong>Aucune génération automatique.</strong> Vérifiez l’aperçu avant de confirmer. Les déclarations déjà présentes ne seront jamais dupliquées ni écrasées.</div>
      </div>
      <form id="backfill-form" novalidate>
        <div class="form-grid">
          <div class="field">
            <label for="bf-from">Du <span class="required">*</span></label>
            <input id="bf-from" name="from" type="date" value="${escapeHtml(defaultFrom)}" max="${todayIso()}" required>
          </div>
          <div class="field">
            <label for="bf-to">Au <span class="required">*</span></label>
            <input id="bf-to" name="to" type="date" value="${todayIso()}" max="${todayIso()}" required>
          </div>
          <div class="field span-2">
            <label for="bf-tax">Taxe concernée</label>
            <select id="bf-tax" name="taxTypeId">
              <option value="">Toutes les taxes actives</option>
              ${activeTaxes
                .map(
                  (tax) =>
                    `<option value="${tax.id}">${escapeHtml(tax.code)} — ${escapeHtml(tax.label)}</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="field span-2">
            <label for="bf-reason">Motif du rattrapage <span class="required">*</span></label>
            <textarea id="bf-reason" name="reason" rows="2" maxlength="2000" required placeholder="Ex. Régularisation demandée par le client…"></textarea>
          </div>
        </div>
        <div id="backfill-preview" class="mt-2"></div>
      </form>
    `,
    footer: `
      <button type="button" class="btn btn-secondary" id="backfill-preview-button">Prévisualiser</button>
      <button type="button" class="btn btn-secondary" data-close>Annuler</button>
      <button type="button" class="btn" id="backfill-submit" disabled>Confirmer le rattrapage</button>
    `,
    onMount({ body, footer, close }) {
      const form = body.querySelector('#backfill-form');
      const previewRoot = body.querySelector('#backfill-preview');
      const submit = footer.querySelector('#backfill-submit');
      let preview = null;

      const buildPreview = async () => {
        const from = form.elements.from.value;
        const to = form.elements.to.value;
        const taxTypeId = form.elements.taxTypeId.value;
        if (!from || !to) {
          toast('Renseignez la plage de rattrapage.', { type: 'error' });
          return;
        }
        const query = new URLSearchParams({ from, to });
        if (taxTypeId) query.set('taxTypeId', taxTypeId);
        previewRoot.innerHTML = loadingBlock('Recherche des périodes manquantes…');
        submit.disabled = true;
        try {
          preview = await api.get(`/clients/${clientId}/backfill/preview?${query.toString()}`);
          previewRoot.innerHTML = `
            <div class="alert alert-accent mb-2">${icon('calendar', {
              size: 16
            })}<div><strong>${preview.creatable} déclaration(s) créable(s)</strong> · ${preview.alreadyRecorded} déjà enregistrée(s).</div></div>
            ${
              preview.periods.length
                ? `<div class="table-wrap flush table-scroll"><table><thead><tr><th>Taxe</th><th>Période</th><th>Échéance</th><th>État</th></tr></thead><tbody>${preview.periods
                    .map(
                      (period) => `
                <tr>
                  <td><span class="chip">${escapeHtml(period.taxCode)}</span></td>
                  <td>${escapeHtml(period.periodLabel || period.periodKey)}</td>
                  <td class="mono tiny">${escapeHtml(formatShortDate(period.dueDate))}</td>
                  <td>${
                    period.alreadyRecorded
                      ? '<span class="badge badge-neutral">Déjà présente</span>'
                      : '<span class="badge badge-warn">À créer</span>'
                  }</td>
                </tr>
              `
                    )
                    .join('')}</tbody></table></div>`
                : '<p class="small text-muted mb-0">Aucune période officielle dans cette plage.</p>'
            }
          `;
          submit.disabled = preview.creatable === 0;
        } catch (error) {
          preview = null;
          submit.disabled = true;
          previewRoot.innerHTML = `<div class="alert alert-danger">${icon('warning', {
            size: 16
          })}<div>${escapeHtml(error.message || 'Prévisualisation impossible.')}</div></div>`;
        }
      };

      footer.querySelector('[data-close]').addEventListener('click', close);
      footer.querySelector('#backfill-preview-button').addEventListener('click', buildPreview);

      submit.addEventListener('click', async () => {
        if (!preview?.creatable) return;
        const reason = String(form.elements.reason.value || '').trim();
        if (!reason) {
          toast('Le motif du rattrapage est obligatoire.', { type: 'error' });
          return;
        }
        const confirmed = await confirmDialog({
          title: 'Confirmer le rattrapage historique',
          message: `${preview.creatable} déclaration(s) manquante(s) seront créées pour ${client.name}. Les déclarations existantes sont préservées.`,
          confirmLabel: 'Créer les déclarations',
          danger: false
        });
        if (!confirmed) return;
        setButtonLoading(submit, true, 'Rattrapage…');
        try {
          const result = await api.post(`/clients/${clientId}/backfill`, {
            from: form.elements.from.value,
            to: form.elements.to.value,
            taxTypeId: form.elements.taxTypeId.value
              ? Number(form.elements.taxTypeId.value)
              : null,
            confirm: true,
            reason
          });
          toast(`${result.created} déclaration(s) historique(s) créée(s).`, { type: 'success' });
          close();
          await load({ silent: true });
        } catch (error) {
          toast(error.message || 'Rattrapage impossible.', { type: 'error' });
          setButtonLoading(submit, false);
        }
      });
    }
  });
}

function openAddDeclarationModal() {
  if (!data) return;
  const taxes = activeTaxes();
  if (!taxes.length) {
    toast('Ce client n’a aucune taxe active. Modifiez sa fiche pour en affecter une.', { type: 'warn' });
    return;
  }

  openModal({
    title: 'Ajouter une déclaration',
    subtitle: `${data.client.name} · ${data.client.registrationNumber}`,
    body: `
      <form id="add-declaration-form" novalidate>
        <div class="form-grid">
          <div class="field">
            <label for="add-declaration-tax">Taxe <span class="required">*</span></label>
            <select id="add-declaration-tax" name="taxTypeId" required>
              <option value="">Choisir une taxe…</option>
              ${taxes.map((tax) => `<option value="${tax.id}">${escapeHtml(tax.code)} — ${escapeHtml(tax.label)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="add-declaration-period">Période <span class="required">*</span></label>
            <select id="add-declaration-period" name="periodKey" required disabled>
              <option value="">Sélectionnez d’abord une taxe</option>
            </select>
            <span class="field-hint" id="period-hint">Seules les périodes officielles non enregistrées sont proposées.</span>
          </div>
          <div class="field span-2">
            <label for="add-declaration-notes">Notes</label>
            <textarea id="add-declaration-notes" name="notes" maxlength="5000" placeholder="Référence de dépôt ou observation (facultatif)"></textarea>
          </div>
        </div>
      </form>
    `,
    footer: `
      <button type="button" class="btn btn-secondary" data-close>Annuler</button>
      <button type="submit" class="btn" form="add-declaration-form" id="add-declaration-submit" disabled>Ajouter</button>
    `,
    onMount({ body, footer, close }) {
      const form = body.querySelector('#add-declaration-form');
      const taxSelect = form.elements.taxTypeId;
      const periodSelect = form.elements.periodKey;
      const hint = body.querySelector('#period-hint');
      const submit = footer.querySelector('#add-declaration-submit');
      footer.querySelector('[data-close]').addEventListener('click', close);

      taxSelect.addEventListener('change', async () => {
        periodSelect.disabled = true;
        periodSelect.innerHTML = '<option value="">Chargement des périodes…</option>';
        submit.disabled = true;
        if (!taxSelect.value) {
          periodSelect.innerHTML = '<option value="">Sélectionnez d’abord une taxe</option>';
          return;
        }
        try {
          const periods = await api.get(`/declarations/available-periods?clientId=${clientId}&taxTypeId=${taxSelect.value}`);
          const available = periods.filter((period) => !period.alreadyRecorded);
          if (!available.length) {
            periodSelect.innerHTML = '<option value="">Toutes les périodes sont déjà enregistrées</option>';
            hint.textContent = 'Aucune période non enregistrée pour cette taxe.';
            return;
          }
          periodSelect.innerHTML = `<option value="">Choisir une période…</option>${available.map((period) => `<option value="${escapeHtml(period.periodKey)}">${escapeHtml(period.periodLabel)} — échéance ${escapeHtml(formatDate(period.dueDate, { short: true }))}</option>`).join('')}`;
          periodSelect.disabled = false;
          hint.textContent = `${available.length} période(s) disponible(s).`;
        } catch (error) {
          periodSelect.innerHTML = '<option value="">Périodes indisponibles</option>';
          hint.textContent = error.message || 'Impossible de charger les périodes.';
        }
      });

      periodSelect.addEventListener('change', () => {
        submit.disabled = !periodSelect.value;
      });

      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        setFormErrors(form, null);
        if (!taxSelect.value || !periodSelect.value) {
          setFormErrors(form, {
            ...(taxSelect.value ? {} : { taxTypeId: 'Choisissez une taxe.' }),
            ...(periodSelect.value ? {} : { periodKey: 'Choisissez une période.' })
          });
          return;
        }
        setButtonLoading(submit, true, 'Ajout…');
        try {
          await api.post('/declarations', {
            clientId,
            taxTypeId: Number(taxSelect.value),
            periodKey: periodSelect.value,
            notes: form.elements.notes.value.trim() || null
          });
          close();
          toast('La déclaration a été ajoutée au dossier.', { type: 'success' });
          await load({ silent: true });
        } catch (error) {
          if (error.details && typeof error.details === 'object') setFormErrors(form, error.details);
          toast(error.message || 'Ajout impossible.', { type: 'error' });
          setButtonLoading(submit, false);
        }
      });
    }
  });
}

(async function init() {
  const session = await initProtectedPage({
    active: 'clients',
    eyebrow: 'Clients',
    title: 'Fiche client',
    subtitle: 'Chargement du dossier…'
  });
  if (!session) return;
  currentUser = session.user;
  if (!Number.isInteger(clientId) || clientId < 1) {
    content.innerHTML = `<div class="card">${emptyState({ title: 'Client introuvable', message: 'Le lien ne contient pas d’identifiant valide.', action: '<a class="btn btn-secondary btn-sm" href="/pages/clients.html">Retour aux clients</a>', iconName: 'warning' })}</div>`;
    return;
  }
  try {
    taxTypes = await api.get('/tax-types');
  } catch {
    taxTypes = [];
  }
  await load();
})();
