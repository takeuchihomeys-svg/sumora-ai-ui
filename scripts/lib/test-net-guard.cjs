// scripts/lib/test-net-guard.cjs — 全部の試験の晩の回し（台帳 #1709 ②・統括役 12/25 05:05）で、子の試験に node --require で入れる門。LLM 0・DB 0
//   止める物（例外を投げる＝その試験は落ちる・何を止めたかを TEST_GUARD_LOG に1行ずつ）:
//     網: fetch・WebSocket・net.Socket の connect（http・https・tls・net は全部ここを通る）・dns.lookup
//         （宛先が 127.0.0.1・localhost・::1 の物と、名前付きの管（path）は通す＝試験の中の手元のサーバー）
//     本物の env: 倉庫（TEST_GUARD_ROOTS）の中の .env・.env.local などを読む・process.loadEnvFile・子に --env-file か .env.local を渡す
//   npm／npx の中では網を止めない（npx が tsx を探す時の登録所の読み＝試験の網ではない・記録もしない）
//   子に env を渡す時も、この門と記録の置き場を付け直す（孫の試験にも門が入る）。子の env に記録の置き場が書いてあればそれを残す
//   （12/25 changed-tests: 門の中で回した all-tests-night の試験そのものが、自分の孫に渡した記録の置き場を外の門に上書きされ、孫の止めが外の記録に入って GUARD になった）
//   入れ方: NODE_OPTIONS=--require "<この道筋>"・TEST_GUARD_LOG=<書く所>・TEST_GUARD_TEST=<試験の道筋>・TEST_GUARD_ROOTS=<倉庫の根>;<…>
//   選ぶ・数える側は scripts/lib/all-tests-night.ts（試験 scripts/lib/__tests__/all-tests-night.test.ts が、この門で網と本物の env が止まることを本物の子で確かめる）
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const dns = require("node:dns");
const cp = require("node:child_process");

const LOG = process.env.TEST_GUARD_LOG || "";
const TEST = process.env.TEST_GUARD_TEST || "";
const ROOTS_RAW = process.env.TEST_GUARD_ROOTS || "";
const ROOTS = ROOTS_RAW.split(";").map((r) => r.trim()).filter(Boolean).map((r) => path.resolve(r).toLowerCase());
const SELF = __filename;
const REQ = `--require "${SELF.replace(/\\/g, "/")}"`;
const append = fs.appendFileSync;

function record(kind, detail) {
  if (!LOG) return;
  try { append(LOG, JSON.stringify({ test: TEST, kind, detail: String(detail).slice(0, 200), pid: process.pid, at: new Date().toISOString() }) + "\n"); } catch { /* 書けなくても止める */ }
}
function blocked(kind, detail) {
  record(kind, detail);
  const e = new Error(`[試験の門] ${kind} を止めた: ${String(detail).slice(0, 160)}`);
  e.code = "TEST_GUARD_BLOCKED";
  return e;
}
const LOOP_RE = /^(localhost|127(?:\.\d{1,3}){3}|::1|0\.0\.0\.0|::ffff:127(?:\.\d{1,3}){3})$/i;
const isLoop = (h) => LOOP_RE.test(String(h == null ? "localhost" : h).replace(/^\[|\]$/g, "").toLowerCase());
const IS_NPM = /[\\/]npm[\\/]bin[\\/]np[mx]-cli\.js$/i.test(process.argv[1] || "") || /[\\/]node_modules[\\/]npm[\\/]/i.test(process.argv[1] || "");
const hostOfUrl = (u) => { try { return new URL(String(u)).hostname; } catch { return ""; } };

// ── 網 ──
if (!IS_NPM) {
  if (typeof globalThis.fetch === "function") {
    const orig = globalThis.fetch;
    globalThis.fetch = function guardedFetch(input, init) {
      const url = typeof input === "string" ? input : input && typeof input === "object" && "url" in input ? input.url : String(input);
      const host = hostOfUrl(url);
      if (!host || !isLoop(host)) return Promise.reject(blocked("網（fetch）", host || String(url).slice(0, 80)));
      return orig.call(this, input, init);
    };
  }
  if (typeof globalThis.WebSocket === "function") {
    const OrigWS = globalThis.WebSocket;
    globalThis.WebSocket = function GuardedWebSocket(url, ...rest) {
      const host = hostOfUrl(url);
      if (!isLoop(host)) throw blocked("網（WebSocket）", host || String(url).slice(0, 80));
      return new OrigWS(url, ...rest);
    };
  }
  const origConnect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function guardedConnect(...args) {
    const a = args[0];
    let host = "localhost", pipe = false;
    if (Array.isArray(a)) { const o = a[0]; if (o && typeof o === "object") { if (o.path) pipe = true; else host = o.host ?? "localhost"; } }
    else if (a && typeof a === "object") { if (a.path) pipe = true; else host = a.host ?? "localhost"; }
    else if (typeof a === "number" || (typeof a === "string" && /^\d+$/.test(a))) host = typeof args[1] === "string" ? args[1] : "localhost";
    else if (typeof a === "string") pipe = true;
    if (!pipe && !isLoop(host)) throw blocked("網（接続）", host);
    return origConnect.apply(this, args);
  };
  const origLookup = dns.lookup;
  dns.lookup = function guardedLookup(hostname, ...rest) {
    if (!isLoop(hostname)) {
      const cb = rest.find((x) => typeof x === "function");
      const e = blocked("網（dns）", hostname);
      if (cb) { process.nextTick(() => cb(e)); return undefined; }
      throw e;
    }
    return origLookup.call(this, hostname, ...rest);
  };
  if (dns.promises && typeof dns.promises.lookup === "function") {
    const origP = dns.promises.lookup;
    dns.promises.lookup = function guardedLookupP(hostname, ...rest) { return isLoop(hostname) ? origP.call(this, hostname, ...rest) : Promise.reject(blocked("網（dns）", hostname)); };
  }
}

