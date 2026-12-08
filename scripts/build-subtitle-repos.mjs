#!/usr/bin/env node
/** Split a verified legacy corpus into data repositories and immutable course assets. */
import assert from 'node:assert/strict';
import {readFile, writeFile, mkdir, access, readdir, realpath} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {deflateRawSync} from 'node:zlib';

const VERSION = '1.0.0';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const readJson = async file => JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
const encodeJson = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const exists = async file => {try {await access(file); return true;} catch (error) {if (error.code === 'ENOENT') return false; throw error;}};
const save = async (file, bytes) => {await mkdir(path.dirname(file), {recursive: true}); await writeFile(file, bytes);};
const decimal = value => typeof value === 'string' && /^[1-9]\d*$/.test(value);
const slugPattern = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;
const repositoryPattern = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const inside = (root, file) => {const relative = path.relative(root, file); return relative === '' || !relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative);};
const sameSet = (actual, expected, message) => assert.deepEqual([...actual].sort(), [...expected].sort(), message);
const cell = value => String(value).replace(/\|/g, '\\|').replace(/[\r\n]/g, ' ');
const normalizeText = value => String(value).replace(/\s+/g, ' ').trim();
const decode = value => value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const escape = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function stamp(seconds) {
  const ms = Math.round(seconds * 1000), hours = Math.floor(ms / 3600000), minutes = Math.floor(ms / 60000) % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
}

export function renderVtt(cues) {
  return 'WEBVTT\n\n' + cues.map((cue, i) => `${i + 1}\n${stamp(cue.start)} --> ${stamp(cue.end)}\n${escape(cue.zh)}\n`).join('\n');
}

function parseVtt(raw) {
  assert.match(raw, /^\uFEFF?WEBVTT(?:[^\r\n]*)?\r?\n/, 'Invalid source VTT');
  const seconds = value => {
    const match = /^(\d{2,}):(\d{2}):(\d{2})\.(\d{3})$/.exec(value);
    assert.ok(match && +match[2] < 60 && +match[3] < 60, 'Invalid VTT time');
    return +match[1] * 3600 + +match[2] * 60 + +match[3] + +match[4] / 1000;
  };
  return raw.replace(/\r/g, '').split(/\n\s*\n/).flatMap(block => {
    const lines = block.split('\n'), i = lines.findIndex(line => line.includes(' --> '));
    if (i < 0) return [];
    const match = /^(\S+) --> (\S+)(?:\s.*)?$/.exec(lines[i]);
    assert.ok(match, 'Invalid source VTT cue');
    return [{start: seconds(match[1]), end: seconds(match[2]), zh: normalizeText(decode(lines.slice(i + 1).join(' ')))}];
  });
}

function assertVttMatches(raw, cues) {
  const parsed = parseVtt(raw);
  assert.equal(parsed.length, cues.length, 'VTT cue count mismatch');
  parsed.forEach((cue, i) => {
    assert.ok(Math.abs(cue.start - cues[i].start) <= .001001 && Math.abs(cue.end - cues[i].end) <= .001001, 'VTT timing mismatch');
    assert.equal(cue.zh, normalizeText(cues[i].zh), 'VTT text mismatch');
  });
}

function courseReadme(manifest) {
  return `# ${manifest.course.title}\n\n[Udemy 課程](https://www.udemy.com/course/${manifest.course.slug}/)\n\n${manifest.counts.videos} 支影片、${manifest.counts.cues} 句繁中字幕；${manifest.counts.articles} 篇文章無影片字幕。\n\n由 Codex 直接翻譯，保留原時間軸。\n`;
}

function categoryReadme(repository, catalog) {
  const rows = catalog.courses.map(c => `| [${cell(c.title)}](courses/${c.courseId}/) | ${c.counts.videos} | ${c.counts.cues} | [字幕包](${c.package.url}) |`);
  return `# ${catalog.title}\n\n本repo保存課程的繁中／英文固定雙語字幕資料，外掛：[udemy-translater2](https://github.com/weber87na/udemy-translater2)。\n\n在外掛「字幕管理」加入 \`${repository}\`，選課下載；或下載下列單門課字幕包ZIP後匯入。VTT另在對應Release提供，不需要下載整個repo。\n\n| 課程 | 影片 | 字幕句組 | 安裝 |\n|---|---:|---:|---|\n${rows.join('\n')}\n\n來源JSON位於courses/<courseId>/lectures，course.json記錄各檔SHA256與全課完整性。ZIP是Releases資產，不納入Git。\n\n## 驗證與更新\n\n需要Node.js 18以上，沒有額外相依套件。驗證：\`node tools/verify.mjs\`。翻譯保留原課程敘述與版本；若有校譯註記，位於該課review檔。\n\n1. 修改對應courses/<courseId>/lectures中的JSON，保留課程與講座ID、sourceHash與時間軸；目錄變動時同步調整course.json的lectures。\n2. 提升courses/<courseId>/course.json的version（例如1.0.0改為1.0.1）。已發佈版本不可替換內容。\n3. 執行 \`node tools/package-course.mjs --course <courseId> --out artifacts\`。工具會重算各檔hash與全課數量、更新course.json、catalog.json與本目錄，並產生單課runtime/VTT兩個ZIP及release JSON。\n4. 再執行 \`node tools/verify.mjs\`，提交來源JSON與更新後的目錄。將artifacts中的兩個ZIP附加到release JSON指定tag的GitHub Release；ZIP不要提交Git。\n`;
}

