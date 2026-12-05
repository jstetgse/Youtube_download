import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { Desktop, Job, QueueProgress, QueueState, UpdateState } from './types';

function subscribe<T>(channel: string, callback: (value: T) => void) {
  const listener = (_: unknown, value: T) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api: Desktop = {
  state: () => ipcRenderer.invoke('state'),
  theme: (value) => ipcRenderer.invoke('theme', value),
  sidebar: (value) => ipcRenderer.invoke('sidebar', value),
  folder: () => ipcRenderer.invoke('folder'),
  file: () => ipcRenderer.invoke('file'),
  drop: (file) => ipcRenderer.invoke('drop', webUtils.getPathForFile(file)),
  paste: () => ipcRenderer.invoke('paste'),
  copy: (text) => ipcRenderer.invoke('copy', text),
  inspect: (url) => ipcRenderer.invoke('inspect', url),
  musicPreference: (value) => ipcRenderer.invoke('music-preference', value),
  musicPreview: (value) => ipcRenderer.invoke('music-preview', value),
  musicCover: () => ipcRenderer.invoke('music-cover'),
  musicYoutubeCover: (value) => ipcRenderer.invoke('music-youtube-cover', value),
  musicCrop: (value) => ipcRenderer.invoke('music-crop', value),
  musicCoverPins: (value) => ipcRenderer.invoke('music-cover-pins', value),
  musicQueueEdit: (value) => ipcRenderer.invoke('music-queue-edit', value),
  musicCacheClear: () => ipcRenderer.invoke('music-cache-clear'),
  start: (input) => ipcRenderer.invoke('start', input),
  cancel: () => ipcRenderer.invoke('cancel'),
  queueState: () => ipcRenderer.invoke('queue-state'),
  queueAdd: (value) => ipcRenderer.invoke('queue-add', value),
  queueCommand: (value) => ipcRenderer.invoke('queue-command', value),
  onQueue: (callback) => subscribe<QueueState>('queue', callback),
  onQueueProgress: (callback) => subscribe<QueueProgress>('queue-progress', callback),
  onUpdateWait: (callback) => subscribe<boolean>('update-wait', callback),
  reveal: (id) => ipcRenderer.invoke('reveal', id),
  remove: (id) => ipcRenderer.invoke('remove', id),
  updateState: () => ipcRenderer.invoke('update-state'),
  updatePreferences: (value) => ipcRenderer.invoke('update-preferences', value),
  checkUpdates: () => ipcRenderer.invoke('check-updates'),
  applyUpdate: () => ipcRenderer.invoke('apply-update'),
  skipUpdate: () => ipcRenderer.invoke('skip-update'),
  onUpdate(callback) {
    const listener = (_: unknown, state: UpdateState) => callback(state);
    ipcRenderer.on('update-status', listener);
    return () => ipcRenderer.removeListener('update-status', listener);
  },
  onJob(callback) {
    const listener = (_: unknown, job: Job) => callback(job);
    ipcRenderer.on('job', listener);
    return () => ipcRenderer.removeListener('job', listener);
  },
};
contextBridge.exposeInMainWorld('desktop', api);
