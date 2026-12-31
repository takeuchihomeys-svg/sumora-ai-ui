// scripts/lib/db-throttle.cjs — 手元の台本の DB の読みに毎秒の上限（手元の処理の合計）・晩ごとの読みの数・同じ読みの繰り返しの数
// 2026-12-24 作業員W2（台帳 #1631・統括役 12/24「手元の台本の DB の読みに、毎秒の上限を付ける。scripts の Supabase の作り口が1つならそこで。上限は env で変えられるように」）
//
//   なぜ fetch で包むか:
//     - Supabase の作り口は台本ごとにばらばら（scripts の 1,562 本が自分で createClient）＝1つではない。
//     - supabase-js（2.99）は呼ぶたびに globalThis.fetch を引く（resolveFetch の `(...args) => fetch(...args)`）＝先に作った口も後で作った口も、ここを1回包めば全部通る。
//   入れ方:
//     - 係（exam-conductor --run）が子の台本に NODE_OPTIONS=--require "<この file>" と EXAM_DB_THROTTLE_AUTO=1 を渡す。.cjs なので tsx の前でも読める。
//     - brain-exam は自分でも呼ぶ（作業員が直に流す時のため・2回目は何もしない）。
//     - 写し（exam-frozen-input.installDbSnapshot）より内側に入る＝写しに当たった読みは数えず、待たせもしない。
//   12/23 の晩の事実（edge_logs）:
//     - 23時台に DB への要求 54,296本（手元 51,966）。詰まり3回（23:08〜23:12 ほか）で、本番の 5xx 122本・15秒より遅い 337本。
//     - 22時台 31,458・0時台 41,404 は 5xx なし。本番だけの昼の山は1時間 約1.5万本。
//
// 上限のかけ方（2026-12-24 W2・数えた元は 12/23〜24 の edge_logs の分ごとの数と night-out の仕事の時刻）:
//   - 待たせるのは「区切り」だけ（既定）: 係の晩の仕事と仕事の間・brain-exam の回の頭。手元の全部の直近5分の要求が EXAM_DB_RPS×300本
//     （既定 6／秒＝1,800本・1時間 21,600本）以上なら、下がるまで待つ（15秒ごとに見直す・1回の待ちは最長10分）。
//   - 1本ごとに待たせない理由（既定 off・EXAM_DB_REQ_RPS=<n> で入れられる）:
//     ① ブレインの材料は 4〜8秒の競争で読む（brain-core の Promise.race・intake 4秒／物件の話 6〜8秒）＝1本ごとに待たせると試験だけ材料が欠ける（本番と違う答え）。
//     ② 毎朝の1枚（self-improve）は 12/24 06:30〜06:50 に 17,118本を20分で読んだ・係の上限時間は25分＝6／秒なら 47分で切られる。
//     ③ 晩の費用0の仕事117本は 6／秒でも上限時間の8割を越える物は無い（見込み 50分→75分）が、区切りで待てば中の時間は変わらない。
//   - 2026-12-26 統括役（台帳 #1821・12/25 の晩 22時台 25,592本＞線 22,000本・0時台 22,594・1時台 22,696）: 区切りで直近1時間も見る。
//     5分の窓だけでは、1本で大きく読む仕事（全部の記録の表 8,662本を5分）が5分ずつ間をあけて続くと1時間の数は抑えられない（線は1時間で数える）。
//     直近1時間の手元の全部＋次の仕事の見込み（前の晩までの同じ台本の一番多い数・係の区切りだけ）が hourCapOf（既定 6／秒で 19,800本＝
//     min(rps×3600, 線 22,000)−区切りの間に読める rps×300）以上なら待つ（5分の窓と同じ 15秒ごと・最長10分）。止める: EXAM_DB_HOUR_PACE=off
//   - 止める: EXAM_DB_THROTTLE=off（包まない・数えない・待たない）／EXAM_DB_RPS=0（区切りで待たない・数えるだけ）。
//   - 数え（読み書きの数だけ）: 終わる時に <dir>/<晩の日>.jsonl に1行。5分ごとに <dir>/live/<pid>.json に途中の数（落ちた処理の分も残る）。
//     今読んでいる処理の印 <dir>/active/<pid>.json（15秒ごと・直近60分の分ごとの数・12/26 までは10分）＝区切りの待ちが手元の全部を足す元。
//     中身: 台本の名前・1時間ごと／1分ごとの数・書きの数・待った秒・表ごとの数。本文・問い合わせの中身・id は残さない。
//   - 同じ読みの繰り返し: 同じ GET（URL＋読み方の頭）が 30秒以内に来て、その間にこの処理の書きが無い物を dup として数える。
//     既定は数えるだけ。EXAM_DB_READ_MEMO=on の時だけ控えから返す（試験で悪化0を見てから決める）。
//     記録だけの表（llm_usage_logs ほか）への書きと、match_ で始まる近さの引き（RPC）は控えを捨てない。
//     それ以外の書き・RPC は全部の控えを捨てる（引き金で別の表が変わる事がある＝表ごとに捨てない）。
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const MARK = Symbol.for("sumora.dbThrottle");
const DEFAULT_RPS = 6;
const PACE_WINDOW_MS = 5 * 60000;
const PACE_MAX_WAIT_MS = 10 * 60000;
const PACE_STEP_MS = 15000;
/** 待った後に次の区切りを通すまでの間（レーンが一度に走り出さない） */
const PACE_SPREAD_MS = 3000;
const ACTIVE_BEAT_MS = 15000;
const ACTIVE_FRESH_MS = 45000;
/** これより古い印は落ちた処理の残り＝消す */
const ACTIVE_GONE_MS = 6 * 3600000;
/** 印と行に残す分ごとの数（分）。2026-12-26 統括役（#1821）: 10→60＝区切りの待ちが直近1時間も足せるように（1行 約1.3KB・晩 200行ほど） */
const KEEP_MIN = 60;
/** 1時間の窓（区切りの待ち・#1821） */
const PACE_HOUR_WINDOW_MS = 60 * 60000;
/** 手元の1時間の線（scripts/lib/db-reads-night.ts の DB_READS_HOUR_LINE と同じ・試験で同じかを見る） */
const PACE_HOUR_LINE = 22000;
const LIVE_EVERY_MS = 5 * 60000;
const MEMO_TTL_MS = 30000;
const MEMO_MAX = 4000;
const MEMO_BODY_MAX = 512 * 1024;
/** 書いても控えを捨てない表（記録だけ・ブレインの判断に読まれない） */
const NO_FLUSH_TABLES = new Set(["llm_usage_logs", "embedding_cache", "cron_run_logs", "exam_runs", "work_log", "quality_daily"]);
/** 読むだけの RPC（近さの引き） */
const READ_RPC_RE = /^rpc\/match_/;

