import {unzipSync} from '../vendor/fflate.js';

export const PACK_LIMITS = Object.freeze({compressed: 64 * 1024 * 1024, expanded: 256 * 1024 * 1024, file: 64 * 1024 * 1024, entries: 5000, cues: 100000});
const decimal = value => typeof value === 'string' && /^[1-9]\d*$/.test(value);
const hashText = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const text = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 5000 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/.test(value);
const integer = (value, minimum = 0) => Number.isSafeInteger(value) && value >= minimum;
const fail = message => { throw new Error(message); };
export const validVersion = value => typeof value === 'string' && value.length <= 80 && /^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/.test(value);
export const validSlug = value => typeof value === 'string' && /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(value);
export const validCounts = value => value && integer(value.videos, 1) && value.videos < PACK_LIMITS.entries && integer(value.articles) && integer(value.cues, 1);

export async function sha256(value) {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join('');
}

function json(bytes, name) {
  try { return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes).replace(/^\uFEFF/, '')); }
  catch { fail(`無法解析字幕 JSON：${name}`); }
}

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  return table;
})();
function crc32(bytes) { let c = 0xffffffff; for (const b of bytes) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

/** Inspect the directory before inflating, including duplicate names and size limits. */
function zipDirectory(bytes) {
  if (bytes.length < 22 || bytes.length > PACK_LIMITS.compressed) fail('字幕 ZIP 大小超出限制或格式錯誤。');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50 && i + 22 + view.getUint16(i + 20, true) === bytes.length) { end = i; break; }
  }
  if (end < 0 || view.getUint16(end + 4, true) || view.getUint16(end + 6, true)) fail('不支援此字幕 ZIP 格式。');
  const count = view.getUint16(end + 10, true), size = view.getUint32(end + 12, true), start = view.getUint32(end + 16, true);
  if (!count || count > PACK_LIMITS.entries || view.getUint16(end + 8, true) !== count || start + size !== end) fail('字幕 ZIP 目錄或檔案數量錯誤。');
  const names = new Set(), records = [], ranges = [];
  let offset = start, expanded = 0;
  for (let i = 0; i < count; i++) {
    if (offset + 46 > end || view.getUint32(offset, true) !== 0x02014b50) fail('字幕 ZIP 目錄損壞。');
    const flags = view.getUint16(offset + 8, true), method = view.getUint16(offset + 10, true);
    const compressed = view.getUint32(offset + 20, true), length = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true), extraLength = view.getUint16(offset + 30, true), commentLength = view.getUint16(offset + 32, true);
    const header = view.getUint32(offset + 42, true);
    if (offset + 46 + nameLength + extraLength + commentLength > end || view.getUint16(offset + 34, true) || flags & 0x41 || ![0, 8].includes(method) || length > PACK_LIMITS.file || compressed > PACK_LIMITS.compressed) fail('字幕 ZIP 使用不支援的壓縮或大小。');
    let name;
    try { name = new TextDecoder('utf-8', {fatal: true}).decode(bytes.subarray(offset + 46, offset + 46 + nameLength)); }
    catch { fail('字幕 ZIP 檔名不是有效 UTF-8。'); }
    if (names.has(name) || !/^(?:pack\.json|README\.md|lectures\/|lectures\/[1-9]\d*\.json)$/.test(name)) fail('字幕 ZIP 含重複、不安全或非字幕檔案。');
    names.add(name);
    if (header + 30 > start || view.getUint32(header, true) !== 0x04034b50 || view.getUint16(header + 6, true) !== flags || view.getUint16(header + 8, true) !== method) fail('字幕 ZIP 檔案標頭損壞。');
    const localNameLength = view.getUint16(header + 26, true), localExtraLength = view.getUint16(header + 28, true);
    const contentStart = header + 30 + localNameLength + localExtraLength;
    if (contentStart + compressed > start || localNameLength !== nameLength) fail('字幕 ZIP 檔案範圍錯誤。');
    const localName = bytes.subarray(header + 30, header + 30 + localNameLength);
    const centralName = bytes.subarray(offset + 46, offset + 46 + nameLength);
    if (localName.some((b, j) => b !== centralName[j])) fail('字幕 ZIP 檔名與目錄不符。');
    const mode = view.getUint32(offset + 38, true) >>> 16;
    if ((mode & 0xf000) === 0xa000) fail('字幕 ZIP 不允許符號連結。');
    expanded += length;
    if (expanded > PACK_LIMITS.expanded) fail('字幕 ZIP 解壓縮大小超出限制。');
    records.push({name, length, crc: view.getUint32(offset + 16, true)});
    ranges.push([header, contentStart + compressed]);
    offset += 46 + nameLength + extraLength + commentLength;
  }
  ranges.sort((a, b) => a[0] - b[0]);
  if (offset !== end || ranges[0][0] !== 0 || ranges.some((r, i) => i && r[0] < ranges[i - 1][1])) fail('字幕 ZIP 含重疊或額外資料。');
  if (!names.has('pack.json')) fail('找不到 pack.json。請使用標準課程字幕包。');
  return records;
}

