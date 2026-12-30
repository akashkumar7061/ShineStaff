// Worker names in exports, including workers who are no longer in the company.
//
// A worker who leaves keeps their account (User.leftAt). Before that existed,
// "Delete" removed the account and the records kept only its id; the name is
// still in the audit log ("Deleted worker profile for <name>").

import AuditLog from '../models/AuditLog';

const DELETED_PREFIX = 'Deleted worker profile for ';

/** Names of permanently deleted workers, by their old id. */
export const deletedWorkerNames = async (): Promise<Map<string, string>> => {
  const logs = await AuditLog.find({ entityType: 'Worker', action: 'deleted' })
    .select('entityId summary')
    .sort({ createdAt: 1 })
    .lean();
  const names = new Map<string, string>();
  for (const l of logs) {
    if (!l.summary.startsWith(DELETED_PREFIX)) continue;
    const name = l.summary.slice(DELETED_PREFIX.length).trim();
    if (name) names.set(String(l.entityId), name);
  }
  return names;
};

/**
 * Populate options for `workerId` that never lose the worker: someone who left
 * is "Ramesh (Left)", a deleted account with no known name is
 * "Deleted worker 3f2a1c" (the end of the id, so two of them stay apart).
 * A record that never had a worker stays empty.
 */
export const workerForExport = async (select: string) => {
  const names = await deletedWorkerNames();
  const uses = new Map<string, number>();
  for (const n of names.values()) uses.set(n.toLowerCase(), (uses.get(n.toLowerCase()) || 0) + 1);

  return {
    path: 'workerId',
    select: `${select} leftAt`,
    transform: (doc: any, id: any) => {
      if (doc) {
        if (!doc.leftAt) return doc;
        const plain = typeof doc.toObject === 'function' ? doc.toObject() : doc;
        // Lean results can share one object between records: never change it.
        return { ...plain, name: `${plain.name} (Left)` };
      }
      if (!id) return null;
      const key = String(id);
      const tail = key.slice(-6);
      const known = names.get(key);
      if (!known) return { _id: key, name: `Deleted worker ${tail}`, phone: '', email: '' };
      const label = (uses.get(known.toLowerCase()) || 0) > 1 ? `${known} ${tail} (Left)` : `${known} (Left)`;
      return { _id: key, name: label, phone: '', email: '' };
    }
  };
};
