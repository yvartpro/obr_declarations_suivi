export const PAGE_PATHS = Object.freeze({
  login: '/index.html',
  dashboard: '/pages/dashboard.html',
  clients: '/pages/clients.html',
  clientDetails: '/pages/client-details.html',
  declarations: '/pages/declarations.html',
  calendar: '/pages/calendar.html',
  reports: '/pages/reports.html',
  taxRules: '/pages/tax-rules.html',
  settings: '/pages/settings.html'
});

export function safeNextPath(value, fallback = PAGE_PATHS.dashboard) {
  if (!value || typeof value !== 'string') return fallback;
  if (!value.startsWith('/') || value.startsWith('//')) return fallback;
  if (!value.startsWith('/pages/')) return fallback;
  return value;
}

export function go(path) {
  window.location.href = path;
}

export function redirectToLogin() {
  const next = encodeURIComponent(window.location.pathname + window.location.search);
  window.location.replace(`${PAGE_PATHS.login}?next=${next}`);
}

export function pageUrl(page, params = {}) {
  const path = PAGE_PATHS[page] ?? PAGE_PATHS.dashboard;
  const url = new URL(path, window.location.origin);
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== '') {
      url.searchParams.set(key, value);
    }
  }
  return url.pathname + url.search;
}

export function queryParam(name, fallback = null) {
  const value = new URLSearchParams(window.location.search).get(name);
  return value ?? fallback;
}

export function updateQuery(params) {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '') url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  window.history.replaceState({}, '', url.pathname + (url.search ? url.search : ''));
}