function validateDataset(data, course, entry) {
  assert.equal(data.courseId, course.courseId, 'Dataset course mismatch');
  assert.equal(data.lectureId, entry.lectureId, 'Dataset lecture mismatch');
  assert.equal(data.language, 'zh-Hant', 'Dataset language mismatch');
  assert.equal(data.status, 'complete', 'Dataset not complete');
  assert.ok(Array.isArray(data.cues) && data.cues.length > 0, 'Missing subtitle cues');
  assert.equal(data.cues.length, entry.cueCount, 'Dataset cue count mismatch');
  let previous = -1;
  for (const cue of data.cues) {
    assert.ok(Number.isFinite(cue.start) && Number.isFinite(cue.end) && cue.start >= 0 && cue.end > cue.start && cue.start >= previous, 'Invalid subtitle timing');
    assert.ok(typeof cue.en === 'string' && cue.en.trim() && typeof cue.zh === 'string' && cue.zh.trim(), 'Empty subtitle text');
    previous = cue.start;
  }
}

const crcTable = Uint32Array.from({length: 256}, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1;
  return n >>> 0;
});
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ crc >>> 8;
  return (crc ^ 0xffffffff) >>> 0;
}

/** Standard ZIP32, fixed 1980-01-01 timestamps, UTF-8 names and raw DEFLATE. */
export function createCourseZip(entries) {
  assert.ok(entries.length > 0 && entries.length < 65535, 'Invalid archive entry count');
  const locals = [], central = [], names = new Set();
  let offset = 0;
  for (const [name, value] of [...entries].sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)) {
    assert.ok(typeof name === 'string' && !names.has(name) && !name.startsWith('/') && !name.includes('\\') && !name.split('/').some(part => !part || part === '.' || part === '..'), 'Invalid archive path');
    names.add(name);
    const filename = Buffer.from(name), data = Buffer.from(value), compressed = deflateRawSync(data, {level: 9});
    assert.ok(filename.length < 65536 && data.length < 0xffffffff && compressed.length < 0xffffffff && offset < 0xffffffff, 'ZIP32 limit exceeded');
    const checksum = crc32(data), local = Buffer.alloc(30), directory = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x800, 6); local.writeUInt16LE(8, 8); local.writeUInt16LE(33, 12);
    local.writeUInt32LE(checksum, 14); local.writeUInt32LE(compressed.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(filename.length, 26);
    directory.writeUInt32LE(0x02014b50, 0); directory.writeUInt16LE(20, 4); directory.writeUInt16LE(20, 6); directory.writeUInt16LE(0x800, 8); directory.writeUInt16LE(8, 10); directory.writeUInt16LE(33, 14);
    directory.writeUInt32LE(checksum, 16); directory.writeUInt32LE(compressed.length, 20); directory.writeUInt32LE(data.length, 24); directory.writeUInt16LE(filename.length, 28); directory.writeUInt32LE(offset, 42);
    locals.push(local, filename, compressed); central.push(directory, filename); offset += local.length + filename.length + compressed.length;
  }
  const centralBytes = Buffer.concat(central), end = Buffer.alloc(22);
  assert.ok(offset + centralBytes.length < 0xffffffff, 'ZIP32 archive too large');
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(centralBytes.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBytes, end]);
}

