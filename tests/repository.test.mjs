import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeRepository, fetchCatalog, downloadCourse} from '../extension/lib/repository.js';
import {fixture, sourceFixture} from './engine-fixture.mjs';
import {sha256} from '../extension/lib/pack.js';

test('repository normalizes GitHub URLs and refs without binding to a fixed owner', () => {
  const source = normalizeRepository('https://github.com/Other-Team/Subtitles.git/', 'release/v2');
  assert.equal(source.id, 'github:other-team/subtitles@release/v2');
  assert.equal(source.catalogUrl, 'https://raw.githubusercontent.com/other-team/subtitles/release/v2/catalog.json');
  assert.equal(normalizeRepository('owner/subtitles').ref, 'HEAD');
});

test('repository rejects non-GitHub credentials queries paths and unsafe refs', () => {
  for (const input of ['http://github.com/owner/repo', 'https://elsewhere.test/owner/repo', 'https://user:secret@github.com/owner/repo', 'https://github.com/owner/repo?q=x', 'https://github.com/owner/repo/tree/main', 'owner/../repo', 'owner/..']) assert.throws(() => normalizeRepository(input));
  for (const ref of ['../main', 'branch/../main', '/main', 'branch//main', 'bad?ref']) assert.throws(() => normalizeRepository('owner/repo', ref));
});

test('repository loads a compatible catalog with omitted credentials', async () => {
  const {source} = await sourceFixture(); let request;
  const result = await fetchCatalog('owner/subtitles', {fetchImpl: async (url, options) => { request = {url, options}; return new Response(JSON.stringify(source.catalog)); }});
  assert.equal(result.catalog.courses[0].courseId, '101');
  assert.equal(request.url, source.catalogUrl); assert.equal(request.options.credentials, 'omit');
});

test('repository catalog rejects wrong schemas external assets and HTTP failures', async () => {
  const {source} = await sourceFixture();
  const mutations = [c => {c.schemaVersion = 9;}, c => {c.courses[0].package.url = 'https://github.com/other/repo/releases/download/v1/pack.zip';}, c => {c.courses[0].package.url = 'https://evil.test/pack.zip';}, c => {c.courses[0].package.bytes = 0;}, c => {c.courses[0].package.sha256 = 'bad';}];
  for (const change of mutations) { const catalog = structuredClone(source.catalog); change(catalog); await assert.rejects(fetchCatalog('owner/subtitles', {fetchImpl: async () => new Response(JSON.stringify(catalog))})); }
  await assert.rejects(fetchCatalog('owner/subtitles', {fetchImpl: async () => new Response('no', {status: 404})}), /HTTP 404/);
  await assert.rejects(fetchCatalog('owner/subtitles', {fetchImpl: async () => new Response('not json')}), /有效 JSON/);
});

test('repository rejects duplicate catalog IDs and slugs independently', async () => {
  const {source} = await sourceFixture();
  const second = await fixture({courseId: '102', slug: 'course_two'});
  source.catalog.courses.push({...second.manifest.course, version: second.manifest.version, counts: second.manifest.counts,
    package: {url: 'https://github.com/owner/subtitles/releases/download/course-102-v1.0.0/course-102.zip', sha256: await sha256(second.bytes), bytes: second.bytes.length}});
  const load = catalog => fetchCatalog('owner/subtitles', {fetchImpl: async () => new Response(JSON.stringify(catalog))});
  assert.deepEqual((await load(source.catalog)).catalog.courses.map(c => [c.courseId, c.slug]), [['101', 'course_one'], ['102', 'course_two']]);
  const duplicateId = structuredClone(source.catalog); duplicateId.courses[1].courseId = '101';
  await assert.rejects(load(duplicateId), /字幕目錄/);
  const duplicateSlug = structuredClone(source.catalog); duplicateSlug.courses[1].slug = 'course_one';
  await assert.rejects(load(duplicateSlug), /字幕目錄/);
});

