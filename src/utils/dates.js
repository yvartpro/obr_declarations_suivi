const DEFAULT_TIME_ZONE = 'Africa/Bujumbura';

export function pad2(value) {
  return String(value).padStart(2, '0');
}

export function isoDate(year, month, day) {
  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
}

export function isValidIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function todayInTimeZone(timeZone = DEFAULT_TIME_ZONE) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

export function dayNumber(iso) {
  if (!isValidIsoDate(iso)) {
    throw new Error(`Date invalide : ${iso}`);
  }
  const [year, month, day] = iso.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / 86_400_000;
}

export function addDays(iso, days) {
  const date = new Date((dayNumber(iso) + days) * 86_400_000);
  return isoDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

export function diffInDays(laterIso, earlierIso) {
  return Math.round(dayNumber(laterIso) - dayNumber(earlierIso));
}

export function compareIsoDates(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function formatFrenchDate(iso, options = {}) {
  if (!iso) return '';
  const [year, month, day] = iso.slice(0, 10).split('-').map(Number);
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    ...options
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

export function formatFrenchDateTime(value, timeZone = DEFAULT_TIME_ZONE) {
  if (!value) return '';
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone,
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(new Date(value));
}

export function daysFromToday(iso, timeZone = DEFAULT_TIME_ZONE) {
  return diffInDays(iso, todayInTimeZone(timeZone));
}

export function relativeDaysLabel(iso, timeZone = DEFAULT_TIME_ZONE) {
  const days = daysFromToday(iso, timeZone);
  if (days < 0) return `En retard de ${Math.abs(days)} j`;
  if (days === 0) return "Aujourd'hui";
  if (days === 1) return 'Demain';
  return `Dans ${days} j`;
}

export function relativeDaysShort(iso, timeZone = DEFAULT_TIME_ZONE) {
  const days = daysFromToday(iso, timeZone);
  if (days < 0) return `${Math.abs(days)} j de retard`;
  if (days === 0) return "Aujourd'hui";
  return `J-${days}`;
}