const categoryVerifier = String.raw`import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const json=async p=>JSON.parse((await readFile(p,'utf8')).replace(/^\uFEFF/,''));
const catalog=await json(path.join(root,'catalog.json'));
assert.equal(catalog.schemaVersion,1);
assert.equal(new Set(catalog.courses.map(c=>c.courseId)).size,catalog.courses.length);
let videos=0,cues=0,articles=0;
for(const c of catalog.courses){
 assert.match(c.courseId,/^[1-9]\d*$/);
 const dir=path.join(root,'courses',c.courseId),m=await json(path.join(dir,'course.json'));
 assert.equal(m.course.courseId,c.courseId);assert.deepEqual(m.counts,c.counts);
 const entries=m.lectures.filter(e=>e.status==='complete');
 assert.deepEqual((await readdir(path.join(dir,'lectures'))).sort(),entries.map(e=>e.lectureId+'.json').sort());
 const rawFiles=new Map();
 for(let start=0;start<entries.length;start+=32){
  const batch=await Promise.all(entries.slice(start,start+32).map(async e=>{assert.match(e.lectureId,/^[1-9]\d*$/);assert.equal(e.path,'lectures/'+e.lectureId+'.json');return[e.lectureId,await readFile(path.join(dir,e.path))];}));
  for(const[id,raw]of batch)rawFiles.set(id,raw);
 }
 let n=0;
 for(const e of entries){
  assert.equal(e.path,'lectures/'+e.lectureId+'.json');
  const raw=rawFiles.get(e.lectureId);assert.equal(createHash('sha256').update(raw).digest('hex'),e.sha256);
  const d=JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,''));
  assert.equal(d.courseId,c.courseId);assert.equal(d.lectureId,e.lectureId);assert.equal(d.language,'zh-Hant');assert.equal(d.status,'complete');assert.equal(d.cues.length,e.cueCount);
  let prev=-1;
  for(const q of d.cues){assert.ok(Number.isFinite(q.start)&&Number.isFinite(q.end)&&q.start>=0&&q.end>q.start&&q.start>=prev);assert.ok(typeof q.en==='string'&&q.en.trim()&&typeof q.zh==='string'&&q.zh.trim());prev=q.start;}
  n+=d.cues.length;
 }
 assert.equal(entries.length,c.counts.videos);assert.equal(n,c.counts.cues);assert.equal(m.lectures.filter(e=>e.status==='article').length,c.counts.articles);
 videos+=entries.length;cues+=n;articles+=c.counts.articles;
}
console.log(JSON.stringify({complete:true,courses:catalog.courses.length,videos,cues,articles}));
`;

