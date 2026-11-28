import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';import {spawn,execFile} from 'node:child_process';import {promisify} from 'node:util';import assert from 'node:assert/strict';
const dir=await mkdtemp('/private/tmp/screen-menu-');let child;
try{
let source=await readFile('native/MenuBar.swift','utf8');source=source.replace('self.emit(["id":id,"result":["code":code]])','let result: [String:Any] = ["code":code,"enabled":self.items["screen-permission"]?.isEnabled ?? true]; self.emit(["id":id,"result":result])');source=source.replace('emit(["id": id])','emit(["id": id,"enabled":items["screen-permission"]?.isEnabled ?? true])');await writeFile(dir+'/Check.swift',source);
await promisify(execFile)('/usr/bin/xcrun',['swiftc',dir+'/Check.swift','-o',dir+'/Check','-module-cache-path','/private/tmp/toggl-native-module-cache']);
child=spawn(dir+'/Check',[],{stdio:['pipe','pipe','pipe']});child.stderr.resume();let buffer='';const pending=new Map();let readyResolve;const ready=new Promise(r=>readyResolve=r);child.stdout.on('data',x=>{buffer+=x;let i;while((i=buffer.indexOf('\n'))>=0){const m=JSON.parse(buffer.slice(0,i));buffer=buffer.slice(i+1);if(m.event==='ready')readyResolve();if(pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id);}}});let id=0;
function send(action,extra={}){return new Promise((resolve,reject)=>{const n=++id;const timer=setTimeout(()=>reject(Error('timeout')),12000);pending.set(n,m=>{clearTimeout(timer);resolve(m)});child.stdin.write(JSON.stringify({id:n,action,...extra})+'\n');});}
await ready;
const menu={items:[{type:'item',id:'screen-permission',title:'允许暂停时截屏…'}]};assert.equal((await send('menu',menu)).enabled,true);
const captured=await send('capture-screen',{path:dir+'/check.jpg'});assert.equal(captured.result.code,0);assert.equal(captured.result.enabled,false);
assert.equal((await send('menu',menu)).enabled,false);
const failed=await send('capture-screen',{path:dir+'/missing/check.jpg'});assert.notEqual(failed.result.code,0);assert.equal(failed.result.enabled,true);
console.log('PASS: actual screenshot disables item; rebuild preserves disabled state; capture failure re-enables item');
}finally{child?.kill();await rm(dir,{recursive:true,force:true});}
