// Real AppKit field-editor regression; requires a logged-in macOS GUI session.
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {spawn,execFile} from 'node:child_process';import {promisify} from 'node:util';import {tmpdir} from 'node:os';import {join} from 'node:path';import assert from 'node:assert/strict';
const dir=await mkdtemp(join(tmpdir(),'toggl-native-input-'));let child;
try{
 const source=await readFile(new URL('../native/MenuBar.swift',import.meta.url),'utf8');
 const anchor='report?.makeKeyAndOrderFront(nil)';assert.ok(source.includes(anchor));
 const instrumented=source.replace(anchor,anchor+`
 DispatchQueue.main.asyncAfter(deadline:.now()+0.5) {
  if let editor=self.report?.firstResponder as? NSTextView { editor.insertText("客户电话，报价已确认",replacementRange:NSRange(location:NSNotFound,length:0)) }
  DispatchQueue.main.asyncAfter(deadline:.now()+0.2) { self.emit(["test":"input","key":self.report?.isKeyWindow ?? false,"value":self.reportModel.description]) }
 }`);
 const path=join(dir,'Input.swift'),binary=join(dir,'input');await writeFile(path,instrumented);
 await promisify(execFile)('/usr/bin/xcrun',['swiftc',path,'-o',binary,'-module-cache-path',join(tmpdir(),'toggl-native-module-cache')]);
 const result=await new Promise((resolve,reject)=>{
  child=spawn(binary,[],{stdio:['pipe','pipe','pipe']});let buffer='';const timer=setTimeout(()=>reject(Error('native input test timeout')),10000);
  child.on('error',reject);child.stderr.resume();child.stdout.on('data',chunk=>{buffer+=chunk;let n;while((n=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,n);buffer=buffer.slice(n+1);const m=JSON.parse(line);
   if(m.event==='ready')child.stdin.write(JSON.stringify({id:1,action:'report',present:true,state:{busy:false,records:[{id:'fixture',title:'输入回归测试',handoff:null,card:null,interruption:{status:'pending'},resumedAt:'',stoppedAt:new Date().toISOString()}]}})+'\n');
   if(m.test==='input'){clearTimeout(timer);resolve(m);}
  }});
 });
 assert.equal(result.key,true);assert.equal(result.value,'客户电话，报价已确认');console.log('PASS: null handoff allows Chinese input; window focused; field editor updates submission model');
}finally{child?.kill();await rm(dir,{recursive:true,force:true});}
