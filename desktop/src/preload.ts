import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { Desktop, Job } from './types';

const api: Desktop = {
  state: () => ipcRenderer.invoke('state'),
  theme: (value) => ipcRenderer.invoke('theme', value),
  folder: () => ipcRenderer.invoke('folder'),
  file: () => ipcRenderer.invoke('file'),
  drop: (file) => ipcRenderer.invoke('drop', webUtils.getPathForFile(file)),
  paste: () => ipcRenderer.invoke('paste'),
  copy: (text) => ipcRenderer.invoke('copy', text),
  inspect: (url) => ipcRenderer.invoke('inspect', url),
  start: (input) => ipcRenderer.invoke('start', input),
  cancel: () => ipcRenderer.invoke('cancel'),
  reveal: (id) => ipcRenderer.invoke('reveal', id),
  remove: (id) => ipcRenderer.invoke('remove', id),
  versions: () => ipcRenderer.invoke('versions'),
  update: () => ipcRenderer.invoke('update'),
  onJob(callback) {
    const listener = (_: unknown, job: Job) => callback(job);
    ipcRenderer.on('job', listener);
    return () => ipcRenderer.removeListener('job', listener);
  },
};
contextBridge.exposeInMainWorld('desktop', api);
