// Human work content only. Legacy cards often contain database diagnostics; never present those as progress.
const technical=/\b(?:completed|ofStatus|projectStatus|tagNames|syncStatus|attachmentCount|childrenCount|persisted-app-database|omnifocus-sqlite|snapshot|entry|duration|task_id|project_id)\b|(?:来源|动作快照|状态标签|所属项目|本次计时|无附件|无子任务)|\b\d{4}-\d{2}-\d{2}T\d|\bid\s*[:=： ]|\b[A-Za-z0-9_-]{11}\b/;
function sentence(value,max=100){if(typeof value!=='string'||technical.test(value))return '';return value.trim().replace(/\s+/g,' ').slice(0,max);}
export function presentCard(card){
 if(!card)return null;
 const rows=key=>[...new Set((card[key]||[]).map(v=>sentence(v)).filter(Boolean))].slice(0,key==='confirmed'?3:2);
 return {nextStep:sentence(card.nextStep,120),confirmed:rows('confirmed'),uncertain:rows('uncertain')};
}
