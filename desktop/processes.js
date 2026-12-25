/** Programs that must not run during an exam: remote control, chat, recording, browsers and AI apps. */
const { execFile } = require("child_process");

// name shown to the student -> process names (lower case, without .exe)
const FORBIDDEN = {
  AnyDesk: ["anydesk"], TeamViewer: ["teamviewer",], RustDesk: ["rustdesk"], "Chrome Remote Desktop": ["remoting_host", "remoting_desktop"],
  UltraViewer: ["ultraviewer_desktop"], "Quick Assist": ["quickassist"], "Remote Desktop": ["mstsc"], VNC: ["winvnc", "vncserver", "vncviewer", "tvnserver"], Parsec: ["parsecd", "parsec"],
  Discord: ["discord"], Telegram: ["telegram", "telegram-desktop"], WhatsApp: ["whatsapp", "whatsapp.root"], Slack: ["slack"], Zoom: ["zoom"], "Microsoft Teams": ["teams", "ms-teams"], Skype: ["skype"], Signal: ["signal"],
  OBS: ["obs64", "obs32", "obs"], "Snipping Tool": ["snippingtool", "screenclippinghost"], ShareX: ["sharex"],
  "Google Chrome": ["chrome", "google chrome"], "Microsoft Edge": ["msedge", "microsoft edge"], Firefox: ["firefox", "firefox-bin"], Brave: ["brave", "brave browser"], Opera: ["opera"], Safari: ["safari"],
  ChatGPT: ["chatgpt"], Claude: ["claude"], Copilot: ["copilot"], Cursor: ["cursor"], Cluely: ["cluely"], Ollama: ["ollama", "ollama app"], "LM Studio": ["lm studio"],
  "Task Manager": ["taskmgr"], AutoHotkey: ["autohotkey", "autohotkey64", "autohotkey32", "autohotkeyu64"],
};
/** Windows starts these by itself in the background, and the lock already keeps them out of reach. */
const HARMLESS_ONCE_LOCKED = new Set(["Google Chrome", "Microsoft Edge", "Firefox", "Brave", "Opera", "Safari", "Microsoft Teams", "Copilot"]);
const LOOKUP = new Map(Object.entries(FORBIDDEN).flatMap(([label, names]) => names.map((n) => [n, label])));

/** Process names from `tasklist /fo csv /nh` (Windows) or `ps -axo comm=`. */
function parse(output, platform) {
  return output.split(/\r?\n/).filter(Boolean).map((line) => {
    const name = platform === "win32" ? (/^"([^"]+)"/.exec(line)?.[1] ?? "") : line.trim().split("/").pop();
    return name.toLowerCase().replace(/\.exe$/, "");
  });
}

const match = (names) => [...new Set(names.map((n) => LOOKUP.get(n)).filter(Boolean))].sort();

function forbiddenApps(platform = process.platform) {
  const [cmd, args] = platform === "win32" ? ["tasklist", ["/fo", "csv", "/nh"]] : ["ps", ["-axo", "comm="]];
  return new Promise((resolve, reject) =>
    execFile(cmd, args, { windowsHide: true, maxBuffer: 8 << 20, timeout: 10_000 }, (e, out) => (e ? reject(e) : resolve(match(parse(out, platform))))));
}

/** Closes the forbidden programs, at the student's request. Never called while the laptop is locked. */
async function closeForbidden(platform = process.platform) {
  const names = (await forbiddenApps(platform)).flatMap((label) => FORBIDDEN[label]);
  await Promise.all(names.map((n) => new Promise((done) =>
    (platform === "win32" ? execFile("taskkill", ["/f", "/t", "/im", `${n}.exe`], { windowsHide: true }, () => done()) : execFile("pkill", ["-ix", n], () => done())))));
}

module.exports = { forbiddenApps, closeForbidden, parse, match, HARMLESS_ONCE_LOCKED };
