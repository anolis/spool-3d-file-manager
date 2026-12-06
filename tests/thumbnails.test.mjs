import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createService} from '../server/service.mjs';
import {createThumbnailCache} from '../server/thumbnails.mjs';
const webp=Buffer.from('UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=','base64');
test('generated thumbnails persist across app services, with distinct file-version keys',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'spool-thumbnails-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 let service=createService({dataDirectory:directory});
 const key='render-v1:/models/part.stl:2026-12-05T12:00:00:100';
 const url='spool://app/api/thumbnails?key='+encodeURIComponent(key);
 assert.equal((await service(new Request(url))).status,404);
 assert.equal((await service(new Request(url,{method:'PUT',body:webp}))).status,200);
 service=createService({dataDirectory:directory});
 const response=await service(new Request(url));assert.equal(response.status,200);assert.equal(response.headers.get('Content-Type'),'image/webp');assert.deepEqual(Buffer.from(await response.arrayBuffer()),webp);
 assert.equal((await service(new Request(url+'changed'))).status,404);
});
test('thumbnail cache cannot write outside storage and rejects non-images and oversized input',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'spool-thumbnails-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const cache=createThumbnailCache(directory);
 await cache.put('../../outside',webp);
 assert.equal((await fs.readdir(path.join(directory,'thumbnails'))).length,1);
 assert.deepEqual(await cache.get('../../outside'),webp);
 await assert.rejects(cache.put('bad',Buffer.from('not an image')),/WebP/);
 await assert.rejects(cache.put('large',Buffer.alloc(2*1024*1024+1)),/WebP/);
});
