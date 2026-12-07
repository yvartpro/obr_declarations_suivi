import { api } from '../api.js';
import { initProtectedPage } from '../layout.js';
import { icon } from '../components/icons.js';
import {
  escapeHtml,
  formatDate,
  formatDateTime,
  initials,
  pluralize,
  todayIso
} from '../format.js';
import {
  emptyState,
  loadingBlock,
  setButtonLoading,
  setFormErrors,
  toast
} from '../ui.js';

const content = document.getElementById('settings-content');
let settingsData = null;
let activity = [];
let health = null;
let sessionUser = null;

function cardHeader(title, subtitle, action = '') {
  return `
    <div class="card-header">
      <div><h2>${escapeHtml(title)}</h2>${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}</div>
      ${action}
    </div>
  `;
}

function overview() {
  return `
    <div class="kpi-grid">
      <article class="kpi">
        <span class="kpi-label">Suivi actif depuis</span>
        <div class="kpi-value" style="font-size:1.571rem" id="monitoring-kpi">${escapeHtml(formatDate(settingsData.monitoringStartDate, { short: true }))}</div>
        <div class="kpi-meta">date de départ des échéances</div>
        <span class="kpi-icon">${icon('calendar', { size: 16 })}</span>
      </article>
      <article class="kpi">
        <span class="kpi-label">Années planifiées</span>
        <div class="kpi-value" id="schedule-years-kpi">${settingsData.scheduleYears.length}</div>
        <div class="kpi-meta">${settingsData.scheduleYears.length ? settingsData.scheduleYears.join(' · ') : 'aucun échéancier généré'}</div>
        <span class="kpi-icon">${icon('rules', { size: 16 })}</span>
      </article>
      <article class="kpi">
        <span class="kpi-label">Taxes actives</span>
        <div class="kpi-value">${settingsData.taxTypesCount}</div>
        <div class="kpi-meta">catalogue fiscal centralisé</div>
        <span class="kpi-icon">${icon('declarations', { size: 16 })}</span>
      </article>
      <article class="kpi">
        <span class="kpi-label">Session</span>
        <div class="kpi-value" style="font-size:1.429rem">${sessionUser?.role === 'admin' ? 'Admin' : 'Utilisateur'}</div>
        <div class="kpi-meta">expire le ${escapeHtml(formatDateTime(settingsData.session.expiresAt))}</div>
        <span class="kpi-icon">${icon('lock', { size: 16 })}</span>
      </article>
    </div>
  `;
}

