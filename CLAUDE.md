# 接续 — Agent guide
## Menu workflow

The macOS menu is the only new UI host. Do not edit OmniFocus-Context or OF plugin behavior. `workflow/engine.mjs` owns durable checkpoints and confirmed timer mutations; `hermes.mjs` is the ACP client; `integrations.mjs` reuses the existing OF MCP data layer, native writes and Obsidian ID bindings. Keep model output separate from verified state. Preserve request intents on uncertain mutations and do not auto-retry creations. Run `npm test`, compile `native/MenuBar.swift`, and verify the actual service after restart. See `docs/pause-workflow.md`. Never commit config.yml, capabilities, private checkpoints, credentials or personal task snapshots.

Recovery UI: native NSWindow/SwiftUI over private JSONL FIFOs; no HTTP panel/browser. Telegram routes live only in private state telegram.json, require both group and topic, persist intent before send, require message ID before success, never blindly retry uncertain sends.

Handoff contract: menu resume opens report only. Event form always visible. Submit persists interruption first; new completed events use of_add_task then of_complete_task with independent readback, automatic pause-interval backfill, then resume original timer. Skip retains pending + draft. Never complete original or existing selected tasks. Partial failures reuse durable intents and IDs.

New interruption requires explicit active OF project ID or explicit inbox. One description becomes both Action name and Entry description. Swift JSON null is NSNull: lock only when handoff is a dictionary. Run npm run test:native for actual AppKit field-editor binding after native input changes.

Hyper+0 is native RegisterEventHotKey (top-row 0, Control/Option/Shift/Command). Emits interrupt-shortcut into the shared JS workflow. First press pauses, second opens checkpoint without resume. Ignore key repeat and overlapping async requests; report registration failures.

Screen capture runs concurrently with stop through the native helper; never block stop on capture or recapture later on AI retry. Pass actual ACP image blocks after capability check; preserve truthful missing-image warnings. Images stay in private state, never Telegram or git. GUI launchd permissions must be checked separately from host exec. Idle Hyper+0 resumes latest stopped entry only when no pending checkpoint exists, using durable quickResume and preserved mapping.

Event UI exposes new work and break only. Break creates an unlinked time Entry for the same pause interval, no OF mutations. Project menu uses folder IDs/parent IDs/rank; never split folder paths on slash (bilingual folder names contain it). Inbox is an explicit root item. Keep old task-kind support only for existing persisted records/internal compatibility.

菜单栏应用显示名为「接续」。待机、计时、整理中、待恢复、待补认和连接异常均使用固定六字符 ASCII 动画；状态说明放在悬停提示，计时保留任务名和用时。截图权限对应 `.build/接续.app`，由系统授权，未授权时仍可暂停并保留文字上下文。

恢复弹窗只列出未恢复或尚未完成补认的记录，与菜单栏及快捷键复用同一待处理判断。已完成且已恢复的记录保留在历史数据中，不再显示禁用的「已记录」操作卡；部分保存和跳过补记仍可继续处理。

截图权限菜单：原生程序实际截图并成功解码图片后置灰；菜单重建保留本次运行的验证结果。打开菜单时检查权限失效，未确认但系统已授权时用临时截图验证并立即清理，失败则保持可点击。验证命令：`node tests/native-screen.mjs`。

后台原生应用通过 LaunchServices（open -n -g -W）启动，使用仅当前用户可访问的 FIFO 传递 JSONL，避免截图权限被归到 Node。原生程序监测服务 PID 并随其退出。当前使用 ad-hoc 签名，Swift 重编译后可能需在系统设置重新授权；普通服务重启不会重新签名，不能将权限开关开启等同于后台截图成功。
