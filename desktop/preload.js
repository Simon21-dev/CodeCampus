const { contextBridge, ipcRenderer } = require("electron");

// Text copied inside the app may be pasted; anything else that reaches the clipboard is cleared.
for (const type of ["copy", "cut"]) window.addEventListener(type, () => setTimeout(() => ipcRenderer.send("copied"), 50));

contextBridge.exposeInMainWorld("codecampusSecure", {
  ...ipcRenderer.sendSync("info"),
  check: () => ipcRenderer.invoke("check"),
  closeApps: () => ipcRenderer.invoke("close-apps"),
  lock: () => ipcRenderer.invoke("lock"),
  unlock: () => ipcRenderer.invoke("unlock"),
  sign: (message) => ipcRenderer.invoke("sign", message),
  quit: () => ipcRenderer.send("quit"),
  onEvent: (fn) => {
    const listener = (_e, event) => fn(event);
    ipcRenderer.on("exam-event", listener);
    return () => ipcRenderer.off("exam-event", listener);
  },
});
