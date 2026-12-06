import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
export function createThumbnailCache(dataDirectory) {
  const directory=path.join(dataDirectory,'thumbnails');
  function filename(key){
    if(typeof key!=='string'||!key||key.length>8192)throw new Error('Invalid thumbnail key.');
    return path.join(directory,createHash('sha256').update('spool-thumbnail-v1:'+key).digest('hex')+'.webp');
  }
  async function get(key){
    try{return await fs.readFile(filename(key));}catch(error){if(error.code==='ENOENT')return null;throw error;}
  }
  async function put(key,bytes){
    const destination=filename(key);
    if(bytes.length<12||bytes.length>2*1024*1024||bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WEBP')throw new Error('Thumbnail must be a WebP image smaller than 2 MB.');
    await fs.mkdir(directory,{recursive:true});
    const temporary=destination+'.'+randomUUID()+'.tmp';
    try{await fs.writeFile(temporary,bytes);await fs.rename(temporary,destination);}finally{await fs.rm(temporary,{force:true});}
  }
  return {get,put};
}
