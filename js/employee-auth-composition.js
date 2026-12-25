'use strict';

/* Composes the auth-first browser runtime with its Arabic view controller.
 * State notifications are wired at runtime construction time because the
 * runtime is immutable. No DOM, Firebase initialization, or app startup is
 * performed until the returned start() method is called.
 */
const { createEmployeeBrowserRuntime } = require('./employee-browser-runtime');
const { createEmployeeAuthShell } = require('./employee-auth-shell');

function createEmployeeAuthComposition(options) {
  options = options || {};
  if (!options.runtimeOptions || typeof options.runtimeOptions !== 'object') {
    throw new TypeError('runtimeOptions is required');
  }
  if (!options.view || typeof options.view !== 'object') {
    throw new TypeError('view is required');
  }
  let shell = null;
  const runtime = createEmployeeBrowserRuntime({
    ...options.runtimeOptions,
    onState: state => {
      if (shell) shell.handleState(state);
      if (typeof options.onState === 'function') options.onState(state);
    }
  });
  shell = createEmployeeAuthShell({ runtime, view: options.view });
  if (typeof options.view.bind === 'function') options.view.bind(shell);
  return Object.freeze({
    runtime,
    shell,
    start: () => shell.start(),
    stop: () => runtime.stop()
  });
}

module.exports = { createEmployeeAuthComposition };