function categoryPackager() {
  return `import assert from 'node:assert/strict';\nimport {readFile,writeFile,mkdir,access,readdir} from 'node:fs/promises';\nimport path from 'node:path';\nimport {fileURLToPath} from 'node:url';\nimport {createHash} from 'node:crypto';\nimport {deflateRawSync} from 'node:zlib';\n` +
    `const hash=bytes=>createHash('sha256').update(bytes).digest('hex');\nconst encodeJson=value=>Buffer.from(JSON.stringify(value,null,2)+'\\n');\nconst cell=value=>String(value).replace(/\\|/g,'\\\\|').replace(/[\\r\\n]/g,' ');\nconst escape=value=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');\n` +
    [stamp, renderVtt, validateDataset, crc32, createCourseZip, courseReadme, categoryReadme].map(fn => fn.toString()).join('\n') +
    `\nconst crcTable=Uint32Array.from(${JSON.stringify([...crcTable])});\n` + String.raw`
const root=fileURLToPath(new URL('../',import.meta.url));
const json=async p=>JSON.parse((await readFile(p,'utf8')).replace(/^\uFEFF/,''));
const exists=async p=>{try{await access(p);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}};
async function main(){
 const args=process.argv.slice(2),opts={};
 for(let i=0;i<args.length;i+=2){assert.ok(['--course','--out','--repository'].includes(args[i])&&args[i+1]&&!opts[args[i].slice(2)],'Usage: --course <id> --out <asset-directory> [--repository <owner/repo>]');opts[args[i].slice(2)]=args[i+1];}
 assert.match(opts.course||'',/^[1-9]\d*$/);assert.ok(opts.out,'Missing output directory');
 const dir=path.join(root,'courses',opts.course),manifest=await json(path.join(dir,'course.json')),catalog=await json(path.join(root,'catalog.json'));
 assert.equal(manifest.schemaVersion,1);assert.equal(manifest.course.courseId,opts.course);assert.equal(manifest.packId,'udemy:'+opts.course+':zh-Hant');assert.match(manifest.version,/^\d+\.\d+\.\d+$/);
 assert.match(manifest.course.slug,/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/);assert.equal(manifest.course.language,'zh-Hant');
 assert.deepEqual((await readdir(path.join(dir,'lectures'))).sort(),manifest.lectures.filter(e=>e.status==='complete').map(e=>e.lectureId+'.json').sort(),'Unexpected lecture file');
 const sourceFiles=new Map(),complete=manifest.lectures.filter(e=>e.status==='complete');
 for(let start=0;start<complete.length;start+=32){
  const batch=await Promise.all(complete.slice(start,start+32).map(async e=>{assert.match(e.lectureId,/^[1-9]\d*$/);assert.equal(e.path,'lectures/'+e.lectureId+'.json');return[e.lectureId,await readFile(path.join(dir,e.path))];}));
  for(const[id,raw]of batch)sourceFiles.set(id,raw);
 }
 const first=catalog.courses.find(c=>c.courseId===opts.course),url=new URL((first||catalog.courses[0])?.package?.url||'https://github.com/invalid/invalid');
 assert.equal(url.origin,'https://github.com');const repository=opts.repository||url.pathname.split('/').slice(1,3).join('/');assert.match(repository,/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/);
 const entries=[],files=[],vtts=[],ids=new Set();let videos=0,cues=0,articles=0;
 for(const entry of manifest.lectures){
  assert.ok(/^[1-9]\d*$/.test(entry.lectureId)&&!ids.has(entry.lectureId),'Invalid or repeated lecture');ids.add(entry.lectureId);assert.ok(Number.isInteger(entry.section)&&entry.section>=1&&typeof entry.title==='string'&&entry.title.trim());
  if(entry.status==='article'){entries.push({lectureId:entry.lectureId,title:entry.title,section:entry.section,status:'article'});articles++;continue;}
  assert.equal(entry.status,'complete');assert.equal(entry.path,'lectures/'+entry.lectureId+'.json');
  const raw=sourceFiles.get(entry.lectureId),data=JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,''));validateDataset(data,manifest.course,{...entry,cueCount:data.cues?.length});
  entries.push({...entry,sha256:hash(raw),cueCount:data.cues.length});files.push([entry.path,raw]);vtts.push([entry.lectureId+'.zh-Hant.vtt',Buffer.from(renderVtt(data.cues))]);videos++;cues+=data.cues.length;
 }
 assert.ok(videos,'Cannot package an empty course');manifest.counts={videos,articles,cues};manifest.lectures=entries;
 const readme=courseReadme(manifest),runtime=createCourseZip([['pack.json',encodeJson(manifest)],['README.md',Buffer.from(readme)],...files]),vtt=createCourseZip([['README.md',Buffer.from(readme)],...vtts]);
 if(first&&first.version===manifest.version)assert.equal(hash(runtime),first.package.sha256,'Change course.json.version before changing an already published course');
 const tag='course-'+opts.course+'-v'+manifest.version,prefix='course-'+opts.course+'-zh-Hant-v'+manifest.version,runtimeName=prefix+'.zip',vttName=prefix+'-vtt.zip',out=path.resolve(opts.out);
 assert.ok(!out.startsWith(dir+path.sep)&&out!==dir,'Assets must stay outside course sources');
 assert.ok(!await exists(path.join(out,runtimeName))&&!await exists(path.join(out,vttName)),'Asset already exists; choose a new output directory');
 await mkdir(out,{recursive:true});await writeFile(path.join(out,runtimeName),runtime);await writeFile(path.join(out,vttName),vtt);
 const info={url:'https://github.com/'+repository+'/releases/download/'+tag+'/'+runtimeName,sha256:hash(runtime),bytes:runtime.length};
 const course={...(first||{courseId:manifest.course.courseId,slug:manifest.course.slug,title:manifest.course.title}),courseId:manifest.course.courseId,slug:manifest.course.slug,title:manifest.course.title,language:'zh-Hant',version:manifest.version,counts:manifest.counts,package:info};
 if(first)catalog.courses[catalog.courses.indexOf(first)]=course;else catalog.courses.push(course);
 await writeFile(path.join(dir,'course.json'),encodeJson(manifest));await writeFile(path.join(dir,'README.md'),readme);await writeFile(path.join(root,'catalog.json'),encodeJson(catalog));await writeFile(path.join(root,'README.md'),categoryReadme(repository,catalog));
 const result={courseId:opts.course,version:manifest.version,tag,counts:manifest.counts,runtime:{name:runtimeName,path:path.join(out,runtimeName),sha256:info.sha256,bytes:runtime.length},vtt:{name:vttName,path:path.join(out,vttName),sha256:hash(vtt),bytes:vtt.length}};
 await writeFile(path.join(out,tag+'-release.json'),encodeJson(result));console.log(JSON.stringify(result));
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
`;
}

export async function writeRepositorySupport({directory, repository, catalog, sourceCommit}) {
  await save(path.join(directory, 'README.md'), categoryReadme(repository, catalog));
  await save(path.join(directory, '.gitignore'), '*.zip\nartifacts/\nnode_modules/\n.DS_Store\nThumbs.db\n');
  await save(path.join(directory, '.gitattributes'), '* text=auto\n*.md text eol=lf\ncatalog.json text eol=lf\ncourses/*/course.json text eol=lf\ncourses/*/lectures/*.json -text\n');
  await save(path.join(directory, 'package.json'), encodeJson({private: true, type: 'module', scripts: {test: 'node tools/verify.mjs'}}));
  await save(path.join(directory, 'tools/verify.mjs'), categoryVerifier);
  await save(path.join(directory, 'tools/package-course.mjs'), categoryPackager());
  await save(path.join(directory, 'migration.json'), encodeJson({schemaVersion: 1, sourceRepository: 'weber87na/udemy-translater2', sourceCommit,
    courseIds: catalog.courses.map(c => c.courseId), counts: {courses: catalog.courses.length, videos: catalog.courses.reduce((n, c) => n + c.counts.videos, 0),
      cues: catalog.courses.reduce((n, c) => n + c.counts.cues, 0), articles: catalog.courses.reduce((n, c) => n + c.counts.articles, 0)}}));
}

