import test from 'node:test';
import assert from 'node:assert/strict';
import {createLibraryController, createVttFiles, hasPreviousVersion} from '../extension/manager.js';

const entry = id => ({courseId: id, slug: `course-${id}`, title: `課程 ${id}`, language: 'zh-Hant', version: '1.0.0', counts: {videos: 1, articles: 0, cues: 2}, package: {bytes: 200, url: 'https://github.com/owner/repo/releases/download/v1/course.zip'}});
const source = {id: 'github:owner/repo@HEAD', owner: 'owner', repo: 'repo', ref: 'HEAD', catalogUrl: 'https://raw.githubusercontent.com/owner/repo/HEAD/catalog.json', catalog: {schemaVersion: 1, courses: ['101', '202', '303'].map(entry)}};
const parsed = (id, version = '1.0.0') => ({manifest: {packId: `udemy:${id}:zh-Hant`, version, course: {courseId: id, slug: `course-${id}`, title: `課程 ${id}`}, counts: {videos: 1, articles: 0, cues: 2}}, bytes: new Uint8Array([9, 8, 7]), sha256: 'a'.repeat(64)});
function harness(overrides = {}) {
  const sources = new Map(), packs = new Map(), installs = [], operations = [], fetches = [], downloads = [], saved = [], statuses = [], changes = [];
  let notifications = 0;
  const store = {
    listSources: async () => [...sources.values()], list: async () => [...packs.values()],
    saveSource: async s => { sources.set(s.id, s); }, removeSource: async id => { sources.delete(id); },
    install: async (p, options) => {
      installs.push({p, options}); const m = p.manifest, key = `${options.providerId}|${m.packId}|${m.version}`;
      const value = {key, providerId: options.providerId, packId: m.packId, version: m.version, course: m.course, counts: m.counts, bytes: 3, active: true, enabled: true};
      packs.set(key, value); return value;
    },
    activate: async key => { operations.push(['activate', key]); for (const p of packs.values()) p.active = p.key === key; },
    setEnabled: async (key, enabled) => { operations.push(['setEnabled', key, enabled]); packs.get(key).enabled = enabled; },
    rollback: async key => { operations.push(['rollback', key]); packs.get(key).active = false; },
    remove: async key => { operations.push(['remove', key]); packs.delete(key); },
    export: async key => { operations.push(['export', key]); return new Uint8Array([9, 8, 7]); },
  };
  const dependencies = {store, fetchCatalog: async (...args) => { fetches.push(args); return source; },
    downloadCourse: async (s, e) => { downloads.push([s.id, e.courseId]); return parsed(e.courseId); },
    parsePackZip: async bytes => { if (bytes[0] === 0) throw new Error('Invalid ZIP'); return parsed('404'); },
    notify: async () => { notifications++; }, saveFile: async (bytes, name) => { saved.push({bytes: Array.from(bytes), name}); },
    makeVttArchive: async () => new Uint8Array([6, 5, 4]),
    onStatus: (message, kind) => statuses.push({message, kind}), onChange: state => changes.push(state.busy), ...overrides};
  const controller = createLibraryController(dependencies);
  return {controller, store, sources, packs, installs, operations, fetches, downloads, saved, statuses, changes, get notifications() { return notifications; }};
}
const file = (name, bytes) => ({name, size: bytes.length, arrayBuffer: async () => new Uint8Array(bytes).buffer});

test('manager persists a user-selected repository and exposes its cached catalog', async () => {
  const h = harness(); await h.controller.addSource(' owner/repo ', ' HEAD ');
  assert.deepEqual(h.fetches, [['owner/repo', {ref: 'HEAD'}]]);
  assert.equal(h.controller.state.sources[0], source); assert.equal(h.controller.state.sources[0].catalog.courses.length, 3);
  assert.equal(h.statuses.at(-1).kind, 'success'); assert.equal(h.notifications, 0); assert.equal(h.controller.state.busy, false);
});

test('manager downloads only checked courses and deduplicates the selection', async () => {
  const h = harness(); await h.controller.addSource('owner/repo');
  const results = await h.controller.downloadSelected(source.id, ['202', '101', '202']);
  assert.deepEqual(h.downloads, [[source.id, '202'], [source.id, '101']]);
  assert.deepEqual(results.map(r => r.courseId), ['202', '101']); assert.equal(h.controller.state.packs.length, 2);
  assert.equal(h.installs[0].options.providerId, source.id); assert.equal(h.installs[0].options.source.repo, 'repo');
  assert.equal('catalog' in h.installs[0].options.source, false); assert.equal(h.notifications, 2);
});

test('manager rejects empty and foreign selections before downloading', async () => {
  const h = harness(); await h.controller.addSource('owner/repo');
  await assert.rejects(h.controller.downloadSelected(source.id, []), /勾選/);
  await assert.rejects(h.controller.downloadSelected(source.id, ['999']), /不在/);
  assert.equal(h.downloads.length, 0); assert.equal(h.installs.length, 0); assert.equal(h.controller.state.busy, false);
});

test('manager reports a failed download while retaining installed courses and completing other choices', async () => {
  const h = harness({downloadCourse: async (s, e) => { if (e.courseId === '202') throw new Error('Network failure'); return parsed(e.courseId); }});
  await h.store.install(parsed('900'), {providerId: 'local'}); await h.controller.addSource('owner/repo');
  const results = await h.controller.downloadSelected(source.id, ['202', '303']);
  assert.deepEqual(results.map(r => r.ok), [false, true]);
  assert.deepEqual(h.controller.state.packs.map(p => p.course.courseId).sort(), ['303', '900']);
  assert.equal(h.notifications, 1); assert.equal(h.statuses.at(-1).kind, 'error'); assert.match(h.statuses.at(-1).message, /Network failure/);
});

