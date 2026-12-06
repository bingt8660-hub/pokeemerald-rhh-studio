import type { GlobalBackupSnapshot } from './globalBackup';
import type {
  DecompScriptsBundle,
  FlagsCatalogData,
  ItemCatalogEntry,
  MartsCatalogData,
  MovesAbilitiesCatalog,
  RhhManifest,
  SpeciesDataCatalog,
  SpeciesEntry,
  StudioChineseCharmapData,
  StudioUiDefaultsCatalog,
  TrainersCatalogData,
} from './types';

const DB_NAME = 'rhh_emerald_studio_db_v1';
const DB_VERSION = 2;
const STORE_NAME = 'rom_blobs';
const BACKUP_STORE_NAME = 'backup_snapshots';
const KEY_WORKING_ROM = 'working_rom_bytes';
const KEY_WORKING_BASE_ROM = 'working_base_rom_bytes';
const KEY_WORKING_META = 'working_rom_meta';
const KEY_WORKING_MANIFEST = 'working_custom_manifest';
const KEY_WORKING_SCRIPTS = 'working_custom_scripts';
const KEY_WORKING_DELTA_SNAPSHOT = 'working_delta_snapshot';
const KEY_CLEAN_BASE_ROM = 'clean_rhh_base_rom_bytes';
const EXPECTED_FULL_ROM_BYTES = 32 * 1024 * 1024;
const IDB_BLOCKED_GRACE_MS = 2800;

export function resolvePublicUrl(relPath: string): string {
  const clean = relPath.replace(/^\/+/, '');
  return new URL(clean, document.baseURI).href;
}

function formatIdbError(err: unknown, fallback: string): Error {
  const errName =
    err && typeof err === 'object' && 'name' in err && typeof (err as { name: unknown }).name === 'string'
      ? (err as { name: string }).name
      : '';
  const errMessage =
    err instanceof Error
      ? err.message
      : err && typeof err === 'object' && 'message' in err && typeof (err as { message: unknown }).message === 'string'
        ? (err as { message: string }).message
        : err !== null && err !== undefined
          ? String(err)
          : '';
  const errCode =
    err && typeof err === 'object' && 'code' in err && typeof (err as { code: unknown }).code === 'number'
      ? (err as { code: number }).code
      : 0;

  if (
    errName === 'QuotaExceededError' ||
    errName === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    errCode === 22 ||
    /quota/i.test(errName) ||
    /quota/i.test(errMessage)
  ) {
    return new Error(
      '手机/浏览器本地存储空间已满，请先删除不需要的旧备份，或点「导出备份文件 (.json)」保存到手机本地！'
    );
  }

  const detail = [errName && errName !== 'Error' ? errName : '', errMessage]
    .filter(Boolean)
    .join(': ')
    .trim();

  if (detail) {
    return new Error(`${fallback}（${detail}）`);
  }
  return new Error(fallback);
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let blockedTimer: ReturnType<typeof setTimeout> | null = null;
    const clearBlockedTimer = () => {
      if (blockedTimer !== null) {
        clearTimeout(blockedTimer);
        blockedTimer = null;
      }
    };

    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
      if (!db.objectStoreNames.contains(BACKUP_STORE_NAME)) {
        db.createObjectStore(BACKUP_STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      clearBlockedTimer();
      const db = req.result;
      if (settled) {
        // Connection opened after blocked timeout already rejected — close immediately to prevent handle leak
        db.close();
        return;
      }
      settled = true;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => {
      clearBlockedTimer();
      if (settled) return;
      settled = true;
      reject(formatIdbError(req.error, '打开浏览器本地数据库失败'));
    };
    req.onblocked = () => {
      if (settled || blockedTimer !== null) return;
      blockedTimer = setTimeout(() => {
        blockedTimer = null;
        if (settled) return;
        settled = true;
        reject(new Error('IndexedDB 升级被其他标签页占用，请关闭其他编辑器页面后重试'));
      }, IDB_BLOCKED_GRACE_MS);
    };
  });
}

