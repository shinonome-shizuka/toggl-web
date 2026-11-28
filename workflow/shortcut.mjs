import {needsRecognition} from './pending.mjs';
// Both the menu and the global shortcut reuse the persisted pause workflow.
export async function interruptShortcut(flow,open){
 if(flow.busy||flow.handoffBusy||flow.shortcutBusy)return;
 flow.shortcutBusy=true;
 try{
  const pending=flow.records.slice().reverse().find(r=>!r.resumedAt);
  if(pending){open(pending.id);return;}
  if(flow.store?.data.quickResume&&!flow.store.data.quickResume.resumedAt){await flow.continueLatest();return;}
  if(await flow.api('/me/time_entries/current')){await flow.pause();return;}
  const recognition=flow.records.slice().reverse().find(needsRecognition);
  if(recognition)open(recognition.id);else await flow.continueLatest();
 }finally{flow.shortcutBusy=false;}
}
