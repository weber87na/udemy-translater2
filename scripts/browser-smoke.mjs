/** Actual MV3 installation and UI tests in a separate headless Chrome profile. */
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {fixture} from '../tests/engine-fixture.mjs';
import {sha256} from '../extension/lib/pack.js';

const require = createRequire(import.meta.url);
const puppeteer = require(process.env.PUPPETEER_MODULE || 'puppeteer-core');
const root = fileURLToPath(new URL('../', import.meta.url));
const executablePath = process.env.CHROME_PATH;
assert.ok(executablePath, 'Set CHROME_PATH to an official Chrome executable.');
const scratch = await mkdtemp(path.join(tmpdir(), 'udemy-extension-smoke-'));
const options = {executablePath, headless: true, pipe: true, enableExtensions: [process.env.EXTENSION_PATH || path.join(root, 'extension')],
  userDataDir: path.join(scratch, 'profile'), timeout: 60000};
const args = process.argv.slice(2);
const liveRepo = args.includes('--live-repo') ? args[args.indexOf('--live-repo') + 1] : null;
const liveCourse = args.includes('--live-course') ? args[args.indexOf('--live-course') + 1] : null;
const results = [], errors = [], downloads = [];
const mark = name => {results.push(name); console.log(JSON.stringify({passed: name}));};
const first = await fixture();
const update = await fixture({version: '1.1.0', zh: '更新後字幕。'});
const repoPack = await fixture({courseId: '102', slug: 'course_two', mutateManifest: m => {m.course.title = 'Repo Course 102';}});
const unused = await fixture({courseId: '103', slug: 'course_three', mutateManifest: m => {m.course.title = 'Repo Course 103';}});
const catalog = {schemaVersion: 1, title: 'Browser fixture source', courses: await Promise.all([repoPack, unused].map(async p => ({
  ...p.manifest.course, version: p.manifest.version, counts: p.manifest.counts,
  package: {url: `https://github.com/owner/subtitles/releases/download/course-${p.manifest.course.courseId}-v1.0.0/course-${p.manifest.course.courseId}.zip`, sha256: await sha256(p.bytes), bytes: p.bytes.length},
})))};
const fixturePaths = [];
for (const [name, bytes] of [['first', first.bytes], ['update', update.bytes], ['invalid', new Uint8Array([1, 2, 3])]]) {
  const file = path.join(scratch, name + '.zip'); await writeFile(file, bytes); fixturePaths.push(file);
}

function videoPage() {
  const pcm = Buffer.alloc(6 * 8000 * 2), header = Buffer.alloc(44);
  header.write('RIFF'); header.writeUInt32LE(36 + pcm.length, 4); header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(8000, 24); header.writeUInt32LE(16000, 28); header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34); header.write('data', 36); header.writeUInt32LE(pcm.length, 40);
  const source = Buffer.concat([header, pcm]).toString('base64');
  return `<!doctype html><meta charset="utf-8"><style>body{margin:40px}video{width:640px;height:360px;background:#111}</style><h1>Local player fixture</h1><video muted controls preload="auto" src="data:audio/wav;base64,${source}"></video><div data-purpose="captions-cue-text">原字幕</div>`;
}

async function preparePage(page, {offline = false} = {}) {
  page.on('pageerror', error => errors.push(error.message));
  await page.setRequestInterception(true);
  page.on('request', async request => {
    try {
      const url = request.url();
      if (url.startsWith('https://www.udemy.com/')) {
        return request.respond({status: request.resourceType() === 'document' ? 200 : 404,
          contentType: 'text/html', body: request.resourceType() === 'document' ? videoPage() : ''});
      }
      if (url === 'https://raw.githubusercontent.com/owner/subtitles/HEAD/catalog.json') {
        assert.equal(offline, false, 'Cached source listings must not require network after restart');
        return request.respond({status: 200, contentType: 'application/json', body: JSON.stringify(catalog)});
      }
      const chosen = catalog.courses.find(c => c.package.url === url);
      if (chosen) {
        downloads.push(chosen.courseId);
        return request.respond({status: 200, contentType: 'application/zip', body: Buffer.from(chosen.courseId === '102' ? repoPack.bytes : unused.bytes)});
      }
      if (offline && /^https?:/.test(url)) return request.abort();
      return request.continue();
    } catch (error) { errors.push(error.message); try { await request.abort(); } catch {} }
  });
}

