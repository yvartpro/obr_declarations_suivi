import { api } from '../api.js';
import { initProtectedPage } from '../layout.js';
import { icon } from '../components/icons.js';
import {
  escapeHtml,
  formatDate,
  formatShortDate,
  monthShort,
  pluralize,
  todayIso
} from '../format.js';
import { emptyState, loadingBlock, scrollToTop, toast } from '../ui.js';

const content = document.getElementById('reports-content');
const yearSelect = document.getElementById('report-year');
const scopeSelect = document.getElementById('report-scope');
const periodLabel = document.getElementById('report-period');

const currentYear = Number(todayIso().slice(0, 4));
const params = new URLSearchParams(window.location.search);
const state = {
  year: Number(params.get('year')) || currentYear,
  scope: params.get('scope') === 'year' ? 'year' : 'monitored'
};
let report = null;
let availableYears = [currentYear];

function exportReport(type) {
  const query = new URLSearchParams({ year: String(state.year), scope: state.scope });
  api.download(`/reports/export/${type}?${query.toString()}`)
    .then(() => toast('L’export CSV a été téléchargé.', { type: 'success' }))
    .catch((error) => toast(error.message || 'Export impossible.', { type: 'error' }));
}

function cardHeader(title, subtitle, action = '') {
  return `
    <div class="card-header">
      <div><h2>${escapeHtml(title)}</h2>${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}</div>
      ${action}
    </div>
  `;
}

function kpis(totals) {
  return `
    <div class="kpi-grid">
      <article class="kpi">
        <span class="kpi-label">Déclarations</span>
        <div class="kpi-value">${totals.total}</div>
        <div class="kpi-meta">${pluralize(totals.todo, 'dossier à faire')}</div>
        <span class="kpi-icon">${icon('declarations', { size: 16 })}</span>
      </article>
      <article class="kpi">
        <span class="kpi-label">En retard</span>
        <div class="kpi-value ${totals.overdue ? 'danger' : 'ok'}">${totals.overdue}</div>
        <div class="kpi-meta">${totals.overdue ? 'à traiter en priorité' : 'aucun retard constaté'}</div>
        <span class="kpi-icon ${totals.overdue ? 'danger' : 'ok'}">${icon('warning', { size: 16 })}</span>
      </article>
      <article class="kpi">
        <span class="kpi-label">Payées</span>
        <div class="kpi-value ok">${totals.paid}</div>
        <div class="kpi-meta">${pluralize(totals.declared, 'déclarée non payée')}</div>
        <span class="kpi-icon ok">${icon('check', { size: 16 })}</span>
      </article>
      <article class="kpi">
        <span class="kpi-label">Taux de clôture</span>
        <div class="kpi-value ${totals.completionRate >= 75 ? 'ok' : ''}">${totals.completionRate}%</div>
        <div class="kpi-meta">${totals.activeClients} client(s) actif(s)</div>
        <span class="kpi-icon ${totals.completionRate >= 75 ? 'ok' : ''}">${icon('reports', { size: 16 })}</span>
      </article>
    </div>
  `;
}

function monthlyChart(monthly) {
  if (!monthly?.length) return '';
  const max = Math.max(...monthly.map((month) => month.total), 1);
  return `
    <div class="card">
      ${cardHeader('Volume mensuel', `Déclarations échues par mois en ${report.year}.`)}
      <div class="card-body">
        <div class="bar-chart" role="img" aria-label="Volume mensuel des déclarations en ${report.year}">
          ${monthly.map((month) => {
            const height = month.total ? Math.max(3, Math.round((month.total / max) * 100)) : 2;
            const tone = month.overdue ? 'warn' : month.total && month.paid === month.total ? 'ok' : '';
            return `
              <div class="bar-col" title="${escapeHtml(`${month.label} : ${month.total} déclaration(s), ${month.paid} payée(s), ${month.todo} à faire, ${month.overdue} en retard`)}">
                <div class="bar-track"><div class="bar-fill ${tone}" style="height:${height}%"></div></div>
                <span class="bar-label">${escapeHtml(monthShort(month.month - 1))}</span>
              </div>
            `;
          }).join('')}
        </div>
        <div class="report-legend">
          <span class="legend-item"><span class="legend-swatch"></span>Déclarations échues</span>
          <span class="legend-item"><span class="legend-swatch warn"></span>Mois avec retard</span>
          <span class="legend-item"><span class="legend-swatch ok"></span>Mois entièrement soldé</span>
        </div>
      </div>
    </div>
  `;
}