export async function saveWorkingRomToCache(
  romBytes: Uint8Array,
  sourceLabel: string,
  customManifest?: RhhManifest | null,
  customScripts?: DecompScriptsBundle | null,
  isBuiltInBase?: boolean
): Promise<void> {
  try {
    const db = await openIdb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.put(new Uint8Array(romBytes), KEY_WORKING_ROM);

        const putMeta = (resolvedBuiltIn?: boolean) => {
          const meta: {
            sourceLabel: string;
            savedAt: number;
            size: number;
            isBuiltInBase?: boolean;
          } = {
            sourceLabel,
            savedAt: Date.now(),
            size: romBytes.length,
          };
          if (typeof resolvedBuiltIn === 'boolean') {
            meta.isBuiltInBase = resolvedBuiltIn;
          }
          store.put(meta, KEY_WORKING_META);
        };

        if (typeof isBuiltInBase === 'boolean') {
          putMeta(isBuiltInBase);
        } else {
          // Preserve previously recorded isBuiltInBase flag on incremental saves that omit it
          const existingMetaReq = store.get(KEY_WORKING_META);
          existingMetaReq.onsuccess = () => {
            const prev = existingMetaReq.result as { isBuiltInBase?: unknown } | undefined;
            putMeta(typeof prev?.isBuiltInBase === 'boolean' ? prev.isBuiltInBase : undefined);
          };
        }

        if (customManifest !== undefined) {
          if (customManifest === null) store.delete(KEY_WORKING_MANIFEST);
          else store.put(customManifest, KEY_WORKING_MANIFEST);
        }
        if (customScripts !== undefined) {
          if (customScripts === null) store.delete(KEY_WORKING_SCRIPTS);
          else store.put(customScripts, KEY_WORKING_SCRIPTS);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(formatIdbError(tx.error, '保存工作区 ROM 缓存失败'));
        tx.onabort = () => reject(formatIdbError(tx.error, '保存工作区 ROM 缓存事务已中止'));
      });
    } finally {
      db.close();
    }
  } catch {
    // Private browsing or quota limit — silently ignore
  }
}

export async function loadWorkingRomFromCache(): Promise<{
  bytes: Uint8Array;
  sourceLabel: string;
  savedAt: number;
  customManifest?: RhhManifest;
  customScripts?: DecompScriptsBundle;
  isBuiltInBase?: boolean;
} | null> {
  try {
    const db = await openIdb();
    try {
      const res = await new Promise<{
        bytes?: Uint8Array;
        meta?: { sourceLabel?: string; savedAt?: number; isBuiltInBase?: unknown };
        customManifest?: RhhManifest;
        customScripts?: DecompScriptsBundle;
      }>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const rBytes = store.get(KEY_WORKING_ROM);
        const rMeta = store.get(KEY_WORKING_META);
        const rMan = store.get(KEY_WORKING_MANIFEST);
        const rScr = store.get(KEY_WORKING_SCRIPTS);
        tx.oncomplete = () =>
          resolve({
            bytes: rBytes.result,
            meta: rMeta.result,
            customManifest: rMan.result,
            customScripts: rScr.result,
          });
        tx.onerror = () => reject(formatIdbError(tx.error, '读取工作区 ROM 缓存失败'));
        tx.onabort = () => reject(formatIdbError(tx.error, '读取工作区 ROM 缓存事务已中止'));
      });
      if (res.bytes && res.bytes.byteLength >= 8 * 1024 * 1024) {
        return {
          bytes: new Uint8Array(res.bytes),
          sourceLabel: res.meta?.sourceLabel || '上次缓存的 RHH ROM',
          savedAt: res.meta?.savedAt || Date.now(),
          customManifest: res.customManifest,
          customScripts: res.customScripts,
          isBuiltInBase:
            typeof res.meta?.isBuiltInBase === 'boolean' ? res.meta.isBuiltInBase : undefined,
        };
      }
      return null;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function saveWorkingBaseRomToCache(romBytes: Uint8Array | null): Promise<void> {
  try {
    const db = await openIdb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        if (romBytes === null) {
          store.delete(KEY_WORKING_BASE_ROM);
        } else {
          store.put(new Uint8Array(romBytes), KEY_WORKING_BASE_ROM);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(formatIdbError(tx.error, '保存工作区底座 ROM 缓存失败'));
        tx.onabort = () => reject(formatIdbError(tx.error, '保存工作区底座 ROM 缓存事务已中止'));
      });
    } finally {
      db.close();
    }
  } catch {
    // Private browsing or quota limit — silently ignore
  }
}

