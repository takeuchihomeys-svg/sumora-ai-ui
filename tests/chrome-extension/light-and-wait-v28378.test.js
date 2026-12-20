/**
 * 2.8.378 竹内さん（2026-12-20【拡張を軽くする・詰まりを測る】）:
 *   ② 学びの束は中身が同じなら書かない／③ 写真の片付けは索引だけ／④ bulk-dl の受け口は1つ／
 *   ⑥ tempAdj は 100人分まで／⑦-2 API の待ちを1行（dl:api_wait）・束の版と本体の秒を分ける／⑦-3 A/B の切り替え
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..", "..");
const read = (f) => fs.readFileSync(path.join(root, "chrome-extension", f), "utf8");
const bg = read("background.js");
const popup = read("popup.js");
const bulk = read("bulk-dl.js");
const audit = read("search-audit.js");

let failed = 0;
function ok(name, cond) {
  if (cond) console.log("  ✅ " + name);
  else { console.log("  ❌ " + name); failed++; }
}

/** `function name(` から対応する } までを切り出す（中に文字の { } を持たない関数だけに使う） */
function fnSrc(src, name) {
  const re = new RegExp("(?:async )?function " + name + "\\(");
  const m = re.exec(src);
  if (!m) throw new Error("not found: " + name);
  let i = src.indexOf("{", m.index);
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}") { depth--; if (depth === 0) return src.slice(m.index, j + 1); }
  }
  throw new Error("unclosed: " + name);
}

