import { useEffect, useRef, useState } from 'react';
import { Archive, RefreshCw, X } from 'lucide-react';
import { api, type ZipScanStatus } from './types';
export default function ZipScanPanel({onIndexChange}:{onIndexChange:()=>void}) {
  const [status,setStatus]=useState<ZipScanStatus>();
  const [error,setError]=useState('');
  const [changing,setChanging]=useState(false);
  const callback=useRef(onIndexChange), revision=useRef(-1), epoch=useRef(0), mutation=useRef(false);
  callback.current=onIndexChange;
  function receive(next:ZipScanStatus){setStatus(next);if(revision.current!==next.revision){const previous=revision.current;revision.current=next.revision;if(previous>=0)callback.current();}}
  useEffect(()=>{
    let stopped=false,pending=false;
    async function poll(){if(pending||mutation.current)return;pending=true;const requestedAt=epoch.current;try{const next=await api<ZipScanStatus>('/api/zip-scan');if(!stopped&&!mutation.current&&requestedAt===epoch.current){receive(next);setError('');}}catch(error){if(!stopped)setError((error as Error).message);}finally{pending=false;}}
    void poll();const timer=setInterval(()=>void poll(),750);
    return()=>{stopped=true;clearInterval(timer);};
  },[]);
  async function action(method:string,route='/api/zip-scan',body?:unknown){
    setChanging(true);mutation.current=true;epoch.current++;
    if(method==='PATCH'&&body&&typeof (body as {enabled?:unknown}).enabled==='boolean'){
      const enabled=(body as {enabled:boolean}).enabled;
      setStatus(previous=>previous?{...previous,enabled,phase:enabled?'discovering':'idle',completed:0,total:0}:previous);
    }
    try{receive(await api<ZipScanStatus>(route,{method,body:body===undefined?undefined:JSON.stringify(body)}));setError('');}
    catch(error){try{receive(await api<ZipScanStatus>('/api/zip-scan'));}catch{/* Retry status on the next poll. */}setError((error as Error).message);}
    finally{mutation.current=false;epoch.current++;setChanging(false);}
  }
  const running=status?.phase==='discovering'||status?.phase==='scanning';
  return <section className="zip-scan-panel" aria-label="Background ZIP scanning"><div className="zip-scan-heading"><Archive size={18}/><div><strong>Look inside ZIP archives</strong><p>Show the models inside, while ZIP files stay hidden.</p></div><label className="zip-scan-toggle"><input type="checkbox" aria-label="Enable background ZIP scanning" checked={status?.enabled||false} disabled={!status||changing} onChange={event=>void action('PATCH','/api/zip-scan',{enabled:event.target.checked})}/><span>{status?.enabled?'Enabled':'Disabled'}</span></label></div>{status?.enabled&&<div className="zip-scan-progress"><div><span role="status">{status.phase==='discovering'?'Finding ZIP archives…':running?`${status.completed} of ${status.total} archives scanned · ${status.modelsFound} models found`:status.phase==='cancelled'?`Scan stopped · ${status.modelsFound} models found`:status.phase==='error'?'ZIP scan encountered an error':`Scan complete · ${status.completed} archives checked · ${status.modelsFound} models found`}</span>{running?<button className="text-button" disabled={changing} onClick={()=>void action('POST','/api/zip-scan/cancel')}><X size={13}/> Stop scan</button>:<button className="text-button" disabled={changing} onClick={()=>void action('POST')}><RefreshCw size={13}/> Scan ZIPs again</button>}</div><progress aria-label="ZIP scanning progress" max={status.total||1} value={status.phase==='discovering'?undefined:status.completed}/>{running&&status.current&&<small>{status.current}</small>}{!!status.warnings.length&&<details><summary>{status.warnings.length} scan warning{status.warnings.length!==1?'s':''}</summary>{status.warnings.map((warning,index)=><p key={index}>{warning}</p>)}</details>}</div>}{error&&<p className="inline-error">{error}</p>}</section>;
}