export async function loadWorkingBaseRomFromCache(): Promise<Uint8Array | null> {
  try {
    const db = await openIdb();
    try {
      const bytes = await new Promise<Uint8Array | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(KEY_WORKING_BASE_ROM);
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(formatIdbError(tx.error, '读取工作区底座 ROM 缓存失败'));
        tx.onabort = () => reject(formatIdbError(tx.error, '读取工作区底座 ROM 缓存事务已中止'));
      });
      if (bytes && bytes.byteLength >= 8 * 1024 * 1024) {
        return new Uint8Array(bytes);
      }
      return null;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function saveWorkingDeltaSnapshotToCache(
  snapshot: GlobalBackupSnapshot | null
): Promise<void> {
  try {
    const db = await openIdb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        if (snapshot === null) {
          store.delete(KEY_WORKING_DELTA_SNAPSHOT);
        } else {
          store.put(snapshot, KEY_WORKING_DELTA_SNAPSHOT);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(formatIdbError(tx.error, '保存工作区增量快照失败'));
        tx.onabort = () => reject(formatIdbError(tx.error, '保存工作区增量快照事务已中止'));
      });
    } finally {
      db.close();
    }
  } catch {
    // Private browsing or quota limit — silently ignore
  }
}

export async function loadWorkingDeltaSnapshotFromCache(): Promise<GlobalBackupSnapshot | null> {
  try {
    const db = await openIdb();
    try {
      const snap = await new Promise<unknown>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(KEY_WORKING_DELTA_SNAPSHOT);
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(formatIdbError(tx.error, '读取工作区增量快照失败'));
        tx.onabort = () => reject(formatIdbError(tx.error, '读取工作区增量快照事务已中止'));
      });
      if (
        snap &&
        typeof snap === 'object' &&
        (snap as GlobalBackupSnapshot).format === 'rhh-studio-backup'
      ) {
        return snap as GlobalBackupSnapshot;
      }
      return null;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function saveCleanBaseRomToCache(romBytes: Uint8Array): Promise<void> {
  try {
    const db = await openIdb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(new Uint8Array(romBytes), KEY_CLEAN_BASE_ROM);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(formatIdbError(tx.error, '保存内置纯净底座缓存失败'));
        tx.onabort = () => reject(formatIdbError(tx.error, '保存内置纯净底座缓存事务已中止'));
      });
    } finally {
      db.close();
    }
  } catch {
    // Ignore quota limits
  }
}