/** @param {unknown} u */
function hostOf(u) { try { return new URL(String(u)).host; } catch { return ""; } }

/**
 * 宛先の表（純）: /rest/v1/<表> → 表の名・/rest/v1/rpc/<関数> → "rpc/<関数>"・auth／storage 等 → その名・ほかの宛先 → null
 * @param {unknown} url @param {string} host @returns {string | null}
 */
function tableOfUrl(url, host) {
  if (!host) return null;
  let u; try { u = new URL(String(url)); } catch { return null; }
  if (u.host !== host) return null;
  const m = u.pathname.match(/^\/rest\/v1\/(rpc\/[A-Za-z0-9_]+|[A-Za-z0-9_]+)/);
  if (m) return m[1];
  const s = u.pathname.match(/^\/(auth|storage|realtime|functions)\/v1\b/);
  return s ? s[1] : "other";
}

/**
 * 上限（純）: null＝包まない（EXAM_DB_THROTTLE=off）。rps＝区切りで待つ手元の全部の毎秒（0＝待たない）・reqRps＝1本ごとに待つ毎秒（既定 0＝待たない）
 * @param {Record<string, string | undefined>} env @returns {{ rps: number; reqRps: number; burst: number } | null}
 */
function rpsOf(env) {
  if (String(env.EXAM_DB_THROTTLE ?? "").trim().toLowerCase() === "off") return null;
  const num = (v, d) => { const raw = String(v ?? "").trim().toLowerCase(); const n = raw === "" ? d : raw === "off" ? 0 : Number(raw); return Number.isFinite(n) && n > 0 ? n : 0; };
  const rps = num(env.EXAM_DB_RPS, DEFAULT_RPS);
  const reqRps = num(env.EXAM_DB_REQ_RPS, 0);
  const b = Number(String(env.EXAM_DB_BURST ?? "").trim() || "NaN");
  const burst = reqRps > 0 ? (Number.isFinite(b) && b >= 1 ? Math.floor(b) : Math.max(5, Math.ceil(reqRps * 2))) : 0;
  return { rps, reqRps, burst };
}

