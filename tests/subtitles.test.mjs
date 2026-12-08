import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,access} from 'node:fs/promises';
import vm from 'node:vm';
const root=new URL('../',import.meta.url);
const runtime=new URL('extension/',root);
const context={URL};
vm.runInNewContext(await readFile(new URL('core.js',runtime),'utf8'),context);
const core=context.UdemyZhCore;

test('subtitle timing preserves overlaps gaps seeking and end boundaries',()=>{
 const cues=[{start:1,end:3,en:'one',zh:'甲'},{start:2,end:4,en:'two',zh:'乙'},{start:5,end:6,en:'three',zh:'丙'}];
 assert.equal(core.cueAt(cues,0),null);assert.equal(core.cueAt(cues,1).zh,'甲');assert.equal(core.cueAt(cues,2).zh,'甲\n乙');assert.equal(core.cueAt(cues,3).zh,'乙');assert.equal(core.cueAt(cues,4),null);assert.equal(core.cueAt(cues,5).zh,'丙');assert.equal(core.cueAt(cues,6),null);assert.equal(core.cueAt(cues,2.5).zh,'甲\n乙');
});

test('appearance preferences remain compatible and bound unsafe values',()=>{
 const prefs=core.settings({enabled:false,bilingual:false,fontSize:200,offset:-80,lift:900});
 assert.equal(prefs.enabled,false);assert.equal(prefs.bilingual,false);assert.equal(prefs.fontSize,44);assert.equal(prefs.offset,-30);assert.equal(prefs.lift,200);
 const defaults=core.settings();assert.equal(defaults.enabled,true);assert.equal(defaults.bilingual,true);assert.equal(defaults.fontSize,26);assert.equal(defaults.offset,0);
});

test('extension runtime is course independent and contains no bundled subtitle corpus',async()=>{
 const manifest=JSON.parse(await readFile(new URL('manifest.json',runtime),'utf8'));
 assert.equal(manifest.version,'2.0.0');assert.deepEqual(manifest.permissions,['storage','unlimitedStorage']);
 assert.deepEqual(manifest.content_scripts[0].matches,['https://www.udemy.com/course/*/learn/*']);assert.deepEqual(manifest.content_scripts[0].js,['core.js','content.js']);
 assert.equal(manifest.options_page,'manager.html');assert.equal(manifest.background.type,'module');assert.equal(manifest.web_accessible_resources,undefined);
 for(const name of ['extension/data','extension/review-notes','extension/courses.js','subtitles'])await assert.rejects(access(new URL(name,root)));
 for(const value of manifest.host_permissions){const u=new URL(value);assert.equal(u.protocol,'https:');assert.ok(['github.com','raw.githubusercontent.com','release-assets.githubusercontent.com','objects.githubusercontent.com','api.github.com'].includes(u.hostname));}
});
