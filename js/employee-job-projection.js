'use strict';

/*
 * Employee-safe projection for curtain measurement jobs.
 * Job data is nested and may contain private deposits, discounts, rates,
 * room price breakdowns and photos. Only operational fields are retained.
 * This module is pure and does not access Firestore or browser storage.
 */
const HEAD_FIELDS = Object.freeze([
  'name', 'phone', 'addr', 'date', 'install'
]);
const ROOM_FIELDS = Object.freeze(['name']);
const WINDOW_FIELDS = Object.freeze([
  'w','h','hb','hd','type','lining','velvet','mount','model','full',
  'fabric','note','rt','rollerProduct','ctrl','color','meters','dim',
  'item','lm','pc','w2','h2','sd','sd2','pm','ins','lay','chm','vlm',
  'pcn','rl1','rp1','rl2','rp2','rl3','rp3',
  'w3','h3','sd3','w4','h4','sd4','w5','h5','sd5','w6','h6','sd6',
  'w7','h7','sd7','w8','h8','sd8','w9','h9','sd9','w10','h10','sd10'
]);

function scalarCopy(source, fields, label) {
  const out = {};
  for (const key of fields) {
    if (!Object.hasOwn(source, key)) continue;
    const value = source[key];
    if (value === null || ['string','number','boolean'].includes(typeof value)) {
      out[key] = value;
    } else {
      throw new Error('EMPLOYEE_JOB_INVALID_FIELD:' + label + ':' + key);
    }
  }
  return out;
}

function projectEmployeeJob(job) {
  if (!job || typeof job !== 'object' || Array.isArray(job) ||
      job.id == null || !String(job.id).trim() || String(job.id).includes('/')) {
    throw new Error('EMPLOYEE_JOB_ID_REQUIRED');
  }
  if (!job.head || typeof job.head !== 'object' || Array.isArray(job.head) ||
      !Array.isArray(job.rooms)) {
    throw new Error('EMPLOYEE_JOB_SHAPE_INVALID:' + job.id);
  }

  const head = scalarCopy(job.head, HEAD_FIELDS, 'head');
  const rooms = job.rooms.map((room, roomIndex) => {
    if (!room || typeof room !== 'object' || Array.isArray(room) ||
        !Array.isArray(room.wins)) {
      throw new Error('EMPLOYEE_JOB_ROOM_INVALID:' + roomIndex);
    }
    const safeRoom = scalarCopy(room, ROOM_FIELDS, 'room:' + roomIndex);
    safeRoom.wins = room.wins.map((win, winIndex) => {
      if (!win || typeof win !== 'object' || Array.isArray(win)) {
        throw new Error('EMPLOYEE_JOB_WINDOW_INVALID:' + roomIndex + ':' + winIndex);
      }
      return scalarCopy(win, WINDOW_FIELDS, 'window:' + roomIndex + ':' + winIndex);
    });
    return safeRoom;
  });

  return Object.freeze({
    id: String(job.id),
    head: Object.freeze(head),
    rooms: Object.freeze(rooms.map(room => Object.freeze({
      ...room,
      wins: Object.freeze(room.wins.map(win => Object.freeze(win)))
    }))),
    kind: typeof job.kind === 'string' ? job.kind : 'curtain',
    saved: job.saved === true,
    updated: Number.isFinite(Number(job.updated)) ? Number(job.updated) : 0
  });
}

function projectEmployeeJobs(records) {
  if (!records || typeof records !== 'object' || Array.isArray(records)) {
    throw new Error('EMPLOYEE_JOBS_REQUIRED');
  }
  const out = {};
  for (const [id, job] of Object.entries(records)) {
    const safe = projectEmployeeJob({ ...job, id: job && job.id != null ? job.id : id });
    if (safe.id !== id) throw new Error('EMPLOYEE_JOB_KEY_ID_MISMATCH:' + id);
    out[id] = safe;
  }
  return Object.freeze(out);
}

module.exports = { HEAD_FIELDS, ROOM_FIELDS, WINDOW_FIELDS, projectEmployeeJob, projectEmployeeJobs };
