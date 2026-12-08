import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, writeFile, readdir, rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {unzipSync} from '../extension/vendor/fflate.js';
import {buildSubtitleRepos, verifySubtitleRepos, createCourseZip, renderVtt} from '../scripts/build-subtitle-repos.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const json = async file => JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
const save = async (file, value) => {await mkdir(path.dirname(file), {recursive: true}); await writeFile(file, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n');};

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'udemy-split-builder-'));
  t.after(async () => {
    assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('udemy-split-builder-'));
    await rm(root, {recursive: true, force: true});
  });
  const base = path.join(root, 'legacy'), map = path.join(root, 'map.json'), out = path.join(root, 'repos'), artifacts = path.join(root, 'assets');
  const courses = [
    {courseId: '11', slug: 'first_course', title: 'First <course>'},
    {courseId: '22', slug: 'second-course', title: 'Second course'},
    {courseId: '33', slug: 'third-course', title: 'Third course'},
  ];
  const lectures = [], reports = [], original = new Map();
  for (let i = 0; i < courses.length; i++) {
    const c = courses[i], lectureId = String(101 + i), title = `Lesson ${i + 1}`;
    const entry = {courseId: c.courseId, lectureId, title, section: i + 1, status: 'complete', cueCount: 2};
    const data = {courseId: c.courseId, lectureId, title, language: 'zh-Hant', sourceLanguage: 'en', translator: 'Codex', status: 'complete',
      ...(i === 1 ? {sourceHash: 'a'.repeat(64)} : {}),
      cues: [{start: 1.001, end: 2.5, en: 'Use Task<T> & quotes.', zh: '使用 Task<T> & "引號"。'}, {start: 2, end: 3.002, en: 'Do not skip validation.', zh: '不可略過驗證。'}]};
    const raw = (i === 0 ? '\uFEFF' : '') + JSON.stringify(data, null, i === 0 ? 4 : 2).replace(/\n/g, i === 0 ? '\r\n' : '\n') + '\n';
    await save(path.join(base, 'extension/data', c.slug, `${lectureId}.json`), raw); original.set(lectureId, Buffer.from(raw));
    await save(path.join(base, 'subtitles', c.slug, `${lectureId}.zh-Hant.vtt`), 'WEBVTT\n\n1\n00:00:01.001 --> 00:00:02.500\n使用 Task&lt;T&gt; &amp; &quot;引號&quot;。\n\n2\n00:00:02.000 --> 00:00:03.002\n不可略過驗證。\n');
    lectures.push(entry);
    if (i === 0) lectures.push({courseId: c.courseId, lectureId: '109', title: 'Reading', section: 1, status: 'article'});
    reports.push({courseId: c.courseId, title: c.title, videos: 1, translated: 1, cues: 2, articles: i === 0 ? 1 : 0, pending: []});
  }
  await save(path.join(base, 'extension/review-notes/11.md'), '# Original public review\n\nAn ambiguity was retained.\n');
  await save(path.join(base, 'extension/data/index.json'), {language: 'zh-Hant', layout: 'by-course-slug', courses, lectures});
  await save(path.join(base, 'coverage.json'), {complete: true, courses: reports, videos: 3, cues: 6, errors: []});
  await save(map, {sourceCommit: '0'.repeat(40), courses: courses.map((c, i) => ({...c, proposedRepository: i < 2 ? 'example/subs-alpha' : 'example/subs-beta', category: i < 2 ? 'Alpha' : 'Beta', videos: 1, cues: 2, articles: i === 0 ? 1 : 0}))});
  return {root, base, map, out, artifacts, courses, original};
}

