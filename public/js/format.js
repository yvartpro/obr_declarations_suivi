const MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const MONTHS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

export const STATUS_LABELS = Object.freeze({
  a_faire: 'À faire',
  declare: 'Déclaré',
  declare_paye: 'Déclaré et payé'
});

export const STATUS_BADGES = Object.freeze({
  a_faire: 'badge-warn',
  declare: 'badge-accent',
  declare_paye: 'badge-ok'
});

export const CLIENT_STATUS_LABELS = Object.freeze({
  active: 'Actif',
  suspended: 'Suspendu'
});

export const FREQUENCY_LABELS = Object.freeze({
  monthly: 'Mensuel',
  quarterly: 'Trimestriel',
  annual: 'Annuel',
  provisional: 'Acomptes',
  custom: 'Personnalisé',
  none: 'Non planifié'
});

export const VERIFICATION_LABELS = Object.freeze({
  confirmed: 'Confirmé',
  verify: 'À vérifier',
  assumption: 'Hypothèse'
});

export const VERIFICATION_BADGES = Object.freeze({
  confirmed: 'badge-ok',
  verify: 'badge-danger',
  assumption: 'badge-warn'
});

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
  });
}

export function todayIso() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Bujumbura',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

export function parseIso(value) {
  if (!value) return null;
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(value, { short = false, withWeekday = false } = {}) {
  const date = parseIso(value);
  if (!date) return '—';
  const day = date.getUTCDate();
  const month = MONTHS_LONG[date.getUTCMonth()];
  const year = date.getUTCFullYear();
  const prefix = withWeekday ? `${WEEKDAYS[date.getUTCDay()]} ` : '';
  return short
    ? `${prefix}${day} ${MONTHS_SHORT[date.getUTCMonth()]} ${year}`
    : `${prefix}${day} ${month} ${year}`;
}

export function formatShortDate(value) {
  const date = parseIso(value);
  if (!date) return '—';
  return `${String(date.getUTCDate()).padStart(2, '0')}/${String(date.getUTCMonth() + 1).padStart(2, '0')}/${date.getUTCFullYear()}`;
}

export function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Africa/Bujumbura',
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(date);
}

export function relativeDay(value) {
  const date = parseIso(value);
  if (!date) return '';
  const today = parseIso(todayIso());
  const diff = Math.round((date.getTime() - today.getTime()) / 86_400_000);
  if (diff === 0) return "Aujourd'hui";
  if (diff === 1) return 'Demain';
  if (diff === -1) return 'Hier';
  if (diff < 0) return `En retard de ${Math.abs(diff)} j`;
  return `Dans ${diff} j`;
}

export function relativeDayClass(value) {
  const date = parseIso(value);
  if (!date) return '';
  const today = parseIso(todayIso());
  const diff = Math.round((date.getTime() - today.getTime()) / 86_400_000);
  if (diff < 0) return 'danger';
  if (diff <= 7) return 'warn';
  return '';
}

export function daysLate(value) {
  const date = parseIso(value);
  const today = parseIso(todayIso());
  if (!date || !today || date >= today) return 0;
  return Math.round((today.getTime() - date.getTime()) / 86_400_000);
}

export function monthName(index) {
  return MONTHS_LONG[index] ?? '';
}

export function monthShort(index) {
  return MONTHS_SHORT[index] ?? '';
}

export function capitalize(value) {
  const text = String(value ?? '');
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}

export function initials(name) {
  return String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('') || '?';
}

export function statusBadge(status) {
  return `<span class="badge ${STATUS_BADGES[status] ?? 'badge-neutral'}">${escapeHtml(STATUS_LABELS[status] ?? status)}</span>`;
}

export function clientStatusBadge(status) {
  return status === 'active'
    ? '<span class="badge badge-ok"><span class="status-dot"></span>Actif</span>'
    : '<span class="badge badge-warn"><span class="status-dot"></span>Suspendu</span>';
}

export function pluralize(count, singular, plural = `${singular}s`) {
  return `${count} ${Number(count) > 1 ? plural : singular}`;
}

export function isoDateAdd(value, days) {
  const date = parseIso(value);
  if (!date) return '';
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function monthBounds(value = todayIso()) {
  const date = parseIso(value) ?? new Date();
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const start = new Date(Date.UTC(year, month, 1));
  const end = new Date(Date.UTC(year, month + 1, 0));
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}
