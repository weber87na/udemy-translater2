import test from 'node:test';
import assert from 'node:assert/strict';
import {createMessageHandler} from '../extension/lib/messages.js';

const url = 'https://www.udemy.com/course/fixture_course/learn/lecture/123#overview';
const request = {type: 'SUBS_GET_LECTURE', courseSlug: 'fixture_course', lectureId: '123'};

test('player messages resolve only the sender course and lecture', async () => {
  const calls = [];
  const expected = {status: 'complete', courseInstalled: true, data: {title: 'fixture'}};
  const handle = createMessageHandler({runtimeId: 'ours', store: {getLecture: async value => {calls.push(value); return expected;}}});
  assert.deepEqual(await handle(request, {id: 'ours', url}), expected);
  assert.deepEqual(calls, [{courseSlug: 'fixture_course', lectureId: '123'}]);
});

test('player messages reject foreign pages mismatched routes and unknown operations', async () => {
  let calls = 0;
  const handle = createMessageHandler({runtimeId: 'ours', store: {getLecture: async () => {calls++;}}});
  const cases = [
    [request, {id: 'other', url}],
    [request, {id: 'ours', url: 'https://example.com/course/fixture_course/learn/lecture/123'}],
    [request, {id: 'ours', url: 'https://www.udemy.com/course/other/learn/lecture/123'}],
    [request, {id: 'ours', url: url.replace('/123', '/124')}],
    [{...request, type: 'FETCH_URL', url: 'https://example.com/'}, {id: 'ours', url}],
    [null, {id: 'ours', url}],
    [request, {id: 'ours', url: 'chrome-extension://ours/manager.html'}],
  ];
  for (const [message, sender] of cases) assert.equal((await handle(message, sender)).status, 'error');
  assert.equal(calls, 0);
});

test('player messages convert storage failures into a safe fallback', async () => {
  const handle = createMessageHandler({runtimeId: 'ours', store: {getLecture: async () => {throw new Error('private implementation detail');}}});
  assert.deepEqual(await handle(request, {id: 'ours', url}), {status: 'error', courseInstalled: false, error: '本機字幕庫讀取失敗，請開啟字幕管理檢查。'});
});
