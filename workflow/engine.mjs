import {randomUUID} from 'node:crypto';
import {owner} from './integrations.mjs';
export class Workflow {
 constructor({store,api,links,readAction,capture,hermes,ofTool,captureScreens}){Object.assign(this,{store,api,links,readAction,capture,hermes,ofTool,captureScreens});this.busy=false;this.jobs=new Set();}
 get records(){return this.store.data.records;}
 async exclusive(fn){if(this.busy)throw Error('操作处理中');this.busy=true;try{return await fn();}finally{this.busy=false;}}
 async recover(){for(const r of this.records){if(['pending','running'].includes(r.ai)){r.ai='failed';r.aiError='上次整理中断，可基于已保存现场重试';}}await this.store.save();}
 async pause(){return this.exclusive(async()=>{
  const entry=await this.api('/me/time_entries/current');if(!entry)throw Error('没有运行中的计时');
  const existing=this.records.find(r=>String(r.entry.id)===String(entry.id)&&String(r.entry.workspace_id)===String(entry.workspace_id)&&!r.resumedAt);if(existing)return existing;
  const r={id:randomUUID(),entry,pausedAt:new Date().toISOString(),stop:'pending',ai:'pending',interruption:{status:'pending'}};this.records.push(r);await this.store.save();
  const screen=this.captureScreens?Promise.resolve().then(()=>this.captureScreens(r,this.store.dir)).catch(()=>({status:'failed',error:'暂停截图失败',files:[]})):Promise.resolve(null);
  // Stop is independent of OF/Obsidian availability and model latency.
  try{await this.stop(r);}catch(e){r.stopError=e.message;await this.store.save();}
  void this.prepare(r,screen).catch(()=>{});return r;
 });}
 async stop(r){
  if(r.stop==='confirmed')return;
  const current=await this.api('/me/time_entries/current');
  if(current&&String(current.id)===String(r.entry.id)&&String(current.workspace_id)===String(r.entry.workspace_id))await this.api(`/workspaces/${r.entry.workspace_id}/time_entries/${r.entry.id}/stop`,'PATCH');
  const entry=(await this.api('/me/time_entries?since=0')).find(e=>String(e.id)===String(r.entry.id)&&String(e.workspace_id)===String(r.entry.workspace_id));
  if(!entry||entry.duration<0||!entry.stop)throw Error('原计时停止结果尚未确认');
  r.stop='confirmed';r.stoppedAt=entry.stop;delete r.stopError;await this.store.save();
 }
 async prepare(r,screen){
  try{r.actionId=owner(await this.links(),r.entry);r.snapshot=await this.capture(r.actionId,r.entry);}
  catch(e){r.snapshot={entry:{description:r.entry.description},missing:[e.message],notes:[]};}
  if(screen)r.screenshots=await screen;
  await this.store.save();return this.organize(r);
 }
 async organize(r){
  if(this.jobs.has(r.id))return;this.jobs.add(r.id);r.ai='running';await this.store.save();
  try{const result=await this.hermes({pausedAt:r.pausedAt,...r.snapshot,screenshots:r.screenshots},{cwd:this.store.dir,onSession:async id=>{r.hermesSessionId=id;await this.store.save();}});r.card=result.card;r.imagesSent=result.imagesSent||0;r.contextWarning=result.imageWarnings?.join('；')||r.screenshots?.error||'';r.ai='ready';delete r.aiError;}
  catch(e){r.ai='failed';r.aiError=e.message;}
  finally{this.jobs.delete(r.id);await this.store.save();}
  if(r.ai==='ready'&&this.deliver)await this.deliver(r);
 }
 async resume(r){return this.exclusive(async()=>{
  if(r.resumedAt)return r;
  await this.stop(r);
  if(r.actionId===undefined){r.actionId=owner(await this.links(),r.entry);await this.store.save();}
  if(r.actionId){const task=await this.readAction(r.actionId);if(task.completed||task.dropped)throw Error('OF Action 已完成或丢弃，不能恢复');}
  const current=await this.api('/me/time_entries/current');
  if(current&&!r.resumeRequest)throw Error('另有计时正在运行，未抢占');
  const payload={workspace_id:r.entry.workspace_id,project_id:r.entry.project_id||null,description:r.entry.description||'',start:r.handoff?.boundary||new Date(Math.floor(Date.now()/1000)*1000).toISOString(),duration:-1,created_with:'toggl-menu-resume'};
  const entry=await this.createEntry(r,'resumeRequest',payload,r.actionId);
  const actual=await this.api('/me/time_entries/current');if(!actual||actual.id!==entry.id)throw Error('恢复计时未确认，保留请求供核对');
  r.resumedAt=entry.start;r.resumeEntry=entry;await this.store.save();return r;
 });}
 async continueLatest(){
  if(this.busy||this.handoffBusy)throw Error('操作处理中');
  let r=this.store.data.quickResume;
  if(!r||r.resumedAt){
   if(await this.api('/me/time_entries/current'))throw Error('另有计时正在运行，未抢占');
   const entries=await this.api('/me/time_entries?since=0');
   const entry=entries.filter(e=>!e.deleted_at&&!e.server_deleted_at&&e.duration>=0&&Number.isFinite(Date.parse(e.stop)))
    .sort((a,b)=>Date.parse(b.stop)-Date.parse(a.stop)||Number(b.id)-Number(a.id))[0];
   if(!entry)throw Error('没有可继续的历史计时');
   r={id:randomUUID(),entry,stop:'confirmed',stoppedAt:entry.stop,actionId:owner(await this.links(),entry)};
   this.store.data.quickResume=r;await this.store.save();
  }
  return this.resume(r);
 }
 async handoff(r,input){
  if(this.handoffBusy||this.busy)throw Error('操作处理中');this.handoffBusy=true;
  try{
   if(input.skip){
    if(input.description?.trim())r.draft={description:input.description.trim()};
    if(!r.handoff?.finished)r.interruption.status='pending';
    await this.store.save();await this.resume(r);return r;
   }
   input={...input,description:input.description?.trim()||(input.kind==='break'?'休息':'')};
   if(r.handoff?.finished){await this.resume(r);return r;}
   if(r.handoff&&input.description?.trim()!==r.handoff.input.description.trim())throw Error('事件已开始保存，请沿用已保存的描述重试');
   if(!r.handoff){
    if(!['new','break'].includes(input.kind||'new'))throw Error('请选择完成了一件事或休息');
    if(!input.description?.trim())throw Error('先写下刚才发生了什么');
    if((input.kind||'new')==='new'&&!input.project)throw Error('请选择事件所属项目，或明确选择收件箱');
    const boundary=r.resumedAt||new Date(Math.floor(Date.now()/1000)*1000).toISOString();
    r.handoff={boundary,input:{description:input.description.trim(),kind:input.kind||'new',taskId:input.taskId,project:input.project,completed:true},time:['new','break'].includes(input.kind||'new')?{start:r.stoppedAt,end:boundary,acknowledgeUnknownHistory:input.acknowledgeUnknownHistory}:null};
    await this.store.save();
   }
   const h=r.handoff;
   if(h.time&&input.acknowledgeUnknownHistory){h.time.acknowledgeUnknownHistory=true;await this.store.save();}
   if(!h.identified){await this.identify(r,h.input);h.identified=true;await this.store.save();}
   // Verify and record the completed interruption before restarting the original task.
   if(h.time&&!h.timed){await this.backfill(r,h.time);h.timed=true;await this.store.save();}
   if(!h.finished){h.finished=true;await this.store.save();}
   await this.resume(r);return r;
  }finally{this.handoffBusy=false;}
 }
 async createEntry(holder,key,payload,actionId){
  let pending=holder[key];
  if(!pending){pending=holder[key]={payload,actionId,attempted:false};await this.store.save();}
  if(!pending.entry){
   if(pending.attempted){
    const entries=await this.api('/me/time_entries?since=0');const p=pending.payload;
    const matches=entries.filter(e=>String(e.workspace_id)===String(p.workspace_id)&&Date.parse(e.start)===Date.parse(p.start)&&e.description===p.description&&String(e.project_id||'')===String(p.project_id||'')&&(p.duration<0||(e.duration===p.duration&&Date.parse(e.stop)===Date.parse(p.stop))));
    if(matches.length!==1)throw Error('创建结果不确定，未重复创建，请核对计时服务');pending.entry=matches[0];
   }else{
    pending.attempted=true;await this.store.save();
    try{pending.entry=await this.api(`/workspaces/${pending.payload.workspace_id}/time_entries`,'POST',pending.payload);}catch(e){if(e.rejected){delete holder[key];await this.store.save();}throw e;}
   }
   if(!pending.entry?.id)throw Error('创建未返回记录 ID');await this.store.save();
  }
  if(pending.actionId){
   await this.links('POST',{workspace_id:pending.payload.workspace_id,entry_id:pending.entry.id,task_id:pending.actionId});
   if(owner(await this.links(),pending.entry)!==pending.actionId)throw Error('OF 计时关联未确认');
  }
  pending.confirmed=true;await this.store.save();return pending.entry;
 }
 async identify(r,{description,kind,taskId,project,completed=false}){return this.exclusive(async()=>{
  if(r.interruption.request)throw Error('已提交补记，不能覆盖归属');
  if(!description?.trim()||!['task','break','unassigned','new'].includes(kind))throw Error('请填写事件描述和类型');
  let task;const createdHere=kind==='new';
  if(kind==='new'){
   if(r.newTaskId)taskId=r.newTaskId;
   else{
    if(r.createIntent)throw Error('创建结果待核对；请选用已创建的 OF Action，不重复创建');
    if(project&&project!=='__inbox__'){
     const result=await this.ofTool('of_list_projects',{});
     if(!result.projects?.some(p=>p.id===project&&p.status==='active'))throw Error('所选项目不可用，请重新选择');
    }
    r.createIntent={name:description.trim(),project,at:new Date().toISOString()};await this.store.save();
    const result=await this.ofTool('of_add_task',{name:description.trim(),...(project&&project!=='__inbox__'?{project}:{}),note:`插入事件补认；暂停记录 ${r.id}`} );
    if(!result.id)throw Error('未取得新动作 ID');taskId=r.newTaskId=result.id;await this.store.save();
   }
   kind='task';
  }
  if(kind==='task'){task=await this.readAction(taskId);if(task.id!==taskId)throw Error('OF Action ID 不一致');}
  if(createdHere&&completed){
   if(!task.completed){
    if(r.completionIntent)throw Error('事件完成状态尚未确认，保留已创建动作等待核对');
    r.completionIntent={id:taskId,at:new Date().toISOString()};await this.store.save();
    let failure;try{await this.ofTool('of_complete_task',{id:taskId});}catch(e){failure=e;}
    task=await this.readAction(taskId);
    if(!task.completed)throw failure||Error('事件 Action 完成状态尚未确认');
   }
   r.eventCompleted=true;
  }
  r.interruption={status:kind==='unassigned'?'pending':'identified',description:description.trim(),kind,taskId:task?.id,taskName:task?.name,completed:!!task?.completed};await this.store.save();return r;
 });}
 async backfill(r,{start,end,acknowledgeUnknownHistory=false}){return this.exclusive(async()=>{
  const x=r.interruption;if(x.entry)return x.entry;
  if(!['task','break'].includes(x.kind))throw Error('先关联一个已核实的 OF Action');
  if(!r.resumedAt&&!r.handoff)throw Error('请先进入交接界面');
  if(!x.request){
   const a=Date.parse(start),b=Date.parse(end);if(!Number.isFinite(a)||!Number.isFinite(b)||a<Date.parse(r.stoppedAt)||b>Date.parse(r.resumedAt||new Date().toISOString())||b-a<1000)throw Error('区间须在停表至恢复之间，至少一秒');
   const entries=await this.api('/me/time_entries?since=0');
   const current=await this.api('/me/time_entries/current');
   const unresolved=entries.filter(e=>!e.deleted_at&&!e.server_deleted_at&&e.duration<0&&e.id!==current?.id&&Date.parse(e.start)<a);
   if(unresolved.length&&!acknowledgeUnknownHistory)throw Error('历史记录 '+unresolved.map(e=>e.id).join(', ')+' 缺少结束时间，无法核实是否重叠；请勾选明确确认区间，或先在计时服务修正旧记录');
   if(entries.some(e=>!e.deleted_at&&!e.server_deleted_at&&Date.parse(e.start)<b&&(e.duration<0?(e.id===current?.id||Date.parse(e.start)>=a):Date.parse(e.stop)>a)))throw Error('与已有计时重叠，未补记');
   x.unresolvedHistoryIds=unresolved.map(e=>e.id);x.acknowledgedUnknownHistory=!!acknowledgeUnknownHistory;
  }
  const payload=x.request?.payload||{workspace_id:r.entry.workspace_id,description:x.description,start:new Date(start).toISOString(),stop:new Date(end).toISOString(),duration:Math.floor((Date.parse(end)-Date.parse(start))/1000),created_with:'toggl-menu-interruption'};
  const entry=await this.createEntry(x,'request',x.request?.payload||payload,x.taskId);x.entry=entry;x.rangeSource='user-confirmed';await this.store.save();return entry;
 });}
}
