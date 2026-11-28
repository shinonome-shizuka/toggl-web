import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
export async function openStore(dir){
 await mkdir(dir,{recursive:true,mode:0o700});const path=join(dir,'checkpoints.json');
 let data;try{data=JSON.parse(await readFile(path,'utf8'));if(data.version!==1||!Array.isArray(data.records))throw Error('暂停记录格式无效');}catch(e){if(e.code!=='ENOENT')throw e;data={version:1,records:[]};}
 let queue=Promise.resolve();return {data,dir,save(){const content=JSON.stringify(data);const next=queue.then(async()=>{await writeFile(path+'.tmp',content,{mode:0o600});await rename(path+'.tmp',path);});queue=next.catch(()=>{});return next;}};
}
