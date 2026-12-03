import { api } from '../api.js';
import { initProtectedPage } from '../layout.js';
import { icon } from '../components/icons.js';
import { openDeclarationDialog } from '../components/declaration-dialog.js';
import {
  escapeHtml,
  formatDate,
  monthName,
  monthShort,
  pluralize,
  relativeDay,
  relativeDayClass,
  statusBadge,
  todayIso
} from '../format.js';
import { emptyState, loadingBlock, toast } from '../ui.js';

const content = document.getElementById('calendar-content');
const summaryRoot = document.getElementById('calendar-summary');
const monthLabel = document.getElementById('month-label');
const prevButton = document.getElementById('month-prev');
const nextButton = document.getElementById('month-next');
const todayButton = document.getElementById('month-today');
const taxSelect = document.getElementById('calendar-tax');
const clientSelect = document.getElementById('calendar-client');
const paidToggle = document.getElementById('calendar-paid');

const today = todayIso();
const initial = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
const state = {
  year: initial.getUTCFullYear(),
  month: initial.getUTCMonth(),
  taxCode: '',
  clientId: '',
  includePaid: false
};

let taxTypes = [];
let clients = [];
let currentData = null;
let requestSequence = 0;

prevButton.innerHTML = icon('chevronLeft', { size: 17 });
nextButton.innerHTML = icon('chevronRight', { size: 17 });

function iso(date) {
  return date.toISOString().slice(0, 10);
}

function monthBounds(year, month) {
  const start = new Date(Date.UTC(year, month, 1));
  const end = new Date(Date.UTC(year, month + 1, 0));
  return { start: iso(start), end: iso(end) };
}

function addMonths(year, month, delta) {
  const date = new Date(Date.UTC(year, month + delta, 1));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() };
}

function monthTitle() {
  return `${monthName(state.month)} ${state.year}`;
}

function renderSummary(summary) {
  if (!summary) return;
  summaryRoot.innerHTML = `
    <article class="kpi">
      <span class="kpi-label">En retard</span>
      <div class="kpi-value ${summary.overdue ? 'danger' : 'ok'}">${summary.overdue}</div>
      <div class="kpi-meta">depuis le ${escapeHtml(formatDate(summary.monitoringStart, { short: true }))}</div>
      <span class="kpi-icon ${summary.overdue ? 'danger' : 'ok'}">${icon('warning', { size: 16 })}</span>
    </article>
    <article class="kpi">
      <span class="kpi-label">Aujourd’hui</span>
      <div class="kpi-value ${summary.dueToday ? 'warn' : ''}">${summary.dueToday}</div>
      <div class="kpi-meta">échéance${summary.dueToday > 1 ? 's' : ''} du jour</div>
      <span class="kpi-icon warn">${icon('clock', { size: 16 })}</span>
    </article>
    <article class="kpi">
      <span class="kpi-label">Cette semaine</span>
      <div class="kpi-value accent">${summary.thisWeek}</div>
      <div class="kpi-meta">7 prochains jours</div>
      <span class="kpi-icon">${icon('calendar', { size: 16 })}</span>
    </article>
    <article class="kpi">
      <span class="kpi-label">Ce mois-ci</span>
      <div class="kpi-value">${summary.thisMonth}</div>
      <div class="kpi-meta">échéances ouvertes du mois</div>
      <span class="kpi-icon">${icon('declarations', { size: 16 })}</span>
    </article>
  `;
}

function eventMarkup(item) {
  const late = relativeDayClass(item.dueDate) === 'danger' && item.status !== 'declare_paye';
  return `
    <button type="button" class="calendar-event ${late ? 'is-overdue' : ''} is-${item.status}" data-calendar-declaration="${item.id}" title="${escapeHtml(`${item.client?.name ?? ''} — ${item.taxType?.label ?? ''} — ${item.periodLabel}`)}">
      <span class="calendar-event-code">${escapeHtml(item.taxType?.code ?? '')}</span>
      <span class="calendar-event-client">${escapeHtml(item.client?.name ?? '')}</span>
    </button>
  `;
}