export async function loadCleanBaseRomFromCache(): Promise<Uint8Array | null> {
  try {
    const db = await openIdb();
    try {
      const bytes = await new Promise<Uint8Array | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(KEY_CLEAN_BASE_ROM);
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(formatIdbError(tx.error, '读取内置纯净底座缓存失败'));
        tx.onabort = () => reject(formatIdbError(tx.error, '读取内置纯净底座缓存事务已中止'));
      });
      if (bytes && bytes.byteLength === EXPECTED_FULL_ROM_BYTES) {
        return new Uint8Array(bytes);
      }
      return null;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function clearWorkingRomOnly(): Promise<void> {
  try {
    const db = await openIdb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.delete(KEY_WORKING_ROM);
        store.delete(KEY_WORKING_BASE_ROM);
        store.delete(KEY_WORKING_DELTA_SNAPSHOT);
        store.delete(KEY_WORKING_META);
        store.delete(KEY_WORKING_MANIFEST);
        store.delete(KEY_WORKING_SCRIPTS);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(formatIdbError(tx.error, '清理工作区 ROM 缓存失败'));
        tx.onabort = () => reject(formatIdbError(tx.error, '清理工作区 ROM 缓存事务已中止'));
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore
  }
}

const KEY_GITHUB_SYNC_CFG = 'github_sync_config_v1';

export async function saveGitHubConfigToIdb(cfg: Record<string, string>): Promise<void> {
  try {
    const db = await openIdb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(cfg, KEY_GITHUB_SYNC_CFG);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(formatIdbError(tx.error, '保存 GitHub 配置失败'));
        tx.onabort = () => reject(formatIdbError(tx.error, '保存 GitHub 配置事务已中止'));
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore
  }
}

export async function loadGitHubConfigFromIdb(): Promise<Record<string, string> | null> {
  try {
    const db = await openIdb();
    try {
      const res = await new Promise<Record<string, string> | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(KEY_GITHUB_SYNC_CFG);
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(formatIdbError(tx.error, '读取 GitHub 配置失败'));
        tx.onabort = () => reject(formatIdbError(tx.error, '读取 GitHub 配置事务已中止'));
      });
      return res && typeof res === 'object' ? res : null;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function clearAllRomCaches(): Promise<void> {
  try {
    const db = await openIdb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.delete(KEY_WORKING_ROM);
        store.delete(KEY_WORKING_BASE_ROM);
        store.delete(KEY_WORKING_DELTA_SNAPSHOT);
        store.delete(KEY_WORKING_META);
        store.delete(KEY_WORKING_MANIFEST);
        store.delete(KEY_WORKING_SCRIPTS);
        store.delete(KEY_CLEAN_BASE_ROM);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(formatIdbError(tx.error, '清理全部 ROM 缓存失败'));
        tx.onabort = () => reject(formatIdbError(tx.error, '清理全部 ROM 缓存事务已中止'));
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore
  }
}

// ==================== Emulator Save Persistence (Preserved Across ROM Cache Clears) ====================

const KEY_EMU_SRAM = 'emu_sram_bytes_v1';
const KEY_EMU_SRAM_META = 'emu_sram_meta_v1';
const KEY_EMU_STATE_PREFIX = 'emu_state_slot_v1_';

export interface EmulatorSramRecord {
  bytes: Uint8Array;
  updatedAt: number;
  mapLabel?: string;
}

export interface EmulatorStateSlotRecord {
  slot: number;
  bytes: Uint8Array;
  updatedAt: number;
  mapLabel?: string;
  thumbnailDataUrl?: string;
  note?: string;
}

function toIndependentUint8Array(raw: unknown): Uint8Array | null {
  if (raw instanceof Uint8Array && raw.byteLength > 0) {
    return new Uint8Array(raw);
  }
  if (raw instanceof ArrayBuffer && raw.byteLength > 0) {
    return new Uint8Array(raw.slice(0));
  }
  if (ArrayBuffer.isView(raw) && raw.byteLength > 0) {
    return new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  }
  return null;
}

function getEmulatorStateSlotKey(slot: number): string {
  return `${KEY_EMU_STATE_PREFIX}${slot}`;
}

export async function saveEmulatorSramToDb(bytes: Uint8Array, mapLabel?: string): Promise<void> {
  const copy = new Uint8Array(bytes);
  const db = await openIdb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(copy, KEY_EMU_SRAM);
      store.put(
        {
          updatedAt: Date.now(),
          size: copy.byteLength,
          mapLabel,
        },
        KEY_EMU_SRAM_META
      );
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(formatIdbError(tx.error, '保存模拟器电池存档失败'));
      tx.onabort = () => reject(formatIdbError(tx.error, '保存模拟器电池存档事务已中止'));
    });
  } finally {
    db.close();
  }
}

export async function loadEmulatorSramFromDb(): Promise<EmulatorSramRecord | null> {
  try {
    const db = await openIdb();
    try {
      const res = await new Promise<{
        rawBytes?: unknown;
        meta?: { updatedAt?: unknown; size?: unknown; mapLabel?: unknown };
      }>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const rBytes = store.get(KEY_EMU_SRAM);
        const rMeta = store.get(KEY_EMU_SRAM_META);
        tx.oncomplete = () =>
          resolve({
            rawBytes: rBytes.result,
            meta: rMeta.result as
              | { updatedAt?: unknown; size?: unknown; mapLabel?: unknown }
              | undefined,
          });
        tx.onerror = () => reject(formatIdbError(tx.error, '读取模拟器电池存档失败'));
        tx.onabort = () => reject(formatIdbError(tx.error, '读取模拟器电池存档事务已中止'));
      });
      const bytes = toIndependentUint8Array(res.rawBytes);
      if (!bytes) return null;
      return {
        bytes,
        updatedAt: typeof res.meta?.updatedAt === 'number' ? res.meta.updatedAt : Date.now(),
        mapLabel: typeof res.meta?.mapLabel === 'string' ? res.meta.mapLabel : undefined,
      };
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function clearEmulatorSramFromDb(): Promise<void> {
  const db = await openIdb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(KEY_EMU_SRAM);
      store.delete(KEY_EMU_SRAM_META);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(formatIdbError(tx.error, '清除模拟器电池存档失败'));
      tx.onabort = () => reject(formatIdbError(tx.error, '清除模拟器电池存档事务已中止'));
    });
  } finally {
    db.close();
  }
}

