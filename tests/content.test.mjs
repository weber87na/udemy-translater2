import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const source = await Promise.all(['core.js', 'content.js'].map(name => readFile(new URL(`../extension/${name}`, import.meta.url), 'utf8')));
const flush = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };
const url = (slug = 'alpha', id = '101') => `https://www.udemy.com/course/${slug}/learn/lecture/${id}`;
const dataset = (id = '101', courseId = '1', text = '甲') => ({lectureId: id, courseId, title: `Lesson ${id}`, language: 'zh-Hant', cues: [
  {start: 1, end: 3, en: 'First', zh: text}, {start: 5, end: 7, en: 'Second', zh: '下一句'},
]});
function fixture(responder, prefs = {}) {
  const element = () => ({style: {}, hidden: false, textContent: '', value: '', checked: false, type: '', attributes: new Map(), handlers: {},
    setAttribute(name, value) { this.attributes.set(name, value); }, removeAttribute(name) { this.attributes.delete(name); },
    addEventListener(name, callback) { this.handlers[name] = callback; }, getBoundingClientRect: () => ({left: 0, top: 0, right: 1280, bottom: 720, width: 1280, height: 720})});
  const ui = Object.fromEntries(['tools', 'toggle', 'panel', 'status', 'name', 'enabled', 'bilingual', 'fontSize', 'sizeValue', 'offset', 'lift', 'subs', 'zh', 'en'].map(id => [id, element()]));
  for (const id of ['enabled', 'bilingual']) ui[id].type = 'checkbox';
  const host = element(); host.attachShadow = () => ({getElementById: id => ui[id]}); ui.subs.getBoundingClientRect = () => ({height: 80});
  const body = {append(node) { node.parentElement = body; }}, html = element();
  const video = {...element(), currentTime: 1.01, ended: false};
  let tick, storageListener;
  const requests = [], saved = [], location = {href: url()};
  const context = vm.createContext({URL, console, location, innerWidth: 1280, innerHeight: 800,
    document: {getElementById: () => null, createElement: tag => tag === 'div' ? host : element(), head: {append() {}}, body, documentElement: html, fullscreenElement: null, querySelectorAll: () => [video]},
    chrome: {runtime: {sendMessage: async request => { requests.push(JSON.parse(JSON.stringify(request))); return responder(request); }},
      storage: {local: {get: async () => ({appearance: prefs}), set: async value => { saved.push(value); }}, onChanged: {addListener(callback) { storageListener = callback; }}}},
    setInterval: callback => { tick = callback; }});
  for (const code of source) vm.runInContext(code, context);
  return {ui, video, html, location, requests, saved, tick: () => tick(), storage: (...args) => storageListener(...args), context};
}

test('player loads installed subtitles through the local worker without bundled data', async () => {
  const f = fixture(() => ({status: 'complete', courseInstalled: true, data: dataset()})); await flush();
  assert.deepEqual(f.requests, [{type: 'SUBS_GET_LECTURE', courseSlug: 'alpha', lectureId: '101'}]);
  assert.equal(f.ui.zh.textContent, '甲'); assert.equal(f.ui.en.textContent, 'First');
  assert.equal(f.ui.subs.hidden, false); assert.equal(f.ui.tools.hidden, false);
  assert.equal(f.html.attributes.has('data-agent-zh-active'), true);
});

test('player preserves native captions and hides controls for an uninstalled course', async () => {
  const f = fixture(() => ({status: 'missing', courseInstalled: false})); await flush();
  assert.equal(f.ui.tools.hidden, true); assert.equal(f.ui.subs.hidden, true);
  assert.equal(f.ui.zh.textContent, ''); assert.equal(f.html.attributes.has('data-agent-zh-active'), false);
});

test('player clears stale subtitles on article missing and wrong-course navigation', async () => {
  const f = fixture(request => request.courseSlug !== 'alpha' ? {status: 'missing', courseInstalled: false}
    : request.lectureId === '101' ? {status: 'complete', courseInstalled: true, data: dataset()}
      : request.lectureId === '102' ? {status: 'article', courseInstalled: true, title: 'Reading'} : {status: 'missing', courseInstalled: true});
  await flush(); assert.equal(f.ui.subs.hidden, false);
  f.location.href = url('alpha', '102'); f.tick(); await flush(); f.tick();
  assert.equal(f.ui.subs.hidden, true); assert.equal(f.ui.name.textContent, 'Reading'); assert.match(f.ui.status.textContent, /文章/);
  assert.equal(f.html.attributes.has('data-agent-zh-active'), false);
  f.location.href = url('alpha', '103'); f.tick(); await flush(); f.tick();
  assert.equal(f.ui.tools.hidden, false); assert.equal(f.ui.name.textContent, ''); assert.equal(f.ui.zh.textContent, '');
  f.location.href = url('beta', '101'); f.tick(); await flush(); f.tick();
  assert.deepEqual(f.requests.at(-1), {type: 'SUBS_GET_LECTURE', courseSlug: 'beta', lectureId: '101'});
  assert.equal(f.ui.tools.hidden, true); assert.equal(f.ui.subs.hidden, true);
});