test('builder partitions courses and preserves original lecture bytes in source and runtime archives', async t => {
  const f = await fixture(t), result = await buildSubtitleRepos(f);
  assert.deepEqual(result.totals, {courses: 3, videos: 3, cues: 6, articles: 1, repositories: 2});
  assert.deepEqual((await readdir(f.out)).sort(), ['subs-alpha', 'subs-beta']);
  const catalog = await json(path.join(f.out, 'subs-alpha/catalog.json'));
  assert.deepEqual(catalog.courses.map(c => c.courseId), ['11', '22']);
  assert.equal(catalog.courses[0].package.url, 'https://github.com/example/subs-alpha/releases/download/course-11-v1.0.0/course-11-zh-Hant-v1.0.0.zip');
  const source = await readFile(path.join(f.out, 'subs-alpha/courses/11/lectures/101.json'));
  assert.deepEqual(source, f.original.get('101'));
  const archive = await readFile(path.join(f.artifacts, 'subs-alpha/course-11-zh-Hant-v1.0.0.zip'));
  assert.equal(sha(archive), catalog.courses[0].package.sha256); assert.equal(archive.length, catalog.courses[0].package.bytes);
  const contents = unzipSync(archive), pack = JSON.parse(Buffer.from(contents['pack.json']).toString());
  assert.deepEqual(Object.keys(contents).sort(), ['README.md', 'lectures/101.json', 'pack.json']);
  assert.deepEqual(Buffer.from(contents['lectures/101.json']), f.original.get('101'));
  assert.equal(pack.packId, 'udemy:11:zh-Hant'); assert.deepEqual(pack.counts, {videos: 1, articles: 1, cues: 2});
  assert.equal(pack.lectures[0].sha256, sha(f.original.get('101')));
  assert.deepEqual(pack.lectures[1], {lectureId: '109', title: 'Reading', section: 1, status: 'article'});
  assert.equal(await readFile(path.join(f.out, 'subs-alpha/courses/11/review.md'), 'utf8'), '# Original public review\n\nAn ambiguity was retained.\n');
  const manifest = await json(path.join(f.out, 'subs-alpha/courses/22/course.json'));
  assert.equal(JSON.parse((await readFile(path.join(f.out, 'subs-alpha/courses/22/lectures/102.json'))).toString()).sourceHash, 'a'.repeat(64));
  assert.equal(manifest.lectures[0].sha256, sha(f.original.get('102')));
  assert.match(await readFile(path.join(f.out, 'subs-alpha/.gitattributes'), 'utf8'), /courses\/\*\/lectures\/\*\.json -text/);
  assert.deepEqual((await json(path.join(f.out, 'subs-alpha/migration.json'))).courseIds, ['11', '22']);
});

test('builder emits separate valid VTT archives without duplicating VTT or ZIP files in data repositories', async t => {
  const f = await fixture(t); await buildSubtitleRepos(f);
  const bytes = await readFile(path.join(f.artifacts, 'subs-alpha/course-11-zh-Hant-v1.0.0-vtt.zip')), files = unzipSync(bytes);
  assert.deepEqual(Object.keys(files).sort(), ['101.zh-Hant.vtt', 'README.md']);
  const raw = Buffer.from(files['101.zh-Hant.vtt']).toString();
  assert.match(raw, /00:00:01\.001 --> 00:00:02\.500\n使用 Task&lt;T&gt; &amp; &quot;引號&quot;。/);
  assert.match(raw, /00:00:02\.000 --> 00:00:03\.002\n不可略過驗證。/);
  async function paths(dir) {const result = []; for (const e of await readdir(dir, {withFileTypes: true})) result.push(...e.isDirectory() ? await paths(path.join(dir, e.name)) : [path.join(dir, e.name)]); return result;}
  assert.equal((await paths(f.out)).some(name => /\.(zip|vtt)$/.test(name)), false);
});

test('builder creates reproducible course assets and catalogs across independent output roots', async t => {
  const f = await fixture(t); await buildSubtitleRepos(f);
  const second = {...f, out: path.join(f.root, 'repos-second'), artifacts: path.join(f.root, 'assets-second')};
  await buildSubtitleRepos(second);
  assert.deepEqual(await readFile(path.join(f.artifacts, 'subs-alpha/course-11-zh-Hant-v1.0.0.zip')), await readFile(path.join(second.artifacts, 'subs-alpha/course-11-zh-Hant-v1.0.0.zip')));
  assert.deepEqual(await readFile(path.join(f.artifacts, 'subs-beta/course-33-zh-Hant-v1.0.0-vtt.zip')), await readFile(path.join(second.artifacts, 'subs-beta/course-33-zh-Hant-v1.0.0-vtt.zip')));
  assert.deepEqual(await readFile(path.join(f.out, 'subs-alpha/catalog.json')), await readFile(path.join(second.out, 'subs-alpha/catalog.json')));
});

