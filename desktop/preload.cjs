const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('sleek',{run:(op,input)=>ipcRenderer.invoke('control',op,input),status:fn=>ipcRenderer.on('status',(_,s)=>fn(s))})