// ── 本物の env（倉庫の中の .env 系のファイル） ──
const ENV_NAME_RE = /^\.env(\.[\w.-]+)?$/i;
const ENV_SAFE_RE = /\.(example|sample|template|dist)$/i;
function isRealEnvFile(p) {
  if (p == null || typeof p === "number") return false;
  let s;
  try { s = p instanceof URL ? p.pathname : Buffer.isBuffer(p) ? p.toString() : String(p); } catch { return false; }
  const base = path.basename(s);
  if (!ENV_NAME_RE.test(base) || ENV_SAFE_RE.test(base)) return false;
  if (!ROOTS.length) return true;
  const abs = path.resolve(s).toLowerCase();
  return ROOTS.some((r) => abs === r || abs.startsWith(r + path.sep) || abs.startsWith(r + "/"));
}
function wrapFs(obj, name, kind) {
  const orig = obj[name];
  if (typeof orig !== "function") return;
  obj[name] = function guardedFs(p, ...rest) {
    if (isRealEnvFile(p)) {
      const e = blocked("本物の env（読み）", path.basename(String(p)));
      if (kind === "cb") { const cb = rest.find((x) => typeof x === "function"); if (cb) { process.nextTick(() => cb(e)); return undefined; } }
      if (kind === "promise") return Promise.reject(e);
      throw e;
    }
    return orig.call(this, p, ...rest);
  };
}
wrapFs(fs, "readFileSync", "sync");
wrapFs(fs, "openSync", "sync");
wrapFs(fs, "createReadStream", "sync");
wrapFs(fs, "readFile", "cb");
wrapFs(fs, "open", "cb");
if (fs.promises) { wrapFs(fs.promises, "readFile", "promise"); wrapFs(fs.promises, "open", "promise"); }
if (typeof process.loadEnvFile === "function") {
  const origLoad = process.loadEnvFile;
  process.loadEnvFile = function guardedLoadEnv(p) {
    if (isRealEnvFile(p == null ? ".env" : p)) throw blocked("本物の env（loadEnvFile）", path.basename(String(p == null ? ".env" : p)));
    return origLoad.call(this, p);
  };
}

// ── 子（--env-file・.env.local を渡す子は止める・env を渡す子にも門を付け直す） ──
const ENV_ARG_RE = /--env-file|(^|[\\/\s"'=])\.env\.local\b/;
function guardChild(name, args) {
  const parts = [];
  for (const a of args) { if (typeof a === "string") parts.push(a); else if (Array.isArray(a)) parts.push(...a.map(String)); }
  const line = parts.join(" ");
  if (ENV_ARG_RE.test(line)) throw blocked("子が本物の env を読む", `${name} ${line}`.slice(0, 160));
  const i = args.findIndex((a) => a && typeof a === "object" && !Array.isArray(a));
  if (i >= 0 && args[i].env && typeof args[i].env === "object") {
    const env = { ...args[i].env };
    const no = String(env.NODE_OPTIONS || "");
    if (!no.includes(SELF.replace(/\\/g, "/"))) env.NODE_OPTIONS = `${no} ${REQ}`.trim();
    if (!env.TEST_GUARD_LOG) env.TEST_GUARD_LOG = LOG;
    if (!env.TEST_GUARD_TEST) env.TEST_GUARD_TEST = TEST;
    if (!env.TEST_GUARD_ROOTS) env.TEST_GUARD_ROOTS = ROOTS_RAW;
    args = args.slice(); args[i] = { ...args[i], env };
  }
  return args;
}
for (const name of ["spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync", "fork"]) {
  const orig = cp[name];
  if (typeof orig !== "function") continue;
  cp[name] = function guardedChild(...args) { return orig.apply(this, guardChild(name, args)); };
}

try { require("node:module").syncBuiltinESMExports(); } catch { /* 古い node */ }
