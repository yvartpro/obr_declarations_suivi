import { api } from '../api.js';
import { initProtectedPage } from '../layout.js';
import { icon } from '../components/icons.js';
import {
  escapeHtml,
  formatDate,
  formatDateTime,
  monthShort,
  relativeDay,
  relativeDayClass,
  statusBadge,
  todayIso
} from '../format.js';
import { emptyState, toast } from '../ui.js';

const content = document.getElementById('dashboard-content');

function cardHeader(title, subtitle, link = '') {
  return `
    <div class="card-header">
      <div><h2>${escapeHtml(title)}</h2>${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}</div>
      ${link}
    </div>
  `;
}

function upcomingRows(items) {
  if (!items.length) {
    return emptyState({
      title: 'Aucune échéance ouverte',
      message: 'Toutes les déclarations de la période suivie sont soldées.',
      iconName: 'check'
    });
  }
  return `<div class="list">${items.map((item) => {
    const [year, month, day] = item.dueDate.split('-');
    const late = relativeDayClass(item.dueDate) === 'danger';
    return `
      <div class="list-row ${late ? 'row-overdue' : ''}">
        <span class="list-date" aria-hidden="true"><span class="d">${Number(day)}</span><span class="m">${monthShort(Number(month) - 1)}</span></span>
        <div class="list-main">
          <a class="list-title" href="/pages/client-details.html?id=${item.client.id}">${escapeHtml(item.client.name)}</a>
          <span class="list-sub">
            <span class="chip chip-muted">${escapeHtml(item.taxType.code)}</span>
            <span>${escapeHtml(item.periodLabel)}</span>
            <span>·</span>
            <span>${escapeHtml(formatDate(item.dueDate, { short: true }))}</span>
          </span>
        </div>
        <div class="list-meta">
          ${statusBadge(item.status)}
          <span class="small ${late ? 'text-danger' : 'text-muted'}">${escapeHtml(relativeDay(item.dueDate))}</span>
        </div>
      </div>
    `;
  }).join('')}</div>`;
}

function monthlyChart(report) {
  if (!report?.monthly?.length) return '';
  const max = Math.max(...report.monthly.map((month) => month.total), 1);
  return `
    <div class="card section-gap">
      ${cardHeader('Volume mensuel', `Déclarations échues en ${report.year}, par mois de suivi.`)}
      <div class="card-body">
        <div class="bar-chart" role="img" aria-label="Volume mensuel des déclarations en ${report.year}">
          ${report.monthly.map((month) => {
            const height = month.total ? Math.max(3, Math.round((month.total / max) * 100)) : 2;
            const tone = month.overdue ? 'warn' : month.paid === month.total && month.total ? 'ok' : '';
            return `
              <div class="bar-col" title="${escapeHtml(month.label)} : ${month.total} déclaration(s), ${month.overdue} en retard">
                <div class="bar-track"><div class="bar-fill ${tone}" style="height:${height}%"></div></div>
                <span class="bar-label">${escapeHtml(month.label.slice(0, 3))}</span>
              </div>
            `;
          }).join('')}
        </div>
        <div class="bar-legend">
          <span class="legend-item"><span class="legend-swatch"></span>À faire / déclaré</span>
          <span class="legend-item"><span class="legend-swatch warn"></span>Mois avec retard</span>
          <span class="legend-item"><span class="legend-swatch ok"></span>Mois entièrement soldé</span>
        </div>
      </div>
    </div>
  `;
}

function portfolioCard(data, report) {
  const completion = report?.totals?.completionRate ?? (data.counts.totalDeclarations
    ? Math.round((data.counts.paid / data.counts.totalDeclarations) * 1000) / 10
    : 0);
  return `
    <div class="card">
      ${cardHeader('État du portefeuille', 'Déclarations depuis le début du suivi.')}
      <div class="card-body">
        <div class="progress-row mb-2">
          <div class="flex-between"><span><strong>${completion}%</strong> clôturé</span><span>${data.counts.paid} / ${data.counts.totalDeclarations}</span></div>
          <div class="progress"><span class="${completion >= 75 ? 'ok' : completion >= 40 ? '' : 'warn'}" style="width:${Math.min(100, completion)}%"></span></div>
        </div>
        <div class="stat-list">
          <div class="stat-list-row"><span class="name">À faire</span><span class="value">${data.counts.a_faire}</span></div>
          <div class="stat-list-row"><span class="name">Déclarées, non payées</span><span class="value">${data.counts.declare}</span></div>
          <div class="stat-list-row"><span class="name">Déclarées et payées</span><span class="value">${data.counts.declare_paye}</span></div>
        </div>
        <hr class="divider">
        <div class="split-2">
          <div><span class="tiny text-muted">Clients actifs</span><div class="mono" style="font-size:1.071rem;font-weight:600">${data.counts.activeClients} / ${data.counts.totalClients}</div></div>
          <div><span class="tiny text-muted">Suivi suspendu</span><div class="mono" style="font-size:1.071rem;font-weight:600">${data.counts.suspendedClients}</div></div>
        </div>
      </div>
    </div>
  `;
}

