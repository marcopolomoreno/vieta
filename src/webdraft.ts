/**
 * Rascunho automático no navegador. Sem arquivos locais, fechar a aba perderia o trabalho: as
 * worksheets com alterações não salvas ficam no IndexedDB (que, ao contrário do localStorage, não
 * tem teto de 5 MB, e as saídas com gráficos pesam) e voltam na próxima visita.
 */

export interface Draft {
  /** Nome para mostrar ("notas.vws", "Sem título (2)"). */
  name: string;
  /** A worksheet inteira, no formato .vws. */
  text: string;
}

const DB = 'vieta';
const STORE = 'draft';
const KEY = 'session';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Guarda os rascunhos (lista vazia apaga o que havia). */
export async function saveDrafts(drafts: Draft[]): Promise<void> {
  if (drafts.length === 0) await run('readwrite', (s) => s.delete(KEY));
  else await run('readwrite', (s) => s.put(drafts, KEY));
}

export async function loadDrafts(): Promise<Draft[]> {
  const v: unknown = await run('readonly', (s) => s.get(KEY));
  if (!Array.isArray(v)) return [];
  return v.filter((d): d is Draft => typeof d?.name === 'string' && typeof d?.text === 'string');
}
