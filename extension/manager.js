const MAX_IMPORT_BYTES = 64 * 1024 * 1024;

const messageOf = error => error instanceof Error ? error.message : String(error);
export const formatBytes = value => value >= 1024 * 1024 ? `${(value / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(value / 1024)} KB`;
export const hasPreviousVersion = (pack, packs) => packs.some(other => other.providerId === pack.providerId && other.packId === pack.packId && other.key !== pack.key && other.installedAt < pack.installedAt);

/** UI-independent operations; storage and transport are injected for focused tests. */
export function createLibraryController({store, fetchCatalog, downloadCourse, parsePackZip,
  notify = async () => {}, saveFile = () => {}, makeVttArchive,
  onChange = () => {}, onStatus = () => {}}) {
  const state = {sources: [], packs: [], busy: false};
  const emit = () => onChange({...state});
  async function refresh() {
    [state.sources, state.packs] = await Promise.all([store.listSources(), store.list()]);
    emit(); return {...state};
  }
  async function run(operation) {
    if (state.busy) throw new Error('目前有作業執行中，請稍候。');
    state.busy = true; emit();
    try { return await operation(); }
    catch (error) { onStatus(messageOf(error), 'error'); throw error; }
    finally { state.busy = false; emit(); }
  }
  async function changed() {
    try { await notify(); } catch { /* Installed data is valid even if a page has disconnected. */ }
    await refresh();
  }
  const sourceFor = id => {
    const source = state.sources.find(item => item.id === id);
    if (!source) throw new Error('找不到這個字幕來源，請重新讀取清單。');
    return source;
  };
  const packFor = key => {
    const pack = state.packs.find(item => item.key === key);
    if (!pack) throw new Error('找不到這個已安裝版本。');
    return pack;
  };
  return {
    refresh,
    get state() { return {...state}; },
    addSource(input, ref = 'HEAD') {
      return run(async () => {
        onStatus('正在讀取來源課程清單…', 'info');
        const source = await fetchCatalog(input.trim(), {ref: ref.trim() || 'HEAD'});
        await store.saveSource(source); await refresh();
        onStatus(`已加入來源 ${source.owner}/${source.repo}，共 ${source.catalog.courses.length} 門課。`, 'success');
        return source;
      });
    },
    refreshSource(id) {
      return run(async () => {
        const old = sourceFor(id);
        onStatus(`正在更新 ${old.owner}/${old.repo} 的課程清單…`, 'info');
        const source = await fetchCatalog(`${old.owner}/${old.repo}`, {ref: old.ref});
        await store.saveSource(source); await refresh();
        onStatus('來源清單已更新；已安裝的字幕仍可繼續使用。', 'success');
        return source;
      });
    },
    removeSource(id) {
      return run(async () => {
        await store.removeSource(id); await refresh();
        onStatus('已移除來源清單。已安裝的本機字幕保留不變。', 'success');
      });
    },
    downloadSelected(id, selectedIds) {
      return run(async () => {
        const source = sourceFor(id);
        const ids = [...new Set(selectedIds)];
        if (!ids.length) throw new Error('請先勾選要下載的課程。');
        if (!Array.isArray(source.catalog?.courses)) throw new Error('此來源尚無課程清單，請先檢查來源更新。');
        const entries = ids.map(courseId => source.catalog.courses.find(item => item.courseId === courseId));
        if (entries.some(item => !item)) throw new Error('所選課程不在這個來源清單中。');
        const results = [];
        for (const [position, entry] of entries.entries()) {
          try {
            const label = `${position + 1}/${entries.length} ${entry.title}`;
            onStatus(`正在下載 ${label}…\n請保留此管理頁，直到安裝完成。`, 'info');
            const parsed = await downloadCourse(source, entry, {onProgress(progress) {
              const loaded = typeof progress === 'number' ? progress : progress.received ?? progress.loaded ?? 0;
              const total = typeof progress === 'number' ? entry.package.bytes : progress.total ?? entry.package.bytes;
              onStatus(`正在下載 ${label}：${formatBytes(loaded)}／${formatBytes(total)}\n請保留此管理頁，直到安裝完成。`, 'info');
            }});
            const {id: sourceId, owner, repo, ref, catalogUrl} = source;
            const installed = await store.install(parsed, {providerId: source.id, source: {id: sourceId, owner, repo, ref, catalogUrl}});
            await changed(); results.push({courseId: entry.courseId, ok: true, key: installed.key, active: installed.active, enabled: installed.enabled});
          } catch (error) { results.push({courseId: entry.courseId, ok: false, error: messageOf(error)}); }
        }
        const failed = results.filter(item => !item.ok);
        const inactive = results.some(item => item.ok && (item.active === false || item.enabled === false));
        onStatus(`已安裝 ${results.length - failed.length} 門課。${failed.length ? `\n${failed.length} 門失敗：${failed.map(item => item.error).join('；')}` : inactive ? '部分字幕尚未開啟；請在已安裝字幕中開啟或選擇啟用版本。' : '可直接回到 Udemy 播放。'}`, failed.length ? 'error' : 'success');
        return results;
      });
    },
    importFiles(files) {
      return run(async () => {
        const selected = Array.from(files);
        if (!selected.length) throw new Error('請先選擇字幕 ZIP。');
        const results = [];
        for (const file of selected) {
          try {
            if (file.size > MAX_IMPORT_BYTES) throw new Error('字幕包過大，請使用單門課的標準字幕包。');
            onStatus(`正在驗證並匯入 ${file.name}…`, 'info');
            const parsed = await parsePackZip(new Uint8Array(await file.arrayBuffer()));
            const installed = await store.install(parsed, {providerId: 'local'});
            await changed(); results.push({name: file.name, ok: true, key: installed.key, active: installed.active, enabled: installed.enabled});
          } catch (error) { results.push({name: file.name, ok: false, error: messageOf(error)}); }
        }
        const failed = results.filter(item => !item.ok);
        const inactive = results.some(item => item.ok && (item.active === false || item.enabled === false));
        onStatus(`已匯入 ${results.length - failed.length} 個字幕包。${failed.length ? `\n${failed.map(item => `${item.name}：${item.error}`).join('\n')}` : inactive ? '部分字幕尚未開啟；請在已安裝字幕中開啟或選擇啟用版本。' : '可直接回到 Udemy 播放。'}`, failed.length ? 'error' : 'success');
        return results;
      });
    },
    activate(key) { return run(async () => { await store.activate(key); await changed(); onStatus('已切換播放版本。', 'success'); }); },
    setEnabled(key, enabled) { return run(async () => { await store.setEnabled(key, enabled); await changed(); onStatus(enabled ? '已開啟此字幕。' : '已停用此字幕；保留 Udemy 原字幕。', 'success'); }); },
    remove(key) { return run(async () => { await store.remove(key); await changed(); onStatus('已移除此字幕版本，其他課程保留不變。', 'success'); }); },
    rollback(key) { return run(async () => { await store.rollback(key); await changed(); onStatus('已回復先前安裝的版本。', 'success'); }); },
    export(key) {
      return run(async () => {
        const pack = packFor(key), bytes = await store.export(key);
        const version = String(pack.version).replace(/[^a-zA-Z0-9._-]/g, '_');
        await saveFile(bytes, `course-${pack.course.courseId}-zh-Hant-v${version}.zip`);
        onStatus('字幕包已匯出，可用來備份或在其他電腦匯入。', 'success');
      });
    },
    exportVtt(key) {
      return run(async () => {
        if (!makeVttArchive) throw new Error('目前無法建立 VTT 匯出檔。');
        const pack = packFor(key);
        const parsed = await parsePackZip(await store.export(key));
        await saveFile(await makeVttArchive(parsed), `course-${pack.course.courseId}-zh-Hant-vtt.zip`);
        onStatus('繁中 VTT 已匯出。', 'success');
      });
    },
  };
}

