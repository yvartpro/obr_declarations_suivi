import { api } from '../api.js';
import { icon } from './icons.js';
import {
  daysLate,
  escapeHtml,
  formatDate,
  statusBadge,
  STATUS_LABELS,
  todayIso
} from '../format.js';
import { openModal, setButtonLoading, setFormErrors, toast } from '../ui.js';

export function openDeclarationDialog({ declaration, onUpdated = null }) {
  const late = declaration.status !== 'declare_paye' ? daysLate(declaration.dueDate) : 0;
  const modal = openModal({
    title: 'Détail de la déclaration',
    subtitle: `${declaration.client?.name ?? ''} — ${declaration.taxType?.label ?? ''}`,
    size: 'lg',
    body: `
      <div class="split-2 mb-2">
        <div class="note-box">
          <p class="tiny text-muted">Période</p>
          <strong>${escapeHtml(declaration.periodLabel)}</strong>
          <p class="small text-muted mt-1">Échéance : ${escapeHtml(formatDate(declaration.dueDate))}</p>
          ${late ? `<p class="small text-danger mb-0">${late} jour${late > 1 ? 's' : ''} de retard</p>` : ''}
        </div>
        <div class="note-box">
          <p class="tiny text-muted">Statut actuel</p>
          ${statusBadge(declaration.status)}
          <p class="small text-muted mt-1">Déclaration et paiement sont suivis séparément.</p>
        </div>
      </div>
      <form id="declaration-form" novalidate>
        <div class="form-grid">
          <div class="field">
            <label for="declaration-status">Statut <span class="required">*</span></label>
            <select id="declaration-status" name="status">
              ${Object.entries(STATUS_LABELS).map(([value, label]) => `<option value="${value}" ${declaration.status === value ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="declaration-paid">Date de paiement</label>
            <input id="declaration-paid" name="paidAt" type="date" value="${escapeHtml(declaration.paidAt ?? '')}" max="${todayIso()}">
          </div>
          <div class="field">
            <label for="declaration-declared">Date de déclaration</label>
            <input id="declaration-declared" name="declaredAt" type="date" value="${escapeHtml(declaration.declaredAt ?? '')}" max="${todayIso()}">
          </div>
          <div class="field">
            <span class="field-label"> référence</span>
            <div class="note-box" style="padding:8px 10px">
              <span class="tiny text-muted">${icon('lock', { size: 13 })} Les dates sont contrôlées par le serveur.</span>
            </div>
          </div>
          <div class="field span-2">
            <label for="declaration-notes">Notes internes</label>
            <textarea id="declaration-notes" name="notes" maxlength="5000" placeholder="Référence de dépôt, observation, pièce manquante…">${escapeHtml(declaration.notes ?? '')}</textarea>
          </div>
        </div>
      </form>
    `,
    footer: `
      <button type="button" class="btn btn-secondary" data-close>Annuler</button>
      <button type="submit" class="btn" form="declaration-form" id="declaration-save">Enregistrer</button>
    `,
    onMount({ body, footer, close }) {
      const form = body.querySelector('#declaration-form');
      const status = form.elements.status;
      const declaredAt = form.elements.declaredAt;
      const paidAt = form.elements.paidAt;

      const syncDates = () => {
        const value = status.value;
        const canDeclare = value !== 'a_faire';
        const canPay = value === 'declare_paye';
        declaredAt.disabled = !canDeclare;
        paidAt.disabled = !canPay;
        if (!canDeclare) declaredAt.value = '';
        else if (!declaredAt.value) declaredAt.value = todayIso();
        if (!canPay) paidAt.value = '';
        else if (!paidAt.value) paidAt.value = todayIso();
      };

      status.addEventListener('change', syncDates);
      syncDates();
      footer.querySelector('[data-close]').addEventListener('click', close);

      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        setFormErrors(form, null);
        const submit = footer.querySelector('#declaration-save');
        const payload = {
          status: status.value,
          declaredAt: status.value === 'a_faire' ? null : declaredAt.value || todayIso(),
          paidAt: status.value === 'declare_paye' ? paidAt.value || todayIso() : null,
          notes: form.elements.notes.value.trim() || null
        };
        setButtonLoading(submit, true);
        try {
          const updated = await api.patch(`/declarations/${declaration.id}/status`, payload);
          close();
          toast('La déclaration a été mise à jour.', { type: 'success' });
          onUpdated?.(updated);
        } catch (error) {
          if (error.details && typeof error.details === 'object') setFormErrors(form, error.details);
          toast(error.message || 'Mise à jour impossible.', { type: 'error' });
          setButtonLoading(submit, false);
        }
      });
    }
  });
  return modal;
}
