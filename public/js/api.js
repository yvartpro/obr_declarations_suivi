import { redirectToLogin } from './router.js';

let csrfToken = null;
let session = null;

export class ApiRequestError extends Error {
  constructor(message, { status = 0, code = 'REQUEST_ERROR', details = null } = {}) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function extractError(payload, status) {
  const error = payload?.error ?? {};
  return new ApiRequestError(error.message || 'La requête a échoué.', {
    status,
    code: error.code,
    details: error.details
  });
}

async function request(path, { method = 'GET', body, headers = {}, redirectOn401 = true } = {}) {
  const options = {
    method,
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      ...headers
    }
  };

  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && csrfToken) {
    options.headers['X-CSRF-Token'] = csrfToken;
  }

  let response;
  try {
    response = await fetch(`/api${path}`, options);
  } catch {
    throw new ApiRequestError('Connexion au serveur impossible. Vérifiez votre réseau.', {
      code: 'NETWORK_ERROR'
    });
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    if (response.status === 401 && redirectOn401) {
      redirectToLogin();
    }
    throw extractError(payload, response.status);
  }

  if (payload && payload.csrfToken) csrfToken = payload.csrfToken;
  if (payload?.data?.csrfToken) csrfToken = payload.data.csrfToken;
  return payload;
}

async function ensureSession({ force = false } = {}) {
  if (session && !force) return session;
  const payload = await request('/auth/session', { redirectOn401: false });
  session = payload.data;
  if (session.csrfToken) csrfToken = session.csrfToken;
  return session;
}

function setSession(nextSession) {
  session = nextSession;
  if (nextSession?.csrfToken) csrfToken = nextSession.csrfToken;
}

async function download(path) {
  let response;
  try {
    response = await fetch(`/api${path}`, { credentials: 'same-origin' });
  } catch {
    throw new ApiRequestError('Téléchargement impossible. Vérifiez votre réseau.', {
      code: 'NETWORK_ERROR'
    });
  }

  if (!response.ok) {
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    if (response.status === 401) redirectToLogin();
    throw extractError(payload, response.status);
  }

  const blob = await response.blob();
  const disposition = response.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/);
  const filename = match?.[1] || 'export.csv';
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export const api = {
  request,
  ensureSession,
  setSession,
  download,
  get(path) {
    return request(path).then((payload) => payload.data);
  },
  getPage(path) {
    return request(path).then((payload) => ({ data: payload.data, meta: payload.meta }));
  },
  post(path, body) {
    return request(path, { method: 'POST', body }).then((payload) => payload.data);
  },
  patch(path, body) {
    return request(path, { method: 'PATCH', body }).then((payload) => payload.data);
  },
  getCsrfToken() {
    return csrfToken;
  },
  getSession() {
    return session;
  }
};