function calendarGrid(items) {
  const first = new Date(Date.UTC(state.year, state.month, 1));
  const offset = (first.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(state.year, state.month + 1, 0)).getUTCDate();
  const totalCells = Math.ceil((offset + daysInMonth) / 7) * 7;
  const byDate = new Map();
  for (const item of items) {
    if (!byDate.has(item.dueDate)) byDate.set(item.dueDate, []);
    byDate.get(item.dueDate).push(item);
  }

  const weekdayLabels = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'];
  const cells = [];
  for (let index = 0; index < totalCells; index += 1) {
    const date = new Date(Date.UTC(state.year, state.month, 1 - offset + index));
    const dateIso = iso(date);
    const dayItems = byDate.get(dateIso) ?? [];
    const isOtherMonth = date.getUTCMonth() !== state.month;
    const isToday = dateIso === today;
    const isWeekend = index % 7 >= 5;
    const visible = dayItems.slice(0, 3);
    const hiddenCount = dayItems.length - visible.length;
    cells.push(`
      <div class="calendar-day ${isOtherMonth ? 'is-other-month' : ''} ${isToday ? 'is-today' : ''} ${isWeekend ? 'is-weekend' : ''}">
        <div class="calendar-day-head">
          <span class="calendar-day-number">${date.getUTCDate()}</span>
          ${dayItems.length ? `<span class="calendar-count">${dayItems.length}</span>` : ''}
        </div>
        <div class="calendar-events">
          ${visible.map(eventMarkup).join('')}
          ${hiddenCount > 0 ? `<span class="calendar-more">+${hiddenCount} autre${hiddenCount > 1 ? 's' : ''}</span>` : ''}
        </div>
      </div>
    `);
  }

  return `
    <div class="calendar-weekdays" aria-hidden="true">
      ${weekdayLabels.map((label) => `<span>${label}</span>`).join('')}
    </div>
    <div class="calendar-grid">
      ${cells.join('')}
    </div>
  `;
}

function agenda(items) {
  if (!items.length) {
    return emptyState({
      title: 'Aucune échéance ce mois',
      message: 'Le calendrier ne contient aucune déclaration ouverte pour les filtres sélectionnés.',
      iconName: 'calendar'
    });
  }

  const groups = new Map();
  for (const item of items) {
    if (!groups.has(item.dueDate)) groups.set(item.dueDate, []);
    groups.get(item.dueDate).push(item);
  }

  return `<div class="calendar-agenda">${[...groups.entries()].map(([dueDate, entries]) => {
    const late = relativeDayClass(dueDate) === 'danger';
    return `
      <section class="date-group">
        <div class="date-group-head">
          <div class="date-label">
            <strong>${escapeHtml(formatDate(dueDate, { short: true }))}</strong>
            <span class="badge ${late ? 'badge-danger' : ''}">${escapeHtml(relativeDay(dueDate))}</span>
          </div>
          <span class="tiny text-muted">${pluralize(entries.length, 'dossier')}</span>
        </div>
        ${entries.map((item) => `
          <div class="deadline-row ${late && item.status !== 'declare_paye' ? 'is-overdue' : ''}">
            <div class="deadline-main">
              <a class="deadline-client" href="/pages/client-details.html?id=${item.client.id}">${escapeHtml(item.client.name)}</a>
              <div class="deadline-what">
                <span class="chip">${escapeHtml(item.taxType.code)}</span>
                <span>${escapeHtml(item.periodLabel)}</span>
                <span>·</span>
                <span>${escapeHtml(item.taxType.label)}</span>
              </div>
            </div>
            <div class="list-meta">
              ${statusBadge(item.status)}
              <button type="button" class="btn btn-secondary btn-sm mt-1" data-calendar-declaration="${item.id}">Détails</button>
            </div>
          </div>
        `).join('')}
      </section>
    `;
  }).join('')}</div>`;
}

function render(data) {
  currentData = data;
  const items = data.items ?? [];
  monthLabel.textContent = monthTitle();
  renderSummary(data.summary);
  content.innerHTML = `
    <div class="calendar-layout">
      <section class="card calendar-card">
        <div class="card-header">
          <div>
            <h2>${escapeHtml(monthTitle())}</h2>
            <p>${pluralize(items.length, 'échéance')} ${state.includePaid ? 'affichée' : 'ouverte'}${state.includePaid ? 's' : ''} · semaine du lundi au dimanche</p>
          </div>
          <span class="badge badge-accent">${escapeHtml(formatDate(today, { short: true }))}</span>
        </div>
        ${calendarGrid(items)}
      </section>
      <aside class="stack">
        <section class="card">
          <div class="card-header">
            <div><h2>Agenda du mois</h2><p>Classé par date limite.</p></div>
            <span class="tiny text-muted">${items.length} dossier(s)</span>
          </div>
          <div class="calendar-agenda-wrap">
            ${agenda(items)}
          </div>
        </section>
        <div class="alert alert-warn">
          ${icon('warning', { size: 17 })}
          <div>Les dates proviennent du calendrier fiscal centralisé. Les règles marquées « à vérifier » ne sont pas automatiquement confirmées.</div>
        </div>
      </aside>
    </div>
  `;

  content.querySelectorAll('[data-calendar-declaration]').forEach((element) => {
    element.addEventListener('click', (event) => {
      event.preventDefault();
      const declaration = items.find((item) => item.id === Number(element.dataset.calendarDeclaration));
      if (!declaration) return;
      openDeclarationDialog({
        declaration,
        onUpdated: () => load({ silent: true })
      });
    });
  });
}

