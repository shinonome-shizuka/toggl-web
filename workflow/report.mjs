import {needsAttention} from './pending.mjs';
import {projectTree} from './projects.mjs';
import {presentCard} from './presentation.mjs';
export function reportState(flow){return {busy:!!(flow.busy||flow.handoffBusy),candidates:flow.candidates||[],projects:flow.projects||[],projectTree:flow.projectTree||[],error:flow.lastError||'',records:flow.records.filter(needsAttention).slice().reverse().map(r=>({id:r.id,title:r.entry.description||'未命名工作',stoppedAt:r.stoppedAt||'',resumedAt:r.resumedAt||'',stop:r.stop,ai:r.ai,card:presentCard(r.card),actionId:r.actionId||null,error:r.stopError||r.aiError||r.contextWarning||'',interruption:r.interruption,draft:r.draft||null,handoff:r.handoff||null,notificationError:r.delivery&&r.delivery.status!=='sent'?'Telegram 通知尚未确认':''}))};}
export async function reportAction(flow,input){
 try{const r=flow.records.find(r=>r.id===input.recordId);if(!r)throw Error('找不到暂停记录');
 if(flow.handoffBusy)throw Error('操作处理中');
 switch(input.operation){case 'load-projects': {const [result,folderResult]=await Promise.all([flow.ofTool('of_list_projects',{}),flow.ofTool('of_list_folders',{})]);flow.projectTree=projectTree(result.projects||[],folderResult.folders||[]);flow.projects=(result.projects||[]).filter(p=>p.status==='active').map(p=>({id:p.id,name:p.name}));break;}
 case 'handoff':await flow.handoff(r,input);break;
 case 'skip':await flow.handoff(r,{...input,skip:true});break;
case 'resume':await flow.resume(r);break;case 'retry-ai':void (r.snapshot?flow.organize(r):flow.prepare(r)).catch(()=>{});break;case 'retry-stop':await flow.exclusive(()=>flow.stop(r));break;case 'identify':await flow.identify(r,input);break;case 'backfill':await flow.backfill(r,input);break;default:throw Error('未知操作');}flow.lastError=null;
 }catch(e){flow.lastError=e.message;}
}