export async function saveEmulatorStateSlotToDb(
  slot: number,
  bytes: Uint8Array,
  mapLabel?: string,
  thumbnailDataUrl?: string,
  note?: string
): Promise<void> {
  const copy = new Uint8Array(bytes);
  const cleanThumb =
    typeof thumbnailDataUrl === 'string' && thumbnailDataUrl.startsWith('data:image/')
      ? thumbnailDataUrl.slice(0, 64 * 1024)
      : undefined;
  const cleanNote =
    typeof note === 'string' && note.trim().length > 0 ? note.trim().slice(0, 48) : undefined;
  const db = await openIdb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(
        {
          slot,
          bytes: copy,
          updatedAt: Date.now(),
          size: copy.byteLength,
          mapLabel,
          thumbnailDataUrl: cleanThumb,
          note: cleanNote,
        },
        getEmulatorStateSlotKey(slot)
      );
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(formatIdbError(tx.error, `保存即时存档槽 #${slot} 失败`));
      tx.onabort = () => reject(formatIdbError(tx.error, `保存即时存档槽 #${slot} 事务已中止`));
    });
  } finally {
    db.close();
  }
}

export async function updateEmulatorStateSlotNoteInDb(
  slot: number,
  note: string
): Promise<boolean> {
  const cleanNote = note.trim().slice(0, 48);
  const db = await openIdb();
  try {
    return await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const key = getEmulatorStateSlotKey(slot);
      const req = store.get(key);
      let updated = false;
      req.onsuccess = () => {
        const raw = req.result;
        if (!raw || typeof raw !== 'object') return;
        const rec = { ...(raw as Record<string, unknown>) };
        if (cleanNote) rec.note = cleanNote;
        else delete rec.note;
        store.put(rec, key);
        updated = true;
      };
      tx.oncomplete = () => resolve(updated);
      tx.onerror = () => reject(formatIdbError(tx.error, `更新即时存档槽 #${slot} 备注失败`));
      tx.onabort = () => reject(formatIdbError(tx.error, `更新即时存档槽 #${slot} 备注事务已中止`));
    });
  } finally {
    db.close();
  }
}

export async function loadEmulatorStateSlotFromDb(
  slot: number
): Promise<EmulatorStateSlotRecord | null> {
  try {
    const db = await openIdb();
    try {
      const raw = await new Promise<unknown>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(getEmulatorStateSlotKey(slot));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(formatIdbError(tx.error, `读取即时存档槽 #${slot} 失败`));
        tx.onabort = () => reject(formatIdbError(tx.error, `读取即时存档槽 #${slot} 事务已中止`));
      });
      if (!raw || typeof raw !== 'object') return null;
      const rec = raw as {
        slot?: unknown;
        bytes?: unknown;
        updatedAt?: unknown;
        mapLabel?: unknown;
        thumbnailDataUrl?: unknown;
        note?: unknown;
      };
      const bytes = toIndependentUint8Array(rec.bytes);
      if (!bytes) return null;
      return {
        slot: typeof rec.slot === 'number' ? rec.slot : slot,
        bytes,
        updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : Date.now(),
        mapLabel: typeof rec.mapLabel === 'string' ? rec.mapLabel : undefined,
        thumbnailDataUrl:
          typeof rec.thumbnailDataUrl === 'string' && rec.thumbnailDataUrl.startsWith('data:image/')
            ? rec.thumbnailDataUrl
            : undefined,
        note: typeof rec.note === 'string' ? rec.note : undefined,
      };
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function deleteEmulatorStateSlotFromDb(slot: number): Promise<void> {
  const db = await openIdb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(getEmulatorStateSlotKey(slot));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(formatIdbError(tx.error, `删除即时存档槽 #${slot} 失败`));
      tx.onabort = () => reject(formatIdbError(tx.error, `删除即时存档槽 #${slot} 事务已中止`));
    });
  } finally {
    db.close();
  }
}

