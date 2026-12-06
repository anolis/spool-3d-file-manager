import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPreviewQueue} from '../src/preview-queue.mjs';
const nextTurn=()=>new Promise(resolve=>setTimeout(resolve,0));
function job(queue,getPriority){const controller=new AbortController();return {controller,lease:queue.acquire({getPriority,signal:controller.signal})};}
test('visible thumbnails go before nearby prefetch, even if prefetch was queued first',async()=>{
 const queue=createPreviewQueue({prefetchDelay:0});
 const order=[];
 const nearby=job(queue,()=>1),visible=job(queue,()=>2);
 const visibleDone=visible.lease.then(release=>{order.push('visible');release();});
 const nearbyDone=nearby.lease.then(release=>{order.push('nearby');release();});
 await Promise.all([visibleDone,nearbyDone]);assert.deepEqual(order,['visible','nearby']);
});
test('scrolling reprioritizes waiting jobs and removes cancelled offscreen work',async()=>{
 const queue=createPreviewQueue({prefetchDelay:0});
 const active=await job(queue,()=>2).lease;
 let firstPriority=2,secondPriority=1;
 const first=job(queue,()=>firstPriority),second=job(queue,()=>secondPriority),offscreen=job(queue,()=>2);
 const cancelled=assert.rejects(offscreen.lease,{name:'AbortError'});offscreen.controller.abort();
 firstPriority=1;secondPriority=2;queue.refresh();
 const order=[];
 const firstDone=first.lease.then(release=>{order.push('old viewport');release();});
 const secondDone=second.lease.then(release=>{order.push('new viewport');release();});
 active();await Promise.all([firstDone,secondDone,cancelled]);
 assert.deepEqual(order,['new viewport','old viewport']);
});
test('offscreen jobs do not start until they enter view; cancelling them does not block the queue',async()=>{
 const queue=createPreviewQueue({prefetchDelay:0});let priority=0,started=false;
 const waiting=job(queue,()=>priority);const finished=waiting.lease.then(release=>{started=true;release();});
 await nextTurn();assert.equal(started,false);
 priority=2;queue.refresh();await finished;assert.equal(started,true);
 const cancelled=job(queue,()=>0);const rejected=assert.rejects(cancelled.lease,{name:'AbortError'});cancelled.controller.abort();await rejected;
 const release=await job(queue,()=>2).lease;release();
});

test('new visible work preempts an active nearby preview once',async()=>{
 const queue=createPreviewQueue({prefetchDelay:0});
 const controller=new AbortController();let release,preemptions=0;
 release=await queue.acquire({getPriority:()=>1,signal:controller.signal,onPreempt:()=>{preemptions++;release();}});
 const visible=job(queue,()=>2);const end=await visible.lease;assert.equal(preemptions,1);end();
});