/**
 * 区切りで見る直近1時間の上限（純・#1821）: min(rps×3600, 線 22,000) − 区切りの間に読める rps×300（既定 6／秒で 19,800本）。
 * 0＝1時間は見ない（EXAM_DB_HOUR_PACE=off・rps 0）
 * @param {Record<string, string | undefined>} env @param {number} rps @returns {number}
 */
function hourCapOf(env, rps) {
  if (String(env.EXAM_DB_HOUR_PACE ?? "").trim().toLowerCase() === "off") return 0;
  if (!(rps > 0)) return 0;
  return Math.max(0, Math.min(Math.round(rps * 3600), PACE_HOUR_LINE) - Math.round(rps * 300));
}

/**
 * 待つ時間を決める（純・GCRA）: 続けて burst 本までは待たずに通し、その後は 1/rps 秒ごとに1本。
 * rps は呼ぶたびに渡す（処理の数で割った今の値）。
 * @param {number} burst
 */
function createGcra(burst) {
  let tat = 0;
  return {
    /** @param {number} nowMs @param {number} rps @returns {number} */
    take(nowMs, rps) {
      if (!(rps > 0)) return 0;
      const interval = 1000 / rps, tol = interval * Math.max(0, burst - 1);
      const t0 = Math.max(tat, nowMs);
      const wait = Math.max(0, t0 - tol - nowMs);
      tat = t0 + interval;
      return wait;
    },
  };
}

/** 手元の処理の数で割った1つの処理の上限（純） @param {number} rps @param {number} active */
function shareOf(rps, active) { return rps > 0 ? rps / Math.max(1, Math.floor(active) || 1) : 0; }
/** JST の時（"2026-12-24T23"） @param {number} ms */
function jstHourKey(ms) { return new Date(ms + 9 * 3600000).toISOString().slice(0, 13); }
/** JST の分（"2026-12-24T23:05"） @param {number} ms */
function jstMinKey(ms) { return new Date(ms + 9 * 3600000).toISOString().slice(0, 16); }
/** 晩の日（JST の日付を12時で切る＝22時と翌2時は同じ晩・exam-night-jobs.nightKeyOf と同じ） @param {number} ms */
function nightKeyOf(ms) { return new Date(ms + 9 * 3600000 - 12 * 3600000).toISOString().slice(0, 10); }

/** 分ごとの数のうち、直近 windowMs の分の合計（純・窓の頭の分は丸ごと入れる＝少し多めに数える） @param {Record<string, number> | undefined | null} byMin @param {number} nowMs @param {number} windowMs */
function sumRecent(byMin, nowMs, windowMs) {
  if (!byMin || typeof byMin !== "object") return 0;
  const from = jstMinKey(nowMs - windowMs);
  let n = 0;
  for (const [k, v] of Object.entries(byMin)) if (k >= from) n += Number(v) || 0;
  return n;
}
/** 分ごとの数を新しい KEEP_MIN 分だけ残す（書き換えて返す） @param {Record<string, number>} byMin @param {number} nowMs */
function pruneByMin(byMin, nowMs) {
  const from = jstMinKey(nowMs - KEEP_MIN * 60000);
  for (const k of Object.keys(byMin)) if (k < from) delete byMin[k];
  return byMin;
}

