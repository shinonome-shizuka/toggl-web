import { EventEmitter } from 'node:events';
import { spawn, execFile } from 'node:child_process';
import { mkdir, stat, writeFile, readFile, mkdtemp, rm } from 'node:fs/promises';
import {createReadStream,createWriteStream} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('./MenuBar.swift', import.meta.url));
const build = fileURLToPath(new URL('../.build/', import.meta.url));
const bundle = `${build}/接续.app`;
const binary = `${bundle}/Contents/MacOS/WorkResume`;
const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>com.toggl-web.menu-bar.native</string>
<key>CFBundleName</key><string>接续</string>
<key>CFBundleDisplayName</key><string>接续</string>
<key>CFBundleExecutable</key><string>WorkResume</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSUIElement</key><true/>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>`;

// Same small interface as the previous tray transport; AppKit owns typography.
export function createTray() { return new NativeTray(); }

class NativeTray extends EventEmitter {
  pending = new Map();
  sequence = 0;
  child = null;
  appPid = null;
  transport = null;

  async start() {
    await mkdir(`${bundle}/Contents/MacOS`, { recursive: true });
    const info = `${bundle}/Contents/Info.plist`;
    const infoChanged = (await readFile(info,'utf8').catch(()=>'')) !== plist;
    if(infoChanged) await writeFile(info,plist);
    const compiled = await stat(binary).catch(() => null);
    if (infoChanged || !compiled || compiled.mtimeMs < (await stat(source)).mtimeMs) {
      await promisify(execFile)('/usr/bin/xcrun', ['swiftc', source, '-o', binary,
        '-module-cache-path', `${build}/module-cache`]);
      await promisify(execFile)('/usr/bin/codesign',['--force','--sign','-','--identifier','com.toggl-web.menu-bar.native',bundle]);
      await promisify(execFile)('/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister',['-f',bundle]);
    }
    const directory=await mkdtemp(join(tmpdir(),'resume-ipc-'));
    const input=join(directory,'input'),output=join(directory,'output');
    await promisify(execFile)('/usr/bin/mkfifo',['-m','600',input,output]);
    // LaunchServices gives the app its own privacy identity. FIFOs retain JSONL IPC.
    const reader=createReadStream(output);
    const writer=createWriteStream(input,{flags:'r+'});
    this.transport={directory,reader,writer};
    await new Promise((resolve, reject) => {
      const child = spawn('/usr/bin/open', ['-n','-g','-W',bundle,'--stdin',input,'--stdout',output,'--stderr',join(build,'native.log'),'--args','--owner-pid',String(process.pid)], { stdio: ['ignore', 'ignore', 'inherit'] });
      child.stdin=writer;child.stdout=reader;
      this.child = child;
      let buffer = '';
      const readyTimeout = setTimeout(() => { this.destroy(); reject(new Error('Native menu startup timed out')); }, 10000);
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', chunk => {
        buffer += chunk;
        let newline;
        while ((newline = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, newline); buffer = buffer.slice(newline + 1);
          try {
            const message = JSON.parse(line);
            if (message.event === 'ready') { this.appPid=message.pid; clearTimeout(readyTimeout); resolve(); }
            else if (message.event === 'hotkey-status') this.emit('hotkey-status', message);
            else if (message.event === 'workflow') this.emit('workflow', message);
            else if (message.event === 'click') this.emit('click', message.item);
            else {
              const pending = this.pending.get(message.id);
              if (pending) {
                clearTimeout(pending.timer); this.pending.delete(message.id);
                message.error ? pending.reject(new Error(message.error)) : pending.resolve(message.result);
              }
            }
          } catch (error) { this.emit('error', error); }
        }
      });
      child.on('error', error => { clearTimeout(readyTimeout); reject(error); });
      child.stdin.on('error', error => this.emit('error', error));
      child.on('exit', () => {
        clearTimeout(readyTimeout);
        this.child = null;
        this.appPid = null;
        reader.destroy();writer.destroy();void rm(directory,{recursive:true,force:true});
        this.transport=null;
        for (const pending of this.pending.values()) {
          clearTimeout(pending.timer); pending.reject(new Error('Native menu exited'));
        }
        this.pending.clear();
        reject(new Error('Native menu exited before ready'));
        this.emit('exit');
      });
    });
  }

  send(action, values = {}) {
    if (!this.child?.stdin.writable) return Promise.reject(new Error('Native menu is not running'));
    return new Promise((resolve, reject) => {
      const id = ++this.sequence;
      const timer = setTimeout(() => {
        this.pending.delete(id); reject(new Error(`Native menu ${action} timed out`));
      }, 10000);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(JSON.stringify({ id, action, ...values }) + '\n');
    });
  }
  async captureScreens(path) { const result=await this.send('capture-screen',{path});if(result?.code!==0)throw new Error('屏幕截图权限不可用'); }
  showReport(state, present = true) { return this.send('report', { state, present }); }
  setTrayTitle(title) { return this.send('title', { title }); }
  setTooltip(title) { return this.send('tooltip', { title }); }
  setProjectColor(color) { return this.send('color', { color }); }
  setMenu(items) { return this.send('menu', { items }); }
  rename(item, title) { return this.send('rename', { item, title }); }
  async quit() { this.destroy(); }
  destroy() {
    if(this.appPid){try{process.kill(this.appPid,'SIGTERM');}catch{}this.appPid=null;}
    this.transport?.writer.destroy();this.transport?.reader.destroy();
    if(this.transport)void rm(this.transport.directory,{recursive:true,force:true});
    this.transport=null;this.child?.kill();
  }
}
