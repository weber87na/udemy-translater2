import {zipSync, strToU8} from '../extension/vendor/fflate.js';
import {sha256, parsePackZip} from '../extension/lib/pack.js';

export async function fixture({courseId = '101', slug = 'course_one', version = '1.0.0', zh = '第一句。', article = true, legacy = false, mutateData, mutateManifest, extra = {}, level = 6} = {}) {
  const data = {courseId, lectureId: '201', title: 'Intro', language: 'zh-Hant', sourceLanguage: 'en',
    ...(legacy ? {} : {sourceHash: 'a'.repeat(64)}),
    cues: [{start: 1, end: 3, en: 'First sentence.', zh}, {start: 2.5, end: 4, en: 'Overlap.', zh: '重疊字幕。'}]};
  mutateData?.(data);
  const raw = strToU8(JSON.stringify(data));
  const manifest = {schemaVersion: 1, packId: `udemy:${courseId}:zh-Hant`, version,
    course: {courseId, slug, title: 'Test course', language: 'zh-Hant', sourceLanguage: 'en'},
    counts: {videos: 1, articles: article ? 1 : 0, cues: 2},
    lectures: [{lectureId: '201', title: 'Intro', section: 1, status: 'complete', path: 'lectures/201.json', sha256: await sha256(raw), cueCount: 2},
      ...(article ? [{lectureId: '202', title: 'Read this', section: 1, status: 'article'}] : [])]};
  mutateManifest?.(manifest);
  const files = {'pack.json': strToU8(JSON.stringify(manifest)), 'lectures/201.json': raw, ...extra};
  const bytes = zipSync(files, {level, mtime: new Date('2020-01-01T00:00:00Z')});
  return {data, manifest, files, bytes, parsed: () => parsePackZip(bytes)};
}

export async function sourceFixture(options = {}) {
  const pack = await fixture(options);
  const source = {id: 'github:owner/subtitles@HEAD', owner: 'owner', repo: 'subtitles', ref: 'HEAD',
    catalogUrl: 'https://raw.githubusercontent.com/owner/subtitles/HEAD/catalog.json',
    catalog: {schemaVersion: 1, title: 'Subtitle source', courses: [{...pack.manifest.course, version: pack.manifest.version,
      counts: pack.manifest.counts, package: {url: 'https://github.com/owner/subtitles/releases/download/course-101-v1.0.0/course-101.zip', sha256: await sha256(pack.bytes), bytes: pack.bytes.length}}]}};
  return {pack, source};
}
