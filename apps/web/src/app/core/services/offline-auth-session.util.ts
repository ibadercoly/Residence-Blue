import type { AuthUser } from './auth.service';

export const OFFLINE_SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 heures (décision Direction #8)

const OFFLINE_AUTH_DB = 'residence_blue_offline_auth';
const OFFLINE_AUTH_VERSION = 1;
const STORE_KEYS = 'keys';
const STORE_SESSIONS = 'sessions';
const ACTIVE_KEY_ID = 'offline_session_aes_key';
const ACTIVE_SESSION_ID = 'current';

export interface OfflineSessionSnapshot {
  user: AuthUser;
  savedAtMs: number;
  expiresAtMs: number;
}

interface StoredEncryptedSession {
  id: string;
  encrypted: boolean;
  iv?: number[];
  ciphertext?: number[];
  plain?: OfflineSessionSnapshot;
  expiresAtMs: number;
}

function openOfflineAuthDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(OFFLINE_AUTH_DB, OFFLINE_AUTH_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_KEYS)) {
          db.createObjectStore(STORE_KEYS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
          db.createObjectStore(STORE_SESSIONS, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbGet<T>(db: IDBDatabase, storeName: string, key: string): Promise<T | null> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbPut(db: IDBDatabase, storeName: string, value: unknown): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function idbDelete(db: IDBDatabase, storeName: string, key: string): Promise<void> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function getOrCreateAesKey(db: IDBDatabase): Promise<CryptoKey | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    return null;
  }
  const existing = await idbGet<{ id: string; key: CryptoKey }>(db, STORE_KEYS, ACTIVE_KEY_ID);
  if (existing?.key) {
    return existing.key;
  }
  try {
    // Clé AES-GCM 256 bits non-extractible conservée uniquement dans IndexedDB
    const key = await crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
    await idbPut(db, STORE_KEYS, { id: ACTIVE_KEY_ID, key });
    return key;
  } catch {
    return null;
  }
}

/**
 * Mémorise localement le profil utilisateur (sans aucun jeton JWT ni secret)
 * chiffré en AES-GCM 256 dans IndexedDB pour permettre la consultation/saisie hors ligne (max 8h).
 */
export async function saveEncryptedOfflineSession(
  user: AuthUser,
  ttlMs: number = OFFLINE_SESSION_TTL_MS,
): Promise<void> {
  const db = await openOfflineAuthDb();
  if (!db) return;

  const now = Date.now();
  const snapshot: OfflineSessionSnapshot = {
    user,
    savedAtMs: now,
    expiresAtMs: now + ttlMs,
  };

  try {
    const key = await getOrCreateAesKey(db);
    if (key && typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const encoded = new TextEncoder().encode(JSON.stringify(snapshot));
      const encryptedBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
      const record: StoredEncryptedSession = {
        id: ACTIVE_SESSION_ID,
        encrypted: true,
        iv: Array.from(iv),
        ciphertext: Array.from(new Uint8Array(encryptedBuf)),
        expiresAtMs: snapshot.expiresAtMs,
      };
      await idbPut(db, STORE_SESSIONS, record);
      return;
    }

    // Repli en contexte non sécurisé sans WebCrypto (jamais localStorage/sessionStorage)
    const fallbackRecord: StoredEncryptedSession = {
      id: ACTIVE_SESSION_ID,
      encrypted: false,
      plain: snapshot,
      expiresAtMs: snapshot.expiresAtMs,
    };
    await idbPut(db, STORE_SESSIONS, fallbackRecord);
  } finally {
    db.close();
  }
}

/**
 * Restaure la session hors ligne si elle existe et n'a pas dépassé 8 heures.
 */
export async function loadEncryptedOfflineSession(
  nowMs: number = Date.now(),
): Promise<OfflineSessionSnapshot | null> {
  const db = await openOfflineAuthDb();
  if (!db) return null;

  try {
    const record = await idbGet<StoredEncryptedSession>(db, STORE_SESSIONS, ACTIVE_SESSION_ID);
    if (!record) return null;

    if (nowMs >= record.expiresAtMs) {
      await idbDelete(db, STORE_SESSIONS, ACTIVE_SESSION_ID);
      return null;
    }

    if (record.encrypted && record.iv && record.ciphertext) {
      if (typeof crypto === 'undefined' || !crypto.subtle || typeof TextDecoder === 'undefined') {
        return null;
      }
      const keyEntry = await idbGet<{ id: string; key: CryptoKey }>(db, STORE_KEYS, ACTIVE_KEY_ID);
      if (!keyEntry?.key) return null;
      try {
        const plainBuf = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: new Uint8Array(record.iv) },
          keyEntry.key,
          new Uint8Array(record.ciphertext),
        );
        const parsed = JSON.parse(new TextDecoder().decode(plainBuf)) as OfflineSessionSnapshot;
        if (!parsed?.user?.id || nowMs >= parsed.expiresAtMs) {
          await idbDelete(db, STORE_SESSIONS, ACTIVE_SESSION_ID);
          return null;
        }
        return parsed;
      } catch {
        await idbDelete(db, STORE_SESSIONS, ACTIVE_SESSION_ID);
        return null;
      }
    }

    if (record.plain?.user?.id && nowMs < record.plain.expiresAtMs) {
      return record.plain;
    }
    return null;
  } finally {
    db.close();
  }
}

/** Efface définitivement la session hors ligne (déconnexion explicite ou révocation serveur). */
export async function clearEncryptedOfflineSession(): Promise<void> {
  const db = await openOfflineAuthDb();
  if (!db) return;
  try {
    await idbDelete(db, STORE_SESSIONS, ACTIVE_SESSION_ID);
  } finally {
    db.close();
  }
}
