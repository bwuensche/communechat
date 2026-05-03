// F066: tldraw store ↔ Yjs binding.
//
// Maps each tldraw record (id → record JSON) into a Y.Map<id, recordJson>.
// Concurrent edits to the same record id resolve via Y.Map's last-write-wins
// per key. Concurrent creates with different ids merge naturally (each gets
// its own key). Concurrent deletions of the same record converge.
//
// This is a minimal v1 binding. A future iteration may switch to a finer-
// grained mapping (Y.Map per record) so that two clients editing different
// fields of the same shape don't clobber each other. For v1, the granularity
// matches tldraw's natural diff unit (`RecordsDiff`) and keeps the wire
// protocol small.
//
// We tag updates with a sentinel origin (`LOCAL_ORIGIN` / `REMOTE_ORIGIN`)
// so the listeners on each side don't echo back changes they applied.

import type { TLStore, TLRecord } from "tldraw";
import * as Y from "yjs";

const LOCAL_ORIGIN = Symbol("commune.whiteboard.local");
const REMOTE_ORIGIN = Symbol("commune.whiteboard.remote");

const RECORDS_KEY = "tldraw-records";

/**
 * Bind a tldraw store to a Y.Doc. Returns an unbind function that detaches
 * both sides cleanly.
 *
 * Initial sync: any records already in the Y.Map are loaded into the store;
 * after that, the store and the doc track each other.
 */
export function bindTldrawToYjs(store: TLStore, doc: Y.Doc): () => void {
  const yRecords = doc.getMap<TLRecord>(RECORDS_KEY);

  // 1. Initial load: pull all records from Y into the store.
  doc.transact(() => {
    // No-op: this transact is just to keep the initial-load symmetric with
    // updates. The actual load happens just below.
  }, LOCAL_ORIGIN);

  const initialRecords: TLRecord[] = [];
  yRecords.forEach((value) => {
    if (value) initialRecords.push(value);
  });
  if (initialRecords.length > 0) {
    store.mergeRemoteChanges(() => {
      store.put(initialRecords);
    });
  }

  // 2. Forward tldraw changes → Y.Map.
  const unsubStore = store.listen(
    (entry) => {
      if (entry.source !== "user") return; // ignore mergeRemoteChanges echoes
      doc.transact(() => {
        // tldraw types `changes.added/updated/removed` as a Record keyed by
        // a discriminated record-id union. The runtime payload is a plain
        // object with string keys, so we widen to `Record<string, ...>` for
        // iteration without losing the value's `TLRecord` shape.
        const added = entry.changes.added as unknown as Record<
          string,
          TLRecord
        >;
        const updated = entry.changes.updated as unknown as Record<
          string,
          [TLRecord, TLRecord]
        >;
        const removed = entry.changes.removed as unknown as Record<
          string,
          TLRecord
        >;
        for (const id in added) {
          yRecords.set(id, added[id]!);
        }
        for (const id in updated) {
          const next = updated[id]?.[1];
          if (next) yRecords.set(id, next);
        }
        for (const id in removed) {
          yRecords.delete(id);
        }
      }, LOCAL_ORIGIN);
    },
    { source: "user", scope: "all" },
  );

  // 3. Forward Y.Map changes → tldraw store.
  const onYMapChange = (
    event: Y.YMapEvent<TLRecord>,
    transaction: Y.Transaction,
  ): void => {
    if (transaction.origin === LOCAL_ORIGIN) return;
    const toPut: TLRecord[] = [];
    const toRemove: TLRecord["id"][] = [];
    event.changes.keys.forEach((change, key) => {
      if (change.action === "delete") {
        toRemove.push(key as TLRecord["id"]);
      } else {
        const v = yRecords.get(key);
        if (v) toPut.push(v);
      }
    });
    store.mergeRemoteChanges(() => {
      if (toPut.length > 0) store.put(toPut);
      if (toRemove.length > 0) store.remove(toRemove);
    });
  };
  yRecords.observe(onYMapChange);

  return () => {
    unsubStore();
    yRecords.unobserve(onYMapChange);
  };
}

export { LOCAL_ORIGIN, REMOTE_ORIGIN };
