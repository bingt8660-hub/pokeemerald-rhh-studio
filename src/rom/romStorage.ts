import type { DecompScriptsBundle, ItemCatalogEntry, RhhManifest, SpeciesEntry } from './types';

const DB_NAME = 'rhh_emerald_studio_db_v1';
const STORE_NAME = 'rom_blobs';
const KEY_WORKING_ROM = 'working_rom_bytes';
const KEY_WORKING_META = 'working_rom_meta';
const KEY_WORKING_MANIFEST = 'working_custom_manifest';
const KEY_WORKING_SCRIPTS = 'working_custom_scripts';
const KEY_CLEAN_BASE_ROM = 'clean_rhh_base_rom_bytes';
const EXPECTED_FULL_ROM_BYTES = 32 * 1024 * 1024;

export function resolvePublicUrl(relPath: string): string {
  const clean = relPath.replace(/^\/+/, '');
  return new URL(clean, document.baseURI).href;
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveWorkingRomToCache(
  romBytes: Uint8Array,
  sourceLabel: string,
  customManifest?: RhhManifest | null,
  customScripts?: DecompScriptsBundle | null
): Promise<void> {
  try {
    const db = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(new Uint8Array(romBytes), KEY_WORKING_ROM);
      store.put(
        { sourceLabel, savedAt: Date.now(), size: romBytes.length },
        KEY_WORKING_META
      );
      if (customManifest !== undefined) {
        if (customManifest === null) store.delete(KEY_WORKING_MANIFEST);
        else store.put(customManifest, KEY_WORKING_MANIFEST);
      }
      if (customScripts !== undefined) {
        if (customScripts === null) store.delete(KEY_WORKING_SCRIPTS);
        else store.put(customScripts, KEY_WORKING_SCRIPTS);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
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
} | null> {
  try {
    const db = await openIdb();
    const res = await new Promise<{
      bytes?: Uint8Array;
      meta?: any;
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
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    if (res.bytes && res.bytes.byteLength >= 8 * 1024 * 1024) {
      return {
        bytes: new Uint8Array(res.bytes),
        sourceLabel: res.meta?.sourceLabel || '上次缓存的 RHH ROM',
        savedAt: res.meta?.savedAt || Date.now(),
        customManifest: res.customManifest,
        customScripts: res.customScripts,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function saveCleanBaseRomToCache(romBytes: Uint8Array): Promise<void> {
  try {
    const db = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(new Uint8Array(romBytes), KEY_CLEAN_BASE_ROM);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore quota limits
  }
}

export async function loadCleanBaseRomFromCache(): Promise<Uint8Array | null> {
  try {
    const db = await openIdb();
    const bytes = await new Promise<Uint8Array | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(KEY_CLEAN_BASE_ROM);
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    if (bytes && bytes.byteLength === EXPECTED_FULL_ROM_BYTES) {
      return new Uint8Array(bytes);
    }
    return null;
  } catch {
    return null;
  }
}

export async function clearWorkingRomOnly(): Promise<void> {
  try {
    const db = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(KEY_WORKING_ROM);
      store.delete(KEY_WORKING_META);
      store.delete(KEY_WORKING_MANIFEST);
      store.delete(KEY_WORKING_SCRIPTS);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

const KEY_GITHUB_SYNC_CFG = 'github_sync_config_v1';

export async function saveGitHubConfigToIdb(cfg: Record<string, string>): Promise<void> {
  try {
    const db = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(cfg, KEY_GITHUB_SYNC_CFG);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function loadGitHubConfigFromIdb(): Promise<Record<string, string> | null> {
  try {
    const db = await openIdb();
    const res = await new Promise<Record<string, string> | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(KEY_GITHUB_SYNC_CFG);
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return res && typeof res === 'object' ? res : null;
  } catch {
    return null;
  }
}

export async function clearAllRomCaches(): Promise<void> {
  try {
    const db = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(KEY_WORKING_ROM);
      store.delete(KEY_WORKING_META);
      store.delete(KEY_WORKING_MANIFEST);
      store.delete(KEY_WORKING_SCRIPTS);
      store.delete(KEY_CLEAN_BASE_ROM);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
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
