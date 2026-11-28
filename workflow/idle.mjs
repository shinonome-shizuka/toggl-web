// cli-spinners / bouncingBar, MIT, Sindre Sorhus. See licenses/cli-spinners.txt.
// Fixed six-character ASCII width avoids status-item movement; slower for idle.
export const frames=['[    ]','[=   ]','[==  ]','[=== ]','[====]','[ ===]','[  ==]','[   =]','[    ]','[   =]','[  ==]','[ ===]','[====]','[=== ]','[==  ]','[=   ]'];
export function idleFrame(now=Date.now()){return frames[Math.floor(now/200)%frames.length];}
