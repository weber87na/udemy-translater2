import assert from 'node:assert/strict';
import {readFile, writeFile, readdir, mkdir, lstat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {zipSync, unzipSync, strToU8} from '../extension/vendor/fflate.js';
import {createHash} from 'node:crypto';

const defaultRepo = fileURLToPath(new URL('../', import.meta.url));
export async function packageExtension({repo = defaultRepo, out}) {
  repo = path.resolve(repo); out = path.resolve(out);
  const extension = path.join(repo, 'extension');
  const manifest = JSON.parse(await readFile(path.join(extension, 'manifest.json'), 'utf8'));
  assert.equal(manifest.version, '2.0.0');
  assert.equal(manifest.options_page, 'manager.html');
  assert.equal(manifest.background.type, 'module');
  const names = [];
  async function walk(directory, prefix = '') {
    for (const item of await readdir(directory, {withFileTypes: true})) {
      const relative = prefix + item.name;
      assert.ok(!item.isSymbolicLink(), 'Runtime symlinks are not supported');
      assert.ok(!['data', 'review-notes'].includes(item.name), 'The extension must not bundle subtitle data');
      if (item.isDirectory()) await walk(path.join(directory, item.name), relative + '/');
      else { assert.ok(item.isFile()); names.push(relative); }
    }
  }
  await walk(extension);
  for (const required of ['manifest.json', 'manager.html', 'manager.js', 'manager.css', 'core.js', 'content.js', 'sw.js', 'lib/pack.js', 'lib/store.js', 'lib/repository.js', 'lib/messages.js', 'vendor/fflate.js', 'vendor/fflate.LICENSE.txt']) assert.ok(names.includes(required), `Missing runtime file: ${required}`);
  const files = {};
  let runtimeBytes = 0;
  for (const name of names.sort()) {
    assert.ok(/\.(?:js|html|css|txt)$/.test(name) || name === 'manifest.json', 'Unexpected runtime resource');
    const bytes = await readFile(path.join(extension, name));
    assert.ok(bytes.length < 512000, 'Unexpected large runtime resource');
    files['extension/' + name] = new Uint8Array(bytes); runtimeBytes += bytes.length;
  }
  assert.ok(runtimeBytes < 1000000, 'Runtime must stay below 1 MB without subtitle packs');
  files['INSTALL.md'] = strToU8('# Udemy 字幕外掛 2.0.0\n\n解壓縮後，在 chrome://extensions 開啟開發人員模式，載入含 manifest.json 的 extension 資料夾。已有舊版時，使用原本的外掛路徑更新並重新載入，以保留播放器偏好。\n\n點外掛圖示進入「字幕管理」。可選內建分類來源或貼公開 GitHub repo，勾選課程下載；也能匯入該課 Release 的 runtime ZIP。字幕安裝到此 Chrome 的本機資料庫，之後新增字幕不用更新外掛。\n\n2.0 首次使用請選擇需要的字幕包。每課 runtime ZIP 含 pack.json，VTT ZIP供一般播放器使用。下載／匯入時保留管理頁，完成後重新整理已開啟的 Udemy 頁面；播放器亦會在字幕庫更新後重新讀取。\n\n可停用、切換來源／版本、回復、匯出或移除已安裝字幕。重新安裝、換Chrome設定檔或更換外掛ID時，可用原ZIP重新匯入。\n');
  files['THIRD_PARTY_NOTICES.md'] = new Uint8Array(await readFile(path.join(repo, 'THIRD_PARTY_NOTICES.md')));
  const zip = zipSync(files, {level: 9, mtime: new Date('2020-01-01T00:00:00Z')});
  const parsed = unzipSync(zip);
  assert.deepEqual(Object.keys(parsed).sort(), Object.keys(files).sort());
  for (const name of Object.keys(files)) assert.deepEqual(parsed[name], files[name]);
  await mkdir(path.dirname(out), {recursive: true});
  await writeFile(out, zip, {flag: 'wx'});
  return {path: out, version: '2.0.0', files: Object.keys(files).length, runtimeBytes,
    zipBytes: zip.length, sha256: createHash('sha256').update(zip).digest('hex'), codeOnly: true};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  assert.ok(args[0] === '--out' && args[1] && args.length === 2, 'Usage: node scripts/package-extension.mjs --out <new-zip>');
  console.log(JSON.stringify(await packageExtension({out: args[1]})));
}