export function createVttFiles(parsed) {
  const escape = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const stamp = value => {
    const ms = Math.round(value * 1000), hours = Math.floor(ms / 3600000), minutes = Math.floor(ms / 60000) % 60, seconds = Math.floor(ms / 1000) % 60;
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
  };
  const files = {};
  for (const data of parsed.datasets) {
    const body = 'WEBVTT\n\n' + data.cues.map((cue, i) => `${i + 1}\n${stamp(cue.start)} --> ${stamp(cue.end)}\n${escape(cue.zh)}\n`).join('\n');
    files[`${data.lectureId}.zh-Hant.vtt`] = new TextEncoder().encode(body);
  }
  return files;
}

const suggestions = [
  ['AI／LLM／Agent', 'udemy-subs-ai'], ['機器學習／資料科學', 'udemy-subs-ml-datascience'],
  ['Python 後端', 'udemy-subs-python-backend'], ['.NET／C#', 'udemy-subs-dotnet'],
  ['前端／Web', 'udemy-subs-web'], ['工業控制／OT', 'udemy-subs-industrial-ot'],
  ['資安／逆向', 'udemy-subs-security'], ['C／Linux／系統', 'udemy-subs-systems'],
  ['資料庫／GIS', 'udemy-subs-data-gis'], ['遊戲／3D', 'udemy-subs-game-3d'],
];

