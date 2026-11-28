import {needsRecognition} from './pending.mjs';
import {idleFrame} from './idle.mjs';
export const animations = {
  running: ['[>   ]','[ >  ]','[  > ]','[   >]'],
  preparing: ['[|   ]','[/   ]','[-   ]','[\\   ]'],
  paused: ['[||  ]','[ || ]','[  ||]','[ || ]'],
  pending: ['[?   ]','[ ?  ]','[  ? ]','[   ?]'],
  offline: ['[!  !]','[ !! ]','[!  !]','[ !! ]'],
};
export const labels = {idle:'待机',running:'正在计时',preparing:'正在整理恢复卡',paused:'已暂停，等待恢复',pending:'插入事件待补认',offline:'未同步，请检查连接'};
export function statusKind({entry,offline,flow,error}) {
  if (offline || error || flow?.lastError) return 'offline';
  if (flow?.busy || flow?.handoffBusy || flow?.records.some(r=>!r.resumedAt && ['pending','running'].includes(r.ai))) return 'preparing';
  if (entry) return 'running';
  if (flow?.records.some(r=>!r.resumedAt)) return 'paused';
  if (flow?.records.some(needsRecognition)) return 'pending';
  return 'idle';
}
export function statusFrame(kind,now=Date.now()) {
  const sequence=animations[kind];
  return sequence ? sequence[Math.floor(now/200)%sequence.length] : idleFrame(now);
}
