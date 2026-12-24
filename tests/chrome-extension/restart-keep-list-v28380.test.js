/**
 * 2.8.380 竹内さん（2026-12-20）「並べ替えの次の物件取得を把握しておらず、保険のリセットがいまの次の動きになっている。
 *   物件取得に移る手順を把握して、取得する物件が無かった場合の保険なので、物件取得が優先されるようにする」
 *   本番 #1776: 検索→並べ替えの最中に裏が落ち、検索済みの印を書く前（await の間）だった。起き直しは「検索前」と見て
 *   同じ客を入力前リセットからやり直し、並べ替えの窓に見送られて「押せなかった→リセット保険」がいまになった。
 *   ① 検索済みの印は fill_done の直後に await を挟まず書く
 *   ② 起き直しの「検索済み」に、並べ替えの窓（この客・期限内）と戻した一括の回の fill_done(ok) を足す
 *   ③ どの証拠で続けたかを sw_restart_keep_list に残す（守る段）
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..", "..");
const read = (f) => fs.readFileSync(path.join(root, "chrome-extension", f), "utf8");
const bg = read("background.js");
const audit = read("search-audit.js");

let failed = 0;
function ok(name, cond) {
  if (cond) console.log("  ✅ " + name);
  else { console.log("  ❌ " + name); failed++; }
}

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

function makeCtx(quiet, openRuns) {
  const ctx = {
    QUIET_KEY: "axlx_quiet",
    _auditRestoreP: Promise.resolve(),
    _auditTracker: { listOpen: () => openRuns },
    chrome: { storage: { session: { get: async () => (quiet ? { axlx_quiet: quiet } : {}) } } },
    Date, Number, String, Array,
  };
  vm.createContext(ctx);
  vm.runInContext(fnSrc(bg, "_bulkSearchedEvidence"), ctx);
  return ctx;
}

(async () => {
  const now = Date.now();
  console.log("■ ② 起き直しの検索済みの証拠");
  {
    let c = makeCtx({ kind: "sort", cid: "42", since: now - 40000, until: now + 100000 }, []);
    ok("並べ替えの窓（この客・期限内）→ sort_window", (await c._bulkSearchedEvidence("42", 0)) === "sort_window");
    ok("並べ替えの窓が別の客 → 証拠にしない", (await c._bulkSearchedEvidence("43", 0)) === "");
    c = makeCtx({ kind: "sort", cid: "42", since: now - 200000, until: now - 1000 }, []);
    ok("並べ替えの窓が期限切れ → 証拠にしない", (await c._bulkSearchedEvidence("42", 0)) === "");
    c = makeCtx({ kind: "reset", cid: "42", since: now - 1000, until: now + 100000 }, []);
    ok("リセットの窓は検索済みの証拠にしない", (await c._bulkSearchedEvidence("42", 0)) === "");
    c = makeCtx({ kind: "sort", cid: "42", since: now - 40000, until: now + 100000 }, []);
    ok("第2希望を開いた後なら、その前の並べ替えの窓は使わない", (await c._bulkSearchedEvidence("42", now - 10000)) === "");

    const run = (cid, trig, steps) => ({ run_id: "r", trigger: trig, property_customer_id: cid, steps });
    c = makeCtx(null, [run("42", "bulk_manual", [{ k: "begin", at: now - 300000 }, { k: "fill_done", d: "ok", at: now - 40000 }])]);
    ok("戻した一括の回に fill_done(ok) → run_fill_done", (await c._bulkSearchedEvidence("42", 0)) === "run_fill_done");
    c = makeCtx(null, [run("42", "bulk_manual", [{ k: "fill_done", d: "error: x", at: now - 40000 }])]);
    ok("fill_done が失敗 → 証拠にしない", (await c._bulkSearchedEvidence("42", 0)) === "");
    c = makeCtx(null, [run("42", "bulk_manual", [{ k: "fill_done", d: "ok", at: now - 25 * 60000 }])]);
    ok("fill_done が20分より前 → 証拠にしない", (await c._bulkSearchedEvidence("42", 0)) === "");
    c = makeCtx(null, [run("42", "manual", [{ k: "fill_done", d: "ok", at: now - 40000 }])]);
    ok("一括でない回は証拠にしない", (await c._bulkSearchedEvidence("42", 0)) === "");
    c = makeCtx(null, [run("42", "bulk_manual", [{ k: "fill_done", d: "ok", at: now - 40000 }])]);
    ok("第2希望を開いた後なら、その前の fill_done は使わない", (await c._bulkSearchedEvidence("42", now - 10000)) === "");
    ok("cid 無し → 空", (await c._bulkSearchedEvidence("", 0)) === "");
  }

  console.log("■ 起き直し・続ける・見張りの3か所が同じ判断を通る");
  {
    const open = fnSrc(bg, "_bulkSameCidSearchOpen");
    ok("_bulkSameCidSearchOpen が証拠を見る", /await _bulkSearchedEvidence\(cid, t2Open\)/.test(open));
    ok("起き直しは _bulkSameCidSearchOpen で検索済みを決める", /_searchedSw = await _bulkSameCidSearchOpen\(String\(q\.cid\)\)/.test(bg));
    ok("続ける（_bulkKick）も同じ関数", /_sendOpenKick = await _bulkSameCidSearchOpen\(q\.cid\)/.test(bg));
    ok("見張りも同じ関数", /_wdOpen = _wdCid \? await _bulkSameCidSearchOpen\(_wdCid\)/.test(bg));
    const i = bg.indexOf("_searchedSw = await _bulkSameCidSearchOpen");
    const keep = bg.indexOf('"sw_restart_keep_list"', i);
    const before = bg.indexOf('_bulkKick("sw_restart_before_search"', i);
    ok("③ 検索済みなら sw_restart_keep_list を残す（入れ直しの分かれより前）", keep > i && before > keep);
  }

  console.log("■ ① 検索済みの印は await を挟まず書く");
  {
    const a = bg.indexOf("★ 2.8.375: 検索が終わった時点で印を残す");
    const b = bg.indexOf("_stampLastSearchDone(customerId", a);
    const seg = a > 0 && b > a ? bg.slice(a, b) : "";
    ok("印の場所が見つかる", seg.length > 0);
    ok("印の前に await が無い", seg.length > 0 && !/\bawait\b/.test(seg));
    ok("印の前の値は手元（self._axlxLastSearchDone）から", /self\._axlxLastSearchDone && String\(self\._axlxLastSearchDone\.cid\) === String\(customerId\)/.test(seg));
  }

  console.log("■ ③ 守る段");
  ok("KEEP_STEP に sw_restart_keep_list", /\|sw_restart_keep_list[|)]/.test(audit));

  if (failed) { console.log("\n❌ " + failed + " 件失敗"); process.exit(1); }
  console.log("\n✅ 全部通過");
})();