test('builder rejects missing and duplicate course assignments before creating outputs', async t => {
  for (const scenario of ['missing', 'duplicate']) await t.test(scenario, async t => {
    const f = await fixture(t), mapping = await json(f.map);
    if (scenario === 'missing') mapping.courses.pop(); else mapping.courses.push(mapping.courses[0]);
    await save(f.map, mapping);
    await assert.rejects(buildSubtitleRepos(f), /mapping differs|Duplicate mapped/);
    await assert.rejects(accessDirectory(f.out), {code: 'ENOENT'});
  });
});

test('builder rejects incomplete coverage and unsupported indexed units before creating outputs', async t => {
  for (const scenario of ['coverage', 'unsupported']) await t.test(scenario, async t => {
    const f = await fixture(t);
    if (scenario === 'coverage') {const c = await json(path.join(f.base, 'coverage.json')); c.complete = false; await save(path.join(f.base, 'coverage.json'), c);}
    else {const i = await json(path.join(f.base, 'extension/data/index.json')); i.lectures[0].status = 'pending'; await save(path.join(f.base, 'extension/data/index.json'), i);}
    await assert.rejects(buildSubtitleRepos(f), /Incomplete source coverage|Incomplete indexed lecture/);
    await assert.rejects(accessDirectory(f.out), {code: 'ENOENT'});
  });
});

test('builder rejects invalid timing and cross-course payloads instead of silently omitting a video', async t => {
  for (const scenario of ['timing', 'course']) await t.test(scenario, async t => {
    const f = await fixture(t), file = path.join(f.base, 'extension/data/first_course/101.json'), data = await json(file);
    if (scenario === 'timing') data.cues[1].end = data.cues[1].start; else data.courseId = '22';
    await save(file, data);
    await assert.rejects(buildSubtitleRepos(f), /Invalid subtitle timing|Dataset course mismatch/);
    await assert.rejects(accessDirectory(f.out), {code: 'ENOENT'});
  });
});

test('builder rejects stale VTT text and timestamps against the canonical bilingual data', async t => {
  for (const scenario of ['text', 'time']) await t.test(scenario, async t => {
    const f = await fixture(t), file = path.join(f.base, 'subtitles/first_course/101.zh-Hant.vtt');
    const original = await readFile(file, 'utf8'); await save(file, scenario === 'text' ? original.replace('不可略過驗證。', '錯誤譯文。') : original.replace('00:00:03.002', '00:00:04.002'));
    await assert.rejects(buildSubtitleRepos(f), /VTT text mismatch|VTT timing mismatch/);
    await assert.rejects(accessDirectory(f.out), {code: 'ENOENT'});
  });
});

test('readonly migration verification detects source and release asset corruption', async t => {
  for (const scenario of ['lecture', 'asset']) await t.test(scenario, async t => {
    const f = await fixture(t); await buildSubtitleRepos(f);
    assert.deepEqual(await verifySubtitleRepos(f), {complete: true, courses: 3, videos: 3, cues: 6, articles: 1, repositories: 2, sourceJsonBytesPreserved: true});
    if (scenario === 'lecture') await save(path.join(f.out, 'subs-alpha/courses/11/lectures/101.json'), '{}');
    else await writeFile(path.join(f.artifacts, 'subs-alpha/course-11-zh-Hant-v1.0.0.zip'), Buffer.from('corrupt'));
    await assert.rejects(verifySubtitleRepos(f), /lecture hash mismatch|asset size mismatch/);
  });
});