test('manager imports valid ZIP files and reports invalid files without replacing other packs', async () => {
  const h = harness(); await h.store.install(parsed('900'), {providerId: source.id}); await h.controller.refresh();
  const result = await h.controller.importFiles([file('broken.zip', [0]), file('good.zip', [1])]);
  assert.deepEqual(result.map(r => r.ok), [false, true]); assert.equal(h.installs.at(-1).options.providerId, 'local');
  assert.deepEqual(h.controller.state.packs.map(p => p.course.courseId).sort(), ['404', '900']);
  assert.equal(h.notifications, 1); assert.match(h.statuses.at(-1).message, /broken.zip：Invalid ZIP/);
});

test('manager rejects oversized imports before reading their contents', async () => {
  const h = harness(); let read = false;
  const results = await h.controller.importFiles([{name: 'large.zip', size: 64 * 1024 * 1024 + 1, arrayBuffer: async () => { read = true; return new ArrayBuffer(0); }}]);
  assert.equal(results[0].ok, false); assert.equal(read, false); assert.equal(h.installs.length, 0);
});

test('manager routes version actions to the chosen pack and notifies live players', async () => {
  const h = harness(); const p = await h.store.install(parsed('101'), {providerId: 'local'});
  await h.controller.refresh(); await h.controller.activate(p.key); await h.controller.setEnabled(p.key, false); await h.controller.rollback(p.key); await h.controller.remove(p.key);
  assert.deepEqual(h.operations, [['activate', p.key], ['setEnabled', p.key, false], ['rollback', p.key], ['remove', p.key]]);
  assert.equal(h.notifications, 4); assert.equal(h.controller.state.packs.length, 0);
});

test('manager exports original packs and generated VTT archives without changing library state', async () => {
  const h = harness(); const p = await h.store.install(parsed('404'), {providerId: 'local'}); await h.controller.refresh();
  await h.controller.export(p.key); await h.controller.exportVtt(p.key);
  assert.deepEqual(h.saved, [{bytes: [9, 8, 7], name: 'course-404-zh-Hant-v1.0.0.zip'}, {bytes: [6, 5, 4], name: 'course-404-zh-Hant-vtt.zip'}]);
  assert.equal(h.notifications, 0); assert.equal(h.controller.state.packs.length, 1);
});

test('manager removes a source listing without deleting its offline subtitles', async () => {
  const h = harness(); await h.store.install(parsed('101'), {providerId: source.id}); await h.controller.addSource('owner/repo');
  await h.controller.removeSource(source.id);
  assert.equal(h.controller.state.sources.length, 0); assert.equal(h.controller.state.packs.length, 1); assert.equal(h.notifications, 0);
});

test('manager prevents overlapping operations and recovers after completion', async () => {
  let finish; const h = harness({fetchCatalog: () => new Promise(resolve => { finish = resolve; })});
  const pending = h.controller.addSource('owner/repo');
  assert.equal(h.controller.state.busy, true);
  await assert.rejects(h.controller.importFiles([file('good.zip', [1])]), /作業執行中/);
  finish(source); await pending;
  assert.equal(h.controller.state.busy, false); assert.equal(h.installs.length, 0); assert.equal(h.controller.state.sources.length, 1);
});

test('VTT export preserves timing and escapes literal code markup', () => {
  const files = createVttFiles({datasets: [{lectureId: '55', cues: [{start: 1.005, end: 3.2, zh: '使用 Task<T> & "值"。', en: 'Use code.'}]}]});
  assert.deepEqual(Object.keys(files), ['55.zh-Hant.vtt']);
  assert.equal(new TextDecoder().decode(files['55.zh-Hant.vtt']), 'WEBVTT\n\n1\n00:00:01.005 --> 00:00:03.200\n使用 Task&lt;T&gt; &amp; &quot;值&quot;。\n');
});

test('manager shows rollback only when the same source has an earlier installed version', () => {
  const oldest = {key: 'old', providerId: 'first', packId: 'course', installedAt: 100};
  const newest = {...oldest, key: 'new', installedAt: 200};
  const unrelatedSource = {...oldest, key: 'other-source', providerId: 'second', installedAt: 50};
  const unrelatedCourse = {...oldest, key: 'other-course', packId: 'other', installedAt: 30};
  assert.equal(hasPreviousVersion(oldest, [oldest, newest, unrelatedSource, unrelatedCourse]), false);
  assert.equal(hasPreviousVersion(newest, [oldest, newest]), true);
  assert.equal(hasPreviousVersion(newest, [newest, unrelatedSource, unrelatedCourse]), false);
});

test('VTT export carries minute and hour boundaries without invalid timestamps', () => {
  const files = createVttFiles({datasets: [{lectureId: '55', cues: [
    {start: 59.999, end: 60, zh: '分鐘邊界。'}, {start: 3599.999, end: 3600.001, zh: '小時邊界。'},
  ]}]});
  assert.equal(new TextDecoder().decode(files['55.zh-Hant.vtt']), 'WEBVTT\n\n1\n00:00:59.999 --> 00:01:00.000\n分鐘邊界。\n\n2\n00:59:59.999 --> 01:00:00.001\n小時邊界。\n');
});
