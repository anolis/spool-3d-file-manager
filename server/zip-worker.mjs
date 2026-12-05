import { parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs/promises';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { MAX_FILE, isModel, extension } from './catalog.mjs';
import { scanFolder } from './folders.mjs';
async function bytes(filename) {
  const stat = await fs.stat(filename);
  if (!stat.isFile() || stat.size > MAX_FILE) throw new Error('ZIP exceeds the 300 MB file limit.');
  return { stat, data:new Uint8Array(await fs.readFile(filename)) };
}
function inspect(data, accept) {
  let expanded = 0, entries = 0;
  return unzipSync(data, { filter(file) {
    expanded += file.originalSize; entries++;
    if (expanded > 600*1024*1024 || file.originalSize > MAX_FILE || entries > 50000) throw new Error('ZIP exceeds the archive size or entry limit.');
    return accept(file);
  } });
}
try {
  if (workerData.mode === 'extract') {
    if (!isModel(workerData.entry)) throw new Error('Unsupported model in archive.');
    const { data } = await bytes(workerData.filename);
    const contents = inspect(data,file => file.name === workerData.entry);
    const result = contents[workerData.entry];
    if (!result) throw new Error('This model is no longer in the ZIP archive. Rescan your folders.');
    parentPort.postMessage({ bytes:result },[result.buffer]);
  } else {
    const archives = [], warnings = [];
    for (const folder of workerData.folders) {
      try {
        const found = await scanFolder(folder.path,{ archivesOnly:true, exclude:[workerData.dataDirectory] });
        archives.push(...found.items.map(item=>({...item,folderId:folder.id})));
        warnings.push(...found.warnings);
        if (found.truncated) warnings.push(`${folder.name}: ZIP discovery reached the 50,000 archive limit.`);
      } catch(error) { warnings.push(`${folder.name}: ${error.message}`); }
    }
    parentPort.postMessage({ type:'discovered', total:archives.length, warnings });
    let completed = 0;
    for (const archive of archives) {
      const items = [];
      let error;
      try {
        const { stat, data } = await bytes(archive.path);
        // Read the directory only; do not decompress model payloads during indexing.
        inspect(data,file => {
          if (isModel(file.name)) {
            if (items.length >= 10000) throw new Error('ZIP has more than 10,000 models.');
            const name = path.posix.basename(file.name);
            items.push({ id:`${archive.path}::${file.name}`, path:archive.path, zipEntry:file.name, name, title:name.replace(/\.[^.]+$/,'').replace(/[_-]/g,' '), format:extension(name), size:file.originalSize, added:stat.mtime.toISOString(), tags:[], archiveName:archive.name, relativePath:`${archive.relativePath} / ${file.name}`, folderId:archive.folderId });
          }
          return false;
        });
      } catch(cause) { error = `${archive.name}: ${cause.message}`; items.length = 0; }
      parentPort.postMessage({ type:'archive', completed:++completed, total:archives.length, current:archive.name, items, error });
    }
    parentPort.postMessage({ type:'complete' });
  }
} catch(error) { parentPort.postMessage({ error:error.message }); }