function byTaxTable(rows) {
  const visible = rows.filter((row) => row.total > 0).sort((a, b) => b.total - a.total);
  if (!visible.length) {
    return `<div class="card">${cardHeader('Répartition par taxe', 'Aucune déclaration sur la période.')}${emptyState({
      title: 'Aucune donnée',
      message: 'Les déclarations de cette période ne sont pas encore générées.',
      iconName: 'reports'
    })}</div>`;
  }
  return `
    <div class="card">
      ${cardHeader('Répartition par taxe', 'Volume, retards et taux de clôture.')}
      <div class="table-wrap flush">
        <table>
          <thead><tr><th>Taxe</th><th>Total</th><th>À faire</th><th>En retard</th><th>Payées</th><th>Taux</th></tr></thead>
          <tbody>
            ${visible.map((row) => `
              <tr>
                <td><span class="chip">${escapeHtml(row.code)}</span><span class="cell-sub">${escapeHtml(row.label)}</span></td>
                <td class="mono">${row.total}</td>
                <td class="mono">${row.todo}</td>
                <td class="mono ${row.overdue ? 'text-danger' : ''}">${row.overdue}</td>
                <td class="mono">${row.paid}</td>
                <td>
                  <div class="progress-inline">
                    <div class="progress"><span class="${row.rate >= 75 ? 'ok' : row.rate >= 40 ? '' : 'warn'}" style="width:${Math.min(100, row.rate)}%"></span></div>
                    <span class="mono">${row.rate}%</span>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function clientsTable(rows) {
  const visible = rows.filter((row) => row.total > 0).sort((a, b) => b.overdue - a.overdue || b.total - a.total || a.name.localeCompare(b.name, 'fr'));
  if (!visible.length) {
    return `<div class="card">${cardHeader('Détail par client', 'Aucune déclaration sur la période.')}${emptyState({
      title: 'Aucun client concerné',
      message: 'Aucun dossier client ne présente de déclaration sur cette période.',
      iconName: 'clients'
    })}</div>`;
  }
  return `
    <div class="card">
      ${cardHeader('Détail par client', `${visible.length} client(s) avec au moins une déclaration sur la période.`)}
      <div class="table-wrap flush table-scroll">
        <table>
          <thead><tr><th>Client</th><th>Statut</th><th>Total</th><th>À faire</th><th>En retard</th><th>Payées</th><th>Taux</th></tr></thead>
          <tbody>
            ${visible.map((row) => `
              <tr class="${row.overdue ? 'row-overdue' : ''}">
                <td>
                  <a class="table-link" href="/pages/client-details.html?id=${row.id}">${escapeHtml(row.name)}</a>
                  <span class="cell-sub mono">${escapeHtml(row.registrationNumber)}</span>
                </td>
                <td><span class="badge ${row.status === 'active' ? 'badge-ok' : 'badge-warn'}">${escapeHtml(row.statusLabel)}</span></td>
                <td class="mono">${row.total}</td>
                <td class="mono">${row.todo}</td>
                <td class="mono ${row.overdue ? 'text-danger' : ''}">${row.overdue}</td>
                <td class="mono">${row.paid}</td>
                <td>
                  <div class="progress-inline">
                    <div class="progress"><span class="${row.rate >= 75 ? 'ok' : row.rate >= 40 ? '' : 'warn'}" style="width:${Math.min(100, row.rate)}%"></span></div>
                    <span class="mono">${row.rate}%</span>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function exportCard() {
  const exports = [
    { type: 'clients', label: 'Synthèse clients', hint: 'Volume et taux par client' },
    { type: 'by-tax', label: 'Synthèse par taxe', hint: 'Volume et taux par taxe' },
    { type: 'outstanding', label: 'Dossiers ouverts', hint: 'Déclarations non payées' },
    { type: 'overdue', label: 'Retards', hint: 'Échéances dépassées' },
    { type: 'completed', label: 'Dossiers payés', hint: 'Déclarations clôturées' }
  ];
  return `
    <div class="card">
      ${cardHeader('Exports CSV', 'Séparateur point-virgule, encodage UTF-8.')}
      <div class="card-body">
        <div class="export-list">
          ${exports.map((entry) => `
            <div class="export-row">
              <div><strong>${escapeHtml(entry.label)}</strong><span>${escapeHtml(entry.hint)}</span></div>
              <button type="button" class="btn btn-secondary btn-sm" data-export="${entry.type}" aria-label="Exporter ${escapeHtml(entry.label)}">${icon('download', { size: 14 })} CSV</button>
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;
}

function distributionCard(totals) {
  const rows = [
    { label: 'À faire', value: totals.todo, tone: 'warn' },
    { label: 'Déclarées', value: totals.declared, tone: '' },
    { label: 'Payées', value: totals.paid, tone: 'ok' },
    { label: 'En retard', value: totals.overdue, tone: 'danger' }
  ];
  return `
    <div class="card">
      ${cardHeader('Statuts', 'Répartition des déclarations de la période.')}
      <div class="card-body">
        <div class="distribution">
          ${rows.map((row) => {
            const width = totals.total ? Math.round((row.value / totals.total) * 100) : 0;
            return `
              <div class="distribution-row">
                <span>${escapeHtml(row.label)}</span>
                <div class="progress"><span class="${row.tone}" style="width:${width}%"></span></div>
                <strong>${row.value}</strong>
              </div>
            `;
          }).join('')}
        </div>
        <hr class="divider">
        <div class="alert alert-accent">
          ${icon('reports', { size: 16 })}
          <div>Période analysée : <strong>${escapeHtml(formatDate(report.from, { short: true }))}</strong> au <strong>${escapeHtml(formatDate(report.to, { short: true }))}</strong>.</div>
        </div>
      </div>
    </div>
  `;
}

function overviewCard(report) {
  const outstanding = (report.outstanding ?? []).slice(0, 5);
  return `
    <div class="card">
      ${cardHeader('Dossiers à traiter', 'Les cinq échéances ouvertes les plus proches.', '<a class="btn btn-secondary btn-sm" href="/pages/declarations.html?status=a_faire&sort=due_asc">Tout voir</a>')}
      ${outstanding.length ? `<div class="list">${outstanding.map((item) => {
        const late = item.daysLate > 0;
        return `
          <div class="list-row ${late ? 'row-overdue' : ''}">
            <span class="list-date" aria-hidden="true"><span class="d">${Number(item.dueDate.slice(8, 10))}</span><span class="m">${escapeHtml(monthShort(Number(item.dueDate.slice(5, 7)) - 1))}</span></span>
            <div class="list-main">
              <a class="list-title" href="/pages/client-details.html?id=${item.client.id}">${escapeHtml(item.client.name)}</a>
              <span class="list-sub"><span class="chip chip-muted">${escapeHtml(item.taxType.code)}</span><span>${escapeHtml(item.periodLabel)}</span><span>·</span><span>${escapeHtml(formatShortDate(item.dueDate))}</span></span>
            </div>
            <div class="list-meta"><span class="badge ${late ? 'badge-danger' : 'badge-warn'}">${late ? `${item.daysLate} j de retard` : 'à faire'}</span></div>
          </div>
        `;
      }).join('')}</div>` : emptyState({ title: 'Aucun dossier ouvert', message: 'Toutes les déclarations de la période sont payées.', iconName: 'check' })}
    </div>
  `;
}

function render(data) {
  report = data;
  periodLabel.textContent = `Période : ${formatDate(data.from, { short: true })} → ${formatDate(data.to, { short: true })}`;
  content.innerHTML = `
    ${kpis(data.totals)}
    <div class="report-layout">
      <div class="stack">
        ${monthlyChart(data.monthly)}
        ${byTaxTable(data.byTax)}
        ${clientsTable(data.clients)}
      </div>
      <div class="stack">
        ${distributionCard(data.totals)}
        ${exportCard()}
        ${overviewCard(data)}
        <div class="alert alert-warn">
          ${icon('warning', { size: 17 })}
          <div>Les rapports portent uniquement sur les déclarations générées ou saisies. L’impôt foncier (IF), sans échéance confirmée, reste hors échéancier.</div>
        </div>
      </div>
    </div>
  `;

  content.querySelectorAll('[data-export]').forEach((button) => {
    button.addEventListener('click', () => exportReport(button.dataset.export));
  });
}

function updateUrl() {
  const url = new URL(window.location.href);
  if (state.year === currentYear) url.searchParams.delete('year');
  else url.searchParams.set('year', String(state.year));
  if (state.scope === 'monitored') url.searchParams.delete('scope');
  else url.searchParams.set('scope', state.scope);
  window.history.replaceState({}, '', url.pathname + (url.search || ''));
}

async function load() {
  content.innerHTML = loadingBlock('Construction du rapport…');
  updateUrl();
  try {
    const data = await api.get(`/reports/summary?year=${state.year}&scope=${state.scope}`);
    render(data);
  } catch (error) {
    content.innerHTML = `<div class="card">${emptyState({
      title: 'Rapport indisponible',
      message: error.message || 'Impossible de charger les rapports.',
      action: '<button type="button" class="btn btn-secondary btn-sm" id="retry-reports">Réessayer</button>',
      iconName: 'warning'
    })}</div>`;
    document.getElementById('retry-reports')?.addEventListener('click', () => load());
    toast(error.message || 'Chargement impossible.', { type: 'error' });
  }
}

function fillYears(years) {
  availableYears = [...new Set([...years, currentYear, state.year])].sort((a, b) => b - a);
  yearSelect.innerHTML = availableYears.map((year) => `<option value="${year}">${year}</option>`).join('');
  yearSelect.value = String(state.year);
}

async function loadSettings() {
  try {
    const settings = await api.get('/settings');
    fillYears(settings.scheduleYears ?? []);
  } catch {
    fillYears([]);
  }
}

yearSelect.addEventListener('change', () => {
  state.year = Number(yearSelect.value);
  scrollToTop();
  load();
});

scopeSelect.addEventListener('change', () => {
  state.scope = scopeSelect.value;
  scrollToTop();
  load();
});

(async function init() {
  const session = await initProtectedPage({
    active: 'reports',
    eyebrow: 'Analyse',
    title: 'Rapports',
    subtitle: 'Synthèse des volumes, retards et taux de clôture par taxe et par client.',
    actions: [
      { label: 'Exporter les retards', icon: 'download', variant: 'secondary', onClick: () => exportReport('overdue') },
      { label: 'Voir les déclarations', href: '/pages/declarations.html', icon: 'declarations' }
    ]
  });
  if (!session) return;
  scopeSelect.value = state.scope;
  await loadSettings();
  await load();
})();