async function launch() {
  const browser = await puppeteer.launch(options);
  const target = await browser.waitForTarget(t => t.type() === 'service_worker' && t.url().endsWith('/sw.js'), {timeout: 30000});
  const id = new URL(target.url()).hostname;
  return {browser, id};
}
async function managerPage(browser, id, offline = false) {
  const page = await browser.newPage(); await preparePage(page, {offline});
  await page.goto(`chrome-extension://${id}/manager.html`);
  await page.waitForFunction(() => document.getElementById('status')?.textContent.includes('已就緒'), {timeout: 20000, polling: 100});
  return page;
}
const installedCount = (page, count) => page.waitForFunction(n => document.querySelectorAll('#installedList article').length === n, {timeout: 20000, polling: 100}, count);
async function readyManager(page) {
  await page.bringToFront();
  await page.waitForFunction(() => !document.getElementById('zipInput').disabled && !document.getElementById('repoInput').disabled, {polling: 100, timeout: 30000});
}
async function clickText(page, text, scope = 'body') {
  await readyManager(page);
  await page.evaluate(({text, scope}) => {
    const button = [...document.querySelectorAll(`${scope} button`)].find(x => x.textContent === text);
    if (!button || button.disabled) throw new Error('Requested UI action is unavailable');
    button.click();
  }, {text, scope});
}
const cueText = page => page.evaluate(() => document.getElementById('agent-course-zh')?.shadowRoot?.getElementById('zh').textContent);
async function cueEquals(page, expected) {
  await page.waitForFunction(text => document.getElementById('agent-course-zh')?.shadowRoot?.getElementById('zh').textContent === text, {timeout: 20000, polling: 100}, expected);
}
async function seek(page, value) {
  await page.waitForFunction(() => document.querySelector('video')?.readyState >= 1, {timeout: 15000, polling: 100});
  await page.evaluate(time => {document.querySelector('video').currentTime = time;}, value);
}

