import { api } from '../api.js';
import { PAGE_PATHS, safeNextPath } from '../router.js';
import { setButtonLoading, setFormErrors } from '../ui.js';

const form = document.getElementById('login-form');
const errorBox = document.getElementById('login-error');
const submit = document.getElementById('login-submit');
const password = document.getElementById('password');
const toggle = document.getElementById('password-toggle');
const nextPath = safeNextPath(new URLSearchParams(window.location.search).get('next'), PAGE_PATHS.dashboard);

function showError(message) {
  errorBox.hidden = false;
  errorBox.innerHTML = `<span class="icon" aria-hidden="true">!</span><span>${message}</span>`;
}

function clearError() {
  errorBox.hidden = true;
  errorBox.textContent = '';
}

toggle?.addEventListener('click', () => {
  const visible = password.type === 'text';
  password.type = visible ? 'password' : 'text';
  toggle.setAttribute('aria-label', visible ? 'Afficher le mot de passe' : 'Masquer le mot de passe');
  toggle.setAttribute('aria-pressed', visible ? 'false' : 'true');
  password.focus();
});

form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearError();
  setFormErrors(form, null);

  const email = form.elements.email.value.trim();
  const pass = form.elements.password.value;
  if (!email || !pass) {
    showError('Renseignez votre adresse e-mail et votre mot de passe.');
    form.elements[!email ? 'email' : 'password'].focus();
    return;
  }

  setButtonLoading(submit, true, 'Connexion…');
  try {
    await api.post('/auth/login', { email, password: pass });
    window.location.replace(nextPath);
  } catch (error) {
    if (error.details && typeof error.details === 'object') {
      setFormErrors(form, error.details);
    }
    showError(error.status === 429
      ? 'Trop de tentatives. Patientez avant de réessayer.'
      : error.message || 'Connexion impossible.');
  } finally {
    setButtonLoading(submit, false);
  }
});

(async function boot() {
  try {
    const session = await api.ensureSession();
    if (session?.authenticated) {
      window.location.replace(nextPath);
      return;
    }
    form?.elements.email.focus();
  } catch (error) {
    showError(error.message || 'Le serveur est momentanément indisponible.');
  }
})();
