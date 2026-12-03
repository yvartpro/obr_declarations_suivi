export const DECLARATION_STATUS = Object.freeze({
  A_FAIRE: 'a_faire',
  DECLARE: 'declare',
  DECLARE_PAYE: 'declare_paye'
});

export const DECLARATION_STATUS_VALUES = Object.freeze(Object.values(DECLARATION_STATUS));

export const DECLARATION_STATUS_LABELS = Object.freeze({
  a_faire: 'À faire',
  declare: 'Déclaré',
  declare_paye: 'Déclaré et payé'
});

export const CLIENT_STATUS = Object.freeze({
  ACTIVE: 'active',
  SUSPENDED: 'suspended'
});

export const CLIENT_STATUS_VALUES = Object.freeze(Object.values(CLIENT_STATUS));

export const CLIENT_STATUS_LABELS = Object.freeze({
  active: 'Actif',
  suspended: 'Suspendu'
});

export const MONITORING_START_KEY = 'monitoring_start_date';
export const DEFAULT_MONITORING_START = '2026-11-01';
export const DEFAULT_SCHEDULE_YEARS = Object.freeze([2026, 2027]);

export function isClosedStatus(status) {
  return status === DECLARATION_STATUS.DECLARE_PAYE;
}
