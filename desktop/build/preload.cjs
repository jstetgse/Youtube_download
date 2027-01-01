"use strict";

// src/preload.ts
var import_electron = require("electron");
function subscribe(channel, callback) {
  const listener = (_, value) => callback(value);
  import_electron.ipcRenderer.on(channel, listener);
  return () => import_electron.ipcRenderer.removeListener(channel, listener);
}
var api = {
  state: () => import_electron.ipcRenderer.invoke("state"),
  theme: (value) => import_electron.ipcRenderer.invoke("theme", value),
  sidebar: (value) => import_electron.ipcRenderer.invoke("sidebar", value),
  folder: () => import_electron.ipcRenderer.invoke("folder"),
  file: () => import_electron.ipcRenderer.invoke("file"),
  drop: (file) => import_electron.ipcRenderer.invoke("drop", import_electron.webUtils.getPathForFile(file)),
  paste: () => import_electron.ipcRenderer.invoke("paste"),
  copy: (text) => import_electron.ipcRenderer.invoke("copy", text),
  inspect: (url) => import_electron.ipcRenderer.invoke("inspect", url),
  musicPreference: (value) => import_electron.ipcRenderer.invoke("music-preference", value),
  musicPreview: (value) => import_electron.ipcRenderer.invoke("music-preview", value),
  musicCover: () => import_electron.ipcRenderer.invoke("music-cover"),
  musicYoutubeCover: (value) => import_electron.ipcRenderer.invoke("music-youtube-cover", value),
  musicCrop: (value) => import_electron.ipcRenderer.invoke("music-crop", value),
  musicCoverPins: (value) => import_electron.ipcRenderer.invoke("music-cover-pins", value),
  musicQueueEdit: (value) => import_electron.ipcRenderer.invoke("music-queue-edit", value),
  musicCacheClear: () => import_electron.ipcRenderer.invoke("music-cache-clear"),
  start: (input) => import_electron.ipcRenderer.invoke("start", input),
  cancel: () => import_electron.ipcRenderer.invoke("cancel"),
  queueState: () => import_electron.ipcRenderer.invoke("queue-state"),
  queueAdd: (value) => import_electron.ipcRenderer.invoke("queue-add", value),
  queueCommand: (value) => import_electron.ipcRenderer.invoke("queue-command", value),
  onQueue: (callback) => subscribe("queue", callback),
  onQueueProgress: (callback) => subscribe("queue-progress", callback),
  onUpdateWait: (callback) => subscribe("update-wait", callback),
  reveal: (id) => import_electron.ipcRenderer.invoke("reveal", id),
  remove: (id) => import_electron.ipcRenderer.invoke("remove", id),
  updateState: () => import_electron.ipcRenderer.invoke("update-state"),
  updatePreferences: (value) => import_electron.ipcRenderer.invoke("update-preferences", value),
  checkUpdates: () => import_electron.ipcRenderer.invoke("check-updates"),
  applyUpdate: () => import_electron.ipcRenderer.invoke("apply-update"),
  skipUpdate: () => import_electron.ipcRenderer.invoke("skip-update"),
  onUpdate(callback) {
    const listener = (_, state) => callback(state);
    import_electron.ipcRenderer.on("update-status", listener);
    return () => import_electron.ipcRenderer.removeListener("update-status", listener);
  },
  onJob(callback) {
    const listener = (_, job) => callback(job);
    import_electron.ipcRenderer.on("job", listener);
    return () => import_electron.ipcRenderer.removeListener("job", listener);
  }
};
import_electron.contextBridge.exposeInMainWorld("desktop", api);