function profileCard() {
  const profile = sessionUser ?? settingsData.profile;
  return `
    <div class="card settings-card">
      ${cardHeader('Profil utilisateur', 'Nom affiché et adresse de connexion.')}
      <div class="card-body">
        <div class="flex mb-2">
          <span class="avatar" aria-hidden="true">${escapeHtml(initials(profile.name))}</span>
          <div class="grow">
            <strong style="display:block">${escapeHtml(profile.name)}</strong>
            <span class="small text-muted">${escapeHtml(profile.email)}</span>
          </div>
          <span class="badge ${profile.role === 'admin' ? 'badge-accent' : 'badge-neutral'}">${profile.role === 'admin' ? 'Administrateur' : 'Utilisateur'}</span>
        </div>
        <form id="profile-form" novalidate>
          <div class="form-grid">
            <div class="field">
              <label for="profile-name">Nom <span class="required">*</span></label>
              <input id="profile-name" name="name" type="text" minlength="2" maxlength="120" value="${escapeHtml(profile.name)}" required>
            </div>
            <div class="field">
              <label for="profile-email">Adresse e-mail <span class="required">*</span></label>
              <input id="profile-email" name="email" type="email" maxlength="190" value="${escapeHtml(profile.email)}" required>
            </div>
          </div>
          <div class="form-actions">
            <button type="submit" class="btn" id="profile-submit">Enregistrer le profil</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

function monitoringCard() {
  return `
    <div class="card settings-card">
      ${cardHeader('Suivi fiscal global (reporting)', 'Borne globale de reporting. Elle ne remplace pas la date de début du suivi propre à chaque client.')}
      <div class="card-body">
        <form id="monitoring-form" novalidate>
          <div class="form-grid">
            <div class="field">
              <label for="monitoring-date">Date globale de début de suivi</label>
              <input id="monitoring-date" name="monitoringStartDate" type="date" value="${escapeHtml(settingsData.monitoringStartDate)}" max="${todayIso()}" required>
              <span class="field-hint">Utilisée comme borne de reporting globale. Un client créé/suivi plus tard ne sera pas considéré en retard avant sa propre date de début de suivi.</span>
            </div>
            <div class="field">
              <span class="field-label">Effet</span>
              <div class="note-box" style="padding:9px 11px">
                <span class="small text-muted">Le dashboard/calendrier/rapports combinent cette borne globale avec la date de début de suivi de chaque client. Les historiques ne sont pas supprimés.</span>
              </div>
            </div>
          </div>
          <div class="form-actions">
            <button type="submit" class="btn" id="monitoring-submit">Mettre à jour la date</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

function securityCard() {
  return `
    <div class="card settings-card">
      ${cardHeader('Sécurité', 'Modifiez votre mot de passe. Les autres sessions seront fermées.')}
      <div class="card-body">
        <form id="password-form" novalidate>
          <div class="form-grid">
            <div class="field span-2">
              <label for="current-password">Mot de passe actuel <span class="required">*</span></label>
              <input id="current-password" name="currentPassword" type="password" autocomplete="current-password" required>
            </div>
            <div class="field">
              <label for="new-password">Nouveau mot de passe <span class="required">*</span></label>
              <input id="new-password" name="newPassword" type="password" autocomplete="new-password" minlength="10" required>
            </div>
            <div class="field">
              <label for="confirm-password">Confirmation <span class="required">*</span></label>
              <input id="confirm-password" name="confirmPassword" type="password" autocomplete="new-password" minlength="10" required>
            </div>
            <div class="field span-2">
              <span class="field-label">Règles</span>
              <ul class="password-rules">
                <li>Au moins 10 caractères.</li>
                <li>Au moins une lettre et un chiffre.</li>
                <li>La confirmation doit être identique.</li>
              </ul>
            </div>
          </div>
          <div class="form-actions">
            <button type="submit" class="btn" id="password-submit">Changer le mot de passe</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

function scheduleCard() {
  if (sessionUser?.role !== 'admin') return '';
  const years = [...new Set([...settingsData.scheduleYears, Number(todayIso().slice(0, 4)), Number(todayIso().slice(0, 4)) + 1])].sort((a, b) => a - b);
  return `
    <div class="card settings-card">
      ${cardHeader('Génération de l’échéancier', 'Synchronise les déclarations depuis les règles fiscales centralisées.')}
      <div class="card-body">
        <div class="alert alert-warn mb-2">
          ${icon('warning', { size: 16 })}
          <div>La génération crée uniquement les déclarations manquantes pour les clients actifs. Aucun statut existant n’est écrasé.</div>
        </div>
        <form id="schedule-form" novalidate>
          <div class="form-grid">
            <div class="field">
              <label for="schedule-year">Année à synchroniser</label>
              <select id="schedule-year" name="year">
                ${years.map((year) => `<option value="${year}" ${year === Number(todayIso().slice(0, 4)) ? 'selected' : ''}>${year}</option>`).join('')}
              </select>
              <span class="field-hint">Les règles 2026 et 2027 sont déjà disponibles.</span>
            </div>
            <div class="field">
              <span class="field-label">Résultat attendu</span>
              <div class="note-box" style="padding:9px 11px">
                <span class="small text-muted">Les doublons client × taxe × période sont ignorés.</span>
              </div>
            </div>
          </div>
          <div class="form-actions">
            <button type="submit" class="btn" id="schedule-submit">Synchroniser l’année</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

function systemCard() {
  return `
    <div class="card">
      ${cardHeader('Système', 'Informations de la session et du calendrier.')}
      <div class="card-body">
        <div class="info-list">
          <div class="info-row"><span>Base de données</span><span class="badge ${health ? 'badge-ok' : 'badge-danger'}">${health ? 'Connectée' : 'Indisponible'}</span></div>
          <div class="info-row"><span>Suivi depuis</span><span id="system-monitoring">${escapeHtml(formatDate(settingsData.monitoringStartDate))}</span></div>
          <div class="info-row"><span>Années planifiées</span><span id="system-years">${settingsData.scheduleYears.length ? escapeHtml(settingsData.scheduleYears.join(', ')) : 'Aucune'}</span></div>
          <div class="info-row"><span>Taxes actives</span><span>${settingsData.taxTypesCount}</span></div>
          <div class="info-row"><span>Session expire</span><span>${escapeHtml(formatDateTime(settingsData.session.expiresAt))}</span></div>
          <div class="info-row"><span>Fuseau de référence</span><span>Africa/Bujumbura</span></div>
        </div>
        <div class="session-note mt-2">
          ${icon('lock', { size: 15 })}
          <span>Session serveur signée, cookie HttpOnly et jeton CSRF par session. Aucun secret n’est stocké dans le navigateur.</span>
        </div>
      </div>
    </div>
  `;
}

function activityCard() {
  if (sessionUser?.role !== 'admin') return '';
  return `
    <div class="card">
      ${cardHeader('Journal d’activité', 'Dernières actions enregistrées.', `<button type="button" class="btn btn-secondary btn-sm" id="refresh-activity">${icon('reports', { size: 14 })} Actualiser</button>`)}
      <div id="activity-content">
        ${activity.length ? `<div class="activity-list">${activity.map((entry) => `
          <div class="activity-row">
            <span class="activity-dot ${entry.action?.includes('password') ? 'danger' : entry.action?.includes('status') || entry.action?.includes('monitoring') ? 'warn' : ''}" aria-hidden="true"></span>
            <div class="activity-copy">
              <p>${escapeHtml(entry.description)}</p>
              <span class="activity-time">${escapeHtml(formatDateTime(entry.createdAt))}${entry.user ? ` · ${escapeHtml(entry.user.name)}` : ''}</span>
            </div>
          </div>
        `).join('')}</div>` : emptyState({ title: 'Aucune activité', message: 'Les prochaines modifications apparaîtront ici.', iconName: 'clock' })}
      </div>
    </div>
  `;
}

function render() {
  content.innerHTML = `
    ${overview()}
    <div class="settings-layout">
      <div class="stack">
        ${profileCard()}
        ${monitoringCard()}
        ${securityCard()}
        ${scheduleCard()}
      </div>
      <div class="stack">
        ${systemCard()}
        ${activityCard()}
        <div class="alert alert-accent">
          ${icon('rules', { size: 16 })}
          <div>Les règles fiscales incertaines restent visibles et signalées. Aucune date n’est inventée pour l’impôt foncier.</div>
        </div>
      </div>
    </div>
  `;
  bindForms();
}

function updateSidebarProfile(profile) {
  const name = document.querySelector('.user-name');
  const email = document.querySelector('.user-email');
  const avatar = document.querySelector('.user-box .avatar');
  if (name) name.textContent = profile.name;
  if (email) email.textContent = profile.email;
  if (avatar) avatar.textContent = initials(profile.name);
  const current = api.getSession();
  if (current) api.setSession({ ...current, user: { ...current.user, name: profile.name, email: profile.email } });
  sessionUser = { ...sessionUser, ...profile };
}

function bindForms() {
  const profileForm = document.getElementById('profile-form');
  profileForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormErrors(profileForm, null);
    const submit = document.getElementById('profile-submit');
    const name = profileForm.elements.name.value.trim();
    const email = profileForm.elements.email.value.trim();
    if (!name || !email) {
      setFormErrors(profileForm, {
        ...(name ? {} : { name: 'Le nom est obligatoire.' }),
        ...(email ? {} : { email: 'L’adresse e-mail est obligatoire.' })
      });
      return;
    }
    setButtonLoading(submit, true, 'Enregistrement…');
    try {
      const result = await api.patch('/settings', { name, email });
      settingsData.profile = result.profile;
      updateSidebarProfile(result.profile);
      toast('Le profil a été mis à jour.', { type: 'success' });
      render();
    } catch (error) {
      if (error.details && typeof error.details === 'object') setFormErrors(profileForm, error.details);
      toast(error.message || 'Mise à jour impossible.', { type: 'error' });
      setButtonLoading(submit, false);
    }
  });

  const monitoringForm = document.getElementById('monitoring-form');
  monitoringForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormErrors(monitoringForm, null);
    const submit = document.getElementById('monitoring-submit');
    const value = monitoringForm.elements.monitoringStartDate.value;
    if (!value) {
      setFormErrors(monitoringForm, { monitoringStartDate: 'Choisissez une date.' });
      return;
    }
    setButtonLoading(submit, true, 'Mise à jour…');
    try {
      const result = await api.patch('/settings', { monitoringStartDate: value });
      settingsData.monitoringStartDate = result.monitoringStartDate;
      const kpi = document.getElementById('monitoring-kpi');
      const system = document.getElementById('system-monitoring');
      if (kpi) kpi.textContent = formatDate(result.monitoringStartDate, { short: true });
      if (system) system.textContent = formatDate(result.monitoringStartDate);
      toast('La date de début du suivi a été mise à jour.', { type: 'success' });
      setButtonLoading(submit, false);
    } catch (error) {
      if (error.details && typeof error.details === 'object') setFormErrors(monitoringForm, error.details);
      toast(error.message || 'Mise à jour impossible.', { type: 'error' });
      setButtonLoading(submit, false);
    }
  });

  const passwordForm = document.getElementById('password-form');
  passwordForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormErrors(passwordForm, null);
    const submit = document.getElementById('password-submit');
    const currentPassword = passwordForm.elements.currentPassword.value;
    const newPassword = passwordForm.elements.newPassword.value;
    const confirmPassword = passwordForm.elements.confirmPassword.value;
    const errors = {};
    if (!currentPassword) errors.currentPassword = 'Saisissez votre mot de passe actuel.';
    if (newPassword.length < 10) errors.newPassword = 'Au moins 10 caractères.';
    else if (!/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) errors.newPassword = 'Ajoutez au moins une lettre et un chiffre.';
    if (newPassword !== confirmPassword) errors.confirmPassword = 'Les mots de passe ne correspondent pas.';
    if (Object.keys(errors).length) {
      setFormErrors(passwordForm, errors);
      return;
    }
    setButtonLoading(submit, true, 'Modification…');
    try {
      await api.post('/auth/password', { currentPassword, newPassword });
      passwordForm.reset();
      toast('Mot de passe modifié. Les autres sessions ont été fermées.', { type: 'success', title: 'Sécurité' });
    } catch (error) {
      if (error.details && typeof error.details === 'object') setFormErrors(passwordForm, error.details);
      toast(error.status === 429 ? 'Trop de tentatives. Patientez avant de réessayer.' : error.message || 'Modification impossible.', { type: 'error' });
    } finally {
      setButtonLoading(submit, false);
    }
  });

  const scheduleForm = document.getElementById('schedule-form');
  scheduleForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormErrors(scheduleForm, null);
    const submit = document.getElementById('schedule-submit');
    const year = Number(scheduleForm.elements.year.value);
    setButtonLoading(submit, true, 'Synchronisation…');
    try {
      const result = await api.post('/settings/schedule', { year });
      if (!settingsData.scheduleYears.includes(result.year)) {
        settingsData.scheduleYears.push(result.year);
        settingsData.scheduleYears.sort((a, b) => a - b);
        const kpi = document.getElementById('schedule-years-kpi');
        const years = document.getElementById('system-years');
        if (kpi) kpi.textContent = settingsData.scheduleYears.length;
        if (years) years.textContent = settingsData.scheduleYears.join(', ');
      }
      toast(`${result.created} déclaration(s) créée(s) pour ${result.year} (${result.rules} règle(s)).`, { type: 'success', title: 'Échéancier synchronisé' });
    } catch (error) {
      if (error.details && typeof error.details === 'object') setFormErrors(scheduleForm, error.details);
      toast(error.message || 'Synchronisation impossible.', { type: 'error' });
    } finally {
      setButtonLoading(submit, false);
    }
  });

  document.getElementById('refresh-activity')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    setButtonLoading(button, true, 'Actualisation…');
    try {
      activity = await api.get('/settings/activity?limit=50');
      const container = document.getElementById('activity-content');
      if (container) {
        container.innerHTML = activity.length ? `<div class="activity-list">${activity.map((entry) => `
          <div class="activity-row">
            <span class="activity-dot ${entry.action?.includes('password') ? 'danger' : entry.action?.includes('status') || entry.action?.includes('monitoring') ? 'warn' : ''}" aria-hidden="true"></span>
            <div class="activity-copy">
              <p>${escapeHtml(entry.description)}</p>
              <span class="activity-time">${escapeHtml(formatDateTime(entry.createdAt))}${entry.user ? ` · ${escapeHtml(entry.user.name)}` : ''}</span>
            </div>
          </div>
        `).join('')}</div>` : emptyState({ title: 'Aucune activité', message: 'Les prochaines modifications apparaîtront ici.', iconName: 'clock' });
      }
      toast('Journal actualisé.', { type: 'success' });
    } catch (error) {
      toast(error.message || 'Actualisation impossible.', { type: 'error' });
    } finally {
      setButtonLoading(button, false);
    }
  });
}