export function attachManager(document, dependencies) {
  const ui = Object.fromEntries(['sourceForm', 'repoInput', 'refInput', 'zipInput', 'sourceList', 'installedList', 'status', 'refreshLibrary', 'suggestedSources'].map(id => [id, document.getElementById(id)]));
  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
  }
  const invoke = operation => { void operation().catch(error => status(messageOf(error), 'error')); };
  const button = (label, action, kind = 'secondary') => {
    const element = node('button', label, kind); element.type = 'button';
    element.addEventListener('click', () => invoke(action)); return element;
  };
  function status(text, kind = 'info') { ui.status.textContent = text; ui.status.dataset.kind = kind; }
  let controller;
  function render(state) {
    ui.sourceList.replaceChildren(); ui.installedList.replaceChildren();
    if (!state.sources.length) ui.sourceList.append(node('p', '尚未新增來源。貼上 repo 網址，或先匯入本機字幕包。', 'empty'));
    for (const source of state.sources) {
      const card = node('article', undefined, 'card');
      const courses = source.catalog?.courses || [];
      card.append(node('h3', `${source.owner}/${source.repo}`), node('p', `來源版本：${source.ref} · ${courses.length} 門課`, 'small'));
      if (!source.catalog) card.append(node('p', '尚無快取課程清單，請按「檢查來源更新」。', 'small'));
      const list = node('div', undefined, 'course-list'), boxes = [];
      for (const entry of courses) {
        const label = node('label', undefined, 'course-row'), input = node('input'); input.type = 'checkbox'; input.value = entry.courseId;
        input.setAttribute('aria-label', `選取 ${entry.title}`); input.dataset.courseId = entry.courseId;
        const detail = node('span', entry.title);
        const installed = state.packs.some(pack => pack.providerId === source.id && pack.course.courseId === entry.courseId && pack.version === entry.version);
        detail.append(node('small', `${entry.counts.videos} 支影片 · ${entry.counts.cues.toLocaleString()} 句 · v${entry.version} · ${formatBytes(entry.package.bytes)}${installed ? ' · 已安裝' : ''}`));
        label.append(input, detail); list.append(label); boxes.push(input);
      }
      const actions = node('div', undefined, 'actions');
      actions.append(button('下載勾選課程', () => controller.downloadSelected(source.id, boxes.filter(input => input.checked).map(input => input.value)), ''),
        button('檢查來源更新', () => controller.refreshSource(source.id)), button('移除來源清單', () => controller.removeSource(source.id), 'danger'));
      card.append(list, actions); ui.sourceList.append(card);
    }
    if (!state.packs.length) ui.installedList.append(node('p', '尚未安裝字幕。安裝完成後，這裡會列出課程、來源與版本。', 'empty'));
    for (const pack of state.packs) {
      const card = node('article', undefined, 'card'), heading = node('div', undefined, 'pack-heading');
      card.dataset.packKey = pack.key;
      heading.append(node('h3', pack.course.title), node('span', pack.active ? (pack.enabled ? '播放中' : '已停用') : '未啟用', `pack-state${pack.active && pack.enabled ? ' active' : ''}`));
      card.append(heading, node('p', `v${pack.version} · ${pack.counts.videos} 支影片 · ${pack.counts.cues.toLocaleString()} 句 · ZIP ${formatBytes(pack.bytes)}`, 'small'), node('p', `來源：${pack.providerId === 'local' ? '本機匯入' : pack.providerId}`, 'small'));
      const actions = node('div', undefined, 'actions');
      if (!pack.active) actions.append(button('啟用此版本', () => controller.activate(pack.key), ''));
      else actions.append(button(pack.enabled ? '停用' : '開啟', () => controller.setEnabled(pack.key, !pack.enabled)));
      if (hasPreviousVersion(pack, state.packs)) actions.append(button('回復先前版本', () => controller.rollback(pack.key)));
      actions.append(button('匯出字幕包', () => controller.export(pack.key)), button('匯出 VTT', () => controller.exportVtt(pack.key)), button('移除此版本', () => controller.remove(pack.key), 'danger'));
      card.append(actions); ui.installedList.append(card);
    }
    for (const element of document.querySelectorAll('button,input')) element.disabled = state.busy;
  }
  controller = createLibraryController({...dependencies, onChange: render, onStatus: status});
  ui.sourceForm.addEventListener('submit', event => { event.preventDefault(); invoke(() => controller.addSource(ui.repoInput.value, ui.refInput.value)); });
  ui.zipInput.addEventListener('change', () => {
    const files = Array.from(ui.zipInput.files || []);
    if (files.length) invoke(async () => { await controller.importFiles(files); ui.zipInput.value = ''; });
  });
  ui.refreshLibrary.addEventListener('click', () => invoke(() => controller.refresh()));
  for (const [title, repo] of suggestions) ui.suggestedSources.append(button(title, () => {
    ui.repoInput.value = `weber87na/${repo}`; ui.refInput.value = 'HEAD';
    return controller.addSource(ui.repoInput.value, 'HEAD');
  }));
  const ready = controller.refresh().then(() => status('本機字幕庫已就緒。', 'success')).catch(error => status(`無法開啟字幕庫：${messageOf(error)}`, 'error'));
  return {controller, ready};
}

async function start() {
  try {
    const [{PackStore}, {parsePackZip}, repository, {zipSync}] = await Promise.all([import('./lib/store.js'), import('./lib/pack.js'), import('./lib/repository.js'), import('./vendor/fflate.js')]);
    let revision = 0;
    const notify = () => chrome.storage.local.set({libraryRevision: (revision = Math.max(Date.now(), revision + 1))});
    const saveFile = (bytes, filename) => {
      const url = URL.createObjectURL(new Blob([bytes], {type: 'application/zip'}));
      const link = document.createElement('a'); link.href = url; link.download = filename;
      document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    attachManager(document, {store: new PackStore(), parsePackZip, ...repository, notify, saveFile,
      makeVttArchive: pack => zipSync(createVttFiles(pack), {level: 6})});
  } catch (error) {
    const element = document.getElementById('status'); element.textContent = `字幕管理無法啟動：${messageOf(error)}`; element.dataset.kind = 'error';
  }
}
if (typeof document !== 'undefined' && document.getElementById('sourceForm')) void start();
