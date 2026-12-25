const fs = require("fs");
const path = require("path");

/** Reads codecampus.config.json: next to the program when installed, in this folder in development. */
function loadConfig(dirs) {
  const file = dirs.map((d) => path.join(d, "codecampus.config.json")).find((f) => fs.existsSync(f));
  if (!file) throw new Error("codecampus.config.json is missing. It belongs next to the CodeCampus Secure program.");
  let c;
  try { c = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")); } // Notepad may add a BOM
  catch (e) { throw new Error(`${file} is not valid JSON: ${e.message}`); }
  let url;
  try { url = new URL(c.serverUrl); } catch { /* reported below */ }
  if (!url || !/^https?:$/.test(url.protocol)) throw new Error('"serverUrl" must be the address of the CodeCampus server, such as https://codecampus.college.ac.in');
  if (typeof c.appKey !== "string" || c.appKey.length < 16) throw new Error('"appKey" must be the same as SECURE_APP_KEY on the server (16 characters or more)');
  return { origin: url.origin, appKey: c.appKey, allowedHosts: Array.isArray(c.allowedHosts) ? c.allowedHosts : [] };
}

/** Pages the window may open: the server, and (only before signing in) the college sign-in hosts. */
function mayOpen(target, config, locked) {
  let u;
  try { u = new URL(target); } catch { return false; }
  return u.origin === config.origin || (!locked && u.protocol === "https:" && config.allowedHosts.includes(u.hostname));
}

module.exports = { loadConfig, mayOpen };
