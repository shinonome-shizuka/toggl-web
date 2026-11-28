import {spawn} from 'node:child_process';
import {dirname} from 'node:path';
import {homedir} from 'node:os';
export class RPC {
 constructor(command,args=[],{env=process.env,onUpdate=()=>{},timeout=240000}={}){
  this.sequence=0;this.pending=new Map();this.onUpdate=onUpdate;this.timeout=timeout;
  env={...env,PATH:[dirname(process.execPath),homedir()+'/.local/bin','/opt/homebrew/bin','/usr/local/bin',env.PATH||'/usr/bin:/bin'].join(':')};
  this.child=spawn(command,args,{env,stdio:['pipe','pipe','pipe']});let buffer='';
  this.child.stderr.resume();this.child.stdin.on('error',()=>{});
  this.child.stdout.setEncoding('utf8');this.child.stdout.on('data',chunk=>{
   buffer+=chunk;if(buffer.length>4e6){this.close();return;}
   let i;while((i=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,i);buffer=buffer.slice(i+1);let m;try{m=JSON.parse(line);}catch{continue;}
    if(m.method&&m.id!==undefined){
     // A summary job has no authority to approve tools or provide editor/filesystem access.
     this.send(m.method==='session/request_permission'?{id:m.id,result:{outcome:{outcome:'cancelled'}}}:{id:m.id,error:{code:-32601,message:'Client capability unavailable'}});
    }else if(m.method){this.onUpdate(m);}
    else {const p=this.pending.get(m.id);if(p){clearTimeout(p.timer);this.pending.delete(m.id);m.error?p.reject(Error(m.error.message||'RPC failed')):p.resolve(m.result);}}
   }
  });
  this.child.on('error',()=>this.fail(Error('无法启动本机协作进程')));this.child.on('exit',()=>this.fail(Error('协作进程已退出')));
 }
 send(m){this.child.stdin.write(JSON.stringify({jsonrpc:'2.0',...m})+'\n');}
 call(method,params={}){return new Promise((resolve,reject)=>{const id=++this.sequence;const timer=setTimeout(()=>{this.pending.delete(id);reject(Error(`${method} 超时`));},this.timeout);this.pending.set(id,{resolve,reject,timer});this.send({id,method,params});});}
 fail(e){for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(e);}this.pending.clear();}
 close(){this.fail(Error('连接关闭'));this.child.kill('SIGTERM');const child=this.child;setTimeout(()=>{if(child.exitCode===null)child.kill('SIGKILL');},2000).unref();}
}
