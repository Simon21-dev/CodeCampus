/**
 * CodeCampus Secure: opens the college's CodeCampus server in a window that a student cannot
 * leave between signing in and logging out.
 *
 * While locked: full-screen kiosk above every other window, program-switching shortcuts blocked,
 * focus taken back, second screens covered, outside clipboard cleared, screen capture blacked out,
 * forbidden programs reported. The page passes events to the server, which decides what happens.
 * Nothing on the computer is changed permanently; closing the app always restores everything.
 */
const { app, BrowserWindow, Menu, clipboard, dialog, ipcMain, powerSaveBlocker, screen, session } = require("electron");
const { spawn } = require("child_process");
const crypto = require("crypto");
const os = require("os");
const path = require("path");
const { loadConfig, mayOpen } = require("./config");
const { closeForbidden, forbiddenApps, HARMLESS_ONCE_LOCKED } = require("./processes");

const WINDOWS = process.platform === "win32";
const MAC = process.platform === "darwin";

let config;
let win;
let locked = false;
let quitting = false;
let timers = [];
let covers = [];
let keylock = null;
let awake = null;
let allowedClip = "";
const knownApps = new Set();
const lastSent = new Map();

app.commandLine.appendSwitch("disable-component-update");
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on("second-instance", () => { win?.show(); win?.focus(); });

/** Reports an event to the page; the same one at most once every `quietMs`. */
function report(type, detail, quietMs = 5000) {
  const key = `${type}:${detail ?? ""}`;
  if (!locked || Date.now() - (lastSent.get(key) ?? 0) < quietMs) return;
  lastSent.set(key, Date.now());
  win.webContents.send("exam-event", { type, detail });
}

// ───────────────────────── Lock ─────────────────────────

