// Runs in progress, kept in IndexedDB so a refresh does not lose them.
// Its structured clone preserves the links between stations, lines and trains.

import { Director } from './game/director';
import { Game, RULES } from './game/sim';
import { Water } from './game/world';

export type Slot = 'run' | 'daily';

/** Bump when the fields of Game change shape. */
const VERSION = `2.${RULES}`;

export function pack(g: Game) {
  // Water is rebuilt from the city; events are only for the current frame.
  const { water, events, ...data } = g;
  return { version: VERSION, data };
}

export function unpack(saved: unknown): Game | null {
  const s = saved as ReturnType<typeof pack> | undefined;
  if (!s || s.version !== VERSION) return null;
  return Object.assign(Object.create(Game.prototype) as Game, s.data, {
    water: new Water(s.data.city),
    events: [],
    director: Object.assign(Object.create(Director.prototype) as Director, s.data.director),
  });
}

let ready: IDBDatabase | null = null;
let db: Promise<IDBDatabase> | null = null;
function open() {
  return (db ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('linework', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('runs');
    req.onsuccess = () => resolve((ready = req.result));
    req.onerror = () => reject(req.error);
  }));
}

/** Null when there is nothing usable, or storage is blocked. */
export async function loadRun(slot: Slot): Promise<Game | null> {
  try {
    const store = (await open()).transaction('runs').objectStore('runs');
    return await new Promise((resolve, reject) => {
      const req = store.get(slot);
      req.onsuccess = () => {
        try {
          resolve(unpack(req.result));
        } catch (e) {
          reject(e);
        }
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

/** Store a run, or clear the slot with null. Without storage the game still plays; it just can't be resumed. */
export async function saveRun(slot: Slot, g: Game | null) {
  try {
    // No waiting once open, and an explicit commit: the page may be closing.
    const tx = (ready ?? (await open())).transaction('runs', 'readwrite');
    if (g) tx.objectStore('runs').put(pack(g), slot);
    else tx.objectStore('runs').delete(slot);
    tx.commit();
  } catch {
    /* ignore */
  }
}
