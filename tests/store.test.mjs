import test from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from './vendor/fake-indexeddb/build/esm/index.js';
import {PackStore} from '../extension/lib/store.js';
import {fixture} from './engine-fixture.mjs';

function database(t) {
  const indexedDB = new IDBFactory(), store = new PackStore({indexedDB, dbName: 'test-packs'});
  t.after(() => store.close());
  return {store, indexedDB};
}

test('store persists installed ZIP and lecture data across database connections', async t => {
  const {store, indexedDB} = database(t), pack = await fixture();
  const record = await store.install(await pack.parsed());
  assert.equal(record.active, true); assert.equal(record.enabled, true);
  assert.deepEqual(await store.export(record.key), pack.bytes);
  await store.close();
  const next = new PackStore({indexedDB, dbName: 'test-packs'}); t.after(() => next.close());
  const result = await next.getLecture({courseSlug: 'course_one', lectureId: '201'});
  assert.equal(result.status, 'complete'); assert.equal(result.data.cues[0].zh, '第一句。');
  assert.equal((await next.list()).length, 1);
});

test('store distinguishes article missing lecture and absent course without cross-course reads', async t => {
  const {store} = database(t); await store.install(await (await fixture()).parsed());
  assert.deepEqual(await store.getLecture({courseSlug: 'course_one', lectureId: '202'}), {status: 'article', title: 'Read this', courseInstalled: true});
  assert.deepEqual(await store.getLecture({courseSlug: 'course_one', lectureId: '999'}), {status: 'missing', courseInstalled: true});
  assert.deepEqual(await store.getLecture({courseSlug: 'other', lectureId: '201'}), {status: 'missing', courseInstalled: false});
  assert.deepEqual(await store.getLecture({courseSlug: '../bad', lectureId: '201'}), {status: 'missing', courseInstalled: false});
});

test('store requires explicit activation when another provider has the same course', async t => {
  const {store} = database(t);
  const first = await store.install(await (await fixture({zh: '來源甲'})).parsed(), {providerId: 'provider-a'});
  const second = await store.install(await (await fixture({zh: '來源乙'})).parsed(), {providerId: 'provider-b'});
  assert.equal(second.active, false);
  await store.setEnabled(second.key, false);
  assert.equal((await store.getLecture({courseSlug: 'course_one', lectureId: '201'})).data.cues[0].zh, '來源甲');
  await store.activate(second.key);
  assert.equal((await store.getLecture({courseSlug: 'course_one', lectureId: '201'})).data.cues[0].zh, '來源乙');
  assert.equal((await store.list()).find(p => p.key === first.key).active, false);
});

test('store updates atomically and rolls back to the previous provider version', async t => {
  const {store} = database(t);
  const first = await store.install(await (await fixture({zh: '舊版'})).parsed());
  const second = await store.install(await (await fixture({version: '1.1.0', zh: '新版'})).parsed());
  assert.equal(second.active, true);
  assert.equal((await store.getLecture({courseSlug: 'course_one', lectureId: '201'})).data.cues[0].zh, '新版');
  const previous = await store.rollback(second.key); assert.equal(previous.key, first.key);
  assert.equal((await store.getLecture({courseSlug: 'course_one', lectureId: '201'})).data.cues[0].zh, '舊版');
  await assert.rejects(store.rollback(first.key), /上一版/);
});

test('store rejects corrupt installs and immutable-version replacement while preserving active data', async t => {
  const {store} = database(t), pack = await fixture();
  const parsed = await pack.parsed(), first = await store.install(parsed);
  assert.equal((await store.install(parsed)).key, first.key); assert.equal((await store.list()).length, 1);
  const bad = {...parsed, bytes: new Uint8Array([1, 2, 3])};
  await assert.rejects(store.install(bad), /ZIP/);
  await assert.rejects(store.install(await (await fixture({zh: '取代'})).parsed()), /相同來源與版本/);
  assert.deepEqual(await store.export(first.key), pack.bytes);
  assert.equal((await store.getLecture({courseSlug: 'course_one', lectureId: '201'})).data.cues[0].zh, '第一句。');
});

test('store ignores caller-mutated parsed datasets and validates archive bytes again', async t => {
  const {store} = database(t), pack = await fixture();
  const parsed = await pack.parsed(); parsed.datasets[0].cues[0].zh = '偽造內容';
  await store.install(parsed);
  assert.equal((await store.getLecture({courseSlug: 'course_one', lectureId: '201'})).data.cues[0].zh, '第一句。');
});

