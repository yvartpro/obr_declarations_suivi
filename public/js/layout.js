import { api } from './api.js';
import { icon } from './components/icons.js';
import { PAGE_PATHS, redirectToLogin, safeNextPath } from './router.js';
import { formatDate, initials, todayIso } from './format.js';
import { escapeHtml } from './format.js';

const NAV_GROUPS = [
  {
    label: 'Pilotage',
    items: [
      { id: 'dashboard', label: 'Tableau de bord', icon: 'dashboard', path: PAGE_PATHS.dashboard },
      { id: 'clients', label: 'Clients', icon: 'clients', path: PAGE_PATHS.clients },
      { id: 'declarations', label: 'Déclarations', icon: 'declarations', path: PAGE_PATHS.declarations },
      { id: 'calendar', label: 'Calendrier fiscal', icon: 'calendar', path: PAGE_PATHS.calendar }
    ]
  },
  {
    label: 'Analyse',
    items: [
      { id: 'reports', label: 'Rapports', icon: 'reports', path: PAGE_PATHS.reports },
      { id: 'taxRules', label: 'Gestion fiscale', icon: 'rules', path: PAGE_PATHS.taxRules }
    ]
  },
  {
    label: 'Administration',
    items: [{ id: 'settings', label: 'Paramètres', icon: 'settings', path: PAGE_PATHS.settings }]
  }
];

function navMarkup(active) {
  return NAV_GROUPS.map((group) => `
    <div class="nav-group">
      <p class="nav-label">${escapeHtml(group.label)}</p>
      <nav class="nav-list" aria-label="${escapeHtml(group.label)}">
        ${group.items.map((item) => `
          <a class="nav-item ${item.id === active ? 'is-active' : ''}" href="${item.path}" ${item.id === active ? 'aria-current="page"' : ''}>
            ${icon(item.icon, { size: 17 })}
            <span>${escapeHtml(item.label)}</span>
          </a>
        `).join('')}
      </nav>
    </div>
  `).join('');
}

function findNav(active) {
  return NAV_GROUPS.flatMap((group) => group.items).find((item) => item.id === active);
}

function actionMarkup(action, index) {
  if (typeof action === 'string') return action;
  const className = ['btn', action.variant === 'secondary' ? 'btn-secondary' : '', action.variant === 'ghost' ? 'btn-ghost' : '', action.className ?? ''].filter(Boolean).join(' ');
  const content = `${action.icon ? icon(action.icon, { size: 15 }) : ''}<span>${escapeHtml(action.label)}</span>`;
  const id = action.id ? ` id="${escapeHtml(action.id)}"` : ` data-action-index="${index}"`;
  if (action.href) {
    return `<a class="${className}" href="${escapeHtml(action.href)}"${id}>${content}</a>`;
  }
  return `<button type="button" class="${className}"${id}>${content}</button>`;
}

function bindActionButtons(container, actions) {
  if (!container) return;
  container.querySelectorAll('[data-action-index]').forEach((button) => {
    const action = actions[Number(button.dataset.actionIndex)];
    if (action?.onClick) button.addEventListener('click', action.onClick);
  });
}

function headerMarkup({ eyebrow, title, subtitle, actions }) {
  const actionHtml = (actions ?? []).map(actionMarkup).join('');
  return `
    <div class="page-header">
      <div class="page-heading">
        ${eyebrow ? `<p class="page-eyebrow">${escapeHtml(eyebrow)}</p>` : ''}
        <h1>${escapeHtml(title)}</h1>
        ${subtitle ? `<p class="page-subtitle">${escapeHtml(subtitle)}</p>` : ''}
      </div>
      ${actionHtml ? `<div class="page-actions">${actionHtml}</div>` : ''}
    </div>
  `;
}

