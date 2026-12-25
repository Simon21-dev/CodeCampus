const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { loadConfig, mayOpen } = require("./config");
const { match, parse } = require("./processes");

test("finds forbidden programs in Windows and Unix process lists", () => {
  const win = parse('"System Idle Process","0","Services","0","8 K"\r\n"AnyDesk.exe","4120","Console","1","30,120 K"\r\n"chrome.exe","88","Console","1","9 K"\r\n"chrome.exe","89","Console","1","9 K"\r\n"explorer.exe","9","Console","1","9 K"\r\n', "win32");
  assert.deepEqual(match(win), ["AnyDesk", "Google Chrome"]);
  assert.deepEqual(match(parse("/usr/lib/firefox/firefox\n/usr/bin/bash\n/Applications/ChatGPT.app/Contents/MacOS/ChatGPT\n", "darwin")), ["ChatGPT", "Firefox"]);
  assert.deepEqual(match(["codecampus secure", "keylock", "electron"]), []);
});

test("opens only the server, and sign-in hosts before the lock", () => {
  const c = { origin: "https://cc.test", allowedHosts: ["login.college.test"] };
  assert.ok(mayOpen("https://cc.test/contests", c, true));
  assert.ok(mayOpen("https://login.college.test/oauth", c, false));
  assert.ok(!mayOpen("https://login.college.test/oauth", c, true));
  for (const bad of ["https://cc.test.evil.com/", "http://cc.test/", "https://google.com", "file:///C:/x", "javascript:alert(1)", "nonsense"]) assert.ok(!mayOpen(bad, c, false), bad);
});

test("explains a wrong configuration", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ccs-"));
  const write = (o) => fs.writeFileSync(path.join(dir, "codecampus.config.json"), typeof o === "string" ? o : JSON.stringify(o));
  assert.throws(() => loadConfig([dir]), /missing/);
  write("{"); assert.throws(() => loadConfig([dir]), /not valid JSON/);
  write({ serverUrl: "cc", appKey: "x".repeat(16) }); assert.throws(() => loadConfig([dir]), /serverUrl/);
  write({ serverUrl: "http://10.0.0.5:8080/login", appKey: "short" }); assert.throws(() => loadConfig([dir]), /appKey/);
  write("\uFEFF" + JSON.stringify({ serverUrl: "http://10.0.0.5:8080/login", appKey: "x".repeat(16) }));
  assert.equal(loadConfig([dir]).origin, "http://10.0.0.5:8080");
  fs.rmSync(dir, { recursive: true });
});