async function documentedCorrection(f, unapprovedEnglishChange = false) {
  const reportFile = path.join(f.artifacts, 'migration-report.json'), report = await json(reportFile), repo = path.join(f.out, 'subs-alpha'), file = path.join(repo, 'courses/11/lectures/101.json');
  const original = await readFile(file), before = '不可略過驗證。', after = '必須保留完整驗證。';
  let corrected = original.toString().replace(JSON.stringify(before), JSON.stringify(after));
  if (unapprovedEnglishChange) corrected = corrected.replace('Do not skip validation.', 'Different English content.');
  const raw = Buffer.from(corrected), data = JSON.parse(corrected.replace(/^\uFEFF/, ''));
  await writeFile(file, raw);
  const manifestFile = path.join(repo, 'courses/11/course.json'), manifest = await json(manifestFile); manifest.lectures[0].sha256 = sha(raw); await save(manifestFile, manifest);
  const asset = report.repositories[0].assets.find(a => a.courseId === '11');
  for (const [descriptor, name, bytes] of [[asset.runtime, 'lectures/101.json', raw], [asset.vtt, '101.zh-Hant.vtt', Buffer.from(renderVtt(data.cues))]]) {
    const contents = unzipSync(await readFile(descriptor.path)); contents[name] = bytes;
    if (descriptor === asset.runtime) contents['pack.json'] = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
    const zip = createCourseZip(Object.entries(contents)); await writeFile(descriptor.path, zip); descriptor.sha256 = sha(zip); descriptor.bytes = zip.length;
  }
  const catalogFile = path.join(repo, 'catalog.json'), catalog = await json(catalogFile); catalog.courses[0].package.sha256 = asset.runtime.sha256; catalog.courses[0].package.bytes = asset.runtime.bytes; await save(catalogFile, catalog);
  const proof = report.lectureProofs.find(p => p.courseId === '11' && p.lectureId === '101'); assert.equal(proof.sha256, sha(original)); proof.exportSha256 = sha(raw);
  report.sourceJsonBytesPreserved = false;
  report.approvedCorrections = [{courseId: '11', lectureId: '101', originalSha256: sha(original), exportSha256: sha(raw), changes: [{cue: 1, field: 'zh', before, after}]}];
  await save(reportFile, report);
}

test('readonly verification accepts only documented byte-exact subtitle corrections while retaining original proofs', async t => {
  const f = await fixture(t); await buildSubtitleRepos(f); await documentedCorrection(f);
  assert.deepEqual(await verifySubtitleRepos(f), {complete: true, courses: 3, videos: 3, cues: 6, articles: 1, repositories: 2, sourceJsonBytesPreserved: false, unchangedSourceJsonFiles: 2, correctedSourceJsonFiles: 1});
  const report = await json(path.join(f.artifacts, 'migration-report.json'));
  assert.equal(report.lectureProofs.find(p => p.lectureId === '101').sha256, sha(f.original.get('101')));
});

test('readonly verification rejects English changes hidden behind an approved Chinese correction', async t => {
  const f = await fixture(t); await buildSubtitleRepos(f); await documentedCorrection(f, true);
  await assert.rejects(verifySubtitleRepos(f), /Unapproved lecture byte changes/);
});

test('category repositories can verify themselves without the legacy repo and reject modified lecture bytes', async t => {
  const f = await fixture(t); await buildSubtitleRepos(f);
  const repo = path.join(f.out, 'subs-alpha'), output = JSON.parse(execFileSync(process.execPath, ['tools/verify.mjs'], {cwd: repo, encoding: 'utf8'}));
  assert.deepEqual(output, {complete: true, courses: 2, videos: 2, cues: 4, articles: 1});
  await writeFile(path.join(repo, 'courses/11/lectures/101.json'), Buffer.from('{}'));
  assert.throws(() => execFileSync(process.execPath, ['tools/verify.mjs'], {cwd: repo, stdio: 'pipe'}), error => error.status !== 0);
});

