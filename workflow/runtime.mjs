import {homedir} from 'node:os';
import {mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {openStore} from './store.mjs';
import {Workflow} from './engine.mjs';
import {timeClient,linkClient,readAction,capture,ofTool} from './integrations.mjs';
import {recoveryCard} from './hermes.mjs';
import {captureScreens} from './screen.mjs';
import {deliverCard} from './telegram.mjs';
export async function startWorkflow(base,token,{onChange}={}){
 const dir=process.env.TOGGL_WORKFLOW_STATE||join(homedir(),'.local/state/toggl-menu-workflow');await mkdir(dir,{recursive:true,mode:0o700});
 const lock=join(dir,'instance.lock');
 try{await writeFile(lock,String(process.pid),{flag:'wx',mode:0o600});}
 catch(e){if(e.code!=='EEXIST')throw e;const pid=Number(await readFile(lock,'utf8'));if(!pid)throw Error('暂停状态锁无有效 PID，请核对');let alive=true;try{process.kill(pid,0);}catch(e){if(e.code==='ESRCH')alive=false;else throw e;}if(alive)throw Error('另一个菜单栏实例正在管理暂停记录');await rm(lock);await writeFile(lock,String(process.pid),{flag:'wx',mode:0o600});}
 const release=()=>{void rm(lock,{force:true});};process.once('exit',()=>{try{if(readSync(lock,'utf8')===String(process.pid))requireSyncUnlink(lock);}catch{}});
 try{
  const store=await openStore(dir);const flow=new Workflow({store,api:timeClient(base,token),links:linkClient,readAction,capture,hermes:recoveryCard,ofTool,captureScreens});await flow.recover();
  flow.deliver = r => deliverCard(r,store);
  return {flow,close:async()=>{await rm(lock,{force:true});}};
 }catch(e){release();throw e;}
}
import {unlinkSync as requireSyncUnlink,readFileSync as readSync} from 'node:fs';
