import {PACK_LIMITS, parsePackZip, validCounts, validSlug, validVersion} from './pack.js';

const repositoryName = /^[A-Za-z0-9_.-]{1,100}$/;
const ownerName = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
const decimal = value => typeof value === 'string' && /^[1-9]\d*$/.test(value);
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const fail = message => { throw new Error(message); };

export function normalizeRepository(input, ref = 'HEAD') {
  if (typeof input !== 'string' || typeof ref !== 'string') fail('請輸入 GitHub repo 網址或 owner/repo。');
  input = input.trim(); ref = ref.trim() || 'HEAD';
  let owner, repo;
  if (/^https?:\/\//i.test(input)) {
    let url; try { url = new URL(input); } catch { fail('GitHub repo 網址格式錯誤。'); }
    if (url.protocol !== 'https:' || url.hostname !== 'github.com' || url.port || url.username || url.password || url.search || url.hash) fail('只支援公開 GitHub HTTPS repo。');
    const match = /^\/([^/]+)\/([^/]+)\/?$/.exec(url.pathname);
    if (!match) fail('請使用 repo 首頁網址，不要加入檔案或目錄路徑。');
    [, owner, repo] = match;
  } else {
    const match = /^([^/\s]+)\/([^/\s]+)\/?$/.exec(input);
    if (!match) fail('請輸入 GitHub owner/repo。');
    [, owner, repo] = match;
  }
  repo = repo.replace(/\.git$/i, '');
  if (!ownerName.test(owner) || !repositoryName.test(repo) || ['.', '..'].includes(repo) || !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/.test(ref) || ref.split('/').some(p => !p || p === '.' || p === '..')) fail('GitHub repo 或版本名稱格式錯誤。');
  owner = owner.toLowerCase(); repo = repo.toLowerCase();
  return {id: `github:${owner}/${repo}@${ref}`, owner, repo, ref,
    catalogUrl: `https://raw.githubusercontent.com/${owner}/${repo}/${ref.split('/').map(encodeURIComponent).join('/')}/catalog.json`};
}

function releaseUrl(value, source) {
  let url; try { url = new URL(value); } catch { fail('字幕包下載網址格式錯誤。'); }
  const segments = url.pathname.split('/').filter(Boolean);
  if (url.protocol !== 'https:' || url.hostname !== 'github.com' || url.username || url.password || url.port || url.search || url.hash || segments.length !== 6 || segments[0].toLowerCase() !== source.owner || segments[1].toLowerCase() !== source.repo || segments[2] !== 'releases' || segments[3] !== 'download' || !segments[4] || !segments[5].endsWith('.zip') || segments.some(p => /[\\/\u0000]/.test(decodeURIComponent(p)))) fail('字幕包必須來自同一個 GitHub repo 的 Release ZIP。');
  return url.href;
}

export function validateCatalog(catalog, source) {
  if (catalog?.schemaVersion !== 1 || typeof catalog.title !== 'string' || !catalog.title.trim() || !Array.isArray(catalog.courses) || !catalog.courses.length || catalog.courses.length > 5000) fail('此 repo 沒有相容的字幕目錄 catalog.json。');
  const ids = new Set(), slugs = new Set();
  for (const course of catalog.courses) {
    if (!decimal(course?.courseId) || ids.has(course.courseId) || !validSlug(course.slug) || slugs.has(course.slug) || typeof course.title !== 'string' || !course.title.trim() || course.title.length > 5000 || course.language !== 'zh-Hant' || !validVersion(course.version) || !validCounts(course.counts) || !course.package || !hash(course.package.sha256) || !Number.isSafeInteger(course.package.bytes) || course.package.bytes < 22 || course.package.bytes > PACK_LIMITS.compressed) fail('字幕目錄的課程、版本或大小格式錯誤。');
    releaseUrl(course.package.url, source);
    ids.add(course.courseId); slugs.add(course.slug);
  }
  return catalog;
}

async function fetchBytes(url, {fetchImpl, limit, onProgress, kind}) {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 120000);
  try {
    const response = await fetchImpl(url, {credentials: 'omit', redirect: 'follow', signal: controller.signal});
    if (!response?.ok) fail(`下載失敗：HTTP ${response?.status || '未知'}。`);
    if (response.url) {
      const final = new URL(response.url), original = new URL(url);
      const permitted = kind === 'catalog' ? final.origin === original.origin && final.pathname === original.pathname : final.hostname === 'release-assets.githubusercontent.com' || final.hostname === 'objects.githubusercontent.com' || final.href === original.href;
      if (final.protocol !== 'https:' || final.username || final.password || final.port || !permitted) fail('下載重新導向到不支援的來源。');
    }
    const declared = Number(response.headers?.get('content-length')) || 0;
    if (declared > limit) fail('下載檔案大小超出限制。');
    let received = 0, bytes;
    if (response.body?.getReader) {
      const reader = response.body.getReader(), chunks = [];
      try {
        while (true) {
          const {done, value} = await reader.read();
          if (done) break;
          if (!(value instanceof Uint8Array)) fail('下載資料格式錯誤。');
          received += value.length;
          if (received > limit || chunks.length > 65536) { controller.abort(); fail('下載檔案大小超出限制。'); }
          chunks.push(value); onProgress?.({received, total: declared || null});
        }
      } finally { reader.releaseLock(); }
      bytes = new Uint8Array(received);
      let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    } else {
      bytes = new Uint8Array(await response.arrayBuffer());
      received = bytes.length; if (received > limit) fail('下載檔案大小超出限制。');
      onProgress?.({received, total: declared || null});
    }
    if (!received) fail('下載的字幕檔案是空的。');
    return bytes;
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error('字幕下載逾時或已中止，請重試。');
    throw error;
  } finally { clearTimeout(timer); }
}

export async function fetchCatalog(input, {ref = 'HEAD', fetchImpl = globalThis.fetch} = {}) {
  const source = normalizeRepository(input, ref);
  const bytes = await fetchBytes(source.catalogUrl, {fetchImpl, limit: 5 * 1024 * 1024, kind: 'catalog'});
  let catalog;
  try { catalog = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes).replace(/^\uFEFF/, '')); }
  catch { fail('catalog.json 不是有效 JSON。'); }
  return {...source, catalog: validateCatalog(catalog, source)};
}

export async function downloadCourse(source, entry, {fetchImpl = globalThis.fetch, onProgress} = {}) {
  if (!source || !decimal(entry?.courseId)) fail('請先選擇字幕來源與課程。');
  const normalized = normalizeRepository(`${source.owner}/${source.repo}`, source.ref);
  validateCatalog(source.catalog, normalized);
  const selected = source.catalog.courses.find(c => c.courseId === entry.courseId);
  if (!selected) fail('此課程不在選定來源的目錄中。');
  const bytes = await fetchBytes(releaseUrl(selected.package.url, normalized), {fetchImpl, limit: Math.min(PACK_LIMITS.compressed, selected.package.bytes), onProgress, kind: 'package'});
  if (bytes.length !== selected.package.bytes) fail('下載字幕包的大小與目錄不符。');
  const parsed = await parsePackZip(bytes, {expectedSha256: selected.package.sha256, expectedCourseId: selected.courseId, expectedVersion: selected.version});
  if (parsed.manifest.course.slug !== selected.slug || parsed.manifest.course.language !== selected.language || ['videos', 'articles', 'cues'].some(k => parsed.manifest.counts[k] !== selected.counts[k])) fail('下載字幕包的課程資訊與目錄不符。');
  return parsed;
}
