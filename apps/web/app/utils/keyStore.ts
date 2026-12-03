// Controller identity, kept in IndexedDB. The private CryptoKey is non-extractable:
// script can use it to sign but can never read its bytes.
export interface ControllerIdentity {
  deviceId: string;
  controllerId: string;
  keyId: string;
  userId: string;
  name: string;
  privateKey: CryptoKey;
  publicKey: string;
  createdAt: number;
}

export interface PendingKey {
  privateKey: CryptoKey;
  publicKey: string;
}

const DB = 'macpilot';
const STORE = 'identity';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const r = fn(db.transaction(STORE, mode).objectStore(STORE));
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  } finally {
    db.close();
  }
}

export const keyStore = {
  /** One controller identity (key pair) per user, per Mac, per browser. */
  get: (userId: string, deviceId: string) =>
    tx<ControllerIdentity | undefined>('readonly', (s) =>
      s.get(`controller:${userId}:${deviceId}`),
    ),
  all: (userId: string) =>
    tx<ControllerIdentity[]>('readonly', (s) =>
      s.getAll(IDBKeyRange.bound(`controller:${userId}:`, `controller:${userId}:\uffff`)),
    ),
  put: (id: ControllerIdentity) =>
    tx('readwrite', (s) => s.put(id, `controller:${id.userId}:${id.deviceId}`)),
  remove: (userId: string, deviceId: string) =>
    tx('readwrite', (s) => s.delete(`controller:${userId}:${deviceId}`)),
  /** A key generated for an in-progress pairing (kept so a reload doesn't lose it). */
  getPending: (userId: string) =>
    tx<PendingKey | undefined>('readonly', (s) => s.get(`pending:${userId}`)),
  putPending: (userId: string, k: PendingKey) =>
    tx('readwrite', (s) => s.put(k, `pending:${userId}`)),
  removePending: (userId: string) => tx('readwrite', (s) => s.delete(`pending:${userId}`)),
};
