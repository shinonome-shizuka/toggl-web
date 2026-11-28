import {execFile} from 'node:child_process';import {promisify} from 'node:util';
import {mkdir,readdir,stat,chmod,readFile} from 'node:fs/promises';import {join} from 'node:path';
const exec=promisify(execFile);
export async function captureScreens(r,root,{run}={}){
 const requestedAt=new Date().toISOString(),dir=join(root,'screenshots',r.id);
 try{
  await mkdir(dir,{recursive:true,mode:0o700});
  if(run)await run(join(dir,'display.jpg'));else await exec('/usr/sbin/screencapture',['-x','-t','jpg',join(dir,'display.jpg')],{timeout:10000});
  const files=[];for(const name of (await readdir(dir)).filter(x=>x.endsWith('.jpg')).sort()){
   const path=join(dir,name),info=await stat(path);if(!info.size)continue;await chmod(path,0o600);files.push({path,mimeType:'image/jpeg',bytes:info.size});
  }
  if(!files.length)throw Error('没有取得屏幕图像');
  return {status:'captured',requestedAt,capturedAt:new Date().toISOString(),files};
 }catch{return {status:'failed',requestedAt,error:'未取得暂停截图，请检查 macOS 屏幕录制权限；停表不受影响',files:[]};}
}
export async function screenBlocks(screen,{imageSupported=true,read=readFile}={}){
 const files=screen?.files||[];if(!files.length)return {blocks:[],warnings:screen?.error?[screen.error]:[]};
 if(!imageSupported)return {blocks:[],warnings:['Hermes 当前接口不支持图片输入，本次仅整理文字上下文']};
 const blocks=[],warnings=[];let total=0;
 for(const file of files){try{
  const bytes=await read(file.path);total+=bytes.length;if(total>16*1024*1024){warnings.push('暂停截图总大小超过 16 MB，部分显示器未传入');break;}
  blocks.push({type:'image',mimeType:file.mimeType,data:bytes.toString('base64')});
 }catch{warnings.push('一张暂停截图无法读取');}}
 return {blocks,warnings};
}
