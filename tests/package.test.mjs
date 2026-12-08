import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,cp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {unzipSync,strFromU8} from '../extension/vendor/fflate.js';
import {packageExtension} from '../scripts/package-extension.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
async function temp(t){const p=await mkdtemp(path.join(tmpdir(),'udemy-runtime-package-'));t.after(()=>rm(p,{recursive:true,force:true}));return p;}

test('extension release contains executable runtime and instructions without course data',async t=>{
 const dir=await temp(t),out=path.join(dir,'extension.zip');
 const report=await packageExtension({repo:root,out});
 const files=unzipSync(new Uint8Array(await readFile(out)));
 const expected=['INSTALL.md','THIRD_PARTY_NOTICES.md','extension/content.js','extension/core.js','extension/lib/messages.js','extension/lib/pack.js','extension/lib/repository.js','extension/lib/store.js','extension/manager.css','extension/manager.html','extension/manager.js','extension/manifest.json','extension/sw.js','extension/vendor/fflate.LICENSE.txt','extension/vendor/fflate.js'];
 assert.deepEqual(Object.keys(files).sort(),expected.sort());
 const manifest=JSON.parse(strFromU8(files['extension/manifest.json']));assert.equal(manifest.version,'2.0.0');assert.equal(manifest.options_page,'manager.html');
 assert.ok(report.runtimeBytes<1000000);assert.ok(report.zipBytes<1000000);assert.equal(report.codeOnly,true);
 assert.deepEqual(files['extension/content.js'],new Uint8Array(await readFile(path.join(root,'extension/content.js'))));
 await assert.rejects(packageExtension({repo:root,out}),/EEXIST/);
});

test('extension packaging refuses accidentally bundled subtitle data',async t=>{
 const dir=await temp(t),repo=path.join(dir,'repo');await mkdir(repo);await cp(path.join(root,'extension'),path.join(repo,'extension'),{recursive:true});await cp(path.join(root,'THIRD_PARTY_NOTICES.md'),path.join(repo,'THIRD_PARTY_NOTICES.md'));
 await mkdir(path.join(repo,'extension/data'));await writeFile(path.join(repo,'extension/data/course.json'),'{}');
 await assert.rejects(packageExtension({repo,out:path.join(dir,'unsafe.zip')}),/must not bundle/);
});