// ==================== Global Backup Snapshots Store (Preserved Across ROM Cache Clears) ====================

function toSortableTimestamp(ts: number | string | undefined): number {
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return 0;
}

export async function saveBackupSnapshotToDb(snapshot: GlobalBackupSnapshot): Promise<void> {
  const db = await openIdb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(BACKUP_STORE_NAME, 'readwrite');
      tx.objectStore(BACKUP_STORE_NAME).put(snapshot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(formatIdbError(tx.error, '保存全局备份快照失败'));
      tx.onabort = () => reject(formatIdbError(tx.error, '保存全局备份快照事务已中止'));
    });
  } finally {
    db.close();
  }
}

export async function countBackupSnapshotsInDb(): Promise<number> {
  const db = await openIdb();
  try {
    return await new Promise<number>((resolve, reject) => {
      const tx = db.transaction(BACKUP_STORE_NAME, 'readonly');
      const req = tx.objectStore(BACKUP_STORE_NAME).count();
      tx.oncomplete = () => resolve(typeof req.result === 'number' ? req.result : 0);
      tx.onerror = () => reject(formatIdbError(tx.error, '统计全局备份快照数量失败'));
      tx.onabort = () => reject(formatIdbError(tx.error, '统计全局备份快照数量事务已中止'));
    });
  } finally {
    db.close();
  }
}

export async function listBackupSnapshotsFromDb(): Promise<GlobalBackupSnapshot[]> {
  const db = await openIdb();
  try {
    const records = await new Promise<GlobalBackupSnapshot[]>((resolve, reject) => {
      const tx = db.transaction(BACKUP_STORE_NAME, 'readonly');
      const req = tx.objectStore(BACKUP_STORE_NAME).getAll();
      tx.oncomplete = () =>
        resolve(Array.isArray(req.result) ? (req.result as GlobalBackupSnapshot[]) : []);
      tx.onerror = () => reject(formatIdbError(tx.error, '读取全局备份快照列表失败'));
      tx.onabort = () => reject(formatIdbError(tx.error, '读取全局备份快照列表事务已中止'));
    });
    return records.sort(
      (a, b) => toSortableTimestamp(b.createdAt) - toSortableTimestamp(a.createdAt)
    );
  } finally {
    db.close();
  }
}

export async function deleteBackupSnapshotFromDb(id: string): Promise<void> {
  const db = await openIdb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(BACKUP_STORE_NAME, 'readwrite');
      tx.objectStore(BACKUP_STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(formatIdbError(tx.error, '删除备份快照失败'));
      tx.onabort = () => reject(formatIdbError(tx.error, '删除备份快照事务已中止'));
    });
  } finally {
    db.close();
  }
}

export async function renameBackupSnapshotInDb(id: string, nextName: string): Promise<void> {
  const trimmed = nextName.trim();
  if (!trimmed) {
    throw new Error('备份名称不能为空');
  }
  const db = await openIdb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(BACKUP_STORE_NAME, 'readwrite');
      const store = tx.objectStore(BACKUP_STORE_NAME);
      let notFound = false;
      const req = store.get(id);
      req.onsuccess = () => {
        const existing = req.result as GlobalBackupSnapshot | undefined;
        if (!existing) {
          notFound = true;
          return;
        }
        store.put({ ...existing, name: trimmed });
      };
      tx.oncomplete = () => {
        if (notFound) {
          reject(new Error('找不到该备份快照，可能已被删除'));
        } else {
          resolve();
        }
      };
      tx.onerror = () => reject(formatIdbError(tx.error, '重命名备份快照失败'));
      tx.onabort = () => reject(formatIdbError(tx.error, '重命名备份快照事务已中止'));
    });
  } finally {
    db.close();
  }
}