async function prepareInput(base, mapFile, onProgress = () => {}) {
  const index = await readJson(path.join(base, 'extension/data/index.json')), coverage = await readJson(path.join(base, 'coverage.json'));
  const assignment = await readJson(mapFile), rows = Array.isArray(assignment) ? assignment : assignment.courses;
  assert.ok(index.language === 'zh-Hant' && index.layout === 'by-course-slug' && Array.isArray(index.courses) && Array.isArray(index.lectures), 'Invalid source index');
  assert.ok(coverage.complete === true && (!coverage.errors || coverage.errors.length === 0), 'Incomplete source coverage');
  assert.ok(Array.isArray(rows) && rows.length, 'Missing repository mapping');
  const courseIds = index.courses.map(c => c.courseId), mapIds = rows.map(c => c.courseId);
  assert.equal(new Set(courseIds).size, courseIds.length, 'Duplicate source course');
  assert.equal(new Set(mapIds).size, mapIds.length, 'Duplicate mapped course');
  sameSet(mapIds, courseIds, 'Course mapping differs from source index');
  sameSet(coverage.courses.map(c => c.courseId), courseIds, 'Coverage course set mismatch');
  assert.equal(new Set(index.courses.map(c => c.slug)).size, courseIds.length, 'Duplicate course slug');
  const assignmentById = new Map(rows.map(c => [c.courseId, c])), seenLectures = new Set(), prepared = [];
  for (const entry of index.lectures) {
    assert.ok(decimal(entry.courseId) && courseIds.includes(entry.courseId) && decimal(entry.lectureId) && !seenLectures.has(entry.lectureId), 'Invalid or duplicate indexed lecture');
    assert.ok(['complete', 'article'].includes(entry.status), 'Incomplete indexed lecture');
    assert.ok(typeof entry.title === 'string' && entry.title.trim() && Number.isInteger(entry.section) && entry.section >= 1, 'Invalid lecture metadata');
    seenLectures.add(entry.lectureId);
  }
  let totalVideos = 0, totalCues = 0, totalArticles = 0;
  for (const course of index.courses) {
    assert.ok(decimal(course.courseId) && slugPattern.test(course.slug) && typeof course.title === 'string' && course.title.trim(), 'Invalid source course');
    const row = assignmentById.get(course.courseId), repository = row.proposedRepository;
    assert.ok(repositoryPattern.test(repository), 'Invalid target repository');
    if (row.slug !== undefined) assert.equal(row.slug, course.slug, 'Mapped course slug mismatch');
    const entries = index.lectures.filter(e => e.courseId === course.courseId), videos = entries.filter(e => e.status === 'complete'), articles = entries.filter(e => e.status === 'article');
    assert.ok(videos.length, 'Course contains no translated videos');
    const report = coverage.courses.find(c => c.courseId === course.courseId);
    assert.equal(report.videos, videos.length, 'Coverage video count mismatch'); assert.equal(report.translated, videos.length, 'Not all source videos translated');
    assert.equal(report.articles, articles.length, 'Coverage article count mismatch'); assert.ok(!report.pending || report.pending.length === 0, 'Pending source videos');
    // Files are independent. Bounded batches avoid serial filesystem latency on
    // large corpora while retaining the catalog's original lecture order below.
    const sourceFiles = new Map();
    for (let start = 0; start < videos.length; start += 32) {
      const loaded = await Promise.all(videos.slice(start, start + 32).map(async entry => {
        const [raw, originalVtt] = await Promise.all([
          readFile(path.join(base, 'extension/data', course.slug, `${entry.lectureId}.json`)),
          readFile(path.join(base, 'subtitles', course.slug, `${entry.lectureId}.zh-Hant.vtt`), 'utf8'),
        ]);
        return [entry.lectureId, {raw, originalVtt}];
      }));
      for (const [id, content] of loaded) sourceFiles.set(id, content);
    }
    const files = [], vtts = [], manifestEntries = [];
    let cues = 0;
    for (const entry of entries) {
      const meta = {lectureId: entry.lectureId, title: entry.title, section: entry.section, status: entry.status};
      if (entry.status === 'article') {manifestEntries.push(meta); continue;}
      const {raw, originalVtt} = sourceFiles.get(entry.lectureId), data = JSON.parse(raw.toString('utf8').replace(/^\uFEFF/, ''));
      validateDataset(data, course, entry);
      assertVttMatches(originalVtt, data.cues);
      const generated = renderVtt(data.cues); assertVttMatches(generated, data.cues);
      const relative = `lectures/${entry.lectureId}.json`, sha256 = hash(raw);
      files.push([relative, raw]); vtts.push([`${entry.lectureId}.zh-Hant.vtt`, Buffer.from(generated)]);
      manifestEntries.push({...meta, path: relative, sha256, cueCount: data.cues.length}); cues += data.cues.length;
    }
    assert.equal(report.cues, cues, 'Coverage cue count mismatch');
    for (const [key, value] of Object.entries({videos: videos.length, cues, articles: articles.length})) if (row[key] !== undefined) assert.equal(row[key], value, `Mapped ${key} count mismatch`);
    const counts = {videos: videos.length, articles: articles.length, cues};
    const manifest = {schemaVersion: 1, packId: `udemy:${course.courseId}:zh-Hant`, version: VERSION,
      course: {...course, language: 'zh-Hant', sourceLanguage: 'en'}, counts, lectures: manifestEntries};
    const reviews = [];
    for (const extension of ['md', 'json']) {
      const source = path.join(base, 'extension/review-notes', `${course.courseId}.${extension}`);
      if (await exists(source)) reviews.push([`review.${extension}`, await readFile(source)]);
    }
    prepared.push({course, repository, category: row.category || repository.split('/')[1], manifest, files, vtts, reviews});
    totalVideos += videos.length; totalCues += cues; totalArticles += articles.length;
    onProgress({stage: 'source-validated', courses: prepared.length, courseId: course.courseId, videos: totalVideos, cues: totalCues});
  }
  assert.equal(coverage.videos, totalVideos, 'Global video count mismatch'); assert.equal(coverage.cues, totalCues, 'Global cue count mismatch');
  return {prepared, totals: {courses: prepared.length, videos: totalVideos, cues: totalCues, articles: totalArticles}, sourceCommit: assignment.sourceCommit || null};
}

