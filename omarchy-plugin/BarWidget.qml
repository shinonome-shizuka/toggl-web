import QtQuick
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Ui

// Toggl timer pill. Polls a toggl-web server (Node proxy that keeps the
// Toggl token server-side) every second and shows the running entry's
// elapsed time, like the macOS menu_bar.mjs tray timer.
//
// Point it at any toggl-web deployment by writing toggl-clock.json next to
// this file in the installed plugin dir:
//   { "base_url": "http://localhost:8787" }
BarWidget {
  id: root
  moduleName: "shinonome.toggl-clock"

  readonly property string home: Quickshell.env("HOME")
  readonly property string pluginDir: home + "/.config/omarchy/plugins/shinonome.toggl-clock"

  property string baseUrl: "http://localhost:8787"
  property var entry: null
  property bool unconfigured: false
  property bool netError: false
  property bool polling: false
  property double nowSec: Date.now() / 1000

  FileView {
    path: root.pluginDir + "/toggl-clock.json"
    watchChanges: true
    printErrors: false
    onFileChanged: reload()
    onLoaded: {
      try {
        var c = JSON.parse(String(text() || ""))
        if (c.base_url) root.baseUrl = String(c.base_url).replace(/\/+$/, "")
      } catch (e) {}
    }
  }

  function poll() {
    if (root.polling) return
    root.polling = true
    var xhr = new XMLHttpRequest()
    xhr.onreadystatechange = function() {
      if (xhr.readyState !== XMLHttpRequest.DONE) return
      root.polling = false
      if (xhr.status === 200) {
        root.netError = false
        root.unconfigured = false
        try { root.entry = JSON.parse(xhr.responseText) } catch (e) { root.entry = null }
      } else if (xhr.status === 503) {
        root.unconfigured = true
        root.netError = false
      } else {
        root.netError = true
      }
    }
    xhr.ontimeout = function() { root.polling = false; root.netError = true }
    xhr.timeout = 4000
    try {
      xhr.open("GET", root.baseUrl + "/api/current")
      xhr.send()
    } catch (e) {
      root.polling = false
      root.netError = true
    }
  }

  Timer {
    interval: 1000
    running: true
    repeat: true
    triggeredOnStart: true
    onTriggered: {
      root.nowSec = Date.now() / 1000
      root.poll()
    }
  }

  // Toggl v9: a running entry has negative duration = -(start unix time).
  readonly property bool running: root.entry !== null && root.entry !== undefined && root.entry.duration !== undefined && root.entry.duration < 0
  readonly property int elapsed: running ? Math.max(0, Math.floor(root.nowSec + root.entry.duration)) : 0

  function fmt(s) {
    var h = Math.floor(s / 3600)
    var m = Math.floor((s % 3600) / 60)
    var ss = s % 60
    function p(n) { return (n < 10 ? "0" : "") + n }
    return p(h) + ":" + p(m) + ":" + p(ss)
  }

  readonly property string label: root.unconfigured ? "⏱!" : (root.netError ? "⏱✕" : (root.running ? fmt(root.elapsed) : "⏹"))
  readonly property string hint: {
    if (root.unconfigured) return "toggl-web server has no token configured"
    if (root.netError) return "toggl-web unreachable at " + root.baseUrl
    if (root.running) return String(root.entry.description || "(no description)")
    return "Toggl idle"
  }

  property bool expanded: hoverArea.containsMouse

  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  Behavior on implicitWidth { NumberAnimation { duration: 150 } }

  WidgetButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    // Collapsed by default: icon only; hover expands the elapsed time.
    text: root.expanded ? root.label : (root.unconfigured ? "⏱!" : (root.netError ? "⏱✕" : (root.running ? "󱎫" : "⏹")))
    labelVisible: true
    hasVisualContent: text !== ""
    horizontalMargin: 8.75
    verticalPadding: 8.75
    tooltipText: root.hint + "\n(" + root.baseUrl + ")"

    onPressed: function(b) {
      if (b === Qt.MiddleButton) root.poll()
      else if (b === Qt.LeftButton && root.bar) root.bar.run("xdg-open " + root.baseUrl)
    }
  }

  HoverHandler { id: hoverArea }
}