/** Windows: starts the shortcut blocker and waits until it is active. */
function startKeylock() {
  return new Promise((resolve, reject) => {
    const file = app.isPackaged ? path.join(process.resourcesPath, "keylock.exe") : path.join(__dirname, "bin", "keylock.exe");
    const child = spawn(file, [String(process.pid)], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    const timer = setTimeout(() => { child.kill(); reject(new Error("the keyboard lock did not start")); }, 5000);
    let rest = "";
    child.stdout.on("data", (d) => {
      const lines = (rest + d).split(/\r?\n/);
      rest = lines.pop();
      for (const line of lines) {
        const [kind, ...words] = line.trim().split(" ");
        const text = words.join(" ");
        if (kind === "READY") { clearTimeout(timer); keylock = child; resolve(); }
        else if (kind === "ERROR") { clearTimeout(timer); reject(new Error(text)); }
        else if (kind === "KEY") report("KEY_BLOCKED", text, 15_000);
        else if (kind === "FOCUS") report("FOCUS_LOST", text);
      }
    });
    child.on("error", (e) => { clearTimeout(timer); reject(new Error(`the keyboard lock is missing or blocked by antivirus (${e.code})`)); });
    child.on("exit", () => {
      clearTimeout(timer);
      reject(new Error("the keyboard lock stopped")); // no effect if it had started
      if (keylock !== child) return;
      keylock = null;
      if (locked) { report("FORBIDDEN_APP", "keyboard lock was stopped"); startKeylock().catch(() => undefined); }
    });
  });
}

function coverOtherScreens() {
  covers.forEach((w) => w.destroy());
  covers = [];
  const main = screen.getDisplayMatching(win.getBounds()).id;
  const others = screen.getAllDisplays().filter((d) => d.id !== main);
  for (const d of others) {
    const w = new BrowserWindow({ ...d.bounds, frame: false, focusable: false, skipTaskbar: true, backgroundColor: "#000", show: false, webPreferences: { sandbox: true } });
    w.setAlwaysOnTop(true, "screen-saver");
    w.showInactive();
    covers.push(w);
  }
  if (others.length) report("EXTRA_DISPLAY", `${others.length + 1} screens`);
}

function holdWindow() {
  if (!win.isKiosk()) win.setKiosk(true);
  if (win.isMinimized()) win.restore();
  win.setAlwaysOnTop(true, "screen-saver");
  if (!win.isFocused()) { win.show(); win.moveTop(); win.focus(); }
}

async function lock() {
  if (locked) return { ok: true };
  try {
    const apps = await forbiddenApps();
    if (apps.length) return { ok: false, reason: `Log out, close ${apps.join(", ")}, then sign in again.` };
    if (WINDOWS && !keylock) await startKeylock();
  } catch (e) {
    return { ok: false, reason: `The laptop could not be locked: ${e.message}. Ask your invigilator.` };
  }
  locked = true;
  knownApps.clear();
  lastSent.clear();
  clipboard.clear();
  allowedClip = "";
  win.setContentProtection(true); // black in screenshots, recordings and screen sharing (Windows, macOS)
  if (MAC) {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    app.setActivationPolicy?.("regular");
  }
  win.setMinimizable(false);
  win.setClosable(false);
  holdWindow();
  coverOtherScreens();
  awake = powerSaveBlocker.start("prevent-display-sleep");
  timers = [
    setInterval(holdWindow, 500),
    setInterval(() => {
      // Windows clipboard sync, or a phone, could push text in from outside.
      const text = clipboard.readText();
      if (text !== allowedClip || !clipboard.readImage().isEmpty()) { clipboard.clear(); allowedClip = ""; }
    }, 700),
    setInterval(async () => {
      for (const name of await forbiddenApps().catch(() => [])) {
        if (!knownApps.has(name) && !HARMLESS_ONCE_LOCKED.has(name)) { knownApps.add(name); report("FORBIDDEN_APP", name); }
      }
    }, 10_000),
  ];
  return { ok: true };
}

function unlock() {
  if (!locked) return;
  locked = false;
  timers.forEach(clearInterval);
  covers.forEach((w) => w.destroy());
  covers = [];
  const child = keylock;
  keylock = null;
  child?.kill();
  if (awake !== null) powerSaveBlocker.stop(awake);
  awake = null;
  clipboard.clear();
  win.setClosable(true);
  win.setMinimizable(true);
  win.setKiosk(false);
  win.setAlwaysOnTop(false);
  win.setContentProtection(false);
  if (MAC) win.setVisibleOnAllWorkspaces(false);
}

// ───────────────────────── Page bridge ─────────────────────────

/** Only the college server's own page (or the offline page, for quit) may talk to the app. */
const trusted = (e) => e.senderFrame && e.senderFrame === win.webContents.mainFrame && new URL(e.senderFrame.url).origin === config.origin;
const handle = (name, fn) => ipcMain.handle(name, (e, ...args) => { if (!trusted(e)) throw new Error("Not allowed"); return fn(...args); });

ipcMain.on("info", (e) => { e.returnValue = { version: app.getVersion(), computer: os.hostname() }; });
ipcMain.on("copied", (e) => { if (trusted(e)) allowedClip = clipboard.readText(); });
ipcMain.on("quit", () => { if (!locked) { quitting = true; app.quit(); } else emergencyExit(); });
handle("check", async () => ({ apps: await forbiddenApps(), displays: screen.getAllDisplays().length }));
handle("close-apps", () => { if (!locked) return closeForbidden(); });
handle("lock", lock);
handle("unlock", unlock);
handle("sign", (message) => {
  if (!/^(start:[0-9a-f]{48}|beat:[a-z0-9]{10,40}:\d{13})$/.test(message)) throw new Error("Not allowed");
  if (!locked || (WINDOWS && !keylock)) throw new Error("The laptop is not locked");
  return crypto.createHmac("sha256", config.appKey).update(message).digest("hex");
});

/** Ctrl+Alt+Shift+Q: for a fire alarm or a broken page. Always works, always recorded. */
async function emergencyExit() {
  report("EMERGENCY_EXIT", undefined, 0);
  await new Promise((r) => setTimeout(r, 1200)); // time for the page to send it
  quitting = true;
  unlock();
  app.quit();
}
function askEmergencyExit() {
  const choice = dialog.showMessageBoxSync(win, {
    type: "warning", title: "CodeCampus Secure", message: "Leave the exam in an emergency?",
    detail: "The app closes, your exam pauses, and your invigilator sees that you used the emergency exit. Your code is saved.",
    buttons: ["Stay", "Leave the exam"], defaultId: 0, cancelId: 0,
  });
  if (choice === 1) emergencyExit();
}

// ───────────────────────── Window ─────────────────────────

/** Shortcuts of the window itself. Those of the operating system are handled in keylock.c. */
function onKey(event, input) {
  if (input.type !== "keyDown") return;
  const key = input.key.toLowerCase();
  const ctrl = input.control || input.meta;
  if (input.control && input.alt && input.shift && input.code === "KeyQ") { event.preventDefault(); if (locked) askEmergencyExit(); return; }
  const devtools = key === "f12" || (ctrl && input.shift && ["i", "j", "c"].includes(key));
  const leave = locked && (key === "f11" || (input.alt && ["f4", "tab", "arrowleft", "arrowright"].includes(key)) || (ctrl && ["w", "q", "n", "t", "p", "h", "m"].includes(key)));
  if (devtools || leave) event.preventDefault();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 800, title: "CodeCampus Secure", backgroundColor: "#090b12", autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true, devTools: false, spellcheck: false },
  });
  const wc = win.webContents;
  wc.setUserAgent(`${wc.getUserAgent().replace(/\s(codecampus-secure|CodeCampus Secure|Electron)\/\S+/g, "")} CodeCampusSecure/${app.getVersion()}`);
  wc.setWindowOpenHandler(() => ({ action: "deny" }));
  const guard = (e, url) => { if (!mayOpen(url ?? e.url, config, locked)) e.preventDefault(); };
  wc.on("will-navigate", guard);
  wc.on("will-redirect", guard);
  wc.on("before-input-event", onKey);
  wc.on("did-fail-load", (_e, code, _d, url, isMain) => {
    if (isMain && code !== -3) win.loadFile("offline.html", { query: { url: config.origin } }); // -3: replaced by another navigation
  });
  wc.on("render-process-gone", () => win.loadURL(config.origin));
  win.on("page-title-updated", (e) => e.preventDefault()); // keylock.exe finds the window by its title
  win.on("blur", () => {
    if (!locked) return;
    // Dialogs of our own page also blur the window for a moment.
    setTimeout(() => { if (locked && !BrowserWindow.getFocusedWindow() && !WINDOWS) report("FOCUS_LOST"); }, 300);
    holdWindow();
  });
  for (const ev of ["minimize", "leave-full-screen", "hide"]) win.on(ev, () => { if (locked) holdWindow(); });
  win.on("close", (e) => { if (locked && !quitting) e.preventDefault(); });
  win.loadURL(config.origin);
}