function activityCard(activities) {
  return `
    <div class="card section-gap">
      ${cardHeader('Activité récente', 'Dernières modifications enregistrées.')}
      ${activities.length ? `<div class="activity-list">${activities.map((activity) => {
        const tone = activity.action?.includes('status') ? 'warn' : '';
        return `
          <div class="activity-row">
            <span class="activity-dot ${tone}" aria-hidden="true"></span>
            <div class="activity-copy">
              <p>${escapeHtml(activity.description)}</p>
              <span class="activity-time">${escapeHtml(formatDateTime(activity.createdAt))}${activity.user ? ` · ${escapeHtml(activity.user.name)}` : ''}</span>
            </div>
          </div>
        `;
      }).join('')}</div>` : emptyState({ title: 'Aucune activité', message: 'Les prochaines modifications apparaîtront ici.', iconName: 'clock' })}
    </div>
  `;
}

function render(data, report) {
  const completion = report?.totals?.completionRate ?? 0;
  const overdueAlert = data.counts.overdue > 0
    ? `<div class="alert alert-danger mb-2">
        ${icon('warning', { size: 17 })}
        <div><strong>${data.counts.overdue} déclaration${data.counts.overdue > 1 ? 's' : ''} en retard.</strong> Le suivi démarre le ${escapeHtml(formatDate(data.monitoringStart, { short: true }))}. Ouvrez le suivi pour traiter les dossiers prioritaires.</div>
      </div>`
    : '';

  content.innerHTML = `
    ${overdueAlert}
    <div class="kpi-grid">
      <article class="kpi">
        <span class="kpi-label">En retard</span>
        <div class="kpi-value ${data.counts.overdue ? 'danger' : 'ok'}">${data.counts.overdue}</div>
        <div class="kpi-meta">${data.counts.overdue ? 'à traiter en priorité' : 'aucun retard constaté'}</div>
        <span class="kpi-icon ${data.counts.overdue ? 'danger' : 'ok'}">${icon('warning', { size: 16 })}</span>
      </article>
      <article class="kpi">
        <span class="kpi-label">Cette semaine</span>
        <div class="kpi-value warn">${data.counts.dueWithin7Days}</div>
        <div class="kpi-meta">échéances dans les 7 jours</div>
        <span class="kpi-icon warn">${icon('clock', { size: 16 })}</span>
      </article>
      <article class="kpi">
        <span class="kpi-label">Sous 30 jours</span>
        <div class="kpi-value accent">${data.counts.dueWithin30Days}</div>
        <div class="kpi-meta">à planifier ce mois-ci</div>
        <span class="kpi-icon">${icon('calendar', { size: 16 })}</span>
      </article>
      <article class="kpi">
        <span class="kpi-label">Taux de clôture</span>
        <div class="kpi-value ${completion >= 75 ? 'ok' : ''}">${completion}%</div>
        <div class="kpi-meta">${data.counts.paid} déclaration${data.counts.paid > 1 ? 's' : ''} payée${data.counts.paid > 1 ? 's' : ''}</div>
        <span class="kpi-icon ok">${icon('check', { size: 16 })}</span>
      </article>
    </div>

    <div class="dashboard-grid">
      <div class="stack">
        <div class="card">
          ${cardHeader('Prochaines échéances', 'Dossiers ouverts, classés par date limite.', '<a class="btn btn-secondary btn-sm" href="/pages/declarations.html?status=a_faire&sort=due_asc">Tout voir</a>')}
          ${upcomingRows(data.upcoming)}
          <div class="card-footer flex-between">
            <span class="small text-muted">Suivi actif depuis le ${escapeHtml(formatDate(data.monitoringStart))}</span>
            <a class="btn btn-link btn-sm" href="/pages/calendar.html">Ouvrir le calendrier ${icon('arrowRight', { size: 13 })}</a>
          </div>
        </div>
        ${monthlyChart(report)}
      </div>
      <div class="stack">
        ${portfolioCard(data, report)}
        ${activityCard(data.recentActivity ?? [])}
      </div>
    </div>
  `;
}

(async function init() {
  const session = await initProtectedPage({
    active: 'dashboard',
    eyebrow: 'Pilotage',
    title: 'Tableau de bord',
    subtitle: 'Vue consolidée des échéances, des retards et de l’activité du cabinet.',
    actions: [
      { label: 'Calendrier', href: '/pages/calendar.html', icon: 'calendar', variant: 'secondary' },
      { label: 'Voir les déclarations', href: '/pages/declarations.html', icon: 'arrowRight' }
    ]
  });
  if (!session) return;

  try {
    const year = Number(todayIso().slice(0, 4));
    const [dashboardResult, reportResult] = await Promise.allSettled([
      api.get('/dashboard'),
      api.get(`/reports/summary?year=${year}`)
    ]);
    if (dashboardResult.status !== 'fulfilled') throw dashboardResult.reason;
    const report = reportResult.status === 'fulfilled' ? reportResult.value : null;
    render(dashboardResult.value, report);
  } catch (error) {
    content.innerHTML = `<div class="card">${emptyState({
      title: 'Tableau de bord indisponible',
      message: error.message || 'Impossible de charger les données.',
      action: '<button type="button" class="btn btn-secondary btn-sm" id="retry-dashboard">Réessayer</button>',
      iconName: 'warning'
    })}</div>`;
    document.getElementById('retry-dashboard')?.addEventListener('click', () => window.location.reload());
    toast(error.message || 'Chargement impossible.', { type: 'error' });
  }
})();
