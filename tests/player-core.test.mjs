import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const context = {URL};
vm.runInNewContext(await readFile(new URL('../extension/core.js', import.meta.url), 'utf8'), context);
const core = context.UdemyZhCore;

test('player routes accept any valid course while rejecting unrelated origins and malformed paths', () => {
  assert.equal(JSON.stringify(core.route('https://www.udemy.com/course/new_course-2/learn/lecture/123#overview')), JSON.stringify({courseSlug: 'new_course-2', lectureId: '123'}));
  for (const value of ['https://www.udemy.com/course/new/learn/lecture/0', 'https://www.udemy.com/course/new/learn/lecture/123/extra', 'https://udemy.com/course/new/learn/lecture/123', 'https://user@www.udemy.com/course/new/learn/lecture/123', 'https://www.udemy.com/course/new%2Fwrong/learn/lecture/123']) assert.equal(core.route(value), null);
});

test('player timing preserves overlap boundaries gaps and backwards seeking', () => {
  const cues = [{start: 1, end: 3, zh: '甲', en: 'A'}, {start: 2, end: 4, zh: '乙', en: 'B'}, {start: 5, end: 6, zh: '丙', en: 'C'}];
  assert.equal(core.cueAt(cues, 0), null); assert.equal(core.cueAt(cues, 1).zh, '甲');
  assert.equal(core.cueAt(cues, 2).zh, '甲\n乙'); assert.equal(core.cueAt(cues, 3).zh, '乙');
  assert.equal(core.cueAt(cues, 4), null); assert.equal(core.cueAt(cues, 5).zh, '丙');
  assert.equal(core.cueAt(cues, 1.5).zh, '甲'); assert.equal(core.cueAt(cues, Number.NaN), null);
});

test('player validation rejects stale IDs and invalid times while retaining preference limits', () => {
  const good = {lectureId: '10', courseId: '1', language: 'zh-Hant', cues: [{start: 1, end: 2, zh: '字', en: 'Word'}]};
  assert.equal(core.validate(good, '10', '1'), good);
  assert.throws(() => core.validate(good, '11', '1')); assert.throws(() => core.validate(good, '10', '2'));
  assert.throws(() => core.validate({...good, cues: [{start: 2, end: 1, zh: '字', en: 'Word'}]}, '10'));
  const prefs = core.settings({fontSize: 99, offset: -99, lift: 999, bilingual: false});
  assert.equal(prefs.fontSize, 44); assert.equal(prefs.offset, -30); assert.equal(prefs.lift, 200); assert.equal(prefs.bilingual, false);
});