test('player handles seeking gaps offset and disabled bilingual preferences', async () => {
  const f = fixture(() => ({status: 'complete', courseInstalled: true, data: dataset()}), {offset: 1, bilingual: false});
  await flush(); assert.equal(f.ui.subs.hidden, true);
  f.video.currentTime = 2.1; f.tick(); assert.equal(f.ui.zh.textContent, '甲'); assert.equal(f.ui.en.hidden, true);
  f.video.currentTime = 4.5; f.tick(); assert.equal(f.ui.subs.hidden, true); assert.equal(f.html.attributes.has('data-agent-zh-active'), false);
  f.video.currentTime = 6.5; f.tick(); assert.equal(f.ui.zh.textContent, '下一句');
  f.video.currentTime = 2.2; f.tick(); assert.equal(f.ui.zh.textContent, '甲');
  f.ui.enabled.checked = false; f.ui.enabled.handlers.input(); f.tick();
  assert.equal(f.ui.subs.hidden, true); assert.equal(f.saved.at(-1).appearance.enabled, false);
});

test('player reloads the current lecture after a library revision', async () => {
  let text = '原譯文'; const f = fixture(() => ({status: 'complete', courseInstalled: true, data: dataset('101', '1', text)}));
  await flush(); assert.equal(f.ui.zh.textContent, '原譯文'); text = '更新譯文';
  f.storage({libraryRevision: {newValue: 2}}, 'local'); await flush();
  assert.equal(f.requests.length, 2); assert.equal(f.ui.zh.textContent, '更新譯文');
});

test('player explains a disabled pack and reloads it when enabled', async () => {
  let enabled = false;
  const f = fixture(() => enabled ? {status: 'complete', courseInstalled: true, data: dataset()}
    : {status: 'missing', courseInstalled: true, reason: 'disabled'});
  await flush(); assert.match(f.ui.status.textContent, /已停用/); assert.equal(f.ui.tools.hidden, false);
  assert.equal(f.ui.subs.hidden, true); assert.equal(f.html.attributes.has('data-agent-zh-active'), false);
  enabled = true; f.storage({libraryRevision: {newValue: 2}}, 'local'); await flush();
  assert.equal(f.ui.zh.textContent, '甲'); assert.equal(f.html.attributes.has('data-agent-zh-active'), true);
});

test('player ignores stale responses after a same-lecture course change', async () => {
  let resolveOld;
  const f = fixture(request => request.courseSlug === 'alpha' ? new Promise(resolve => { resolveOld = resolve; })
    : {status: 'complete', courseInstalled: true, data: dataset('101', '2', '新課字幕')});
  await flush(); f.location.href = url('beta'); f.storage({libraryRevision: {newValue: 2}}, 'local'); await flush();
  assert.equal(f.ui.zh.textContent, '新課字幕');
  resolveOld({status: 'complete', courseInstalled: true, data: dataset('101', '1', '過期字幕')}); await flush();
  assert.equal(f.ui.zh.textContent, '新課字幕'); assert.equal(f.ui.name.textContent, 'Lesson 101');
});

test('player ignores stale rejections after a new course has loaded', async () => {
  let rejectOld;
  const f = fixture(request => request.courseSlug === 'alpha' ? new Promise((resolve, reject) => { rejectOld = reject; })
    : {status: 'complete', courseInstalled: true, data: dataset('101', '2', '新課字幕')});
  await flush(); f.location.href = url('beta'); f.storage({libraryRevision: {newValue: 2}}, 'local'); await flush();
  assert.equal(f.ui.zh.textContent, '新課字幕'); assert.equal(f.ui.subs.hidden, false);
  rejectOld(new Error('Old course request failed')); await flush();
  assert.equal(f.ui.zh.textContent, '新課字幕'); assert.equal(f.ui.subs.hidden, false);
  assert.equal(f.ui.tools.hidden, false); assert.equal(f.html.attributes.has('data-agent-zh-active'), true);
});

test('player falls back safely on worker errors or mismatched lecture data', async () => {
  let reject = true;
  const f = fixture(() => { if (reject) throw new Error('Worker unavailable'); return {status: 'complete', courseInstalled: true, data: dataset('999')}; });
  await flush(); assert.equal(f.ui.subs.hidden, true); assert.equal(f.html.attributes.has('data-agent-zh-active'), false);
  reject = false; f.storage({libraryRevision: {newValue: 2}}, 'local'); await flush();
  assert.equal(f.ui.subs.hidden, true); assert.equal(f.ui.zh.textContent, ''); assert.equal(f.ui.tools.hidden, true);
});
