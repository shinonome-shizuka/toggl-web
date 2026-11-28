import {presentCard} from './presentation.mjs';
import {spawn} from 'node:child_process';
import {homedir} from 'node:os';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
export function formatCard(r){const c=presentCard(r.card);return [r.entry.description||c.workingOn,c.nextStep?'下一步：'+c.nextStep:'尚未留下具体下一步',...c.confirmed.slice(0,3).map(x=>'• '+x),...c.uncertain.slice(0,2).map(x=>'待确认：'+x)].join('\n').replace(/MEDIA:/gi,'MEDIA：').replace(/\[\[/g,'［［').slice(0,3000);}
export async function sendTelegram(text,target,{binary=join(homedir(),'.local/bin/hermes')}={}){
 if(target?.platform!=='telegram'||!/^-[0-9]+$/.test(String(target.chat_id))||!Number.isSafeInteger(target.message_thread_id)||target.message_thread_id<=0)throw Error('Telegram 群组或话题未配置');
 const address=`telegram:${target.chat_id}:${target.message_thread_id}`;
 return new Promise((resolve,reject)=>{
  const child=spawn(binary,['send','--to',address,'--json','--file','-'],{stdio:['pipe','pipe','pipe'],env:{...process.env,PATH:`${homedir()}/.local/bin:/opt/homebrew/bin:/usr/local/bin:${process.env.PATH||'/usr/bin:/bin'}`}});let output='';
  const timer=setTimeout(()=>{child.kill();reject(Error('通知发送结果待核对'));},60000);
  child.on('error',e=>{clearTimeout(timer);reject(e);});child.stdin.on('error',()=>{});child.stderr.resume();child.stdout.on('data',x=>{output+=x;if(output.length>100000){child.kill();reject(Error('通知返回异常'));}});
  child.on('close',code=>{clearTimeout(timer);try{const result=JSON.parse(output);if(code!==0||!result.success||!result.message_id)throw Error('通知未取得发送回执');resolve({messageId:String(result.message_id),target});}catch(e){reject(e);}});child.stdin.end(text);
 });
}
export async function deliverCard(r,store,{send=sendTelegram}={}){
 if(r.delivery)return; // Persist intent before sending: never blindly duplicate an uncertain send.
 let target;try{target=JSON.parse(await readFile(join(store.dir,'telegram.json'),'utf8'));}catch{r.delivery={status:'unconfigured'};await store.save();return;}
 r.delivery={status:'pending',target,at:new Date().toISOString()};await store.save();
 try{const receipt=await send(formatCard(r),target);r.delivery={status:'sent',...receipt};}
 catch(e){r.delivery={...r.delivery,status:'uncertain',error:e.message};}
 await store.save();
}