(async () => {
  console.log("■ ⑦-2 API の待ちを1行に（dl:api_wait）");
  {
    const steps = [];
    const ctx = {
      Date, Math, Number, String, Array, Set, Promise, console,
      _auditTracker: { listOpen: () => [{ run_id: "r1" }, { runId: "r2" }] },
      _auditStep: (rid, k, d) => steps.push({ rid, k, d }),
    };
    vm.createContext(ctx);
    vm.runInContext(
      "var API_WAIT_RING_MAX = 30; var API_WAIT_SLOW_MS = 2000; var _apiWaitRing = []; var _apiWaitWrittenAt = 0;\n" +
      ["_apiWaitPush", "_apiWaitResultOf", "_apiWaitNoteServerMs", "_learnRefreshTimingStep", "_apiWaitLine", "_apiWaitFlushToOpenRuns"].map((n) => fnSrc(bg, n)).join("\n"),
      ctx,
    );
    vm.runInContext('_apiWaitPush("sent_rooms", 300, "ok"); _apiWaitPush("judge", 4200, "ok"); _apiWaitNoteServerMs("judge", 3900); _apiWaitPush("pending", 900, "timeout");', ctx);
    const line = vm.runInContext("_apiWaitLine(0)", ctx);
    ok("速く済んだ物は出さない", !/sent_rooms/.test(line));
    ok("2秒以上はサーバーの中の秒つきで出る", /judge 4\.2s ok srv3\.9s/.test(line));
    ok("失敗（timeout）は速くても出る", /pending 0\.9s timeout/.test(line));
    ok("新しい順・160字まで", line.indexOf("pending") < line.indexOf("judge") && line.length <= 160);
    ok("開いている回の全部へ1行", vm.runInContext("_apiWaitFlushToOpenRuns()", ctx) === true && steps.length === 2 && steps.every((s) => s.k === "dl:api_wait"));
    ok("書いた後の物が無ければ二度は書かない", vm.runInContext("_apiWaitFlushToOpenRuns()", ctx) === false && steps.length === 2);
    vm.runInContext("for (var i = 0; i < 40; i++) _apiWaitPush('x', 1, 'ok');", ctx);
    ok("輪は30件まで", vm.runInContext("_apiWaitRing.length", ctx) === 30);
    ok("TimeoutError は timeout・他は error", vm.runInContext("_apiWaitResultOf({name:'TimeoutError'}) + _apiWaitResultOf({name:'TypeError'})", ctx) === "timeouterror");

    steps.length = 0;
    vm.runInContext("var _t0 = Date.now() - 3000; _apiWaitRing.push({name:'learn_head', ms: 400, r:'ok', srv:null, at: Date.now()}); _apiWaitRing.push({name:'learn_body', ms: 2500, r:'ok', srv:null, at: Date.now()}); _learnRefreshTimingStep(_t0, {ok:true});", ctx);
    ok("束の読み直しは版と本体の秒を分けて1行", steps.length === 2 && steps[0].k === "dl:learn_refresh_ms" && /版0\.4s 本体2\.5s 取込/.test(steps[0].d));
    steps.length = 0;
    vm.runInContext("_learnRefreshTimingStep(Date.now(), {ok:true});", ctx);
    ok("速くて失敗も無い時は書かない", steps.length === 0);
  }
  ok("判定の返りの ms を添える", /_apiWaitNoteServerMs\("judge", data\.ms\)/.test(bg));
  ok("学びの束の本体は本体を読み終えるまで測る", /_timedFetchJson\("learn_body", /.test(bg) && /_timedFetchJson\("learn_all", /.test(bg));
  ok("心拍で開いている回へ流す", /_apiWaitFlushToOpenRuns\(\)/.test(bg.slice(bg.indexOf("async function _snapPollTick"), bg.indexOf("async function _snapPollTick") + 8000)));
  ok("新しい段の名前は点検で切られない（KEEP_STEP）", /dl:api_wait\|dl:learn_refresh_ms\|dl:ab_overlays_off\)\/;/.test(audit));

  console.log("\n■ ② 学びの束は中身が同じなら書かない");
  {
    const ctx = { JSON, Math };
    vm.createContext(ctx);
    vm.runInContext(fnSrc(bg, "_learnBodySig"), ctx);
    const a = vm.runInContext("_learnBodySig({x:1,y:[1,2]})", ctx);
    const b = vm.runInContext("_learnBodySig({x:1,y:[1,2]})", ctx);
    const c = vm.runInContext("_learnBodySig({x:1,y:[1,3]})", ctx);
    ok("同じ中身は同じ印・違えば別", a === b && a !== c && /^\d+:[0-9a-f]+$/.test(a));
  }
  ok("丸ごとの表 axlx_learn_by_site は読み出さない（小さな印 sites_have）", !/_LEARN_KEYS = \[[^\]]*"axlx_learn_by_site"/.test(bg) && /"axlx_learn_sites_have"/.test(bg));
  ok("同じ時は大きな書き込みを飛ばす", /_learnSameBody/.test(bg));

  console.log("\n■ ③ 写真の片付けは索引だけ");
  {
    const store = {};
    let getNullCount = 0;
    const local = {
      get: async (keys) => {
        if (keys === null) { getNullCount++; return JSON.parse(JSON.stringify(store)); }
        const o = {};
        (Array.isArray(keys) ? keys : [keys]).forEach((k) => { if (k in store) o[k] = JSON.parse(JSON.stringify(store[k])); });
        return o;
      },
      set: async (o) => { Object.assign(store, JSON.parse(JSON.stringify(o))); },
      remove: async (ks) => { (Array.isArray(ks) ? ks : [ks]).forEach((k) => delete store[k]); },
    };
    const ctx = { chrome: { storage: { local } }, Date, Math, Number, String, Array, Set, Promise, Object, console: { log() {}, warn() {} } };
    vm.createContext(ctx);
    vm.runInContext(
      "var SHOT_LOCAL_MAX_COUNT = 24; var SHOT_LOCAL_MAX_BYTES = 3*1024*1024; var SHOT_META_MAX_COUNT = 200;" +
      "var SHOT_INDEX_KEY = 'axlx_shot_index'; var SHOT_INDEX_MAX = 215; var SHOT_TRIM_EVERY_N = 10; var SHOT_TRIM_EVERY_MS = 30000;" +
      "var _shotIndexChain = Promise.resolve(); var _shotsSinceTrim = 0; var _shotLastTrimAt = 0;\n" +
      ["_shotIndexUpdate", "_shotIndexAdd", "_shotIndexEnsure", "_trimShotsSoon", "_trimShots"].map((n) => fnSrc(bg, n)).join("\n"),
      ctx,
    );
    for (let i = 0; i < 230; i++) store["shot_" + i] = { at: 1000 + i, cloud: true };
    store.axlx_learn_next__realpro = { big: "x".repeat(1000) };
    const del1 = await vm.runInContext("_trimShots()", ctx);
    ok("索引が無い時だけ1回丸ごと読んで作る", getNullCount === 1 && Array.isArray(store.axlx_shot_index));
    ok("目印だけは200件まで（古い順に消す）", del1 === 30 && !("shot_0" in store) && ("shot_229" in store) && store.axlx_shot_index.length === 200);
    for (let i = 230; i < 235; i++) { store["shot_" + i] = { at: 1000 + i, cloud: true }; await vm.runInContext("_shotIndexAdd('shot_" + i + "', " + (1000 + i) + ", 0)", ctx); }
    const del2 = await vm.runInContext("_trimShots()", ctx);
    ok("2回目からは丸ごと読まない", getNullCount === 1 && del2 === 5 && store.axlx_shot_index.length === 200);
    vm.runInContext("_shotLastTrimAt = Date.now(); _shotsSinceTrim = 0;", ctx);
    let ran = 0;
    for (let i = 0; i < 9; i++) ran += await vm.runInContext("_trimShotsSoon().then(function(){ return _shotsSinceTrim === 0 ? 1 : 0; })", ctx);
    ok("撮るたびには片付けない（9枚目までは片付けない）", ran === 0);
    await vm.runInContext("_trimShotsSoon()", ctx);
    ok("10枚目で片付ける", vm.runInContext("_shotsSinceTrim", ctx) === 0);
  }

  console.log("\n■ ④ bulk-dl の受け口は1つ");
  ok("chrome.storage.onChanged に付けるのは1か所だけ", (bulk.match(/chrome\.storage\.onChanged\.addListener\(/g) || []).length === 1);
  ok("今までの9つは振り分けの受け口へ", (bulk.match(/_onStorageChange\(function/g) || []).length === 9);
  ok("1つが落ちても他は動く（try で包む）", /try \{ _storageChangeHandlers\[i\]\(ch, area\); \} catch/.test(bulk));

  console.log("\n■ ⑥ tempAdj は 100人分まで（古い順に消す）");
  {
    const m = new Map();
    const ls = {
      get length() { return m.size; },
      key: (i) => [...m.keys()][i] || null,
      getItem: (k) => (m.has(k) ? m.get(k) : null),
      setItem: (k, v) => m.set(k, String(v)),
      removeItem: (k) => m.delete(k),
    };
    const ctx = { localStorage: ls, JSON, Date, Number, Array };
    vm.createContext(ctx);
    vm.runInContext("const TEMP_ADJ_MAX_KEYS = 100;\n" + fnSrc(popup, "_pruneTempAdjKeys"), ctx);
    for (let i = 0; i < 105; i++) ls.setItem("tempAdj_" + i, JSON.stringify([{ area: "a", last_used: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString() }]));
    ls.setItem("tempAdj_bad", "not json");
    ls.setItem("other_key", "x");
    const n = vm.runInContext("_pruneTempAdjKeys()", ctx);
    ok("100人分を超えた分だけ消す", n === 6 && [...m.keys()].filter((k) => k.startsWith("tempAdj_")).length === 100);
    ok("読めない物と古い物から消す・新しい物は残す", !m.has("tempAdj_bad") && !m.has("tempAdj_0") && m.has("tempAdj_104"));
    ok("他のキーは触らない", m.has("other_key"));
    ok("100以下なら何もしない", vm.runInContext("_pruneTempAdjKeys()", ctx) === 0);
  }
  ok("保存のたびに片付ける", /localStorage\.setItem\("tempAdj_" \+ cid, JSON\.stringify\(hist\)\); \} catch \(_\) \{\}\r?\n\s*try \{ _pruneTempAdjKeys\(\); \}/.test(popup));

  console.log("\n■ ⑦-3 A/B の切り替え（既定は今まで通り）");
  const AB = /localStorage\.getItem\("axlx_ab_overlays_off"\) === "1"/;
  ok("帯（underbar）", AB.test(read("underbar.js")));
  ok("点数（score-overlay）", AB.test(read("score-overlay.js")));
  ok("カーソル（pointer-ui は描かずに null）", AB.test(read("pointer-ui.js")));
  ok("切った回は点検に印（dl:ab_overlays_off）", /_liveDlStep\("ab_overlays_off"/.test(bulk));

  console.log("\n■ ⑦-1 記録の字数は160");
  ok("bulk-dl の live 段は160字", /d: d == null \? null : String\(d\)\.slice\(0, 160\)/.test(bulk));

  if (failed) { console.log("FAIL " + failed); process.exit(1); }
  console.log("OK");
})().catch((e) => { console.log("ERROR " + (e && e.stack || e)); process.exit(1); });
