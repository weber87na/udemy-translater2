import test from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from './vendor/fake-indexeddb/build/esm/index.js';
import {createLibraryController} from '../extension/manager.js';
import {PackStore} from '../extension/lib/store.js';
import {parsePackZip} from '../extension/lib/pack.js';
import {fetchCatalog, downloadCourse} from '../extension/lib/repository.js';
import {fixture, sourceFixture} from './engine-fixture.mjs';

const file = (name, bytes) => ({name, size: bytes.length, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)});
function controllerFor(store, other = {}) {
  const statuses = [], revisions = [];
  const controller = createLibraryController({store, parsePackZip,
    fetchCatalog: () => { throw new Error('Unexpected network request'); },
    downloadCourse: () => { throw new Error('Unexpected network request'); },
    onStatus: (message, kind) => statuses.push({message, kind}), notify: async () => { revisions.push(true); }, ...other});
  return {controller, statuses, revisions};
}
function networkFor(source, pack) {
  const calls = [];
  const fetchImpl = async url => {
    calls.push(url);
    if (url === source.catalogUrl) return new Response(JSON.stringify(source.catalog));
    if (url === source.catalog.courses[0].package.url) return new Response(pack.bytes);
    throw new Error('Unexpected URL');
  };
  return {calls, fetchCatalog: (input, options) => fetchCatalog(input, {...options, fetchImpl}), downloadCourse: (s, e, options) => downloadCourse(s, e, {...options, fetchImpl})};
}

test('manager ZIP import update failure and rollback use the persistent pack store', async t => {
  const factory = new IDBFactory(), store = new PackStore({indexedDB: factory, dbName: 'manager-import'});
  t.after(() => store.close());
  const h = controllerFor(store), first = await fixture({zh: '原版本'}), second = await fixture({version: '2.0.0', zh: '新版本'});
  await h.controller.importFiles([file('first.zip', first.bytes)]);
  assert.equal((await store.getLecture({courseSlug: 'course_one', lectureId: '201'})).data.cues[0].zh, '原版本');
  const failed = await h.controller.importFiles([file('broken.zip', new Uint8Array([1, 2, 3]))]);
  assert.equal(failed[0].ok, false); assert.equal((await store.list()).length, 1);
  assert.equal((await store.getLecture({courseSlug: 'course_one', lectureId: '201'})).data.cues[0].zh, '原版本');
  await h.controller.importFiles([file('second.zip', second.bytes)]);
  const newest = (await store.list()).find(pack => pack.version === '2.0.0');
  assert.equal(newest.active, true); assert.equal((await store.getLecture({courseSlug: 'course_one', lectureId: '201'})).data.cues[0].zh, '新版本');
  await h.controller.rollback(newest.key);
  assert.equal((await store.getLecture({courseSlug: 'course_one', lectureId: '201'})).data.cues[0].zh, '原版本');
  assert.equal(h.revisions.length, 3);
});

test('manager repository installation retains the source catalog and survives reopening offline', async t => {
  const factory = new IDBFactory(), store = new PackStore({indexedDB: factory, dbName: 'manager-repository'});
  const {pack, source} = await sourceFixture(); const network = networkFor(source, pack);
  const h = controllerFor(store, network);
  await h.controller.addSource('https://github.com/owner/subtitles');
  const result = await h.controller.downloadSelected(source.id, ['101']);
  assert.equal(result[0].ok, true); assert.equal(h.controller.state.sources[0].catalog.courses[0].courseId, '101');
  assert.deepEqual(network.calls, [source.catalogUrl, source.catalog.courses[0].package.url]);
  await store.close();
  const reopened = new PackStore({indexedDB: factory, dbName: 'manager-repository'}); t.after(() => reopened.close());
  assert.equal((await reopened.getLecture({courseSlug: 'course_one', lectureId: '201'})).data.cues[0].zh, '第一句。');
  assert.equal((await reopened.listSources())[0].catalog.courses.length, 1);
  const offline = controllerFor(reopened); await offline.controller.refresh();
  await offline.controller.removeSource(source.id);
  assert.equal((await reopened.listSources()).length, 0);
  assert.equal((await reopened.getLecture({courseSlug: 'course_one', lectureId: '201'})).status, 'complete');
});