/** @param {unknown} h @param {string} name @returns {string} */
function headerOf(h, name) {
  if (!h) return "";
  try {
    if (typeof Headers !== "undefined" && h instanceof Headers) return h.get(name) ?? "";
    if (Array.isArray(h)) { const p = h.find((x) => Array.isArray(x) && String(x[0]).toLowerCase() === name); return p ? String(p[1]) : ""; }
    if (typeof h === "object") { for (const [k, v] of Object.entries(/** @type {Record<string, unknown>} */ (h))) if (k.toLowerCase() === name) return String(v); }
  } catch { /* */ }
  return "";
}

/**
 * 要求の形（純）: 方法・表・書きか・控えの鍵（GET だけ）
 * @param {unknown} input @param {any} init @param {string} host
 * @returns {{ table: string; method: string; write: boolean; flush: boolean; memoKey: string | null } | null}
 */
function requestShapeOf(input, init, host) {
  const isReq = typeof Request !== "undefined" && input instanceof Request;
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : isReq ? input.url : String(input);
  const table = tableOfUrl(url, host);
  if (!table) return null;
  const method = String(init?.method ?? (isReq ? input.method : "GET") ?? "GET").toUpperCase();
  const read = method === "GET" || method === "HEAD" || (method === "POST" && READ_RPC_RE.test(table));
  const write = !read;
  const flush = write && !NO_FLUSH_TABLES.has(table);
  const hs = init?.headers ?? (isReq ? input.headers : undefined);
  const memoKey = method === "GET" || method === "HEAD"
    ? [method, url, headerOf(hs, "accept"), headerOf(hs, "prefer"), headerOf(hs, "range"), headerOf(hs, "accept-profile")].join("\u0001")
    : null;
  return { table, method, write, flush, memoKey };
}

/** @param {string} dir @param {number} nowMs */
function activeCount(dir, nowMs) {
  try {
    const d = path.join(dir, "active");
    let n = 0;
    for (const f of fs.readdirSync(d)) { try { if (nowMs - fs.statSync(path.join(d, f)).mtimeMs <= ACTIVE_FRESH_MS) n++; } catch { /* */ } }
    return Math.max(1, n);
  } catch { return 1; }
}

/**
 * 手元の全部の処理の直近 windowMs の DB の要求の数（ファイルの読み）:
 *   今読んでいる処理の印（active/<pid>.json の分ごとの数）＋終わった処理の行（<晩>.jsonl の分ごとの数・後ろから窓の内だけ）。
 *   self を渡した処理は手元の数を使う（自分の印は最大15秒遅れ）。6時間より古い印は落ちた処理の残りとして消す。
 * @param {string | null | undefined} dir @param {number} nowMs @param {number} windowMs @param {{ pid: number; byMin: Record<string, number> } | null} [self]
 */
function machineRecent(dir, nowMs, windowMs, self) {
  let n = self ? sumRecent(self.byMin, nowMs, windowMs) : 0;
  if (!dir) return n;
  const selfPid = self ? self.pid : -1;
  try {
    const ad = path.join(dir, "active");
    for (const f of fs.readdirSync(ad)) {
      const p = path.join(ad, f);
      try {
        const j = JSON.parse(fs.readFileSync(p, "utf8"));
        if (j.pid === selfPid) continue;
        const at = Date.parse(String(j.at ?? ""));
        if (Number.isFinite(at) && nowMs - at > ACTIVE_GONE_MS) { try { fs.unlinkSync(p); } catch { /* */ } continue; }
        n += sumRecent(j.byMin, nowMs, windowMs);
      } catch { /* 書きかけの印 */ }
    }
  } catch { /* 置き場がまだ無い */ }
  const fromIso = new Date(nowMs - windowMs - 60000).toISOString();
  for (const night of new Set([nightKeyOf(nowMs), nightKeyOf(nowMs - 13 * 3600000)])) {
    let txt = "";
    try { txt = fs.readFileSync(path.join(dir, `${night}.jsonl`), "utf8"); } catch { continue; }
    const ls = txt.split(/\r?\n/);
    for (let i = ls.length - 1; i >= 0; i--) {
      const s = ls[i];
      if (!s.trim()) continue;
      let j; try { j = JSON.parse(s); } catch { continue; }
      if (String(j.end ?? "") < fromIso) break; // 行は終わった順に足される＝窓より前の行が出たらそこまで
      if (j.pid === selfPid) continue;
      n += sumRecent(j.byMin, nowMs, windowMs);
    }
  }
  return n;
}

