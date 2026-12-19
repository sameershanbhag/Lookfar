import { contextBridge, ipcRenderer } from 'electron';

// The only bridge between Lookfar's pages and the main process. Pages get these functions
// and nothing else (contextIsolation + sandbox are on).
contextBridge.exposeInMainWorld('lookfar', {
  invoke: (channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args),
  on: (channel: string, listener: (...args: unknown[]) => void) => {
    const wrapped = (_event: unknown, ...args: unknown[]) => listener(...args);
    ipcRenderer.on(channel, wrapped);
    return () => ipcRenderer.removeListener(channel, wrapped);
  },
});
