const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('sleek',{feed:fn=>ipcRenderer.on("feed",(_,s)=>fn(s)),run:(op,input)=>ipcRenderer.invoke('control',op,input),status:fn=>ipcRenderer.on('status',(_,s)=>fn(s))})
