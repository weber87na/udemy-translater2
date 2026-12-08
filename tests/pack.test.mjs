import test from 'node:test';
import assert from 'node:assert/strict';
import {zipSync, strToU8} from '../extension/vendor/fflate.js';
import {parsePackZip, sha256, PACK_LIMITS} from '../extension/lib/pack.js';
import {fixture} from './engine-fixture.mjs';

test('pack imports stored and deflated archives with matching course data and overlap', async () => {
  for (const level of [0, 6]) {
    const pack = await fixture({level});
    const result = await parsePackZip(pack.bytes, {expectedSha256: await sha256(pack.bytes), expectedCourseId: '101', expectedVersion: '1.0.0'});
    assert.deepEqual(result.datasets[0], pack.data);
    assert.deepEqual(result.manifest.counts, {videos: 1, articles: 1, cues: 2});
    assert.deepEqual(result.bytes, pack.bytes);
    assert.equal(result.datasets[0].cues[1].start, 2.5);
  }
});

test('pack preserves legacy datasets without invented source hash or section', async () => {
  const pack = await fixture({legacy: true});
  const result = await pack.parsed();
  assert.deepEqual(result.datasets[0], pack.data);
  assert.equal(Object.hasOwn(result.datasets[0], 'sourceHash'), false);
  assert.equal(Object.hasOwn(result.datasets[0], 'section'), false);
});

test('pack snapshots input bytes before asynchronous digest validation', async () => {
  const pack = await fixture(), mutable = Buffer.from(pack.bytes);
  const pending = parsePackZip(mutable);
  mutable.fill(0);
  const result = await pending;
  assert.deepEqual(result.bytes, pack.bytes);
  assert.equal(result.datasets[0].cues[0].zh, '第一句。');
});

test('pack rejects wrong archive digest and requested course or version', async () => {
  const pack = await fixture();
  await assert.rejects(parsePackZip(pack.bytes, {expectedSha256: 'b'.repeat(64)}), /SHA256/);
  await assert.rejects(parsePackZip(pack.bytes, {expectedCourseId: '102'}), /指定課程/);
  await assert.rejects(parsePackZip(pack.bytes, {expectedVersion: '2.0.0'}), /指定課程/);
});

test('pack rejects file hashes that do not match the manifest', async () => {
  const pack = await fixture({mutateManifest: m => { m.lectures[0].sha256 = '0'.repeat(64); }});
  await assert.rejects(pack.parsed(), /字幕檔 SHA256/);
});

test('pack rejects wrong course lecture language and invalid cue timing partitions', async () => {
  const mutations = [d => {d.courseId = '999';}, d => {d.lectureId = '999';}, d => {d.language = 'en';},
    d => {d.cues[0].start = -1;}, d => {d.cues[0].end = d.cues[0].start;}, d => {d.cues[1].start = 0;},
    d => {d.cues[0].end = null;}, d => {d.cues[0].zh = ' ';}, d => {d.cues[0].en = '';},
    d => {d.cues[0].zh = 'a'.repeat(5001);}, d => {d.cues[0].zh = 'bad\u0000text';}, d => {d.sourceHash = 'bad';}];
  for (const mutateData of mutations) await assert.rejects((await fixture({mutateData})).parsed(), /字幕/);
});

test('pack rejects manifest identity duplicate lectures and count mismatches', async () => {
  const mutations = [m => {m.schemaVersion = 2;}, m => {m.packId = 'other';}, m => {m.course.slug = '../bad';},
    m => {m.version = 'latest';}, m => {m.lectures[1].lectureId = m.lectures[0].lectureId;}, m => {m.counts.videos = 2;},
    m => {m.counts.articles = 0;}, m => {m.counts.cues = 3;}, m => {m.lectures[0].section = 0;},
    m => {m.lectures[0].cueCount = 3; m.counts.cues = 3;}, m => {m.lectures[1].path = 'lectures/202.json';},
    m => {m.lectures[1].status = 'pending';}];
  for (const mutateManifest of mutations) await assert.rejects((await fixture({mutateManifest})).parsed(), /字幕|文章/);
});

test('pack rejects archive traversal executable entries unindexed and missing lectures', async () => {
  for (const name of ['../pack.json', '/pack.json', 'lectures/../201.json', 'script.js', 'lectures/999.json']) {
    await assert.rejects((await fixture({extra: {[name]: strToU8('{}')}})).parsed(), /字幕 ZIP/);
  }
  const pack = await fixture();
  delete pack.files['lectures/201.json'];
  const bytes = zipSync(pack.files);
  await assert.rejects(parsePackZip(bytes), /字幕檔 SHA256/);
});

test('pack rejects malformed archives duplicate names CRC corruption and expanded limits', async () => {
  await assert.rejects(parsePackZip(new Uint8Array([1, 2, 3])), /ZIP/);
  await assert.rejects(parsePackZip(new Uint8Array(PACK_LIMITS.compressed + 1)), /大小/);
  const pack = await fixture({level: 0});
  const corrupt = pack.bytes.slice();
  const view = new DataView(corrupt.buffer);
  const nameLength = view.getUint16(26, true), extraLength = view.getUint16(28, true);
  corrupt[30 + nameLength + extraLength] ^= 1;
  await assert.rejects(parsePackZip(corrupt), /完整性/);
  const oversized = pack.bytes.slice(), largeView = new DataView(oversized.buffer);
  for (let i = 0; i < oversized.length - 46; i++) if (largeView.getUint32(i, true) === 0x02014b50) {largeView.setUint32(i + 24, PACK_LIMITS.file + 1, true); break;}
  await assert.rejects(parsePackZip(oversized), /大小/);
  const duplicate = zipSync({'pack.json': strToU8('{}'), 'copy.json': strToU8('{}')}, {level: 0});
  const pattern = strToU8('copy.json');
  for (let i = 0; i <= duplicate.length - pattern.length; i++) if (pattern.every((v, j) => duplicate[i + j] === v)) duplicate.set(strToU8('pack.json'), i);
  await assert.rejects(parsePackZip(duplicate), /重複/);
});

test('pack rejects cumulative inflation directory overlaps and missing manifest', async () => {
  const empty = zipSync({'README.md': strToU8('No manifest')});
  await assert.rejects(parsePackZip(empty), /pack.json/);
  const huge = zipSync(Object.fromEntries(['pack.json', 'README.md', 'lectures/1.json', 'lectures/2.json', 'lectures/3.json'].map(name => [name, strToU8('{}')])));
  const hugeView = new DataView(huge.buffer);
  for (let i = 0; i < huge.length - 46; i++) if (hugeView.getUint32(i, true) === 0x02014b50) hugeView.setUint32(i + 24, PACK_LIMITS.file, true);
  await assert.rejects(parsePackZip(huge), /解壓縮大小/);
  const overlap = (await fixture()).bytes.slice(), overlapView = new DataView(overlap.buffer);
  let found = false;
  for (let i = 0; i < overlap.length - 46; i++) if (overlapView.getUint32(i, true) === 0x02014b50) {
    if (found) {overlapView.setUint32(i + 42, 0, true); break;} found = true;
  }
  await assert.rejects(parsePackZip(overlap), /範圍|標頭|檔名|重疊/);
});
