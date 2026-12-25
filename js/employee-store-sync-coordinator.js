'use strict';

const { createEmployeeKappSnapshot } = require('./employee-kapp-snapshot-adapter');
const { mergeEmployeeOperationalDocuments } = require('./employee-operational-merge');

/*
 * Role-aware store sync coordinator prototype.
 * It composes the already-tested projection/publisher/reader modules but is
 * intentionally not wired into index.html or the legacy KAPP runtime.
 */

function createEmployeeStoreSyncCoordinator(options) {
  options = options || {};
  const { session, publisher, reader, operationalReader, adaptSnapshot, buildPublicationPlan } = options;
  if (!session || !session.uid || !session.storeId ||
      !['manager', 'employee'].includes(session.role) ||
      session.emailVerified !== true || session.membershipActive !== true) {
    throw new Error('STORE_SYNC_SESSION_INVALID');
  }

  if (session.role === 'manager') {
    if (!publisher || typeof publisher.publish !== 'function' ||
        typeof adaptSnapshot !== 'function' ||
        typeof buildPublicationPlan !== 'function') {
      throw new TypeError('manager publisher and snapshot adapters are required');
    }
    const managerApi = {
      role: 'manager',
      publishSnapshot: async function(snapshot) {
        const adapted = adaptSnapshot(snapshot);
        const plan = buildPublicationPlan(adapted, session.storeId);
        if (!plan || plan.storeId !== session.storeId ||
            plan.mode !== 'employee-view-publication-plan' || plan.executed !== false) {
          throw new Error('STORE_SYNC_PUBLICATION_PLAN_INVALID');
        }
        return publisher.publish(plan);
      }
    };
    if (operationalReader && typeof operationalReader.listOperationalDocuments === 'function') {
      managerApi.mergeOperationalDocuments = async function(snapshot) {
        if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
          throw new Error('MANAGER_KAPP_SNAPSHOT_REQUIRED');
        }
        const documents = await operationalReader.listOperationalDocuments();
        return mergeEmployeeOperationalDocuments(snapshot, documents);
      };
    }
    return Object.freeze(managerApi);
  }

  if (!reader || typeof reader.list !== 'function' || typeof reader.get !== 'function') {
    throw new TypeError('employee reader is required');
  }

  async function nested(kind, parents) {
    const out = [];
    for (const parent of parents) {
      const rows = await reader.list(kind, parent.id);
      out.push({ parentId: parent.id, rows });
    }
    return out;
  }

  return Object.freeze({
    role: 'employee',
    loadEmployeeSnapshot: async function() {
      const [jobs, cats, whf, whs, invg, inv, stkg, fabs, sales, inventory, movements, customerAccounts] = await Promise.all([
        reader.list('jobs'),
        reader.list('cats'),
        reader.list('whf'),
        reader.list('whs'),
        reader.list('invg'),
        reader.list('inv'),
        reader.list('stkg'),
        reader.list('fabs'),
        reader.list('sales'),
        reader.list('inventory'),
        reader.list('movements'),
        reader.list('customerAccounts')
      ]);
      const [lines, priceEdits, rolls, fabItems] = await Promise.all([
        nested('lines', sales),
        nested('priceEdits', sales),
        nested('rolls', inventory),
        nested('fabItems', fabs)
      ]);
      const keyedJobs = Object.fromEntries(jobs.map(row => [row.id, row.data]));
      const collections = Object.freeze({
        jobs: Object.freeze(keyedJobs), cats, whf, whs, invg, inv, stkg, fabs, sales, inventory, movements, customerAccounts,
        lines: Object.freeze(lines),
        priceEdits: Object.freeze(priceEdits),
        rolls: Object.freeze(rolls),
        fabItems: Object.freeze(fabItems)
      });
      const kappPayload = createEmployeeKappSnapshot(collections);
      return Object.freeze({
        mode: 'employee-store-snapshot',
        storeId: session.storeId,
        collections,
        kappPayload
      });
    }
  });
}

module.exports = { createEmployeeStoreSyncCoordinator };