/**
 * 区切りで待つ（係の晩の仕事の間・brain-exam の回の頭）: 手元の全部の直近5分の要求が rps×300本 以上なら、下がるまで待つ。
 * 2026-12-26 統括役（#1821）: hourCap（hourCapOf）を渡すと直近1時間も見る＝直近1時間＋hourReserve（次の仕事の見込み・上限の半分まで）が hourCap 以上なら待つ。
 * 15秒ごとに見直す・1回の待ちは最長10分（越えたら通して capped）。仕事の中・回の中は待たせない。by＝待った訳（"min5"／"hour"・待たなければ null）
 * @param {{ dir?: string | null; rps: number; windowMs?: number; maxWaitMs?: number; stepMs?: number; now?: () => number; sleep?: (ms: number) => Promise<void>; self?: { pid: number; byMin: Record<string, number> } | null; hourCap?: number; hourReserve?: number }} o
 * @returns {Promise<{ waitedMs: number; before: number; cap: number; capped: boolean; hourBefore: number; hourCap: number; reserve: number; by: "min5" | "hour" | null }>}
 */
async function paceMachine(o) {
  const now = o.now ?? (() => Date.now());
  const sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const windowMs = o.windowMs ?? PACE_WINDOW_MS, maxWaitMs = o.maxWaitMs ?? PACE_MAX_WAIT_MS, stepMs = o.stepMs ?? PACE_STEP_MS;
  if (!(o.rps > 0)) return { waitedMs: 0, before: 0, cap: 0, capped: false, hourBefore: 0, hourCap: 0, reserve: 0, by: null };
  const cap = Math.round(o.rps * windowMs / 1000);
  const hourCap = Math.max(0, Math.floor(Number(o.hourCap) || 0));
  const reserve = hourCap > 0 ? Math.min(Math.max(0, Math.floor(Number(o.hourReserve) || 0)), Math.floor(hourCap / 2)) : 0;
  const hourOf = () => (hourCap > 0 ? machineRecent(o.dir, now(), PACE_HOUR_WINDOW_MS, o.self) : 0);
  const first = machineRecent(o.dir, now(), windowMs, o.self), firstHour = hourOf();
  const byOf = (c, h) => (c >= cap ? "min5" : hourCap > 0 && h + reserve >= hourCap ? "hour" : null);
  const by = byOf(first, firstHour);
  const res = (waitedMs, capped) => ({ waitedMs, before: first, cap, capped, hourBefore: firstHour, hourCap, reserve, by: waitedMs > 0 || capped ? by : null });
  let waited = 0, cur = first, curHour = firstHour;
  while (byOf(cur, curHour)) {
    if (waited >= maxWaitMs) return res(waited, true);
    const s = Math.min(stepMs, maxWaitMs - waited);
    await sleep(s); waited += s;
    cur = machineRecent(o.dir, now(), windowMs, o.self); curHour = hourOf();
  }
  return res(waited, false);
}

/**
 * 区切り待ちの訳の文（純・#1821）: 5分の窓か直近1時間か、どちらで待ったか
 * @param {{ waitedMs: number; before: number; cap: number; capped: boolean; hourBefore?: number; hourCap?: number; reserve?: number; by?: string | null }} w @returns {string}
 */
function paceWhyOf(w) {
  const why = w.by === "hour"
    ? `手元の全部の直近1時間 ${w.hourBefore ?? 0}本＋次の見込み ${w.reserve ?? 0}本 ≧ ${w.hourCap ?? 0}本`
    : `手元の全部の直近5分 ${w.before}本 ≧ ${w.cap}本`;
  return `${why}${w.capped ? "・最長10分で打ち切り" : ""}`;
}

/**
 * 次の仕事の見込みの読みの数（ファイルの読み・#1821）: 今の晩と前の nights−1 晩の数えの行のうち、同じ台本（basename）の終わりの行の一番多い total。
 * 無ければ 0（初めての台本・置き場が無い）。係の区切りで hourReserve に渡す
 * @param {string | null | undefined} dir @param {string} script @param {number} nowMs @param {number} [nights] @returns {number}
 */