export async function pruneAutoBackupSnapshotsInDb(maxKeep = 8): Promise<void> {
  const keepCount = Math.max(0, Math.floor(maxKeep));
  try {
    const db = await openIdb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(BACKUP_STORE_NAME, 'readwrite');
        const store = tx.objectStore(BACKUP_STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => {
          const all = Array.isArray(req.result) ? (req.result as GlobalBackupSnapshot[]) : [];
          // Strictly prune only 'auto' snapshots; never touch 'manual' or 'imported' snapshots
          const autoSnapshots = all
            .filter((snap) => snap && snap.kind === 'auto')
            .sort((a, b) => toSortableTimestamp(b.createdAt) - toSortableTimestamp(a.createdAt));
          for (let i = keepCount; i < autoSnapshots.length; i++) {
            store.delete(autoSnapshots[i].id);
          }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(formatIdbError(tx.error, '清理旧自动保护快照失败'));
        tx.onabort = () => reject(formatIdbError(tx.error, '清理旧自动保护快照事务已中止'));
      });
    } finally {
      db.close();
    }
  } catch {
    // Best-effort cleanup
  }
}

export async function fetchManifest(): Promise<RhhManifest> {
  const resp = await fetch(resolvePublicUrl('rom/rhh-manifest.json'));
  if (!resp.ok) {
    throw new Error(`加载 RHH 符号清单失败 (HTTP ${resp.status})`);
  }
  return resp.json();
}

export async function fetchSpeciesList(): Promise<SpeciesEntry[]> {
  const resp = await fetch(resolvePublicUrl('rom/rhh-species.json'));
  if (!resp.ok) {
    throw new Error(`加载宝可梦全世代图鉴词库失败 (HTTP ${resp.status})`);
  }
  return resp.json();
}

export async function fetchItemsList(): Promise<ItemCatalogEntry[]> {
  const resp = await fetch(resolvePublicUrl('rom/rhh-items.json'));
  if (!resp.ok) {
    throw new Error(`加载全局道具词库失败 (HTTP ${resp.status})`);
  }
  return resp.json();
}

export async function fetchChineseCharmap(): Promise<StudioChineseCharmapData> {
  const resp = await fetch(resolvePublicUrl('rom/studio-cn-charmap.json'));
  if (!resp.ok) {
    throw new Error(`加载中文字库映射失败 (HTTP ${resp.status})`);
  }
  return resp.json();
}

export async function fetchUiDefaults(): Promise<StudioUiDefaultsCatalog> {
  const resp = await fetch(resolvePublicUrl('rom/studio-ui-defaults.json'));
  if (!resp.ok) {
    throw new Error(`加载 UI 主题默认素材失败 (HTTP ${resp.status})`);
  }
  return resp.json();
}

export async function fetchTrainersCatalog(): Promise<TrainersCatalogData> {
  const resp = await fetch(resolvePublicUrl('rom/rhh-trainers.json'));
  if (!resp.ok) {
    throw new Error(`加载训练家词库失败 (HTTP ${resp.status})`);
  }
  return resp.json();
}

export async function fetchMovesAbilitiesCatalog(): Promise<MovesAbilitiesCatalog> {
  const resp = await fetch(resolvePublicUrl('rom/rhh-moves-abilities.json'));
  if (!resp.ok) {
    throw new Error(`加载招式与特性词库失败 (HTTP ${resp.status})`);
  }
  return resp.json();
}

export async function fetchSpeciesDataCatalog(): Promise<SpeciesDataCatalog> {
  const resp = await fetch(resolvePublicUrl('rom/rhh-species-data.json'));
  if (!resp.ok) {
    throw new Error(`加载宝可梦数值与进化词库失败 (HTTP ${resp.status})`);
  }
  return resp.json();
}

export async function fetchMartsCatalog(): Promise<MartsCatalogData> {
  const resp = await fetch(resolvePublicUrl('rom/rhh-marts.json'));
  if (!resp.ok) {
    throw new Error(`加载城镇商店货架词库失败 (HTTP ${resp.status})`);
  }
  return resp.json();
}

export async function fetchFlagsCatalog(): Promise<FlagsCatalogData> {
  const resp = await fetch(resolvePublicUrl('rom/rhh-flags.json'));
  if (!resp.ok) {
    throw new Error(`加载全局 Flag 词库失败 (HTTP ${resp.status})`);
  }
  return resp.json();
}