function filteredQuery() {
  const range = monthBounds(state.year, state.month);
  const query = new URLSearchParams({ from: range.start, to: range.end });
  if (state.taxCode) query.set('taxCode', state.taxCode);
  if (state.clientId) query.set('clientId', state.clientId);
  if (state.includePaid) query.set('includePaid', '1');
  return query;
}

async function load({ silent = false } = {}) {
  const sequence = ++requestSequence;
  if (!silent) content.innerHTML = loadingBlock('Chargement du calendrier…');
  monthLabel.textContent = monthTitle();
  try {
    const data = await api.get(`/calendar?${filteredQuery().toString()}`);
    if (sequence !== requestSequence) return;
    render(data);
  } catch (error) {
    if (sequence !== requestSequence) return;
    content.innerHTML = `<div class="card">${emptyState({
      title: 'Calendrier indisponible',
      message: error.message || 'Impossible de charger le calendrier fiscal.',
      action: '<button type="button" class="btn btn-secondary btn-sm" id="retry-calendar">Réessayer</button>',
      iconName: 'warning'
    })}</div>`;
    document.getElementById('retry-calendar')?.addEventListener('click', () => load());
    toast(error.message || 'Chargement impossible.', { type: 'error' });
  }
}

function fillFilters() {
  taxSelect.innerHTML = `<option value="">Toutes les taxes</option>${taxTypes
    .filter((tax) => tax.isActive)
    .map((tax) => `<option value="${escapeHtml(tax.code)}">${escapeHtml(tax.code)} — ${escapeHtml(tax.label)}</option>`)
    .join('')}`;
  taxSelect.value = state.taxCode;

  const activeClients = clients.filter((client) => client.status === 'active');
  clientSelect.innerHTML = `<option value="">Tous les clients</option>${activeClients
    .map((client) => `<option value="${client.id}">${escapeHtml(client.name)}</option>`)
    .join('')}`;
  clientSelect.value = state.clientId;
}

async function loadReferenceData() {
  const [typesResult, clientsResult] = await Promise.allSettled([
    api.get('/tax-types'),
    api.getPage('/clients?limit=100')
  ]);
  if (typesResult.status === 'fulfilled') taxTypes = typesResult.value;
  if (clientsResult.status === 'fulfilled') clients = clientsResult.value.data;
  fillFilters();
}

function goToMonth(target) {
  state.year = target.year;
  state.month = target.month;
  load();
}

prevButton.addEventListener('click', () => goToMonth(addMonths(state.year, state.month, -1)));
nextButton.addEventListener('click', () => goToMonth(addMonths(state.year, state.month, 1)));

todayButton.addEventListener('click', () => {
  const now = new Date(`${todayIso().slice(0, 7)}-01T00:00:00Z`);
  state.year = now.getUTCFullYear();
  state.month = now.getUTCMonth();
  load();
});

taxSelect.addEventListener('change', () => {
  state.taxCode = taxSelect.value;
  load({ silent: true });
});

clientSelect.addEventListener('change', () => {
  state.clientId = clientSelect.value;
  load({ silent: true });
});

paidToggle.addEventListener('change', () => {
  state.includePaid = paidToggle.checked;
  load({ silent: true });
});

document.addEventListener('keydown', (event) => {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
  if (event.key === 'ArrowLeft') prevButton.click();
  if (event.key === 'ArrowRight') nextButton.click();
});

(async function init() {
  const session = await initProtectedPage({
    active: 'calendar',
    eyebrow: 'Pilotage',
    title: 'Calendrier fiscal',
    subtitle: 'Échéances 2026–2027 regroupées par date, avec les dossiers ouverts et les retards.',
    actions: [
      { label: 'Voir les déclarations', href: '/pages/declarations.html', icon: 'declarations', variant: 'secondary' },
      { label: 'Règles fiscales', href: '/pages/tax-rules.html', icon: 'rules' }
    ]
  });
  if (!session) return;
  await loadReferenceData();
  await load();
})();
