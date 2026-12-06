import {test,expect} from '@playwright/test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as THREE from 'three';
import {STLExporter} from 'three/addons/exporters/STLExporter.js';

test('scrolling starts previews in the new viewport before unfinished offscreen work',async({page,request})=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'spool-viewport-'));
  const model=new STLExporter().parse(new THREE.Mesh(new THREE.BoxGeometry(10,15,20))) as string;
  await Promise.all(Array.from({length:36},(_,index)=>fs.writeFile(path.join(directory,`viewport-${String(index).padStart(2,'0')}.stl`),model)));
  const response=await request.post('/api/folders',{data:{path:directory}});expect(response.ok()).toBe(true);
  const {folder}=await response.json();
  const reads:string[]=[];
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**/api/local-file?**',async route=>{
    const filename=new URL(route.request().url()).searchParams.get('path')||'';
    if(!filename.startsWith(directory+path.sep)){await route.continue();return;}
    reads.push(path.basename(filename));
    await gate;
    try{await route.continue();}catch{/* Scrolling deliberately aborts the old request. */}
  });
  try{
    await page.setViewportSize({width:1280,height:850});
    await page.goto('/');
    await page.locator('.folder-chip-select').filter({hasText:folder.name}).click();
    await expect.poll(()=>reads.length).toBeGreaterThan(0);
    expect(reads[0]).not.toBe('viewport-20.stl');
    const target=page.getByRole('button',{name:'Open viewport-20.stl',exact:true});
    await target.scrollIntoViewIfNeeded();
    const visibleNames=await page.locator('.model-card').evaluateAll(cards=>cards.filter(card=>{
      const rect=card.getBoundingClientRect();return rect.bottom>0&&rect.top<innerHeight;
    }).map(card=>card.querySelector('.model-preview')!.getAttribute('aria-label')!.replace(/^Open /,'')));
    // Neither request is allowed to finish yet: the new viewport must take over.
    await expect.poll(()=>reads.slice(1).some(name=>visibleNames.includes(name))).toBe(true);
    release();
    await expect(target.locator('.rendered-thumbnail')).toBeVisible({timeout:30000});
  }finally{
    release();await request.delete('/api/folders/'+folder.id);await fs.rm(directory,{recursive:true,force:true});
  }
});
