import {readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {RPC} from './rpc.mjs';
const exec=promisify(execFile),home=homedir();
export function timeClient(base,token){return async(route,method='GET',body)=>{
 const response=await fetch(base.replace(/\/$/,'')+'/api/v9'+route,{method,headers:{Authorization:'Basic '+Buffer.from(token+':api_token').toString('base64'),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)});
 if(!response.ok){const e=Error('计时服务 HTTP '+response.status);e.rejected=[400,401,403,404,405,422,429].includes(response.status);throw e;}
 const raw=await response.text();return raw?JSON.parse(raw):null;
};}
export async function linkClient(method='GET',body){
 const c=JSON.parse(await readFile(process.env.OF_LINK_CONFIG||`${home}/.local/state/omnitoggl-links/config.json`,'utf8'));
 const response=await fetch(`http://127.0.0.1:${c.port}/links`,{method,headers:{Authorization:'Bearer '+c.token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw Error('OF 计时关联服务 HTTP '+response.status);return response.json();
}
export function owner(mapping,entry){return mapping.links.find(l=>String(l.entry_id)===String(entry.id)&&String(l.workspace_id)===String(entry.workspace_id||entry.wid))?.task_id||null;}
export async function ofTool(name,args){
 const rpc=new RPC('/bin/bash',[process.env.OF_MCP_RUN||`${home}/dev/omnifocus-sync-mcp-fork/scripts/run.sh`],{timeout:45000});
 try{
  await rpc.call('initialize',{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'toggl-workflow',version:'1'}});rpc.send({method:'notifications/initialized'});
  const result=await rpc.call('tools/call',{name,arguments:args});
  const text=(result.content||[]).filter(x=>x.type==='text').map(x=>x.text).join('\n');let data;try{data=JSON.parse(text);}catch{throw Error('OF 返回格式无效');}
  if(result.isError||data.error||data.ok===false)throw Error('OF 操作未确认：'+(typeof data.error==='string'?data.error:'请检查任务状态'));return data;
 }finally{rpc.close();}
}
export async function readAction(id){
 const data=await ofTool('of_get_task',{id});const task=data.task||data;
 if(task.id!==id)throw Error('OF Action 不存在或身份不一致');return task;
}
export async function capture(actionId,entry){
 const snapshot={capturedAt:new Date().toISOString(),entry:{description:entry.description,start:entry.start},notes:[],missing:[]};
 if(!actionId){snapshot.missing.push('此计时尚无独立 OF ID 关联，不能按标题推断');return snapshot;}
 const task=await readAction(actionId);snapshot.action=task;
 let projectId=task.isProject?task.id:null,parentId=task.parentId;const seen=new Set([actionId]);
 for(let i=0;parentId&&i<12&&!seen.has(parentId);i++){
  seen.add(parentId);const parent=await readAction(parentId);if(parent.isProject){projectId=parent.id;snapshot.project={id:parent.id,name:parent.name,note:parent.note};break;}parentId=parent.parentId;
 }
 const code=`const id=${JSON.stringify(actionId)},pid=${JSON.stringify(projectId)};const files=new Map();for(const f of app.vault.getMarkdownFiles()){const m=app.metadataCache.getFileCache(f)?.frontmatter||{};if([].concat(m.omnifocus_task_ids||[]).includes(id)||(pid&&[].concat(m.omnifocus_project_ids||[]).includes(pid))){files.set(f.path,f);for(const ref of [].concat(m.context_notes||[])){const name=String(ref).replace(/^\\[\\[|\\]\\]$/g,'').split('|')[0];const r=app.metadataCache.getFirstLinkpathDest(name,f.path);if(r)files.set(r.path,r);}}}const notes=[];let left=60000;for(const f of [...files.values()].slice(0,12)){const editor=app.workspace.getLeavesOfType('markdown').find(l=>l.view.file?.path===f.path)?.view.editor;const text=editor?editor.getValue():await app.vault.read(f);const content=text.slice(0,Math.min(16000,left));left-=content.length;notes.push({path:f.path,text:content,truncated:content.length<text.length,capturedAt:new Date().toISOString(),source:editor?'open-editor':'vault'});}console.log(JSON.stringify({notes,total:files.size}));`;
 try{
  const {stdout}=await exec(process.env.OBSIDIAN_BIN||'/usr/local/bin/obsidian',[`vault=${process.env.OBSIDIAN_VAULT||'Writers.Hive.Mind'}`,'eval','code='+code],{timeout:20000,maxBuffer:1024*1024});
  const line=stdout.split('\n').find(x=>x.startsWith('{'));if(!line)throw Error('未返回笔记快照');const result=JSON.parse(line);snapshot.notes=result.notes;if(result.total>12)snapshot.missing.push('关联笔记超过12份，仅采集前12份');
 }catch(e){snapshot.missing.push('Obsidian 上下文未采集：'+e.message.slice(0,120));}
 if(!snapshot.notes.length)snapshot.missing.push('未采集到已绑定笔记；不能声称工作现场完整');
 return snapshot;
}