export function validateDataset(data, course, lecture) {
  if (!data || data.courseId !== course.courseId || data.lectureId !== lecture.lectureId || data.language !== 'zh-Hant' || !Array.isArray(data.cues) || !data.cues.length || data.cues.length > PACK_LIMITS.cues || data.cues.length !== lecture.cueCount) fail('字幕資料與課程或講座不符。');
  if (data.sourceHash !== undefined && !hashText(data.sourceHash)) fail('字幕來源雜湊格式錯誤。');
  let previous = -1;
  for (const cue of data.cues) {
    if (!cue || !Number.isFinite(cue.start) || !Number.isFinite(cue.end) || cue.start < 0 || cue.end <= cue.start || cue.start < previous || !text(cue.en) || !text(cue.zh)) fail('字幕時間軸或文字格式錯誤。');
    previous = cue.start;
  }
  return data;
}

function validateManifest(manifest) {
  const course = manifest?.course;
  if (manifest?.schemaVersion !== 1 || !course || !decimal(course.courseId) || !validSlug(course.slug) || !text(course.title) || course.language !== 'zh-Hant' || manifest.packId !== `udemy:${course.courseId}:zh-Hant` || !validVersion(manifest.version) || !validCounts(manifest.counts) || !Array.isArray(manifest.lectures) || !manifest.lectures.length || manifest.lectures.length >= PACK_LIMITS.entries) fail('字幕包資訊格式錯誤。');
  const ids = new Set();
  let videos = 0, articles = 0, cues = 0;
  for (const entry of manifest.lectures) {
    if (!entry || !decimal(entry.lectureId) || ids.has(entry.lectureId) || !text(entry.title) || !integer(entry.section, 1)) fail('字幕包含重複或錯誤的講座。');
    ids.add(entry.lectureId);
    if (entry.status === 'complete') {
      if (entry.path !== `lectures/${entry.lectureId}.json` || !hashText(entry.sha256) || !integer(entry.cueCount, 1) || entry.cueCount > PACK_LIMITS.cues) fail('影片字幕目錄格式錯誤。');
      videos++; cues += entry.cueCount;
    } else if (entry.status === 'article') {
      if (entry.path != null || entry.sha256 != null || entry.cueCount != null) fail('文章單元不可冒充影片字幕。');
      articles++;
    } else fail('字幕包含不支援的講座狀態。');
  }
  if (videos !== manifest.counts.videos || articles !== manifest.counts.articles || cues !== manifest.counts.cues) fail('字幕包影片、文章或句數不符。');
  return manifest;
}

export async function parsePackZip(value, {expectedSha256, expectedCourseId, expectedVersion} = {}) {
  if (!(value instanceof Uint8Array) && !(value instanceof ArrayBuffer)) fail('請選擇字幕 ZIP。');
  const bytes = value instanceof Uint8Array ? new Uint8Array(value) : new Uint8Array(value.slice(0));
  const directory = zipDirectory(bytes);
  const digest = await sha256(bytes);
  if (expectedSha256 !== undefined && (!hashText(expectedSha256) || digest !== expectedSha256)) fail('下載字幕包的 SHA256 不符。');
  let files;
  try { files = unzipSync(bytes); } catch { fail('無法解壓縮字幕 ZIP。'); }
  for (const record of directory) {
    const file = files[record.name];
    if (!(file instanceof Uint8Array) || file.length !== record.length || crc32(file) !== record.crc) fail('字幕 ZIP 檔案完整性驗證失敗。');
  }
  const manifest = validateManifest(json(files['pack.json'], 'pack.json'));
  if (expectedCourseId !== undefined && manifest.course.courseId !== expectedCourseId || expectedVersion !== undefined && manifest.version !== expectedVersion) fail('下載的字幕包不是指定課程或版本。');
  const expectedFiles = new Set(['pack.json', 'README.md', 'lectures/', ...manifest.lectures.filter(e => e.status === 'complete').map(e => e.path)]);
  if (Object.keys(files).some(name => !expectedFiles.has(name))) fail('字幕 ZIP 含未列入目錄的字幕。');
  const datasets = [];
  for (const entry of manifest.lectures.filter(e => e.status === 'complete')) {
    const file = files[entry.path];
    if (!file || await sha256(file) !== entry.sha256) fail(`字幕檔 SHA256 不符：${entry.lectureId}`);
    datasets.push(validateDataset(json(file, entry.path), manifest.course, entry));
  }
  return {manifest, datasets, bytes, sha256: digest};
}