test('category course packager reproduces original release archives without the legacy corpus', async t => {
  const f = await fixture(t); await buildSubtitleRepos(f);
  const repo = path.join(f.out, 'subs-alpha'), destination = path.join(f.root, 'repacked');
  const result = JSON.parse(execFileSync(process.execPath, ['tools/package-course.mjs', '--course', '11', '--out', destination], {cwd: repo, encoding: 'utf8'}));
  assert.equal(result.tag, 'course-11-v1.0.0');
  assert.deepEqual(await readFile(result.runtime.path), await readFile(path.join(f.artifacts, 'subs-alpha/course-11-zh-Hant-v1.0.0.zip')));
  assert.deepEqual(await readFile(result.vtt.path), await readFile(path.join(f.artifacts, 'subs-alpha/course-11-zh-Hant-v1.0.0-vtt.zip')));
  assert.deepEqual(JSON.parse(execFileSync(process.execPath, ['tools/verify.mjs'], {cwd: repo, encoding: 'utf8'})), {complete: true, courses: 2, videos: 2, cues: 4, articles: 1});
});

test('category course packager requires a new version and updates only the selected course', async t => {
  const f = await fixture(t); await buildSubtitleRepos(f);
  const repo = path.join(f.out, 'subs-alpha'), destination = path.join(f.root, 'updated-assets'), file = path.join(repo, 'courses/11/lectures/101.json');
  const before = await json(path.join(repo, 'catalog.json')), data = await json(file); data.cues[1].zh = '必須仔細驗證。'; await save(file, data);
  assert.throws(() => execFileSync(process.execPath, ['tools/package-course.mjs', '--course', '11', '--out', destination], {cwd: repo, stdio: 'pipe'}), error => error.stderr.toString().includes('Change course.json.version'));
  await assert.rejects(accessDirectory(destination), {code: 'ENOENT'});
  const manifestFile = path.join(repo, 'courses/11/course.json'), manifest = await json(manifestFile); manifest.version = '1.0.1'; await save(manifestFile, manifest);
  const result = JSON.parse(execFileSync(process.execPath, ['tools/package-course.mjs', '--course', '11', '--out', destination], {cwd: repo, encoding: 'utf8'}));
  const contents = unzipSync(await readFile(result.runtime.path));
  assert.equal(JSON.parse(Buffer.from(contents['pack.json']).toString()).version, '1.0.1');
  assert.equal(JSON.parse(Buffer.from(contents['lectures/101.json']).toString()).cues[1].zh, '必須仔細驗證。');
  const after = await json(path.join(repo, 'catalog.json'));
  assert.equal(after.courses[0].version, '1.0.1'); assert.equal(after.courses[0].package.sha256, sha(await readFile(result.runtime.path))); assert.deepEqual(after.courses[1], before.courses[1]);
  assert.match(await readFile(path.join(repo, 'README.md'), 'utf8'), /course-11-v1\.0\.1/);
  assert.deepEqual(JSON.parse(execFileSync(process.execPath, ['tools/verify.mjs'], {cwd: repo, encoding: 'utf8'})), {complete: true, courses: 2, videos: 2, cues: 4, articles: 1});
});

test('builder refuses existing destinations and unsafe repository paths', async t => {
  const f = await fixture(t); await mkdir(f.out);
  await assert.rejects(buildSubtitleRepos(f), /Output already exists/);
  const second = {...f, out: path.join(f.root, 'repos-new')}, mapping = await json(f.map); mapping.courses[0].proposedRepository = 'example/../../escape'; await save(f.map, mapping);
  await assert.rejects(buildSubtitleRepos(second), /Invalid target repository/);
  await assert.rejects(buildSubtitleRepos({...second, out: path.join(f.base, 'inside-source')}), /Outputs must be separate/);
});

test('ZIP writer rejects duplicate and traversal paths', () => {
  assert.throws(() => createCourseZip([['../escape', Buffer.from('x')]]), /Invalid archive path/);
  assert.throws(() => createCourseZip([['pack.json', Buffer.from('{}')], ['pack.json', Buffer.from('{}')]]), /Invalid archive path/);
});

const accessDirectory = dir => readdir(dir);