export async function buildSubtitleRepos({base, map, out, artifacts, onProgress = () => {}}) {
  assert.ok(base && map && out && artifacts, 'Required: base, map, out, artifacts');
  base = await realpath(base); out = path.resolve(out); artifacts = path.resolve(artifacts);
  assert.ok(!inside(base, out) && !inside(out, base) && !inside(base, artifacts) && !inside(artifacts, base) && !inside(out, artifacts) && !inside(artifacts, out), 'Outputs must be separate from the source and each other');
  assert.ok(!await exists(out) && !await exists(artifacts), 'Output already exists; choose new output roots');
  const {prepared, totals, sourceCommit} = await prepareInput(base, path.resolve(map), onProgress);
  const repositories = new Map();
  for (const item of prepared) {
    const name = item.repository.split('/')[1];
    assert.ok(![...repositories.keys()].some(repo => repo !== item.repository && repo.split('/')[1] === name), 'Target repository basename collision');
    if (!repositories.has(item.repository)) repositories.set(item.repository, {repository: item.repository, title: `Udemy 繁中字幕：${item.category}`, directory: path.join(out, name), catalog: {schemaVersion: 1, title: `Udemy 繁中字幕：${item.category}`, courses: []}, courses: [], assets: []});
  }
  await mkdir(out, {recursive: true}); await mkdir(artifacts, {recursive: true});
  const lectureProofs = [];
  for (const item of prepared) {
    const repo = repositories.get(item.repository), name = item.repository.split('/')[1], courseDirectory = path.join(repo.directory, 'courses', item.course.courseId);
    const readme = courseReadme(item.manifest);
    const packBytes = encodeJson(item.manifest), runtime = createCourseZip([['pack.json', packBytes], ['README.md', Buffer.from(readme)], ...item.files]), vtt = createCourseZip([['README.md', Buffer.from(readme)], ...item.vtts]);
    const prefix = `course-${item.course.courseId}-zh-Hant-v${VERSION}`, tag = `course-${item.course.courseId}-v${VERSION}`, runtimeName = `${prefix}.zip`, vttName = `${prefix}-vtt.zip`;
    const runtimePath = path.join(artifacts, name, runtimeName), vttPath = path.join(artifacts, name, vttName);
    await save(runtimePath, runtime); await save(vttPath, vtt); await save(path.join(courseDirectory, 'course.json'), packBytes); await save(path.join(courseDirectory, 'README.md'), readme);
    for (let start = 0; start < item.files.length; start += 32) {
      const proofs = await Promise.all(item.files.slice(start, start + 32).map(async ([file, raw]) => {
        await save(path.join(courseDirectory, file), raw);
        assert.equal(hash(await readFile(path.join(courseDirectory, file))), hash(raw), 'Export changed source lecture bytes');
        return {repository: item.repository, courseId: item.course.courseId, lectureId: path.basename(file, '.json'), sha256: hash(raw)};
      }));
      lectureProofs.push(...proofs);
    }
    for (const [file, raw] of item.reviews) await save(path.join(courseDirectory, file), raw);
    const packageInfo = {url: `https://github.com/${item.repository}/releases/download/${tag}/${runtimeName}`, sha256: hash(runtime), bytes: runtime.length};
    repo.catalog.courses.push({...item.course, language: 'zh-Hant', version: VERSION, counts: item.manifest.counts, package: packageInfo});
    repo.courses.push({courseId: item.course.courseId, counts: item.manifest.counts});
    repo.assets.push({courseId: item.course.courseId, tag, runtime: {name: runtimeName, path: runtimePath, sha256: packageInfo.sha256, bytes: runtime.length}, vtt: {name: vttName, path: vttPath, sha256: hash(vtt), bytes: vtt.length}});
    onProgress({stage: 'course-exported', courseId: item.course.courseId, repository: item.repository});
  }
  for (const repo of repositories.values()) {
    await save(path.join(repo.directory, 'catalog.json'), encodeJson(repo.catalog));
    await writeRepositorySupport({...repo, sourceCommit});
  }
  const report = {complete: true, sourceCommit, totals: {...totals, repositories: repositories.size}, sourceJsonBytesPreserved: true, sourceVttAndGeneratedVttRoundTrip: true,
    repositories: [...repositories.values()].map(({catalog, ...value}) => value), lectureProofs};
  await save(path.join(artifacts, 'migration-report.json'), encodeJson(report));
  await verifySubtitleRepos({out, artifacts});
  return report;
}

