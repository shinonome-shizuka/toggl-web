import AppKit
import SwiftUI
import Carbon

// Native status item: monospaced text, semantic project color, no decorative icon.
final class MenuBar: NSObject, NSApplicationDelegate, NSMenuDelegate {
    private var status: NSStatusItem!
    private var hotKey: EventHotKeyRef?
    private var hotKeyHandler: EventHandlerRef?
    private var hotKeyDown = false
    private var items: [String: NSMenuItem] = [:]
    private var screenVerified = false
    private var screenProbeRunning = false
    private var input = Data()
    private var report: NSWindow?
    private let reportModel = ReportModel()

    func applicationDidFinishLaunching(_ notification: Notification) {
        status = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        status.button?.font = NSFont.monospacedSystemFont(ofSize: 12, weight: .regular)
        status.button?.imagePosition = .imageLeading
        FileHandle.standardInput.readabilityHandler = { handle in
            let data = handle.availableData
            DispatchQueue.main.async {
                if data.isEmpty { NSApp.terminate(nil); return }
                self.input.append(data)
                while let newline = self.input.firstIndex(of: 10) {
                    let line = self.input[..<newline]
                    self.input.removeSubrange(...newline)
                    self.receive(Data(line))
                }
            }
        }
        registerInterruptKey()
        if let index=CommandLine.arguments.firstIndex(of:"--owner-pid"),index+1 < CommandLine.arguments.count,
           let owner=Int32(CommandLine.arguments[index+1]) {
            Timer.scheduledTimer(withTimeInterval:2,repeats:true) { _ in if kill(owner,0) != 0 { NSApp.terminate(nil) } }
        }
        emit(["event": "ready","pid":ProcessInfo.processInfo.processIdentifier])
    }