function expectedReadsOf(dir, script, nowMs, nights) {
  if (!dir || !script) return 0;
  const name = path.basename(String(script));
  let best = 0;
  for (let i = 0; i < (nights ?? 3); i++) {
    let txt = "";
    try { txt = fs.readFileSync(path.join(dir, `${nightKeyOf(nowMs - i * 24 * 3600000)}.jsonl`), "utf8"); } catch { continue; }
    for (const s of txt.split(/\r?\n/)) {
      if (!s.includes(name)) continue;
      let j; try { j = JSON.parse(s); } catch { continue; }
      if (j && j.script === name && !j.partial) best = Math.max(best, Number(j.total) || 0);
    }
  }
  return best;
}

/**
 * fetch を包む（1回だけ）。返す物は数えの口（試験で読む）。包まない時は null
 * @param {{ env?: Record<string, string | undefined>; dir?: string | null; now?: () => number; sleep?: (ms: number) => Promise<void>; label?: string }} [o]
 */
function installDbThrottle(o) {
  const opts = o ?? {};
  const env = opts.env ?? process.env;
  const g = /** @type {any} */ (globalThis);
  if (g[MARK]) return g[MARK];
  const cfg = rpsOf(env);
  if (!cfg) return null;
  const host = hostOf(env.NEXT_PUBLIC_SUPABASE_URL ?? "");
  if (!host || typeof g.fetch !== "function") return null;
  const dir = (opts.dir ?? String(env.EXAM_DB_THROTTLE_DIR ?? "").trim()) || null;
  const memoOn = String(env.EXAM_DB_READ_MEMO ?? "").trim().toLowerCase() === "on";
  const now = opts.now ?? (() => Date.now());
  const sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const inner = g.fetch;
  const gcra = createGcra(cfg.burst);
  const startMs = now();
  const st = {
    total: 0, writes: 0, waitedMs: 0, maxWaitMs: 0, dup: 0, memoHit: 0, paces: 0, paceWaited: 0, paceWaitedMs: 0, paceCapped: 0,
    /** @type {Record<string, number>} */ byHour: {}, /** @type {Record<string, number>} */ byMin: {}, /** @type {Record<string, number>} */ byTable: {},
  };
  /** @type {Map<string, { at: number; seq: number; res?: { status: number; statusText: string; headers: Array<[string, string]>; body: string } }>} */
  const memo = new Map();
  let writeSeq = 0, active = 1, lastBeat = 0, lastLive = startMs, registered = false, reqOff = false;
  const pid = process.pid;
  const script = () => path.basename(String(opts.label ?? process.argv[1] ?? "?"));
  const lineOf = (partial) => ({
    v: 1, pid, night: nightKeyOf(startMs), script: script(), wt: path.basename(process.cwd()),
    start: new Date(startMs).toISOString(), end: new Date(now()).toISOString(), rps: cfg.rps, reqRps: reqOff ? 0 : cfg.reqRps, total: st.total, writes: st.writes,
    waitedMs: Math.round(st.waitedMs), maxWaitMs: Math.round(st.maxWaitMs), dup: st.dup, memoHit: st.memoHit, memo: memoOn,
    paces: st.paces, paceWaited: st.paceWaited, paceWaitedMs: Math.round(st.paceWaitedMs), paceCapped: st.paceCapped,
    byHour: st.byHour, byMin: { ...pruneByMin(st.byMin, now()) }, byTable: st.byTable, ...(partial ? { partial: true } : {}),
  });
  const beat = (t) => {
    if (!dir) return;
    try {
      const ad = path.join(dir, "active");
      if (!registered) { fs.mkdirSync(ad, { recursive: true }); registered = true; }
      fs.writeFileSync(path.join(ad, `${pid}.json`), JSON.stringify({ pid, at: new Date(t).toISOString(), script: script(), byMin: pruneByMin(st.byMin, t) }));
      active = activeCount(dir, t);
    } catch { /* 印を書けなくても続ける（割らない） */ }
  };
  const writeLive = () => {
    if (!dir) return;
    try { const ld = path.join(dir, "live"); fs.mkdirSync(ld, { recursive: true }); fs.writeFileSync(path.join(ld, `${pid}.json`), JSON.stringify(lineOf(true))); } catch { /* */ }
  };
  /** @type {typeof fetch} */
  const wrapped = async function (input, init) {
    const shape = requestShapeOf(input, init, host);
    if (!shape) return inner(input, init);
    const t = now();
    st.total++;
    const hk = jstHourKey(t), mk = jstMinKey(t);
    st.byHour[hk] = (st.byHour[hk] ?? 0) + 1;
    st.byMin[mk] = (st.byMin[mk] ?? 0) + 1;
    st.byTable[shape.table] = (st.byTable[shape.table] ?? 0) + 1;
    if (shape.write) st.writes++;
    if (shape.flush) { writeSeq++; memo.clear(); }
    if (t - lastBeat >= ACTIVE_BEAT_MS) { lastBeat = t; beat(t); }
    if (t - lastLive >= LIVE_EVERY_MS) { lastLive = t; writeLive(); }
    // 同じ読みの繰り返し（30秒以内・間にこの処理の書きが無い）
    if (shape.memoKey) {
      const m = memo.get(shape.memoKey);
      if (m && t - m.at <= MEMO_TTL_MS && m.seq === writeSeq) {
        st.dup++;
        if (memoOn && m.res) { st.memoHit++; return new Response(m.res.body, { status: m.res.status, statusText: m.res.statusText, headers: m.res.headers }); }
      }
      if (!memoOn) { if (memo.size >= MEMO_MAX) memo.clear(); memo.set(shape.memoKey, { at: t, seq: writeSeq }); }
    }
    // 1本ごとの待ち（既定 off・EXAM_DB_REQ_RPS）。brain-exam は noRequestWaits() で止める（材料の 4〜8秒の競争を変えない）
    const w = cfg.reqRps > 0 && !reqOff ? gcra.take(t, shareOf(cfg.reqRps, active)) : 0;
    if (w > 0) { st.waitedMs += w; if (w > st.maxWaitMs) st.maxWaitMs = w; await sleep(w); }
    const res = await inner(input, init);
    if (memoOn && shape.memoKey && res.ok && shape.method === "GET") {
      try {
        const body = await res.text();
        const headers = /** @type {Array<[string, string]>} */ ([]);
        res.headers.forEach((v, k) => { if (k !== "content-length" && k !== "content-encoding") headers.push([k, v]); });
        if (body.length <= MEMO_BODY_MAX) { if (memo.size >= MEMO_MAX) memo.clear(); memo.set(shape.memoKey, { at: now(), seq: writeSeq, res: { status: res.status, statusText: res.statusText, headers, body } }); }
        return new Response(body, { status: res.status, statusText: res.statusText, headers });
      } catch { return res; }
    }
    return res;
  };
  // 前の包みの印（別クラウドの包み・録音の包みの Symbol 等）を写す（exam-frozen-input.installDbSnapshot・llm-cassette.wrapGlobalFetch と同じ）
  const prev = /** @type {any} */ (inner), next = /** @type {any} */ (wrapped);
  for (const k of [...Object.getOwnPropertyNames(prev), ...Object.getOwnPropertySymbols(prev)]) {
    if (k === "length" || k === "name" || k === "prototype") continue;
    try { if (!(k in next)) next[k] = prev[k]; } catch { /* */ }
  }
  next[MARK] = true;
  g.fetch = wrapped;
  // 区切りの待ち: 同じ処理のレーンは1本ずつ通す（待った後は 3秒あけて次を通す＝一度に走り出さない）
  /** @type {Promise<unknown>} */
  let paceChain = Promise.resolve();
  const hourCap = hourCapOf(env, cfg.rps); // #1821: 回の頭も直近1時間を見る（見込みは足さない＝回は小さい）
  const pace = () => {
    const run = paceChain.then(async () => {
      const r = await paceMachine({ dir, rps: cfg.rps, now, sleep, self: { pid, byMin: st.byMin }, hourCap });
      if (cfg.rps > 0) st.paces++;
      if (r.waitedMs) { st.paceWaited++; st.paceWaitedMs += r.waitedMs; if (r.capped) st.paceCapped++; await sleep(PACE_SPREAD_MS); }
      return r;
    });
    paceChain = run.then(() => undefined, () => undefined);
    return run;
  };
  const api = {
    cfg, host, dir, memoOn,
    stats: () => ({ ...st, byHour: { ...st.byHour }, byMin: { ...st.byMin }, byTable: { ...st.byTable } }),
    line: () => lineOf(false),
    setActive: (n) => { active = Math.max(1, n); },
    pace,
    noRequestWaits: () => { reqOff = true; },
  };
  g[MARK] = api;
  if (dir) {
    process.on("exit", () => {
      if (!st.total) return;
      try { fs.mkdirSync(dir, { recursive: true }); fs.appendFileSync(path.join(dir, `${nightKeyOf(startMs)}.jsonl`), JSON.stringify(lineOf(false)) + "\n"); } catch { /* */ }
      try { fs.unlinkSync(path.join(dir, "live", `${pid}.json`)); } catch { /* */ }
      try { fs.unlinkSync(path.join(dir, "active", `${pid}.json`)); } catch { /* */ }
    });
  }
  return api;
}

