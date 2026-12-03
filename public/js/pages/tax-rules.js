import { api } from '../api.js';
import { initProtectedPage } from '../layout.js';
import { icon } from '../components/icons.js';
import {
  escapeHtml,
  FREQUENCY_LABELS,
  VERIFICATION_BADGES,
  VERIFICATION_LABELS
} from '../format.js';
import { debounce, emptyState, loadingBlock, openModal, toast } from '../ui.js';

const content = document.getElementById('rules-content');
const searchInput = document.getElementById('rules-search');
const verificationSelect = document.getElementById('rules-verification');
const frequencySelect = document.getElementById('rules-frequency');
const resetButton = document.getElementById('rules-reset');

const state = { q: '', verification: '', frequency: '' };
let data = null;

document.getElementById('rules-search-icon').innerHTML = icon('search', { size: 15 });

function ruleMatches(rule) {
  if (state.verification && rule.verificationStatus !== state.verification) return false;
  if (state.frequency && rule.frequency !== state.frequency) return false;
  if (!state.q) return true;
  const haystack = [rule.code, rule.label, rule.deadlineSummary, rule.notes, rule.description]
    .join(' ')
    .toLocaleLowerCase('fr');
  return haystack.includes(state.q.toLocaleLowerCase('fr'));
}

function sourceItem(source) {
  return `
    <div class="source-item">
      ${icon('external', { size: 15 })}
      <div>
        <strong><a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.label)}</a></strong>
        <span>${escapeHtml(source.url)}</span>
      </div>
    </div>
  `;
}

function summaryCards() {
  const rules = data.rules;
  const confirmed = rules.filter((rule) => rule.verificationStatus === 'confirmed').length;
  const uncertain = rules.length - confirmed;
  const unscheduled = rules.filter((rule) => !rule.scheduled).length;
  return `
    <div class="kpi-grid">
      <article class="kpi">
        <span class="kpi-label">Règles fiscales</span>
        <div class="kpi-value">${rules.length}</div>
        <div class="kpi-meta">${rules.filter((rule) => rule.scheduled).length} planifiée(s)</div>
        <span class="kpi-icon">${icon('rules', { size: 16 })}</span>
      </article>
      <article class="kpi">
        <span class="kpi-label">Confirmées</span>
        <div class="kpi-value ok">${confirmed}</div>
        <div class="kpi-meta">source officielle identifiée</div>
        <span class="kpi-icon ok">${icon('check', { size: 16 })}</span>
      </article>
      <article class="kpi">
        <span class="kpi-label">À confirmer</span>
        <div class="kpi-value ${uncertain ? 'warn' : 'ok'}">${uncertain}</div>
        <div class="kpi-meta">hypothèse(s) ou vérification</div>
        <span class="kpi-icon warn">${icon('warning', { size: 16 })}</span>
      </article>
      <article class="kpi">
        <span class="kpi-label">Hors échéancier</span>
        <div class="kpi-value ${unscheduled ? 'danger' : ''}">${unscheduled}</div>
        <div class="kpi-meta">sans date annuelle confirmée</div>
        <span class="kpi-icon ${unscheduled ? 'danger' : ''}">${icon('calendar', { size: 16 })}</span>
      </article>
    </div>
  `;
}

