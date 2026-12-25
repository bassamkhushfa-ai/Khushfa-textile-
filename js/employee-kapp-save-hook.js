'use strict';

/*
 * Debounced bridge from the legacy KAPP local-save callback to the employee
 * Firestore commit runtime. Commits are serialized; edits made during a commit
 * schedule a second pass after the first durable baseline update.
 */
function createEmployeeKappSaveHook(options) {
  options = options || {};
  const { target, commit } = options;
  if (!target || typeof target !== 'object' || typeof commit !== 'function') {
    throw new TypeError('target and employee commit callback are required');
  }
  const delayMs = Number.isFinite(options.delayMs) && options.delayMs >= 0
    ? options.delayMs : 500;
  const scheduleTimer = options.setTimeout || setTimeout;
  const cancelTimer = options.clearTimeout || clearTimeout;
  const onError = typeof options.onError === 'function' ? options.onError : function(){};
  const previous = target.__ks;
  let timer = null, inFlight = null, queued = false, stopped = false;

  function schedule() {
    if (stopped || target.__ksApplying) return;
    if (inFlight) {
      queued = true;
      return;
    }
    if (timer !== null) cancelTimer(timer);
    timer = scheduleTimer(function() {
      timer = null;
      flush();
    }, delayMs);
  }

  function flush() {
    if (stopped) return Promise.resolve({ skipped:true });
    if (timer !== null) {
      cancelTimer(timer);
      timer = null;
    }
    if (inFlight) {
      queued = true;
      return inFlight;
    }
    inFlight = Promise.resolve().then(commit).catch(function(error) {
      try { onError(error); } catch (_) {}
      return Object.freeze({ committed:false, error });
    }).finally(function() {
      inFlight = null;
      if (queued && !stopped) {
        queued = false;
        schedule();
      }
    });
    return inFlight;
  }

  target.__ks = schedule;
  return Object.freeze({
    flush,
    stop: function() {
      if (stopped) return;
      stopped = true;
      queued = false;
      if (timer !== null) cancelTimer(timer);
      timer = null;
      if (target.__ks === schedule) {
        if (previous === undefined) delete target.__ks;
        else target.__ks = previous;
      }
    },
    pending: function() { return timer !== null || !!inFlight || queued; }
  });
}

module.exports = { createEmployeeKappSaveHook };