/**
 * 係が子の台本に渡す env（純）: NODE_OPTIONS に --require "<file>" を足す・数えの置き場・自動で包む印。
 * 止める時・file が無い時は {}。既に入っている時は足さない
 * @param {Record<string, string | undefined>} env @param {string} file @param {string} dir @param {(p: string) => boolean} [exists]
 * @returns {Record<string, string>}
 */
function preloadEnvOf(env, file, dir, exists) {
  if (String(env.EXAM_DB_THROTTLE ?? "").trim().toLowerCase() === "off") return {};
  const has = exists ?? ((p) => { try { return fs.existsSync(p); } catch { return false; } });
  if (!file || !has(file)) return {};
  const f = file.replace(/\\/g, "/");
  const cur = String(env.NODE_OPTIONS ?? "").trim();
  if (cur.includes(f)) return { EXAM_DB_THROTTLE_AUTO: "1", EXAM_DB_THROTTLE_DIR: env.EXAM_DB_THROTTLE_DIR || dir };
  return { NODE_OPTIONS: `${cur ? cur + " " : ""}--require "${f}"`, EXAM_DB_THROTTLE_AUTO: "1", EXAM_DB_THROTTLE_DIR: env.EXAM_DB_THROTTLE_DIR || dir };
}

exports.DEFAULT_RPS = DEFAULT_RPS;
exports.MEMO_TTL_MS = MEMO_TTL_MS;
exports.PACE_WINDOW_MS = PACE_WINDOW_MS;
exports.PACE_HOUR_WINDOW_MS = PACE_HOUR_WINDOW_MS;
exports.PACE_HOUR_LINE = PACE_HOUR_LINE;
exports.KEEP_MIN = KEEP_MIN;
exports.NO_FLUSH_TABLES = NO_FLUSH_TABLES;
exports.tableOfUrl = tableOfUrl;
exports.rpsOf = rpsOf;
exports.hourCapOf = hourCapOf;
exports.expectedReadsOf = expectedReadsOf;
exports.paceWhyOf = paceWhyOf;
exports.createGcra = createGcra;
exports.shareOf = shareOf;
exports.jstHourKey = jstHourKey;
exports.jstMinKey = jstMinKey;
exports.nightKeyOf = nightKeyOf;
exports.sumRecent = sumRecent;
exports.requestShapeOf = requestShapeOf;
exports.machineRecent = machineRecent;
exports.paceMachine = paceMachine;
exports.installDbThrottle = installDbThrottle;
exports.preloadEnvOf = preloadEnvOf;

// 係が NODE_OPTIONS=--require で読ませた時だけ、自分で包む（npx・tsx の親の処理は Supabase を呼ばない＝数えの行は出ない）
if (String(process.env.EXAM_DB_THROTTLE_AUTO ?? "") === "1") { try { installDbThrottle({ env: process.env }); } catch { /* 包めなくても台本は流す */ } }
