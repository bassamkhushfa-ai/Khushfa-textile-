'use strict';

/* Small DOM adapter for the isolated Arabic employee sign-in prototype.
 * The caller supplies the root element and a trusted invitation-context
 * predicate; this module never initializes Firebase or reads URL secrets.
 */
function createEmployeeLoginView(options) {
  options = options || {};
  const root = options.root;
  if (!root || typeof root.querySelector !== 'function') {
    throw new TypeError('root.querySelector is required');
  }
  const hasInvitation = typeof options.hasInvitation === 'function'
    ? options.hasInvitation
    : () => false;
  const selectors = {
    form: '[data-auth-form]',
    email: '[data-auth-email]',
    password: '[data-auth-password]',
    message: '[data-auth-message]',
    status: '[data-auth-status]',
    signInMode: '[data-auth-mode="sign-in"]',
    createMode: '[data-auth-mode="create"]',
    managerCreateMode: '[data-auth-mode="manager-create"]',
    submit: '[data-auth-submit]',
    resend: '[data-auth-resend]',
    resetPassword: '[data-auth-reset-password]',
    refresh: '[data-auth-refresh]',
    signOut: '[data-auth-sign-out]',
    busy: '[data-auth-busy]'
  };
  const nodes = {};
  for (const [name, selector] of Object.entries(selectors)) {
    nodes[name] = root.querySelector(selector);
    if (!nodes[name]) throw new TypeError('Missing employee auth view element: ' + selector);
  }
  let shell = null;
  function readCredentials() {
    return {
      email: String(nodes.email.value || '').trim(),
      password: String(nodes.password.value || '')
    };
  }
  function setBusy(value) {
    for (const name of ['submit','signInMode','createMode','managerCreateMode','resend','resetPassword','refresh','signOut']) {
      nodes[name].disabled = !!value;
    }
    nodes.busy.hidden = !value;
  }
  function setMode(mode) {
    const creating = mode === 'create';
    const creatingManager = mode === 'manager-create';
    nodes.submit.textContent = creating ? 'إنشاء حساب الموظف' : creatingManager ? 'إنشاء حساب المدير' : 'تسجيل الدخول';
    nodes.signInMode.setAttribute('aria-pressed', String(!creating && !creatingManager));
    nodes.createMode.setAttribute('aria-pressed', String(creating));
    nodes.managerCreateMode.setAttribute('aria-pressed', String(creatingManager));
    nodes.createMode.hidden = !hasInvitation();
    nodes.managerCreateMode.hidden = hasInvitation();
  }
  function render(state) {
    state = state || {};
    nodes.message.textContent = String(state.message || '');
    nodes.status.textContent = String(state.status || '');
    nodes.status.setAttribute('data-state', String(state.status || 'idle'));
    nodes.resend.hidden = !state.canResend;
    nodes.refresh.hidden = !state.canRefresh;
    nodes.signOut.hidden = !state.canSignOut;
    nodes.createMode.hidden = !hasInvitation();
    nodes.managerCreateMode.hidden = hasInvitation();
    if (state.role) nodes.status.setAttribute('data-role', String(state.role));
    else nodes.status.removeAttribute('data-role');
    setMode(state.mode || 'sign-in');
  }
  function bind(controller) {
    if (!controller) throw new TypeError('auth controller is required');
    shell = controller;
    nodes.form.addEventListener('submit', event => {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      void shell.submit();
    });
    nodes.signInMode.addEventListener('click', () => shell.setMode('sign-in'));
    nodes.createMode.addEventListener('click', () => {
      if (hasInvitation()) shell.setMode('create');
    });
    nodes.managerCreateMode.addEventListener('click', () => {
      if (!hasInvitation()) shell.setMode('manager-create');
    });
    nodes.resend.addEventListener('click', () => { void shell.resend(); });
    nodes.resetPassword.addEventListener('click', () => { void shell.resetPassword(); });
    nodes.refresh.addEventListener('click', () => { void shell.refresh(); });
    nodes.signOut.addEventListener('click', () => { void shell.signOut(); });
    setMode('sign-in');
    return controller;
  }
  setMode('sign-in');
  return Object.freeze({ render, readCredentials, setBusy, setMode, hasInvitation, bind });
}

module.exports = { createEmployeeLoginView };