let browser;
try {
  let instance = await launch(); browser = instance.browser;
  let manager = await managerPage(browser, instance.id);
  await readyManager(manager);
  await (await manager.$('#zipInput')).uploadFile(fixturePaths[0]);
  await installedCount(manager, 1);
  assert.match(await manager.$eval('#installedList', e => e.textContent), /1\.0\.0/);
  mark('chrome imports a ZIP through the manager and persists it in real IndexedDB');

  const player = await browser.newPage(); await preparePage(player);
  await player.goto('https://www.udemy.com/course/course_one/learn/lecture/201');
  await seek(player, 1.5); await cueEquals(player, '第一句。');
  await seek(player, 2.75); await cueEquals(player, '第一句。\n重疊字幕。');
  await seek(player, 4.5); await cueEquals(player, '');
  assert.equal(await player.evaluate(() => document.documentElement.hasAttribute('data-agent-zh-active')), false);
  await seek(player, 1.5); await cueEquals(player, '第一句。');
  mark('chrome player renders imported subtitles and handles overlapping cues seeking and gaps');

  await readyManager(manager);
  await (await manager.$('#zipInput')).uploadFile(fixturePaths[1]);
  await installedCount(manager, 2); await cueEquals(player, '更新後字幕。');
  await readyManager(manager);
  await (await manager.$('#zipInput')).uploadFile(fixturePaths[2]);
  await manager.waitForFunction(() => document.getElementById('status').dataset.kind === 'error', {polling: 100});
  assert.equal(await manager.$$eval('#installedList article', es => es.length), 2);
  await cueEquals(player, '更新後字幕。');
  mark('chrome updates the active version while invalid ZIP import preserves installed subtitles');

  await clickText(manager, '停用', '#installedList');
  await cueEquals(player, '');
  assert.equal(await player.evaluate(() => document.documentElement.hasAttribute('data-agent-zh-active')), false);
  await clickText(manager, '開啟', '#installedList'); await cueEquals(player, '更新後字幕。');
  await readyManager(manager);
  await manager.evaluate(() => {
    const card = [...document.querySelectorAll('#installedList article')].find(x => x.textContent.includes('v1.1.0'));
    [...card.querySelectorAll('button')].find(x => x.textContent === '回復先前版本').click();
  });
  await cueEquals(player, '第一句。');
  mark('chrome disable enable and rollback immediately refresh the current player');

  await readyManager(manager);
  console.log('browser: add repository');
  await manager.type('#repoInput', 'owner/subtitles'); await manager.click('#addSource');
  await manager.waitForSelector('#sourceList input[data-course-id="102"]');
  await readyManager(manager);
  await manager.click('#sourceList input[data-course-id="102"]');
  await clickText(manager, '下載勾選課程', '#sourceList');
  await installedCount(manager, 3);
  assert.deepEqual(downloads, ['102']);
  mark('chrome repository flow downloads only the selected course');

  if (liveRepo) {
    await readyManager(manager);
    assert.ok(liveCourse, 'A live course ID is required with a live repository');
    await manager.$eval('#repoInput', (e, value) => {e.value = value;}, liveRepo);
    await manager.click('#addSource');
    await manager.waitForSelector(`#sourceList input[data-course-id="${liveCourse}"]`, {timeout: 30000});
    await readyManager(manager);
    await manager.click(`#sourceList input[data-course-id="${liveCourse}"]`);
    await manager.evaluate(id => {
      const card = document.querySelector(`input[data-course-id="${id}"]`).closest('article');
      [...card.querySelectorAll('button')].find(x => x.textContent === '下載勾選課程').click();
    }, liveCourse);
    await installedCount(manager, 4);
    mark('chrome downloads and validates the published GitHub course release');
  }

  await player.goto('https://www.udemy.com/course/not_installed/learn/lecture/201');
  await player.waitForFunction(() => {
    const root = document.getElementById('agent-course-zh')?.shadowRoot;
    return root && root.getElementById('tools').hidden && !document.documentElement.hasAttribute('data-agent-zh-active');
  }, {polling: 100});
  mark('chrome unsupported courses retain original subtitles and hide the extension controls');
  await browser.close(); browser = null;

  instance = await launch(); browser = instance.browser;
  manager = await managerPage(browser, instance.id, true);
  await installedCount(manager, liveRepo ? 4 : 3);
  assert.match(await manager.$eval('#sourceList', e => e.textContent), /owner\/subtitles/);
  const offlinePlayer = await browser.newPage(); await preparePage(offlinePlayer, {offline: true});
  await offlinePlayer.goto('https://www.udemy.com/course/course_one/learn/lecture/201');
  await seek(offlinePlayer, 1.5); await cueEquals(offlinePlayer, '第一句。');
  mark('chrome restart preserves source listings and installed subtitles without repository access');
  assert.deepEqual(errors, []);
  const report = {complete: true, actualChromeExtensionLoaded: true, actualIndexedDB: true,
    realUdemyVideoPlayback: false, playerFixtureOnly: true, liveRepositoryChecked: liveRepo,
    tests: results, profile: scratch};
  await mkdir(path.join(root, 'test-artifacts'), {recursive: true});
  await writeFile(path.join(root, liveRepo ? 'test-artifacts/browser-live.json' : 'test-artifacts/browser-smoke.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
} catch (error) {
  const pages = browser ? await browser.pages() : [];
  const diagnostics = [];
  for (const page of pages) {
    try { diagnostics.push({url: page.url(), details: await page.evaluate(() => ({status: document.getElementById('status')?.textContent, installed: document.getElementById('installedList')?.textContent}))}); } catch {}
  }
  console.error(JSON.stringify({error: error.message, completed: results, errors, diagnostics}));
  throw error;
} finally { if (browser) await browser.close(); }