app.whenReady().then(async () => {
  try {
    config = loadConfig(app.isPackaged ? [path.dirname(process.execPath), process.resourcesPath, path.join(process.resourcesPath, "..", "..")] : [__dirname]);
  } catch (e) {
    dialog.showErrorBox("CodeCampus Secure", e.message);
    return app.exit(1);
  }
  Menu.setApplicationMenu(MAC ? Menu.buildFromTemplate([{ role: "editMenu" }]) : null); // macOS needs it for copy and paste
  // Every start needs a fresh sign-in, so each use of a shared lab computer has its own login record.
  await session.defaultSession.clearStorageData({ storages: ["cookies"] });
  session.defaultSession.setSpellCheckerEnabled(false); // it would download dictionaries
  const permitted = (p) => p === "clipboard-sanitized-write";
  session.defaultSession.setPermissionRequestHandler((_wc, p, done) => done(permitted(p)));
  session.defaultSession.setPermissionCheckHandler((_wc, p) => permitted(p));
  createWindow();
  for (const ev of ["display-added", "display-removed", "display-metrics-changed"]) screen.on(ev, () => { if (locked) coverOtherScreens(); });
});
app.on("before-quit", (e) => { if (locked && !quitting) e.preventDefault(); });
app.on("window-all-closed", () => app.quit());