export async function gunzipUint8ToJson<T>(gzBytes: Uint8Array): Promise<T> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('当前浏览器不支持原生 Gzip 解压');
  }
  const ds = new DecompressionStream('gzip');
  const copy = new Uint8Array(gzBytes.byteLength);
  copy.set(gzBytes);
  const decompressed = new Blob([copy]).stream().pipeThrough(ds);
  const text = await new Response(decompressed).text();
  return JSON.parse(text) as T;
}

export async function fetchDecompScriptsBundle(): Promise<DecompScriptsBundle> {
  const resp = await fetch(resolvePublicUrl('rom/rhh-decomp-scripts.json.gz'));
  if (!resp.ok) {
    throw new Error(`加载反编译脚本包失败 (HTTP ${resp.status})`);
  }
  const buf = new Uint8Array(await resp.arrayBuffer());
  return gunzipUint8ToJson<DecompScriptsBundle>(buf);
}

export async function fetchBuiltInRhhRom(
  onProgress: (phase: string, percent: number) => void
): Promise<Uint8Array> {
  onProgress('正在获取绿宝石 RHH 拓展版分片信息...', 3);
  const metaResp = await fetch(resolvePublicUrl('rom/rom-chunks.json'));
  if (!metaResp.ok) {
    throw new Error(`无法读取内置 ROM 分片配置 (HTTP ${metaResp.status})`);
  }
  const meta: {
    totalGzBytes: number;
    rawRomBytes: number;
    chunks: { file: string; bytes: number }[];
  } = await metaResp.json();

  const gzFull = new Uint8Array(meta.totalGzBytes);
  let writeCursor = 0;

  for (let i = 0; i < meta.chunks.length; i++) {
    const ch = meta.chunks[i];
    const r = await fetch(resolvePublicUrl(`rom/${ch.file}`));
    if (!r.ok) {
      throw new Error(`下载内置 ROM 分片 ${ch.file} 失败 (HTTP ${r.status})`);
    }
    if (r.body) {
      const reader = r.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          gzFull.set(value, writeCursor);
          writeCursor += value.byteLength;
          const dlPct = Math.min(85, Math.round((writeCursor / meta.totalGzBytes) * 82) + 5);
          onProgress(
            `正在下载内置 pokeemerald-expansion 原版底座 (${(writeCursor / 1024 / 1024).toFixed(1)} / ${(meta.totalGzBytes / 1024 / 1024).toFixed(1)} MB)...`,
            dlPct
          );
        }
      }
    } else {
      const ab = new Uint8Array(await r.arrayBuffer());
      gzFull.set(ab, writeCursor);
      writeCursor += ab.byteLength;
    }
  }

  onProgress('正在解压 32MB 绿宝石 RHH 拓展版原版底座...', 90);
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('当前浏览器不支持原生 Gzip 解压，请点击「读取本地 .gba 文件」载入 ROM');
  }

  const ds = new DecompressionStream('gzip');
  const decompressedStream = new Blob([gzFull.subarray(0, writeCursor)])
    .stream()
    .pipeThrough(ds);
  const rawBuffer = await new Response(decompressedStream).arrayBuffer();
  const romBytes = new Uint8Array(rawBuffer);
  if (romBytes.byteLength !== EXPECTED_FULL_ROM_BYTES) {
    throw new Error(`内置原版底座解压大小异常 (${romBytes.byteLength} 字节)，请重试`);
  }
  await saveCleanBaseRomToCache(romBytes);
  onProgress('原版底座就绪！正在解析 518 张地图...', 100);
  return romBytes;
}

export async function getOrFetchCleanBaseRom(
  onProgress: (phase: string, percent: number) => void,
  forceRefetch = false
): Promise<Uint8Array> {
  if (!forceRefetch) {
    onProgress('正在从本地安全副本恢复纯净 RHH 原版底座...', 45);
    const cachedClean = await loadCleanBaseRomFromCache();
    if (cachedClean) {
      onProgress('已从本地安全副本秒速恢复 32MB 原版底座！', 100);
      return cachedClean;
    }
  }
  return fetchBuiltInRhhRom(onProgress);
}
