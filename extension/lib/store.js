import {parsePackZip, validSlug, validateDataset} from './pack.js';

const request = value => new Promise((resolve, reject) => { value.onsuccess = () => resolve(value.result); value.onerror = () => reject(value.error || new Error('本機字幕庫讀取失敗。')); });
const keyFor = (providerId, packId, version) => JSON.stringify([providerId, packId, version]);
const datasetKey = (key, lectureId) => JSON.stringify([key, lectureId]);
const activeId = course => `${course.courseId}:${course.language}`;
const validProvider = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 600 && !/[\u0000-\u001f\u007f-\u009f]/.test(value);

/** Only metadata is scanned for listings. Archives and lecture bodies have separate stores. */
export class PackStore {
  constructor({indexedDB = globalThis.indexedDB, dbName = 'udemy-subtitles-v2'} = {}) {
    if (!indexedDB || typeof indexedDB.open !== 'function') throw new Error('此環境無法使用本機字幕資料庫。');
    this.indexedDB = indexedDB; this.dbName = dbName; this.connection = null;
  }

  async database() {
    if (!this.connection) this.connection = new Promise((resolve, reject) => {
      const open = this.indexedDB.open(this.dbName, 1);
      open.onupgradeneeded = () => {
        const db = open.result;
        const packs = db.createObjectStore('packs', {keyPath: 'key'});
        packs.createIndex('slug', 'course.slug');
        const datasets = db.createObjectStore('datasets', {keyPath: 'id'});
        datasets.createIndex('packKey', 'key');
        db.createObjectStore('archives', {keyPath: 'key'});
        db.createObjectStore('active', {keyPath: 'id'});
        db.createObjectStore('sources', {keyPath: 'id'});
      };
      open.onsuccess = () => {
        const db = open.result;
        db.onversionchange = () => { db.close(); this.connection = null; };
        resolve(db);
      };
      open.onerror = () => { this.connection = null; reject(open.error || new Error('無法開啟本機字幕庫。')); };
      open.onblocked = () => reject(new Error('字幕資料庫正在更新，請關閉其他字幕管理頁後重試。'));
    });
    return this.connection;
  }

