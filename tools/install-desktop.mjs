#!/usr/bin/env node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

if (process.platform !== 'linux') throw new Error('This launcher installer currently supports Linux.');
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(project, 'release/linux-unpacked');
await fs.access(path.join(source,'spool')).catch(() => { throw new Error('Build the desktop app first with npm run desktop:dir.'); });
const dataHome = process.env.XDG_DATA_HOME || path.join(os.homedir(),'.local/share');
const {version} = JSON.parse(await fs.readFile(path.join(project,'package.json'),'utf8'));
const archiveHash=createHash('sha256').update(await fs.readFile(path.join(source,'resources/app.asar'))).digest('hex').slice(0,12);
// Keep running versions intact: Electron may still read their archive and worker files.
const destination = path.join(dataHome,'spool-desktop',`app-${version}-${archiveHash}`);
// The app's profile and model library live in Electron userData, outside this folder.
let installed=false;
try {await fs.access(path.join(destination,'spool'));installed=createHash('sha256').update(await fs.readFile(path.join(destination,'resources/app.asar'))).digest('hex').startsWith(archiveHash);}catch{/* Install a new build below. */}
if(!installed){await fs.mkdir(destination,{recursive:true});await fs.cp(source,destination,{recursive:true,force:true});}
const executable = path.join(destination,'spool');
await fs.chmod(executable,0o755);
const launcherDirectory = path.join(dataHome,'applications');
const iconDirectory = path.join(dataHome,'icons/hicolor/512x512/apps');
await fs.mkdir(launcherDirectory,{recursive:true}); await fs.mkdir(iconDirectory,{recursive:true});
await fs.copyFile(path.join(project,'assets/spool.png'),path.join(iconDirectory,'io.github.anolis.spool.png'));
const quoted = value => '"'+value.replace(/(["\\`$])/g,'\\$1').replace(/%/g,'%%')+'"';
await fs.writeFile(path.join(launcherDirectory,'io.github.anolis.spool.desktop'), `[Desktop Entry]\nType=Application\nName=Spool\nComment=Browse and catalog 3D printing files\nExec=${quoted(executable)}\nIcon=io.github.anolis.spool\nTerminal=false\nCategories=Graphics;3DGraphics;Utility;\nStartupNotify=true\nStartupWMClass=io.github.anolis.spool\n`);
try { execFileSync('update-desktop-database',[launcherDirectory],{stdio:'ignore'}); } catch { /* Not all desktops provide this optional cache tool. */ }
if (process.argv.includes('--desktop')) {
  let desktopDirectory;
  try { desktopDirectory = execFileSync('xdg-user-dir',['DESKTOP'],{encoding:'utf8'}).trim(); }
  catch { desktopDirectory = path.join(os.homedir(),'Desktop'); }
  if (!path.isAbsolute(desktopDirectory)) throw new Error('Desktop folder must be an absolute path.');
  await fs.mkdir(desktopDirectory,{recursive:true});
  const shortcut = path.join(desktopDirectory,'io.github.anolis.spool.desktop');
  await fs.copyFile(path.join(launcherDirectory,'io.github.anolis.spool.desktop'),shortcut);
  await fs.chmod(shortcut,0o755);
  try { execFileSync('gio',['set',shortcut,'metadata::trusted','true'],{stdio:'ignore'}); } catch { /* Some desktops use executable permission alone. */ }
  console.log('Created desktop shortcut: '+shortcut);
}
console.log('Installed Spool in '+destination+'\nOpen Spool from your applications menu.');