function topbarMarkup(user, active) {
  const nav = findNav(active);
  return `
    <button type="button" class="icon-btn menu-toggle" id="menu-toggle" aria-label="Ouvrir le menu" aria-expanded="false" aria-controls="sidebar">
      ${icon('menu', { size: 19 })}
    </button>
    <div class="topbar-context">
      ${icon(nav?.icon ?? 'dashboard', { size: 15 })}
      <strong>${escapeHtml(nav?.label ?? 'OBR Suivi')}</strong>
    </div>
    <span class="topbar-spacer"></span>
    <span class="topbar-date">${escapeHtml(formatDate(todayIso(), { withWeekday: true }))}</span>
    <span class="connection">Base connectée</span>
    <span class="avatar desktop-only" aria-hidden="true">${escapeHtml(initials(user?.name))}</span>
  `;
}

function renderShell({ active, user }) {
  const sidebar = document.getElementById('sidebar');
  const topbar = document.getElementById('topbar');
  if (sidebar) {
    sidebar.innerHTML = `
      <a class="brand" href="${PAGE_PATHS.dashboard}" aria-label="OBR Suivi — tableau de bord">
        <span class="brand-mark">OBR</span>
        <span class="brand-text">
          <span class="brand-name">OBR Suivi</span>
          <span class="brand-sub">Cabinet comptable</span>
        </span>
      </a>
      <div class="sidebar-scroll">${navMarkup(active)}</div>
      <div class="sidebar-foot">
        <div class="sidebar-help">
          <strong>Échéances 2026–2027</strong>
          <span>Dates générées depuis le calendrier fiscal centralisé.</span>
        </div>
        <div class="user-box">
          <span class="avatar" aria-hidden="true">${escapeHtml(initials(user?.name))}</span>
          <span class="user-meta">
            <span class="user-name">${escapeHtml(user?.name ?? 'Utilisateur')}</span>
            <span class="user-email">${escapeHtml(user?.email ?? '')}</span>
          </span>
          <button type="button" class="icon-btn-sm" id="logout-button" aria-label="Se déconnecter" title="Se déconnecter">
            ${icon('logout', { size: 16 })}
          </button>
        </div>
      </div>
    `;
  }
  if (topbar) topbar.innerHTML = topbarMarkup(user, active);
}

function bindShell({ user }) {
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('sidebar-overlay');
  const menuButton = document.getElementById('menu-toggle');

  const setDrawer = (open) => {
    sidebar?.classList.toggle('is-open', open);
    overlay?.classList.toggle('is-visible', open);
    menuButton?.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) sidebar?.querySelector('a, button')?.focus({ preventScroll: true });
  };

  menuButton?.addEventListener('click', () => setDrawer(!sidebar?.classList.contains('is-open')));
  overlay?.addEventListener('click', () => setDrawer(false));
  sidebar?.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => setDrawer(false)));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setDrawer(false);
  });

  const logout = document.getElementById('logout-button');
  logout?.addEventListener('click', async () => {
    logout.disabled = true;
    logout.innerHTML = '<span class="spinner" aria-hidden="true"></span>';
    try {
      await api.post('/auth/logout', {});
    } catch {
      // La session locale est supprimée même si le serveur est momentanément indisponible.
    }
    window.location.replace(PAGE_PATHS.login);
  });

  if (user?.role !== 'admin') {
    document.querySelectorAll('[data-admin-only]').forEach((element) => element.remove());
  }
}

export function updatePageHeader({ eyebrow, title, subtitle, actions = [] }) {
  const page = document.querySelector('.page');
  let root = document.getElementById('page-header-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'page-header-root';
    page?.prepend(root);
  }
  if (title) document.title = `${title} — OBR Suivi`;
  root.innerHTML = headerMarkup({ eyebrow, title, subtitle, actions });
  const actionsContainer = root.querySelector('.page-actions');
  bindActionButtons(actionsContainer, actions);
  return actionsContainer;
}

export async function initProtectedPage({ active, eyebrow, title, subtitle, actions = [] }) {
  let session;
  try {
    session = await api.ensureSession();
  } catch {
    window.location.replace(PAGE_PATHS.login);
    return null;
  }

  if (!session?.authenticated || !session.user) {
    const next = safeNextPath(window.location.pathname + window.location.search);
    redirectToLogin(next);
    return null;
  }

  renderShell({ active, user: session.user });
  bindShell({ user: session.user });
  updatePageHeader({ eyebrow, title, subtitle, actions });
  return session;
}

export function currentUser() {
  return api.getSession()?.user ?? null;
}