async function loadActivity() {
  if (sessionUser?.role !== 'admin') return;
  try {
    activity = await api.get('/settings/activity?limit=50');
  } catch {
    activity = [];
  }
}

async function loadHealth() {
  try {
    await api.get('/health');
    health = true;
  } catch {
    health = false;
  }
}

(async function init() {
  const session = await initProtectedPage({
    active: 'settings',
    eyebrow: 'Administration',
    title: 'Paramètres',
    subtitle: 'Profil, sécurité, date de suivi et journal des actions.',
    actions: [{ label: 'Voir les règles fiscales', href: '/pages/tax-rules.html', icon: 'rules', variant: 'secondary' }]
  });
  if (!session) return;
  sessionUser = session.user;

  try {
    const [settingsResult] = await Promise.all([api.get('/settings'), loadHealth(), loadActivity()]);
    settingsData = settingsResult;
    sessionUser = settingsData.profile ?? session.user;
    render();
  } catch (error) {
    content.innerHTML = `<div class="card">${emptyState({
      title: 'Paramètres indisponibles',
      message: error.message || 'Impossible de charger les paramètres.',
      action: '<button type="button" class="btn btn-secondary btn-sm" id="retry-settings">Réessayer</button>',
      iconName: 'warning'
    })}</div>`;
    document.getElementById('retry-settings')?.addEventListener('click', () => window.location.reload());
    toast(error.message || 'Chargement impossible.', { type: 'error' });
  }
})();
