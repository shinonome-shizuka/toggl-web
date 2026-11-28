import {needsAttention} from '../workflow/pending.mjs';
import {animations,statusKind,statusFrame,labels as statusLabels} from '../workflow/status.mjs';
import {test} from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFile} from 'node:fs/promises';import {frames,idleFrame} from '../workflow/idle.mjs';
async function fixture(){let source=await readFile(new URL('../menu_bar.mjs',import.meta.url),'utf8');source=source.replace(/^import .*;\n/gm,'').replaceAll('import.meta.url',"'file:///tmp/menu.mjs'");source=source.slice(0,source.lastIndexOf('main().catch'));const output={};let created=0;
 const tray={on(){},async start(){},async setTrayTitle(v){output.title=v;},async setProjectColor(){},async setTooltip(){},async setMenu(v){output.menu=v;},async rename(){},destroy(){throw Error('idle must not destroy tray');}};
 const context={needsAttention,statusKind,statusFrame,statusLabels,idleFrame,process:{env:{},on(){}},dirname:()=>'/tmp',join:(...v)=>v.join('/'),fileURLToPath:x=>x,readFile:async()=> 'api_url: "http://fixture"\napi_token: "fixture"',createTray:()=>{created++;return tray;},startWorkflow:async()=>({flow:{records:[],busy:false},panel:{url:'local'}}),setInterval:()=>0,clearInterval(){},console,Intl,Date};
 vm.createContext(context);vm.runInContext(source+`;globalThis.api={renderTray,main,set:(state)=>{currentEntry=state.entry||null;offline=!!state.offline;workflow={flow:{records:state.records||[],busy:false}};renderedMenu=null;},stubReads:()=>{fetchCurrent=async()=>null;fetchTodayEntries=async()=>[];}}`,context);
 return {api:context.api,tray,output,get created(){return created;}};
}
test('idle creates a persistent native status item without current timer',async()=>{const f=await fixture();f.api.stubReads();await f.api.main();assert.equal(f.created,1);assert.ok(frames.includes(f.output.title));assert.ok(f.output.menu.some(x=>x.id==='recovery'));});
test('explicit pending and offline states take precedence over animation',async()=>{const f=await fixture();f.api.set({records:[{id:'p',entry:{description:'A'},interruption:{status:'pending'}}]});await f.api.renderTray(f.tray);assert.ok(animations.paused.includes(f.output.title));f.api.set({records:[{id:'p',resumedAt:'yes',entry:{},interruption:{status:'pending'}}]});await f.api.renderTray(f.tray);assert.ok(animations.pending.includes(f.output.title));f.api.set({offline:true});await f.api.renderTray(f.tray);assert.ok(animations.offline.includes(f.output.title));});
test('idle animation is ASCII, fixed width and changes frames without network',()=>{assert.ok(frames.every(f=>/^[\x20-\x7e]{6}$/.test(f)));assert.notEqual(idleFrame(0),idleFrame(200));assert.equal(idleFrame(3200),idleFrame(0));});

test('all state animations are distinct fixed-width ASCII and state priority is explicit',()=>{
 for(const [kind,seq] of Object.entries(animations)) {
  assert.ok(seq.every(frame=>/^[\x20-\x7e]{6}$/.test(frame)));
  assert.notEqual(statusFrame(kind,0),statusFrame(kind,200));
 }
 assert.equal(new Set(Object.values(animations).map(seq=>seq[0])).size,5);
 assert.equal(statusKind({entry:{},offline:true}),'offline');
 assert.equal(statusKind({entry:{},flow:{records:[],busy:true}}),'preparing');
 assert.equal(statusKind({entry:{},flow:{records:[]}}),'running');
 assert.equal(statusKind({flow:{records:[]}}),'idle');
});

test('AI preparation uses persisted string state until the card is ready',()=>{ assert.equal(statusKind({flow:{records:[{ai:'running'}]}}),'preparing'); assert.equal(statusKind({flow:{records:[{ai:'ready'}]}}),'paused'); });

 test('completed and partially saved recognitions agree with the report',()=>{
 const done={resumedAt:'yes',interruption:{status:'pending'},handoff:{finished:true}};
 assert.equal(statusKind({flow:{records:[done]}}),'idle');
 assert.equal(statusKind({flow:{records:[{...done,handoff:{identified:true},interruption:{status:'identified'}}]}}),'pending');
 });

test('recovery menu disables empty and completed history, enables unfinished work',async()=>{
 const f=await fixture();
 for(const [records,enabled] of [
 [[],false],
 [[{id:'done',entry:{},resumedAt:'yes',handoff:{finished:true},interruption:{status:'pending'}}],false],
 [[{id:'paused',entry:{},interruption:{status:'pending'}}],true],
 [[{id:'skipped',entry:{},resumedAt:'yes',interruption:{status:'pending'}}],true],
 [[{id:'partial',entry:{},resumedAt:'yes',handoff:{identified:true},interruption:{status:'identified'}}],true]
 ]) { f.api.set({records});await f.api.renderTray(f.tray);assert.equal(f.output.menu.find(x=>x.id==='recovery').enabled,enabled); }
});
