import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {zipSync,strToU8} from 'fflate';
import {createService} from '../server/service.mjs';
const model=strToU8('solid zip-model\nendsolid zip-model');
async function setup(t){
 const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'spool-zips-'));t.after(()=>fs.rm(temporary,{recursive:true,force:true}));
 const root=path.join(temporary,'Models'),dataDirectory=path.join(temporary,'data');await fs.mkdir(root);
 let service=createService({dataDirectory});
 const call=async(route,method='GET',body)=>{const response=await service(new Request('spool://app'+route,{method,body:body===undefined?undefined:JSON.stringify(body)}));return {status:response.status,data:await response.json()};};
 const wait=async()=>{const deadline=Date.now()+10000;while(Date.now()<deadline){const {data}=await call('/api/zip-scan');if(['complete','error'].includes(data.phase))return data;await new Promise(resolve=>setTimeout(resolve,20));}throw new Error('Background scan did not finish.');};
 return {root,dataDirectory,call,wait,reopen:()=>{service=createService({dataDirectory});},preview:async filename=>service(new Request(filename))};
}
test('ZIP containers stay hidden; opt-in background scanning exposes and previews individual models, with progress',async t=>{
 const {root,call,wait,preview}=await setup(t);
 await fs.writeFile(path.join(root,'plain.stl'),model);
 await fs.writeFile(path.join(root,'project.zip'),zipSync({'parts/inside.stl':model,'other/second.stl':strToU8('solid second\nendsolid second'),'README.txt':strToU8('Source https://www.printables.com/model/123')}));
 const added=await call('/api/folders','POST',{path:root}),id=added.data.folder.id;
 assert.deepEqual(added.data.items.map(i=>i.name),['plain.stl']);
 assert.equal((await call('/api/zip-scan')).data.enabled,false);
 const initial=await call('/api/zip-scan','PATCH',{enabled:true});assert.equal(initial.data.enabled,true);assert.ok(['discovering','scanning'].includes(initial.data.phase));
 const done=await wait();assert.equal(done.phase,'complete');assert.equal(done.completed,1);assert.equal(done.total,1);assert.equal(done.modelsFound,2);
 const listed=(await call(`/api/folders/${id}/files`)).data.items;
 assert.equal(listed.length,3);assert.equal(listed.some(i=>i.format==='zip'),false);assert.equal(new Set(listed.map(i=>i.id)).size,3);
 const inside=listed.find(i=>i.name==='inside.stl');
 const response=await preview('spool://app/api/local-file?path='+encodeURIComponent(inside.path)+'&entry='+encodeURIComponent(inside.zipEntry));
 assert.equal(response.status,200);assert.deepEqual(Buffer.from(await response.arrayBuffer()),Buffer.from(model));
 assert.equal((await call('/api/folders')).data[0].count,3);
 // Catalog imports still preserve the whole original archive and its source link.
 const imported=await call('/api/import-local','POST',{path:inside.path});assert.equal(imported.data.added.length,2);assert.equal(imported.data.added[0].source,'https://www.printables.com/model/123');
 await call('/api/zip-scan','PATCH',{enabled:false});
 assert.equal((await call(`/api/folders/${id}/files`)).data.items.length,1);
 assert.equal((await call('/api/folders')).data[0].count,1);
});
test('old ZIP-containing folder caches are filtered immediately without a rescan',async t=>{
 const {root,dataDirectory,call}=await setup(t);await fs.writeFile(path.join(root,'part.stl'),model);
 const added=await call('/api/folders','POST',{path:root}),id=added.data.folder.id;
 const filename=path.join(dataDirectory,'folder-index',id+'.json'),cached=JSON.parse(await fs.readFile(filename,'utf8'));
 cached.items.push({id:'old-archive',name:'old.ZIP',format:'zip',path:path.join(root,'old.ZIP')});await fs.writeFile(filename,JSON.stringify(cached));
 assert.equal((await call(`/api/folders/${id}/files`)).data.items.length,1);assert.equal((await call('/api/folders')).data[0].count,1);
});
test('scan warnings do not stop other archives; enabled preference persists and scanning can be stopped',async t=>{
 const {root,call,wait,reopen}=await setup(t);
 await fs.writeFile(path.join(root,'bad.zip'),'invalid');await fs.writeFile(path.join(root,'good.zip'),zipSync({'model.stl':model}));
 await call('/api/folders','POST',{path:root});await call('/api/zip-scan','PATCH',{enabled:true});
 const finished=await wait();assert.equal(finished.completed,2);assert.equal(finished.modelsFound,1);assert.equal(finished.warnings.length,1,JSON.stringify(finished.warnings));
 reopen();assert.equal((await call('/api/zip-scan')).data.enabled,true);
 const stopped=await call('/api/zip-scan/cancel','POST');assert.equal(stopped.data.phase,'cancelled');
 await new Promise(resolve=>setTimeout(resolve,50));assert.equal((await call('/api/zip-scan')).data.phase,'cancelled');
 await call('/api/zip-scan','PATCH',{enabled:false});reopen();assert.equal((await call('/api/zip-scan')).data.enabled,false);
});

test('cancelling a viewport preview also stops its archive extraction worker',async()=>{
 const {extractZipModel}=await import('../server/zip-scanner.mjs');
 const alreadyCancelled=new AbortController();alreadyCancelled.abort();
 await assert.rejects(extractZipModel('/missing.zip','part.stl',{signal:alreadyCancelled.signal}),{name:'AbortError'});
 const pending=new AbortController();
 const extraction=extractZipModel('/missing.zip','part.stl',{signal:pending.signal});
 pending.abort();await assert.rejects(extraction,{name:'AbortError'});
});