export async function verifySubtitleRepos({out, artifacts}) {
  out = path.resolve(out); artifacts = path.resolve(artifacts);
  const report = await readJson(path.join(artifacts, 'migration-report.json'));
  const courseIds = new Set(), lectureIds = new Set(), proofs = new Map(report.lectureProofs.map(p => [`${p.courseId}/${p.lectureId}`, p]));
  const correctionRows = report.approvedCorrections || [], corrections = new Map(correctionRows.map(c => [`${c.courseId}/${c.lectureId}`, c]));
  assert.equal(corrections.size, correctionRows.length, 'Duplicate approved correction');
  assert.equal(report.sourceJsonBytesPreserved, corrections.size === 0, 'Incorrect source preservation declaration');
  let videos = 0, cues = 0, articles = 0;
  sameSet((await readdir(out, {withFileTypes: true})).filter(e => e.isDirectory()).map(e => e.name), report.repositories.map(r => r.repository.split('/')[1]), 'Unexpected repository directory');
  for (const repository of report.repositories) {
    const root = path.join(out, repository.repository.split('/')[1]), catalog = await readJson(path.join(root, 'catalog.json'));
    assert.equal(catalog.schemaVersion, 1); assert.equal(catalog.courses.length, repository.courses.length);
    const migration = await readJson(path.join(root, 'migration.json'));
    assert.equal(migration.schemaVersion, 1); assert.equal(migration.sourceRepository, 'weber87na/udemy-translater2'); assert.equal(migration.sourceCommit, report.sourceCommit);
    sameSet(migration.courseIds, catalog.courses.map(c => c.courseId), 'Migration provenance course set mismatch');
    sameSet(await readdir(path.join(root, 'courses')), catalog.courses.map(c => c.courseId), 'Unexpected course directory');
    for (const course of catalog.courses) {
      assert.ok(!courseIds.has(course.courseId), 'Duplicate exported course'); courseIds.add(course.courseId);
      const dir = path.join(root, 'courses', course.courseId), manifest = await readJson(path.join(dir, 'course.json'));
      assert.equal(manifest.schemaVersion, 1); assert.equal(manifest.packId, `udemy:${course.courseId}:zh-Hant`); assert.equal(manifest.version, VERSION);
      assert.equal(manifest.course.courseId, course.courseId); assert.equal(manifest.course.slug, course.slug); assert.deepEqual(manifest.counts, course.counts);
      const complete = manifest.lectures.filter(e => e.status === 'complete');
      sameSet(await readdir(path.join(dir, 'lectures')), complete.map(e => `${e.lectureId}.json`), 'Unexpected lecture directory');
      const rawFiles = new Map();
      for (let start = 0; start < complete.length; start += 32) {
        const loaded = await Promise.all(complete.slice(start, start + 32).map(async entry => {
          assert.equal(entry.path, `lectures/${entry.lectureId}.json`);
          return [entry.lectureId, await readFile(path.join(dir, entry.path))];
        }));
        for (const [id, raw] of loaded) rawFiles.set(id, raw);
      }
      let courseCues = 0;
      for (const entry of manifest.lectures) {
        assert.ok(decimal(entry.lectureId) && !lectureIds.has(entry.lectureId), 'Duplicate exported lecture'); lectureIds.add(entry.lectureId);
        if (entry.status === 'article') {articles++; continue;}
        assert.equal(entry.status, 'complete'); assert.equal(entry.path, `lectures/${entry.lectureId}.json`);
        const raw = rawFiles.get(entry.lectureId);
        assert.equal(hash(raw), entry.sha256, 'Exported lecture hash mismatch');
        const key = `${course.courseId}/${entry.lectureId}`, proof = proofs.get(key), correction = corrections.get(key);
        assert.ok(proof, 'Missing original lecture proof');
        if (correction) {
          assert.equal(correction.originalSha256, proof.sha256, 'Original correction proof changed');
          assert.equal(hash(raw), correction.exportSha256, 'Approved export hash mismatch');
          assert.equal(proof.exportSha256, correction.exportSha256, 'Correction export proof mismatch');
          assert.ok(Array.isArray(correction.changes) && correction.changes.length, 'Missing correction changes');
          const document = JSON.parse(raw.toString('utf8').replace(/^\uFEFF/, ''));
          let reconstructed = raw.toString('utf8');
          for (const change of correction.changes) {
            assert.ok(Number.isInteger(change.cue) && change.cue >= 0 && change.field === 'zh' && typeof change.before === 'string' && typeof change.after === 'string', 'Invalid approved correction');
            assert.equal(document.cues[change.cue]?.zh, change.after, 'Approved correction cue mismatch');
            const token = JSON.stringify(change.after);
            assert.equal(reconstructed.split(token).length, 2, 'Correction token must occur exactly once');
            reconstructed = reconstructed.replace(token, JSON.stringify(change.before));
          }
          assert.equal(hash(Buffer.from(reconstructed)), proof.sha256, 'Unapproved lecture byte changes');
        } else {
          assert.equal(proof.exportSha256, undefined, 'Unlisted correction export proof');
          assert.equal(hash(raw), proof.sha256, 'Original lecture bytes changed');
        }
        const data = JSON.parse(raw.toString('utf8').replace(/^\uFEFF/, '')); validateDataset(data, course, entry); courseCues += data.cues.length; videos++;
      }
      assert.equal(complete.length, course.counts.videos); assert.equal(manifest.lectures.filter(e => e.status === 'article').length, course.counts.articles); assert.equal(courseCues, course.counts.cues); cues += courseCues;
      const asset = repository.assets.find(a => a.courseId === course.courseId);
      assert.ok(asset, 'Missing course release assets');
      assert.equal(course.package.url, `https://github.com/${repository.repository}/releases/download/${asset.tag}/${asset.runtime.name}`);
      for (const descriptor of [asset.runtime, asset.vtt]) {
        const file = path.join(artifacts, repository.repository.split('/')[1], descriptor.name), raw = await readFile(file);
        assert.equal(raw.length, descriptor.bytes, 'Release asset size mismatch'); assert.equal(hash(raw), descriptor.sha256, 'Release asset hash mismatch');
      }
      assert.equal(course.package.sha256, asset.runtime.sha256); assert.equal(course.package.bytes, asset.runtime.bytes);
    }
  }
  const totals = {courses: courseIds.size, videos, cues, articles, repositories: report.repositories.length};
  assert.deepEqual(totals, report.totals, 'Exported migration totals mismatch');
  assert.ok([...corrections.keys()].every(key => proofs.has(key)), 'Correction references an unknown lecture');
  return {complete: true, ...totals, sourceJsonBytesPreserved: corrections.size === 0,
    ...(corrections.size ? {unchangedSourceJsonFiles: videos - corrections.size, correctedSourceJsonFiles: corrections.size} : {})};
}

async function main() {
  const args = process.argv.slice(2), options = {};
  for (let i = 0; i < args.length; i += 2) {
    assert.ok(['--base', '--map', '--out', '--artifacts', '--verify'].includes(args[i]) && args[i + 1] && !options[args[i].slice(2)], 'Usage: --base <legacy-repo> --map <course-map> --out <new-repo-root> --artifacts <new-asset-root>; or --verify <repo-root> --artifacts <asset-root>');
    options[args[i].slice(2)] = args[i + 1];
  }
  if (options.verify) console.log(JSON.stringify(await verifySubtitleRepos({out: options.verify, artifacts: options.artifacts})));
  else {
    const report = await buildSubtitleRepos({...options, onProgress: event => console.error(JSON.stringify(event))});
    console.log(JSON.stringify({complete: true, ...report.totals, report: path.resolve(options.artifacts, 'migration-report.json')}));
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => {console.error(error.message); process.exitCode = 1;});