test('store aborts all pending writes when persistence fails and preserves the prior active version', async t => {
  const {store} = database(t), first = await store.install(await (await fixture({zh: '穩定版'})).parsed());
  const update = await (await fixture({version: '2.0.0', zh: '不應寫入'})).parsed();
  await assert.rejects(store.install(update, {source: {id: 'local', uncloneable: () => {}}}));
  assert.deepEqual((await store.list()).map(p => p.key), [first.key]);
  assert.equal((await store.getLecture({courseSlug: 'course_one', lectureId: '201'})).data.cues[0].zh, '穩定版');
});

test('store removing an inactive old version preserves the current active version', async t => {
  const {store} = database(t), first = await store.install(await (await fixture()).parsed());
  const current = await store.install(await (await fixture({version: '1.1.0', zh: '保留新版'})).parsed());
  await store.remove(first.key);
  assert.equal((await store.list())[0].key, current.key);
  assert.equal((await store.getLecture({courseSlug: 'course_one', lectureId: '201'})).data.cues[0].zh, '保留新版');
});

test('store disable enable and removal preserve other courses and source packages', async t => {
  const {store} = database(t);
  const first = await store.install(await (await fixture()).parsed());
  const other = await store.install(await (await fixture({courseId: '102', slug: 'other-course', zh: '另一門'})).parsed());
  await store.setEnabled(first.key, false);
  assert.equal((await store.getLecture({courseSlug: 'course_one', lectureId: '201'})).reason, 'disabled');
  assert.equal((await store.getLecture({courseSlug: 'other-course', lectureId: '201'})).data.cues[0].zh, '另一門');
  await store.setEnabled(first.key, true);
  assert.equal((await store.getLecture({courseSlug: 'course_one', lectureId: '201'})).status, 'complete');
  assert.equal(await store.remove(first.key), true); assert.equal(await store.remove(first.key), false);
  assert.equal((await store.list())[0].key, other.key);
  await assert.rejects(store.export(first.key), /找不到/);
});

test('store source catalogs persist independently of offline installed packs', async t => {
  const {store, indexedDB} = database(t);
  const firstSource = {id: 'provider-a', owner: 'owner', repo: 'subtitles'};
  const secondSource = {id: 'provider-b', owner: 'another-owner', repo: 'other-subtitles'};
  await store.saveSource(firstSource); await store.saveSource(secondSource);
  const record = await store.install(await (await fixture()).parsed(), {providerId: 'provider-a'});
  assert.deepEqual(await store.listSources(), [firstSource, secondSource]);
  await store.close();
  const reopened = new PackStore({indexedDB, dbName: 'test-packs'}); t.after(() => reopened.close());
  assert.deepEqual(await reopened.listSources(), [firstSource, secondSource]);
  await reopened.removeSource('provider-a'); assert.deepEqual(await reopened.listSources(), [secondSource]);
  assert.equal((await reopened.getLecture({courseSlug: 'course_one', lectureId: '201'})).status, 'complete');
  assert.equal((await reopened.list())[0].key, record.key);
});

test('store installing a repo course preserves its previously cached catalog', async t => {
  const {store} = database(t);
  await store.saveSource({id: 'provider-a', owner: 'owner', repo: 'subtitles', catalog: {schemaVersion: 1, courses: [{courseId: '101'}]}});
  await store.install(await (await fixture()).parsed(), {providerId: 'provider-a', source: {id: 'provider-a', owner: 'owner', repo: 'subtitles'}});
  assert.deepEqual((await store.listSources())[0].catalog, {schemaVersion: 1, courses: [{courseId: '101'}]});
});

test('store rejects conflicting course identity and invalid operations without changing state', async t => {
  const {store} = database(t); const first = await store.install(await (await fixture()).parsed());
  await assert.rejects(store.install(await (await fixture({courseId: '102'})).parsed()), /另一個課程/);
  await assert.rejects(store.install(await (await fixture()).parsed(), {providerId: ''}), /來源/);
  await assert.rejects(store.activate('missing'), /找不到/);
  await assert.rejects(store.setEnabled(first.key, 'yes'), /格式/);
  await assert.rejects(store.saveSource({id: ''}), /格式/);
  assert.equal((await store.list()).length, 1); assert.equal((await store.list())[0].enabled, true);
});
