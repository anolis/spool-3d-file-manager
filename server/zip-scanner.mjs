import { Worker } from 'node:worker_threads';
import fs from 'node:fs/promises';
import path from 'node:path';
const workerUrl = new URL('./zip-worker.mjs',import.meta.url);
export function extractZipModel(filename,entry,{signal}={}) {
  return new Promise((resolve,reject)=>{
    if(signal?.aborted){reject(signal.reason||new DOMException('Preview cancelled.','AbortError'));return;}
    const worker=new Worker(workerUrl,{workerData:{mode:'extract',filename,entry}});
    let settled=false;
    const finish=(error,bytes)=>{
      if(settled)return;settled=true;clearTimeout(timer);
      signal?.removeEventListener('abort',abort);void worker.terminate();
      error?reject(error):resolve(bytes);
    };
    const abort=()=>finish(signal.reason||new DOMException('Preview cancelled.','AbortError'));
    const timer=setTimeout(()=>finish(new Error('Archive preview timed out.')),30000);
    signal?.addEventListener('abort',abort,{once:true});
    worker.once('message',message=>finish(message.error?new Error(message.error):undefined,message.bytes));
    worker.once('error',error=>finish(error));
    worker.once('exit',()=>{if(!settled)finish(new Error('Archive preview stopped.'));});
  });
}
export function createZipScanner(store,dataDirectory) {
  const settingsFile=path.join(dataDirectory,'zip-settings.json'), indexFile=path.join(dataDirectory,'zip-index.json');
  let worker, enabled=false, started=false, generation=0, results=[], persistence=Promise.resolve();
  let state={enabled:false,phase:'idle',completed:0,total:0,modelsFound:0,current:'',warnings:[],revision:0};
  const init=(async()=>{
    try {enabled=JSON.parse(await fs.readFile(settingsFile,'utf8')).enabled===true;}catch(error){if(error.code!=='ENOENT')state.warnings.push('ZIP scan settings could not be loaded.');}
    try {const cached=JSON.parse(await fs.readFile(indexFile,'utf8'));if(Array.isArray(cached))results=cached;}catch{/* An index is optional and is rebuilt in the background. */}
    state.enabled=enabled;state.modelsFound=results.length;
  })();
  function persist() {
    const snapshot=JSON.stringify(results);
    persistence=persistence.catch(()=>{}).then(async()=>{await fs.mkdir(dataDirectory,{recursive:true});await fs.writeFile(indexFile+'.tmp',snapshot);await fs.rename(indexFile+'.tmp',indexFile);}).catch(()=>{state.warnings.push('ZIP index could not be saved.');});
    return persistence;
  }
  async function ensure() {await init;if(enabled&&!started){started=true;void start();}}
  async function start() {
    await init;
    const run=++generation;
    if(worker){void worker.terminate();worker=undefined;}
    if(!enabled)return;
    const folders=(await store.read()).folders;
    if(run!==generation||!enabled)return;
    // Keep cached results visible until new results arrive, including during discovery.
    state={...state,enabled:true,phase:'discovering',completed:0,total:0,current:'Finding ZIP archives…',warnings:[],revision:state.revision+1};
    let next=[];
    const active=new Worker(workerUrl,{workerData:{mode:'scan',folders,dataDirectory:path.resolve(dataDirectory)}});worker=active;
    active.on('message',message=>{
      if(run!==generation)return;
      if(message.type==='discovered'){state.total=message.total;state.phase='scanning';state.warnings.push(...message.warnings);}
      if(message.type==='archive'){
        next.push(...message.items);results=next;
        state={...state,completed:message.completed,total:message.total,current:message.current,modelsFound:results.length,revision:state.revision+1};
        if(message.error)state.warnings.push(message.error);
      }
      if(message.type==='complete'){results=next;state={...state,phase:'complete',current:'',modelsFound:results.length,revision:state.revision+1};worker=undefined;void persist();}
      if(message.error&&!message.type){state.phase='error';state.warnings.push(message.error);worker=undefined;}
    });
    active.on('error',error=>{if(run===generation){state.phase='error';state.warnings.push(error.message);worker=undefined;}});
    active.on('exit',code=>{if(run===generation&&worker===active){worker=undefined;if(code!==0){state.phase='error';state.warnings.push('ZIP scanning stopped unexpectedly.');}}});
    active.unref();
  }
  async function settings(value) {
    await init;
    if(typeof value!=='boolean')throw new Error('ZIP scanning must be enabled or disabled.');
    enabled=value;started=true;state.enabled=value;state.revision++;
    await fs.mkdir(dataDirectory,{recursive:true});await fs.writeFile(settingsFile,JSON.stringify({enabled}));
    if(enabled)await start();else{generation++;if(worker){void worker.terminate();worker=undefined;}state.phase='idle';state.current='';}
    return status();
  }
  async function status(){await ensure();return {...state,warnings:state.warnings.slice(-20)};}
  async function items(folderId){await ensure();return enabled?results.filter(item=>item.folderId===folderId):[];}
  async function restart(){await ensure();if(enabled)await start();}
  async function cancel(){await init;generation++;if(worker){void worker.terminate();worker=undefined;}state.phase='cancelled';state.current='';state.revision++;await persist();return status();}
  return {status,settings,items,restart,cancel};
}