  async transaction(names, mode, operation) {
    const db = await this.database(), tx = db.transaction(names, mode);
    const done = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || new Error('本機字幕庫交易已取消。'));
      tx.onerror = () => { /* onabort provides the final transaction result. */ };
    });
    try {
      const result = await operation(tx);
      await done;
      return result;
    } catch (error) {
      try { tx.abort(); } catch { /* It may already have aborted. */ }
      await done.catch(() => {});
      throw error;
    }
  }

  summary(pack, active) {
    return {key: pack.key, providerId: pack.providerId, packId: pack.packId, version: pack.version,
      course: pack.course, counts: pack.counts, sha256: pack.sha256, bytes: pack.bytes,
      installedAt: pack.installedAt, active: active?.key === pack.key, enabled: active?.key === pack.key && active.enabled === true};
  }

  async install(parsedPack, {providerId = 'local', source = null} = {}) {
    if (!validProvider(providerId) || !parsedPack?.bytes || typeof parsedPack.sha256 !== 'string') throw new Error('字幕安裝來源或資料格式錯誤。');
    // Revalidate at the persistence boundary. Caller-edited datasets cannot bypass checks.
    const verified = await parsePackZip(parsedPack.bytes, {expectedSha256: parsedPack.sha256});
    const manifest = verified.manifest, key = keyFor(providerId, manifest.packId, manifest.version);
    if (source && (!validProvider(source.id) || source.id !== providerId)) throw new Error('字幕來源與安裝來源不符。');
    return this.transaction(['packs', 'datasets', 'archives', 'active', 'sources'], 'readwrite', async tx => {
      const packs = tx.objectStore('packs'), activeStore = tx.objectStore('active');
      const old = await request(packs.get(key));
      const active = await request(activeStore.get(activeId(manifest.course)));
      if (old) {
        if (old.sha256 !== verified.sha256) throw new Error('相同來源與版本已有不同內容，請使用新的字幕版本。');
        return this.summary(old, active);
      }
      const existing = await request(packs.getAll());
      if (existing.some(p => p.course.slug === manifest.course.slug && p.course.courseId !== manifest.course.courseId)) throw new Error('此課程網址已對應到另一個課程 ID。');
      const oldActivePack = active ? await request(packs.get(active.key)) : null;
      const activate = !oldActivePack || oldActivePack.providerId === providerId;
      const installedAt = Math.max(Date.now(), ...existing.map(p => p.installedAt + 1));
      const pack = {key, providerId, packId: manifest.packId, version: manifest.version, course: manifest.course,
        counts: manifest.counts, sha256: verified.sha256, bytes: verified.bytes.length, installedAt, manifest};
      packs.add(pack);
      tx.objectStore('archives').add({key, bytes: verified.bytes});
      const datasets = tx.objectStore('datasets');
      for (const data of verified.datasets) datasets.add({id: datasetKey(key, data.lectureId), key, lectureId: data.lectureId, data});
      const nextActive = activate ? {id: activeId(pack.course), key, enabled: active?.enabled !== false} : active;
      if (activate) activeStore.put(nextActive);
      if (source) {
        const sources = tx.objectStore('sources'), previousSource = await request(sources.get(source.id));
        sources.put({...previousSource, ...source});
      }
      return this.summary(pack, nextActive);
    });
  }

  async list() {
    return this.transaction(['packs', 'active'], 'readonly', async tx => {
      const packs = await request(tx.objectStore('packs').getAll()), active = await request(tx.objectStore('active').getAll());
      const map = new Map(active.map(a => [a.id, a]));
      return packs.sort((a, b) => b.installedAt - a.installedAt).map(p => this.summary(p, map.get(activeId(p.course))));
    });
  }

  async getLecture({courseSlug, lectureId} = {}) {
    if (!validSlug(courseSlug) || typeof lectureId !== 'string' || !/^[1-9]\d*$/.test(lectureId)) return {status: 'missing', courseInstalled: false};
    return this.transaction(['packs', 'active', 'datasets'], 'readonly', async tx => {
      const packs = await request(tx.objectStore('packs').index('slug').getAll(courseSlug));
      if (!packs.length) return {status: 'missing', courseInstalled: false};
      for (const pack of packs) {
        const active = await request(tx.objectStore('active').get(activeId(pack.course)));
        if (active?.key !== pack.key) continue;
        if (!active.enabled) return {status: 'missing', courseInstalled: true, reason: 'disabled'};
        const entry = pack.manifest.lectures.find(e => e.lectureId === lectureId);
        if (entry?.status === 'article') return {status: 'article', title: entry.title, courseInstalled: true};
        if (!entry) return {status: 'missing', courseInstalled: true};
        const item = await request(tx.objectStore('datasets').get(datasetKey(pack.key, lectureId)));
        if (!item) return {status: 'missing', courseInstalled: true};
        validateDataset(item.data, pack.course, entry);
        return {status: 'complete', data: item.data, courseInstalled: true};
      }
      return {status: 'missing', courseInstalled: true};
    });
  }

  async activate(key) {
    return this.transaction(['packs', 'active'], 'readwrite', async tx => {
      const pack = await request(tx.objectStore('packs').get(key));
      if (!pack) throw new Error('找不到已安裝的字幕包。');
      const active = {id: activeId(pack.course), key, enabled: true};
      tx.objectStore('active').put(active);
      return this.summary(pack, active);
    });
  }

  async setEnabled(key, enabled) {
    if (typeof enabled !== 'boolean') throw new Error('啟用狀態格式錯誤。');
    if (enabled) return this.activate(key);
    return this.transaction(['packs', 'active'], 'readwrite', async tx => {
      const pack = await request(tx.objectStore('packs').get(key));
      if (!pack) throw new Error('找不到已安裝的字幕包。');
      const activeStore = tx.objectStore('active'), active = await request(activeStore.get(activeId(pack.course)));
      if (active?.key === key) { active.enabled = false; activeStore.put(active); }
      return this.summary(pack, active);
    });
  }

  async remove(key) {
    return this.transaction(['packs', 'active', 'archives', 'datasets'], 'readwrite', async tx => {
      const packs = tx.objectStore('packs'), pack = await request(packs.get(key));
      if (!pack) return false;
      const activeStore = tx.objectStore('active'), active = await request(activeStore.get(activeId(pack.course)));
      if (active?.key === key) activeStore.delete(active.id);
      const datasets = tx.objectStore('datasets'), keys = await request(datasets.index('packKey').getAllKeys(key));
      for (const id of keys) datasets.delete(id);
      tx.objectStore('archives').delete(key); packs.delete(key);
      return true;
    });
  }

  async rollback(key) {
    return this.transaction(['packs', 'active'], 'readwrite', async tx => {
      const packs = tx.objectStore('packs'), current = await request(packs.get(key));
      if (!current) throw new Error('找不到已安裝的字幕包。');
      const all = await request(packs.getAll());
      const previous = all.filter(p => p.providerId === current.providerId && p.packId === current.packId && p.installedAt < current.installedAt).sort((a, b) => b.installedAt - a.installedAt)[0];
      if (!previous) throw new Error('沒有可回復的上一版字幕。');
      const active = {id: activeId(previous.course), key: previous.key, enabled: true};
      tx.objectStore('active').put(active);
      return this.summary(previous, active);
    });
  }

  async export(key) {
    return this.transaction(['archives'], 'readonly', async tx => {
      const archive = await request(tx.objectStore('archives').get(key));
      if (!archive) throw new Error('找不到可匯出的字幕包。');
      return new Uint8Array(archive.bytes).slice();
    });
  }

  async saveSource(source) {
    if (!source || !validProvider(source.id)) throw new Error('字幕來源格式錯誤。');
    await this.transaction(['sources'], 'readwrite', tx => request(tx.objectStore('sources').put(source)));
    return source;
  }

  async listSources() { return this.transaction(['sources'], 'readonly', tx => request(tx.objectStore('sources').getAll())); }
  async removeSource(id) { return this.transaction(['sources'], 'readwrite', tx => request(tx.objectStore('sources').delete(id))); }
  async close() { if (this.connection) { const db = await this.connection; db.close(); this.connection = null; } }
}
