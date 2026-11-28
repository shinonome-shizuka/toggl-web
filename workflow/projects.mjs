// Folder labels may contain '/', so hierarchy comes exclusively from parent IDs.
export function projectTree(projects,folders){
 const byId=new Map(folders.map(f=>[f.id,f]));
 const visible=f=>{const seen=new Set();while(f){if(f.hidden||seen.has(f.id))return false;seen.add(f.id);f=byId.get(f.parentId);}return true;};
 const nodes=new Map(folders.filter(visible).map(f=>[f.id,{id:f.id,name:f.name,kind:'folder',children:[],rank:f.rank||0}]));
 const roots=[];for(const f of folders){const node=nodes.get(f.id);if(!node)continue;(nodes.get(f.parentId)?.children||roots).push(node);}
 for(const p of projects.filter(p=>p.status==='active')){
  const matches=folders.filter(f=>f.path===p.folder);if(matches.length>1)throw Error('OF 文件夹路径重名，无法确定项目归属：'+p.folder);
  if(matches.length&&!nodes.has(matches[0].id))continue;
  if(p.folder&&!matches.length)throw Error('OF 项目文件夹未找到：'+p.folder);
  const list=(matches.length?nodes.get(matches[0].id).children:roots);
  list.push({id:p.id,name:p.name,kind:'project',children:[]});
 }
 const tidy=items=>items.filter(n=>n.kind==='project'||(n.children=tidy(n.children)).length).sort((a,b)=>a.kind===b.kind?(a.kind==='folder'?a.rank-b.rank:0):(a.kind==='folder'?-1:1));
 return tidy(roots);
}
