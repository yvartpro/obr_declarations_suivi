import { icon } from './components/icons.js';
import { escapeHtml } from './format.js';

let modalSequence = 0;

export function toast(message, { type = 'info', title = null, timeout = 5200 } = {}) {
  const stack = document.getElementById('toast-stack') ?? createToastStack();
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const iconName = type === 'success' ? 'check' : type === 'error' ? 'warning' : type === 'warn' ? 'warning' : 'clock';
  toast.innerHTML = `
    ${icon(iconName, { size: 17 })}
    <div>
      ${title ? `<strong>${escapeHtml(title)}</strong>` : ''}
      <p>${escapeHtml(message)}</p>
    </div>
  `;
  stack.append(toast);
  while (stack.children.length > 4) stack.firstElementChild?.remove();

  const remove = () => {
    if (!toast.isConnected) return;
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(4px)';
    setTimeout(() => toast.remove(), 130);
  };
  setTimeout(remove, timeout);
  toast.addEventListener('click', remove);
  return remove;
}

function createToastStack() {
  const stack = document.createElement('div');
  stack.id = 'toast-stack';
  stack.className = 'toast-stack';
  stack.setAttribute('aria-live', 'polite');
  document.body.append(stack);
  return stack;
}

export function openModal({
  title,
  subtitle = '',
  body,
  footer = '',
  size = '',
  closeOnBackdrop = true,
  onMount = null,
  labelledBy = null
}) {
  const id = `modal-title-${++modalSequence}`;
  const root = document.createElement('div');
  root.className = 'modal-backdrop';
  root.innerHTML = `
    <section class="modal ${size ? `modal-${size}` : ''}" role="dialog" aria-modal="true" aria-labelledby="${labelledBy ?? id}" tabindex="-1">
      <header class="modal-header">
        <div>
          <h2 id="${id}">${escapeHtml(title)}</h2>
          ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}
        </div>
        <button type="button" class="icon-btn modal-close" aria-label="Fermer la fenêtre">${icon('close', { size: 18 })}</button>
      </header>
      <div class="modal-body">${body}</div>
      ${footer ? `<footer class="modal-footer">${footer}</footer>` : ''}
    </section>
  `;

  const previousFocus = document.activeElement;
  const modal = root.querySelector('.modal');
  const bodyEl = root.querySelector('.modal-body');
  const footerEl = root.querySelector('.modal-footer');
  let closed = false;

  const onKeydown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [...modal.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )].filter((element) => element.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKeydown);
    document.body.classList.remove('modal-open');
    root.remove();
    if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
  };

  root.querySelector('.modal-close').addEventListener('click', close);
  if (closeOnBackdrop) {
    root.addEventListener('mousedown', (event) => {
      if (event.target === root) close();
    });
  }

  document.addEventListener('keydown', onKeydown);
  document.body.classList.add('modal-open');
  document.body.append(root);
  modal.focus({ preventScroll: true });

  if (onMount) onMount({ root, modal, body: bodyEl, footer: footerEl, close });
  const autofocus = modal.querySelector('[autofocus]');
  if (autofocus) autofocus.focus({ preventScroll: true });

  return { root, modal, body: bodyEl, footer: footerEl, close };
}

export function confirmDialog({
  title = 'Confirmer',
  message,
  confirmLabel = 'Confirmer',
  cancelLabel = 'Annuler',
  danger = false
}) {
  return new Promise((resolve) => {
    const modal = openModal({
      title,
      body: `<p class="mb-0">${escapeHtml(message)}</p>`,
      footer: `
        <button type="button" class="btn btn-secondary" data-cancel>${escapeHtml(cancelLabel)}</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : ''}" data-confirm>${escapeHtml(confirmLabel)}</button>
      `,
      onMount({ footer, close }) {
        footer.querySelector('[data-cancel]').addEventListener('click', () => {
          close();
          resolve(false);
        });
        footer.querySelector('[data-confirm]').addEventListener('click', () => {
          close();
          resolve(true);
        });
      }
    });
    modal.root.addEventListener('mousedown', (event) => {
      if (event.target === modal.root) resolve(false);
    });
    document.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') resolve(false);
      },
      { once: true }
    );
  });
}