    private func registerInterruptKey() {
        var types = [EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed)),
                     EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyReleased))]
        let context=Unmanaged.passUnretained(self).toOpaque()
        let installed=InstallEventHandler(GetApplicationEventTarget(), { _, event, context in
            guard let event=event,let context=context else{return OSStatus(eventNotHandledErr)}
            let owner=Unmanaged<MenuBar>.fromOpaque(context).takeUnretainedValue()
            var key=EventHotKeyID()
            guard GetEventParameter(event,EventParamName(kEventParamDirectObject),EventParamType(typeEventHotKeyID),nil,MemoryLayout<EventHotKeyID>.size,nil,&key)==noErr,
                  key.signature==0x54474C50,key.id==1 else{return OSStatus(eventNotHandledErr)}
            owner.interruptKey(down:GetEventKind(event)==UInt32(kEventHotKeyPressed))
            return noErr
        }, types.count, &types, context, &hotKeyHandler)
        let registered:OSStatus = installed == noErr
          ? RegisterEventHotKey(UInt32(kVK_ANSI_0),UInt32(cmdKey | controlKey | optionKey | shiftKey),EventHotKeyID(signature:0x54474C50,id:1),GetApplicationEventTarget(),0,&hotKey)
          : installed
        emit(["event":"hotkey-status","ok":registered==noErr,"code":registered])
    }

    private func interruptKey(down:Bool) {
        if down { if !hotKeyDown { emit(["event":"click","item":"interrupt-shortcut"]) };hotKeyDown=true }
        else { hotKeyDown=false }
    }

    private func emit(_ value: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: value) else { return }
        FileHandle.standardOutput.write(data + Data([10]))
    }

    private func color(_ value: String) -> NSColor {
        let hex = value.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
        guard hex.count == 6, let rgb = UInt32(hex, radix: 16) else { return .secondaryLabelColor }
        return NSColor(srgbRed: CGFloat((rgb >> 16) & 255) / 255,
                       green: CGFloat((rgb >> 8) & 255) / 255,
                       blue: CGFloat(rgb & 255) / 255, alpha: 1)
    }

    private func dot(_ value: String) -> NSImage {
        let fill = color(value)
        let image = NSImage(size: NSSize(width: 12, height: 18), flipped: false) { _ in
            fill.setFill()
            NSBezierPath(ovalIn: NSRect(x: 2, y: 6, width: 6, height: 6)).fill()
            return true
        }
        image.isTemplate = false
        return image
    }

    private func receive(_ data: Data) {
        guard let command = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let id = command["id"] as? Int, let action = command["action"] as? String else { return }
        switch action {
        case "report":
            reportModel.update(command["state"] as? [String:Any] ?? [:])
            report?.setContentSize(NSSize(width:600,height:reportModel.height))
            if command["present"] as? Bool == true {
                if report == nil {
                    let panel=RecoveryWindow(contentRect:NSRect(x:0,y:0,width:600,height:reportModel.height),styleMask:[.titled,.closable],backing:.buffered,defer:false)
                    panel.title="接续工作"
                    panel.isReleasedWhenClosed=false
                    reportModel.send = { [weak self] value in self?.emit(value) }
                    panel.contentView=NSHostingView(rootView:RecoveryReport(model:reportModel))
                    panel.center();report=panel
                }
                NSApp.activate(ignoringOtherApps:true)
                report?.makeKeyAndOrderFront(nil)
                DispatchQueue.main.async { if let view=self.report?.contentView { self.focusInput(view) } }
            }
        case "capture-screen":
            guard let path=command["path"] as? String else {emit(["id":id,"error":"截图路径缺失"]);return}
            captureScreen(path) { code in self.emit(["id":id,"result":["code":code]]) }
            return
        case "title":
            status.button?.title = command["title"] as? String ?? ""
        case "tooltip":
            status.button?.toolTip = command["title"] as? String
        case "color":
            status.button?.image = dot(command["color"] as? String ?? "")
        case "menu":
            let menu = NSMenu()
            menu.autoenablesItems = false
            menu.delegate = self
            items.removeAll()
            for row in command["items"] as? [[String: Any]] ?? [] {
                if row["type"] as? String == "separator" { menu.addItem(.separator()); continue }
                let item = NSMenuItem(title: row["title"] as? String ?? "", action: #selector(clicked(_:)), keyEquivalent: "")
                if let projectColor = row["projectColor"] as? String { item.image = dot(projectColor) }
                item.target = self
                item.isEnabled = row["enabled"] as? Bool ?? true
                item.representedObject = row["id"] as? String
                if let key = row["id"] as? String { items[key] = item }
                menu.addItem(item)
            }
            status.menu = menu
            updateScreenPermissionItem()
        case "rename":
            if let key = command["item"] as? String { items[key]?.title = command["title"] as? String ?? "" }
        case "quit":
            NSStatusBar.system.removeStatusItem(status)
            NSApp.terminate(nil)
        default:
            emit(["id": id, "error": "Unknown action: \(action)"])
            return
        }
        emit(["id": id])
    }

    private func updateScreenPermissionItem() {
        items["screen-permission"]?.isEnabled = !screenVerified
    }

    private func captureScreen(_ path: String, completion: @escaping (Int32) -> Void) {
        DispatchQueue.global(qos:.userInitiated).async {
            let process=Process()
            process.executableURL=URL(fileURLWithPath:"/usr/sbin/screencapture")
            process.arguments=["-x","-t","jpg",path]
            process.standardOutput=FileHandle.nullDevice;process.standardError=FileHandle.nullDevice
            var code:Int32=1
            do {
                try process.run();process.waitUntilExit()
                if process.terminationStatus == 0, NSImage(contentsOfFile:path) != nil { code=0 }
            } catch { }
            let result=code
            DispatchQueue.main.async {
                self.screenVerified = result == 0
                self.updateScreenPermissionItem()
                completion(result)
            }
        }
    }

    func menuWillOpen(_ menu: NSMenu) {
        // Preflight can revoke a previous success, but cannot establish success itself.
        guard CGPreflightScreenCaptureAccess() else {
            screenVerified=false;updateScreenPermissionItem();return
        }
        guard !screenVerified, !screenProbeRunning else { return }
        screenProbeRunning=true
        let directory=FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        do { try FileManager.default.createDirectory(at:directory,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700]) }
        catch { screenProbeRunning=false;return }
        let path=directory.appendingPathComponent("check.jpg").path
        captureScreen(path) { _ in
            try? FileManager.default.removeItem(at:directory)
            self.screenProbeRunning=false
        }
    }

    @discardableResult private func focusInput(_ view:NSView) -> Bool {
        if let field=view as? NSTextField,field.isEditable,field.isEnabled { return report?.makeFirstResponder(field) ?? false }
        for child in view.subviews { if focusInput(child) { return true } }
        return false
    }

    @objc private func clicked(_ sender: NSMenuItem) {
        if sender.representedObject as? String == "screen-permission" {
            if !CGRequestScreenCaptureAccess(),let url=URL(string:"x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture") { NSWorkspace.shared.open(url) }
            return
        }
        emit(["event": "click", "item": sender.representedObject as? String ?? ""])
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let delegate = MenuBar()
app.delegate = delegate
app.run()

struct RecoveryReport: View {
 @ObservedObject var model: ReportModel
 var record: [String:Any]? { model.records.first(where: { ($0["id"] as? String) == model.selection }) ?? model.records.first }
 func send(_ operation: String, _ extra: [String:Any] = [:]) { guard let r=record else{return}; var v=extra;v["event"]="workflow";v["operation"]=operation;v["recordId"]=r["id"];model.send(v) }
 var body: some View {
 VStack(alignment: .leading, spacing: 20) {
 HStack {
 Text("接续工作").font(.system(size:12,weight:.medium)).foregroundColor(.secondary)
 Spacer()
 if model.records.count > 1 {
 Menu("切换工作") { ForEach(model.records.indices,id: \.self) { i in
 Button(model.records[i]["title"] as? String ?? "工作") { model.selection=model.records[i]["id"] as? String ?? "" }
 } }.menuStyle(.borderlessButton).fixedSize()
 }
 }
 if model.records.isEmpty { Text("没有暂停的工作").foregroundColor(.secondary); Spacer() }
 else {

 if let r=record {
 Text(r["title"] as? String ?? "工作").font(.system(size:26,weight:.semibold)).lineLimit(2).fixedSize(horizontal:false,vertical:true)
 ScrollView {

 VStack(alignment:.leading,spacing:20) {
 VStack(alignment:.leading,spacing:14) {
 Text("刚才发生了什么？").font(.system(size:18,weight:.semibold))
 Text(model.interval(r)).font(.system(size:12)).foregroundColor(.secondary)
 EventInput(text:$model.description,locked:r["handoff"] is [String:Any]).frame(height:30)
 Picker("这段时间",selection:$model.kind) {
 Text("完成了一件事").tag("new")
 Text("休息").tag("break")
 }.pickerStyle(.segmented).labelsHidden().disabled(r["handoff"] is [String:Any])
 if model.kind == "new" {
 HStack {
 Text("放入项目").font(.system(size:13))
 Menu(model.projectTitle) {
 Button("收件箱") { model.project="__inbox__" }
 Divider()
 ForEach(model.projectTree) { node in ProjectMenuBranch(node:node,selection:$model.project) }
 }.menuStyle(.borderedButton).disabled(r["handoff"] is [String:Any])
 }
 }
 if model.kind == "new" || model.kind == "break" {
 Text("用时计入上述暂停区间").font(.system(size:12)).foregroundColor(.secondary)
 if model.error.contains("历史记录") { Toggle("已核对这段时间，与旧计时无重叠",isOn:$model.acknowledge) }
 }

 }.padding(18).frame(maxWidth:.infinity,alignment:.leading)
 .background(RoundedRectangle(cornerRadius:14).fill(Color(nsColor:.controlBackgroundColor)))
 .disabled(model.busy)
 Divider()
 Text("回到原来的工作").font(.system(size:12,weight:.medium)).foregroundColor(.secondary)
 if let card=r["card"] as? [String:Any] {
 let next=card["nextStep"] as? String ?? ""
 VStack(alignment:.leading,spacing:12) {
 HStack(spacing:8) { Image(systemName:"arrow.turn.down.right").accessibilityHidden(true);Text("从这里继续").font(.system(size:12,weight:.medium)) }.foregroundColor(.accentColor)
 Text(next.isEmpty ? "还没有留下具体的下一步" : next)
 .font(.system(size:18,weight:.medium)).lineSpacing(5).fixedSize(horizontal:false,vertical:true).textSelection(.enabled)
 }.padding(20).frame(maxWidth:.infinity,alignment:.leading)
 .background(RoundedRectangle(cornerRadius:14).fill(Color.accentColor.opacity(0.08)))
 .overlay(RoundedRectangle(cornerRadius:14).strokeBorder(Color.accentColor.opacity(0.15)))
 if let rows=card["confirmed"] as? [String], !rows.isEmpty {
 VStack(alignment:.leading,spacing:14) {
 Text("上次做到").font(.system(size:12,weight:.medium)).foregroundColor(.secondary)
 ForEach(rows,id:\.self) { row in HStack(alignment:.top,spacing:10) {
 Image(systemName:"checkmark").font(.system(size:12,weight:.medium)).foregroundColor(.secondary).padding(.top,3).accessibilityHidden(true)
 Text(row).font(.system(size:14)).lineSpacing(4).fixedSize(horizontal:false,vertical:true).textSelection(.enabled).padding(.vertical,2)
 } }
 }
 }
 if let rows=card["uncertain"] as? [String], !rows.isEmpty {
 DisclosureGroup("还缺什么") { VStack(alignment:.leading,spacing:10) { ForEach(rows,id:\.self) { Text($0).font(.system(size:14)).textSelection(.enabled).frame(maxWidth:.infinity,alignment:.leading) } }.padding(.top,10) }
 }
 } else {
 Text("尚无接续笔记").font(.system(size:16)).foregroundColor(.secondary).frame(maxWidth:.infinity,alignment:.leading).padding(.vertical,20)
 }
 if let error=r["error"] as? String,!error.isEmpty { Text(error).foregroundColor(.red);Button(r["stop"] as? String == "confirmed" ? "重试整理" : "核对停表") { send(r["stop"] as? String == "confirmed" ? "retry-ai" : "retry-stop") } }
 if let error=r["notificationError"] as? String,!error.isEmpty { Text(error).font(.caption).foregroundColor(.secondary) }
 }.fixedSize(horizontal:false,vertical:true).frame(maxWidth:.infinity,alignment:.leading).padding(.trailing,8).padding(.bottom,20)
 }
 if !model.error.isEmpty { Text(model.error).foregroundColor(.red).textSelection(.enabled) }
 Divider()
 HStack(spacing:12) {
 if let actionId=r["actionId"] as? String, !actionId.isEmpty {
 Button("打开原任务") { if let url=URL(string:"omnifocus:///task/"+actionId) { NSWorkspace.shared.open(url) } }.buttonStyle(.bordered).controlSize(.large)
 }
 Spacer()
 if (r["resumedAt"] as? String ?? "").isEmpty {
 Button("先继续，稍后补记") { send("skip",["description":model.description]) }.disabled(model.busy)
 }
 let finished=(r["handoff"] as? [String:Any])?["finished"] as? Bool ?? false
 Button {
 let f=ISO8601DateFormatter()
 send("handoff",["description":model.description,"kind":model.kind,"taskId":model.taskId,"project":model.project,"start":f.string(from:model.start),"end":f.string(from:model.end),"acknowledgeUnknownHistory":model.acknowledge])
 } label: {
 Text(finished ? ((r["resumedAt"] as? String ?? "").isEmpty ? "继续工作" : "已记录") : ((r["resumedAt"] as? String ?? "").isEmpty ? "记录并继续工作" : "记录事件"))
 }.buttonStyle(.borderedProminent).controlSize(.large).keyboardShortcut(.defaultAction)
 .disabled(model.busy || (finished && !(r["resumedAt"] as? String ?? "").isEmpty) || (model.description.trimmingCharacters(in:.whitespaces).isEmpty && model.kind != "break" && !(r["handoff"] is [String:Any])) || (model.kind == "new" && model.project.isEmpty && !(r["handoff"] is [String:Any])) || (model.kind == "task" && model.taskId.isEmpty && !(r["handoff"] is [String:Any])))
 }
 }
 }
 }.padding(28).frame(width:600,height:model.height)
 .background(Color(nsColor:.windowBackgroundColor))
 .onExitCommand { NSApp.keyWindow?.close() }
 .onAppear { model.loadDraft(); send("load-projects") }
 .onChange(of:model.selection) { _ in model.loadDraft() }
 }
}
final class ReportModel: ObservableObject {
 @Published var selection = ""
 @Published var description = ""
 @Published var kind = "new"
 @Published var taskId = ""
 @Published var start = Date()
 @Published var end = Date()
 @Published var acknowledge = false
 @Published var details = false

 @Published var project = ""
 @Published var projects:[[String:Any]]=[]
 @Published var projectTree:[ProjectMenuNode]=[]
 var projectTitle:String { project == "__inbox__" ? "收件箱" : (projects.first(where:{($0["id"] as? String)==project})?["name"] as? String ?? "请选择项目") }
 @Published var query = ""
 @Published var recordTime = false
 @Published var candidates:[[String:Any]]=[]
 var height: CGFloat { 700 }
 func interval(_ r:[String:Any]) -> String {
 let f=ISO8601DateFormatter();f.formatOptions=[.withInternetDateTime,.withFractionalSeconds]
 let simple=ISO8601DateFormatter();let display=DateFormatter();display.dateFormat="HH:mm"
 let raw=r["stoppedAt"] as? String ?? ""
 guard let date=f.date(from:raw) ?? simple.date(from:raw) else{return "暂停时间尚未确认"}
 let endRaw=r["resumedAt"] as? String ?? ""
 let ending=f.date(from:endRaw) ?? simple.date(from:endRaw)
 return "暂停区间  " + display.string(from:date) + " — " + (ending.map{display.string(from:$0)} ?? "现在")
 }
 func loadDraft() {
 guard let r=records.first(where:{($0["id"] as? String)==selection}) ?? records.first else{return}
 let saved=(r["handoff"] as? [String:Any])?["input"] as? [String:Any]
 let draft=r["draft"] as? [String:Any]
 let event=r["interruption"] as? [String:Any]
 description=saved?["description"] as? String ?? draft?["description"] as? String ?? event?["description"] as? String ?? ""
 project=saved?["project"] as? String ?? ""
 kind=saved?["kind"] as? String ?? "new";taskId=saved?["taskId"] as? String ?? ""
 recordTime=false;acknowledge=false;candidates=[]
 let f=ISO8601DateFormatter();f.formatOptions=[.withInternetDateTime,.withFractionalSeconds];let simple=ISO8601DateFormatter()
 start=f.date(from:r["stoppedAt"] as? String ?? "") ?? simple.date(from:r["stoppedAt"] as? String ?? "") ?? Date()
 end=f.date(from:r["resumedAt"] as? String ?? "") ?? simple.date(from:r["resumedAt"] as? String ?? "") ?? Date()
 }
 @Published var records:[[String:Any]]=[]
 @Published var error=""
 @Published var busy=false
 var send:([String:Any])->Void = {_ in}
 func update(_ state:[String:Any]) { records=state["records"] as? [[String:Any]] ?? [];error=state["error"] as? String ?? "";busy=state["busy"] as? Bool ?? false
 projects=state["projects"] as? [[String:Any]] ?? []
 if let data=try? JSONSerialization.data(withJSONObject:state["projectTree"] as? [[String:Any]] ?? []),let tree=try? JSONDecoder().decode([ProjectMenuNode].self,from:data) { projectTree=tree }
 candidates=state["candidates"] as? [[String:Any]] ?? []
 if let selected=state["selectedId"] as? String { selection=selected }
 if selection.isEmpty {selection=records.first?["id"] as? String ?? ""}
 }
}

final class RecoveryWindow:NSWindow {
 override var canBecomeKey:Bool { true }
 override var canBecomeMain:Bool { true }
}
struct EventInput:NSViewRepresentable {
 @Binding var text:String
 var locked:Bool
 func makeCoordinator()->Coordinator { Coordinator(self) }
 func makeNSView(context:Context)->NSTextField {
  let field=EventTextField(string:text);field.placeholderString="例如：和客户讨论报价，已发出修改版"
  field.bezelStyle = .roundedBezel;field.font = .systemFont(ofSize:14);field.delegate=context.coordinator
  field.setAccessibilityLabel("插入事件描述")
  return field
 }
 func updateNSView(_ field:NSTextField,context:Context) {
  context.coordinator.parent=self;field.isEnabled = !locked
  // Do not replace the field editor while Chinese input has marked text.
  if field.currentEditor() == nil && field.stringValue != text { field.stringValue=text }
 }
 final class Coordinator:NSObject,NSTextFieldDelegate {
  var parent:EventInput
  init(_ parent:EventInput){self.parent=parent}
  func controlTextDidChange(_ notification:Notification){if let field=notification.object as? NSTextField{parent.text=field.stringValue}}
 }
}

final class EventTextField:NSTextField {
 override func viewDidMoveToWindow() {
  super.viewDidMoveToWindow()
  guard window != nil else{return}
  DispatchQueue.main.async { [weak self] in guard let self=self,self.isEnabled else{return};self.window?.makeFirstResponder(self) }
 }
}

struct ProjectMenuNode:Decodable,Identifiable {
 let id:String
 let name:String
 let kind:String
 let children:[ProjectMenuNode]
}
struct ProjectMenuBranch:View {
 let node:ProjectMenuNode
 @Binding var selection:String
 var body:some View {
  if node.kind == "folder" {
   Menu(node.name) { ForEach(node.children) { child in ProjectMenuBranch(node:child,selection:$selection) } }
  } else {
   Button { selection=node.id } label: { if selection == node.id { Label(node.name,systemImage:"checkmark") } else { Text(node.name) } }
  }
 }
}