test('manager requires explicit activation before another source replaces a local translation', async t => {
  const store = new PackStore({indexedDB: new IDBFactory(), dbName: 'manager-source-choice'}); t.after(() => store.close());
  const local = await fixture({zh: '本機譯文'}), {pack, source} = await sourceFixture({zh: '來源譯文'});
  const h = controllerFor(store, networkFor(source, pack));
  await h.controller.importFiles([file('local.zip', local.bytes)]);
  await h.controller.addSource('owner/subtitles');
  const results = await h.controller.downloadSelected(source.id, ['101']);
  assert.equal(results[0].active, false); assert.match(h.statuses.at(-1).message, /啟用版本/);
  assert.equal((await store.getLecture({courseSlug: 'course_one', lectureId: '201'})).data.cues[0].zh, '本機譯文');
  await h.controller.activate(results[0].key);
  assert.equal((await store.getLecture({courseSlug: 'course_one', lectureId: '201'})).data.cues[0].zh, '來源譯文');
  assert.equal(h.revisions.length, 3);
});

test('manager retains disabled playback when importing a newer version', async t => {
  const store = new PackStore({indexedDB: new IDBFactory(), dbName: 'manager-disabled-update'}); t.after(() => store.close());
  const h = controllerFor(store), first = await fixture(), next = await fixture({version: '2.0.0'});
  await h.controller.importFiles([file('first.zip', first.bytes)]);
  const old = (await store.list())[0]; await h.controller.setEnabled(old.key, false);
  const results = await h.controller.importFiles([file('next.zip', next.bytes)]);
  assert.equal(results[0].active, true); assert.equal(results[0].enabled, false);
  assert.match(h.statuses.at(-1).message, /尚未開啟/);
  assert.equal((await store.getLecture({courseSlug: 'course_one', lectureId: '201'})).reason, 'disabled');
});

test('manager refreshes repository catalogs and retains the last cache when fetching fails', async t => {
  const store = new PackStore({indexedDB: new IDBFactory(), dbName: 'manager-refresh-source'}); t.after(() => store.close());
  const original = await sourceFixture(), update = await sourceFixture({version: '2.0.0', zh: '更新版'});
  update.source.catalog.courses[0].package.url = 'https://github.com/owner/subtitles/releases/download/course-101-v2.0.0/course-101.zip';
  let catalog = original.source.catalog, fail = false;
  const calls = [], fetchImpl = async url => {
    calls.push(url); return fail ? new Response('offline', {status: 503}) : new Response(JSON.stringify(catalog));
  };
  const h = controllerFor(store, {fetchCatalog: (input, options) => fetchCatalog(input, {...options, fetchImpl})});
  await h.controller.addSource('owner/subtitles');
  assert.equal((await store.listSources())[0].catalog.courses[0].version, '1.0.0');
  catalog = update.source.catalog; await h.controller.refreshSource(original.source.id);
  assert.deepEqual(h.controller.state.sources[0].catalog, update.source.catalog);
  assert.deepEqual((await store.listSources())[0].catalog, update.source.catalog);
  fail = true;
  await assert.rejects(h.controller.refreshSource(original.source.id), /HTTP 503/);
  assert.deepEqual((await store.listSources())[0].catalog, update.source.catalog);
  assert.deepEqual(h.controller.state.sources[0].catalog, update.source.catalog);
  assert.equal(h.controller.state.busy, false); assert.equal(h.statuses.at(-1).kind, 'error');
  assert.deepEqual(calls, [original.source.catalogUrl, original.source.catalogUrl, original.source.catalogUrl]);
});