export function setButtonLoading(button, loading, loadingLabel = 'Enregistrement…') {
  if (!button) return;
  if (loading) {
    if (!button.dataset.originalHtml) button.dataset.originalHtml = button.innerHTML;
    button.disabled = true;
    button.innerHTML = `<span class="spinner" aria-hidden="true"></span><span>${escapeHtml(loadingLabel)}</span>`;
  } else {
    button.disabled = false;
    if (button.dataset.originalHtml) {
      button.innerHTML = button.dataset.originalHtml;
      delete button.dataset.originalHtml;
    }
  }
}

export function clearFormErrors(form) {
  form.querySelectorAll('[aria-invalid="true"]').forEach((element) => element.removeAttribute('aria-invalid'));
  form.querySelectorAll('[data-error-for]').forEach((element) => element.remove());
}

export function setFormErrors(form, details) {
  clearFormErrors(form);
  if (!details || typeof details !== 'object') return;
  let first = null;
  for (const [name, message] of Object.entries(details)) {
    const field = form.elements.namedItem(name);
    if (!field) continue;
    const input = field instanceof RadioNodeList ? field[0] : field;
    if (!(input instanceof HTMLElement)) continue;
    input.setAttribute('aria-invalid', 'true');
    const error = document.createElement('span');
    error.className = 'field-error';
    error.dataset.errorFor = name;
    error.textContent = String(message);
    input.closest('.field')?.append(error);
    if (!first) first = input;
  }
  first?.focus();
}

export function loadingBlock(message = 'Chargement des données…') {
  return `<div class="loading-block"><span class="spinner" aria-hidden="true"></span><span>${escapeHtml(message)}</span></div>`;
}

export function emptyState({ title = 'Aucun élément', message = '', action = '', iconName = 'declarations' } = {}) {
  return `
    <div class="empty-state">
      <span class="empty-icon">${icon(iconName, { size: 18 })}</span>
      <strong>${escapeHtml(title)}</strong>
      <p>${escapeHtml(message)}</p>
      ${action}
    </div>
  `;
}

export function renderPagination(container, { page, pages, total, limit, onPage }) {
  if (!container) return;
  if (!total) {
    container.innerHTML = '';
    return;
  }
  const first = (page - 1) * limit + 1;
  const last = Math.min(page * limit, total);
  const pageNumbers = [];
  const from = Math.max(1, Math.min(page - 2, pages - 4));
  const to = Math.min(pages, Math.max(page + 2, 5));
  for (let index = from; index <= to; index += 1) pageNumbers.push(index);

  container.innerHTML = `
    <span>${first}–${last} sur ${total}</span>
    <div class="pagination-buttons">
      <button type="button" class="page-btn" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''} aria-label="Page précédente">${icon('chevronLeft', { size: 14 })}</button>
      ${pageNumbers.map((number) => `<button type="button" class="page-btn ${number === page ? 'is-current' : ''}" data-page="${number}" ${number === page ? 'aria-current="page"' : ''}>${number}</button>`).join('')}
      <button type="button" class="page-btn" data-page="${page + 1}" ${page >= pages ? 'disabled' : ''} aria-label="Page suivante">${icon('chevronRight', { size: 14 })}</button>
    </div>
  `;
  container.querySelectorAll('[data-page]').forEach((button) => {
    button.addEventListener('click', () => {
      const target = Number(button.dataset.page);
      if (!button.disabled && target >= 1 && target <= pages) onPage(target);
    });
  });
}

export function statusControl(declaration) {
  return `
    <div class="segmented" role="group" aria-label="Statut de la déclaration">
      <button type="button" data-status="a_faire" aria-pressed="${declaration.status === 'a_faire'}" ${declaration.status === 'a_faire' ? '' : ''}>À faire</button>
      <button type="button" data-status="declare" aria-pressed="${declaration.status === 'declare'}">Déclaré</button>
      <button type="button" data-status="declare_paye" aria-pressed="${declaration.status === 'declare_paye'}">Payé</button>
    </div>
  `;
}

export function debounce(callback, delay = 260) {
  let timeout;
  return (...args) => {
    clearTimeout(timeout);
    timeout = setTimeout(() => callback(...args), delay);
  };
}

export function scrollToTop() {
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