function rulesTable(rules) {
  if (!rules.length) {
    return emptyState({
      title: 'Aucune règle trouvée',
      message: 'Ajustez la recherche ou les filtres de vérification et de périodicité.',
      iconName: 'rules'
    });
  }
  return `
    <div class="table-wrap flush">
      <table>
        <thead><tr><th>Taxe</th><th>Périodicité</th><th>Échéance</th><th>Vérification</th><th>Clients</th><th>Source</th><th></th></tr></thead>
        <tbody>
          ${rules.map((rule) => `
            <tr>
              <td>
                <span class="cell-title">${escapeHtml(rule.code)}</span>
                <span class="cell-sub">${escapeHtml(rule.label)}</span>
              </td>
              <td><span class="badge badge-neutral">${escapeHtml(FREQUENCY_LABELS[rule.frequency] ?? rule.frequency)}</span></td>
              <td>
                <span class="rule-deadline">${escapeHtml(rule.deadlineSummary)}</span>
                ${rule.notes ? `<span class="rule-notes">${escapeHtml(rule.notes)}</span>` : ''}
              </td>
              <td>
                <span class="badge ${VERIFICATION_BADGES[rule.verificationStatus] ?? 'badge-neutral'}">${escapeHtml(VERIFICATION_LABELS[rule.verificationStatus] ?? rule.verificationStatus)}</span>
                ${rule.scheduled ? '' : '<span class="cell-sub text-muted">non planifié</span>'}
              </td>
              <td class="mono">${rule.clientCount}</td>
              <td><a class="btn btn-ghost btn-sm" href="${escapeHtml(rule.sourceUrl)}" target="_blank" rel="noopener noreferrer" aria-label="Source officielle pour ${escapeHtml(rule.code)}">${icon('external', { size: 14 })} OBR</a></td>
              <td class="actions"><button type="button" class="btn btn-secondary btn-sm" data-rule="${rule.id}">Détails</button></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function verificationPanel() {
  const required = data.requiredVerification ?? [];
  return `
    <div class="card">
      <div class="card-header">
        <div><h2>Points à vérifier</h2><p>Règles non confirmées, conservées telles quelles.</p></div>
      </div>
      <div class="card-body">
        ${required.length ? required.map((rule) => `
          <div class="verification-item">
            <strong>${escapeHtml(rule.code)} <span class="badge ${VERIFICATION_BADGES[rule.status] ?? 'badge-neutral'}">${escapeHtml(VERIFICATION_LABELS[rule.status] ?? rule.status)}</span></strong>
            <p>${escapeHtml(rule.note || 'Aucune précision complémentaire.')}</p>
          </div>
        `).join('') : '<p class="small text-muted mb-0">Toutes les règles sont confirmées.</p>'}
      </div>
    </div>
  `;
}

function sourcesPanel() {
  return `
    <div class="card section-gap" id="sources">
      <div class="card-header"><div><h2>Sources officielles</h2><p>Liens conservés depuis l’application d’origine.</p></div></div>
      <div class="card-body">
        <div class="source-list">${data.sources.map(sourceItem).join('')}</div>
      </div>
    </div>
  `;
}

function generalNotes() {
  return `
    <div class="card section-gap">
      <div class="card-header"><div><h2>Notes générales</h2><p>Rappels applicables à la déclaration et au paiement.</p></div></div>
      <div class="card-body">
        <ul class="general-notes">${data.generalNotes.map((note) => `<li>${escapeHtml(note)}</li>`).join('')}</ul>
      </div>
    </div>
  `;
}

function render() {
  const filtered = data.rules.filter(ruleMatches);
  content.innerHTML = `
    ${summaryCards()}
    <div class="rules-layout">
      <div class="card">
        <div class="card-header">
          <div><h2>Règles et échéances</h2><p>${filtered.length} règle(s) affichée(s) sur ${data.rules.length}. Les hypothèses restent signalées.</p></div>
          <a class="btn btn-secondary btn-sm" href="#sources">Voir les sources</a>
        </div>
        ${rulesTable(filtered)}
      </div>
      <div class="stack">
        ${verificationPanel()}
        ${sourcesPanel()}
        ${generalNotes()}
      </div>
    </div>
  `;

  content.querySelectorAll('[data-rule]').forEach((button) => {
    button.addEventListener('click', () => {
      const rule = data.rules.find((item) => item.id === Number(button.dataset.rule));
      if (rule) openRuleDetails(rule);
    });
  });
}

function openRuleDetails(rule) {
  openModal({
    title: `${rule.code} — ${rule.label}`,
    subtitle: FREQUENCY_LABELS[rule.frequency] ?? rule.frequency,
    size: 'lg',
    body: `
      <div class="split-2 mb-2">
        <div class="note-box">
          <p class="tiny text-muted">Échéance</p>
          <strong>${escapeHtml(rule.deadlineSummary)}</strong>
          <p class="small text-muted mt-1">${rule.scheduled ? 'Incluse dans l’échéancier généré.' : 'Hors échéancier : aucune date limite confirmée.'}</p>
        </div>
        <div class="note-box">
          <p class="tiny text-muted">Vérification</p>
          <span class="badge ${VERIFICATION_BADGES[rule.verificationStatus] ?? 'badge-neutral'}">${escapeHtml(rule.verificationLabel)}</span>
          <p class="small text-muted mt-1">${rule.clientCount} client(s) actif(s) avec cette taxe.</p>
        </div>
      </div>
      <div class="field mb-2">
        <span class="field-label">Description</span>
        <p class="small text-muted mb-0">${escapeHtml(rule.description)}</p>
      </div>
      ${rule.notes ? `<div class="alert alert-warn mb-2">${icon('warning', { size: 16 })}<div><strong>Note de vérification.</strong> ${escapeHtml(rule.notes)}</div></div>` : ''}
      <div class="info-list">
        <div class="info-row"><span>Paiement distinct</span><span>${rule.paymentRequired ? 'Oui, le paiement est suivi séparément.' : 'Non applicable.'}</span></div>
        <div class="info-row"><span>Planification</span><span>${rule.scheduled ? 'Échéances générées automatiquement.' : 'Aucune échéance générée.'}</span></div>
        <div class="info-row"><span>Source</span><span><a href="${escapeHtml(rule.sourceUrl)}" target="_blank" rel="noopener noreferrer">Consulter l’OBR ${icon('external', { size: 12 })}</a></span></div>
      </div>
    `,
    footer: `<button type="button" class="btn btn-secondary" data-close>Fermer</button>`,
    onMount({ footer, close }) {
      footer.querySelector('[data-close]').addEventListener('click', close);
    }
  });
}

function refresh() {
  if (data) render();
}

searchInput.addEventListener('input', debounce(() => {
  state.q = searchInput.value.trim();
  refresh();
}, 220));

verificationSelect.addEventListener('change', () => {
  state.verification = verificationSelect.value;
  refresh();
});

frequencySelect.addEventListener('change', () => {
  state.frequency = frequencySelect.value;
  refresh();
});

resetButton.addEventListener('click', () => {
  state.q = '';
  state.verification = '';
  state.frequency = '';
  searchInput.value = '';
  verificationSelect.value = '';
  frequencySelect.value = '';
  refresh();
});

(async function init() {
  const session = await initProtectedPage({
    active: 'taxRules',
    eyebrow: 'Références',
    title: 'Règles fiscales',
    subtitle: 'Catalogue des taxes, échéances, hypothèses et sources officielles conservées.',
    actions: [
      { label: 'Calendrier fiscal', href: '/pages/calendar.html', icon: 'calendar', variant: 'secondary' },
      { label: 'Signaler une vérification', href: '#sources', icon: 'external' }
    ]
  });
  if (!session) return;

  try {
    data = await api.get('/tax-rules');
    render();
  } catch (error) {
    content.innerHTML = `<div class="card">${emptyState({
      title: 'Règles indisponibles',
      message: error.message || 'Impossible de charger le catalogue fiscal.',
      action: '<button type="button" class="btn btn-secondary btn-sm" id="retry-rules">Réessayer</button>',
      iconName: 'warning'
    })}</div>`;
    document.getElementById('retry-rules')?.addEventListener('click', () => window.location.reload());
    toast(error.message || 'Chargement impossible.', { type: 'error' });
  }
})();