test('repository downloads only the selected course and verifies checksum identity and progress', async () => {
  const {source, pack} = await sourceFixture(); const calls = [], progress = [];
  const second = await fixture({courseId: '102', slug: 'course_two'});
  source.catalog.courses.push({...second.manifest.course, version: second.manifest.version, counts: second.manifest.counts,
    package: {url: 'https://github.com/owner/subtitles/releases/download/course-102-v1.0.0/course-102.zip', sha256: await sha256(second.bytes), bytes: second.bytes.length}});
  const selectedUrl = source.catalog.courses[1].package.url;
  const parsed = await downloadCourse(source, {courseId: '102', package: {url: 'https://evil.test/ignored.zip'}}, {fetchImpl: async (url, options) => {
    calls.push({url, options});
    if (url === source.catalog.courses[0].package.url) return new Response(pack.bytes);
    if (url === selectedUrl) return new Response(second.bytes);
    throw new Error('Unexpected URL');
  }, onProgress: value => progress.push(value)});
  assert.deepEqual(calls.map(c => c.url), [selectedUrl]);
  assert.equal(calls[0].options.credentials, 'omit'); assert.equal(parsed.manifest.course.courseId, '102');
  assert.equal(progress.at(-1).received, second.bytes.length);
  await assert.rejects(downloadCourse(source, {courseId: '999'}, {fetchImpl: async () => {throw new Error('must not fetch');}}), /不在/);
});

test('repository rejects independent slug video and article count mismatches', async () => {
  const {source, pack} = await sourceFixture();
  for (const change of [s => {s.catalog.courses[0].slug = 'changed_slug';}, s => {s.catalog.courses[0].counts.videos = 2;}, s => {s.catalog.courses[0].counts.articles = 2;}]) {
    const altered = structuredClone(source); change(altered);
    // Each changed catalog is valid on its own; only comparing the actual ZIP reveals the mismatch.
    const loaded = await fetchCatalog('owner/subtitles', {fetchImpl: async () => new Response(JSON.stringify(altered.catalog))});
    assert.equal(loaded.catalog.courses[0].courseId, '101');
    await assert.rejects(downloadCourse(loaded, loaded.catalog.courses[0], {fetchImpl: async () => new Response(pack.bytes)}), /課程資訊與目錄不符/);
  }
});

test('repository rejects an off-origin package response after a valid catalog selection', async () => {
  const {source, pack} = await sourceFixture();
  await assert.rejects(downloadCourse(source, source.catalog.courses[0], {fetchImpl: async () => {
    const response = new Response(pack.bytes);
    Object.defineProperty(response, 'url', {value: 'https://evil.test/package.zip'});
    return response;
  }}), /重新導向/);
});

test('repository rejects package digest course version count and byte-size mismatches', async () => {
  const {source, pack} = await sourceFixture();
  for (const change of [s => {s.catalog.courses[0].package.sha256 = 'a'.repeat(64);}, s => {s.catalog.courses[0].courseId = '102';}, s => {s.catalog.courses[0].version = '2.0.0';}, s => {s.catalog.courses[0].counts.cues = 3;}, s => {s.catalog.courses[0].package.bytes += 1;}]) {
    const altered = structuredClone(source); change(altered);
    await assert.rejects(downloadCourse(altered, altered.catalog.courses[0], {fetchImpl: async () => new Response(pack.bytes)}));
  }
});

test('repository bounds response size and rejects unexpected redirect origins', async () => {
  const {source, pack} = await sourceFixture();
  await assert.rejects(downloadCourse(source, source.catalog.courses[0], {fetchImpl: async () => new Response(new Uint8Array(pack.bytes.length + 1))}), /大小/);
  await assert.rejects(fetchCatalog('owner/subtitles', {fetchImpl: async () => ({ok: true, url: 'https://evil.test/catalog.json'})}), /重新導向/);
  await assert.rejects(fetchCatalog('owner/subtitles', {fetchImpl: async () => new Response('{}', {headers: {'content-length': '9000000'}})}), /大小/);
});

test('repository accepts GitHub asset redirects and reports aborted downloads without altering metadata', async () => {
  const {source, pack} = await sourceFixture();
  const before = structuredClone(source);
  const result = await downloadCourse(source, source.catalog.courses[0], {fetchImpl: async () => {
    const response = new Response(pack.bytes);
    Object.defineProperty(response, 'url', {value: 'https://release-assets.githubusercontent.com/assets/file?signature=fixture'});
    return response;
  }});
  assert.equal(result.manifest.course.courseId, '101');
  await assert.rejects(downloadCourse(source, source.catalog.courses[0], {fetchImpl: async () => {throw new DOMException('aborted', 'AbortError');}}), /逾時或已中止/);
  assert.deepEqual(source, before);
});
