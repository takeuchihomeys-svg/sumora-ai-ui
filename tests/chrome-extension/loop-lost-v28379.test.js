/**
 * 2.8.379 竹内さん（2026-12-20【リアプロで検索が止まる原因】）:
 *   本番の止まり24回の多くは、裏（SW）が落ちて一括ループが消え、その客の回が閉じられないまま次の客から続いていた。
 *   ① 続ける・終える時に開いたままの一括の回を loop_lost で閉じる
 *   ② 3秒を超える待ちを session に置き、起き直した時に「何を待っている最中だったか」を1行（sw_lost_inflight）
 *   ③ 再読み込みで戻せなかった一括の回を番号の控え（local）から閉じる（段は送らない＝DB の段を消さない）
 *   ④ 起き直し後の見張りがどの印で待っているかを残す（sw_wd_wait）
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
  console.log("■ ① 途切れたループの開いたままの回を閉じる");
  {
    const now = Date.now();
    const steps = [];
    const fins = [];
    const open = [
      { run_id: "a", trigger: "bulk_manual", site: "realpro", steps: [{ k: "dl:send_bar_show", at: now - 10 * 60000 }, { k: "sw_restart_restored", at: now - 1000 }, { k: "bulk_kick", at: now - 500 }] },
      { run_id: "b", trigger: "bulk_manual", site: "itandi", steps: [] },
      { run_id: "c", trigger: "single", site: "realpro", steps: [] },
      { run_id: "d", trigger: "bulk_manual", site: "realpro", steps: [] },
    ];
    const ctx = {
      Date, Math, Number, String, Array, RegExp,
      self: { AxlxSearchAudit: { siteKey: (s) => (s === "realnetpro" ? "realpro" : s) } },
      _auditTracker: { listOpen: () => open.slice() },
      _auditStep: (rid, k, d) => steps.push({ rid, k, d }),
      _auditFinish: (rid, x) => fins.push({ rid, x }),
    };
    vm.createContext(ctx);
    const m = /var BULK_RESUME_MARK_STEP = [^\n]+\n/.exec(bg);
    vm.runInContext(m[0] + fnSrc(bg, "_auditCloseLostBulkRuns"), ctx);
    const n = vm.runInContext('_auditCloseLostBulkRuns("sw_restart", "realnetpro")', ctx);
    ok("同じサイトの一括の回だけ閉じる（人の回・別サイトは触らない）", n === 2 && fins.map((f) => f.rid).join(",") === "a,d");
    ok("閉じる種類は loop_lost", fins.every((f) => f.x.error_kind === "loop_lost" && /^loop_lost: /.test(f.x.error)));
    const sa = steps.find((s) => s.rid === "a");
    ok("最後の動きは再開の印を飛ばした段・空いた分を書く", sa && sa.k === "bulk_loop_lost" && /最後の動き dl:send_bar_show から10\.0分/.test(sa.d) && /sw_restart/.test(sa.d));
    ok("段が無い回は none と ?", /none から\?/.test(steps.find((s) => s.rid === "d").d));
  }
  ok("再開（_manualBulkRun の resume）で閉じる・戻しを待ってから",
    /await _auditRestoreP; _auditCloseLostBulkRuns\(String\(o\.why \|\| "resume"\), _bulkSite\)/.test(bg));
  ok("全員済み（kick_end）でも閉じる", /_auditCloseLostBulkRuns\("kick_end:" \+ String\(why \|\| ""\), q\.site\)/.test(bg));
  ok("古い一括（stale_on_start）でも閉じる", /_auditCloseLostBulkRuns\("stale_on_start", q\.site\)/.test(bg));

  console.log("\n■ ② 3秒を超える待ちだけ session に置く");
  {
    const store = {};
    const timers = [];
    const fakeNow = { t: 1000000 };
    const ctx = {
      Math, Number, String, Array, Map,
      Date: { now: () => fakeNow.t },
      setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
      chrome: { storage: { session: { set: (o) => Object.assign(store, o), remove: (k) => { delete store[k]; } } } },
    };
    vm.createContext(ctx);
    vm.runInContext(
      'var SW_INFLIGHT_KEY = "axlx_sw_inflight"; var SW_INFLIGHT_PERSIST_MS = 3000; var _swInflight = new Map(); var _swInflightSeq = 0; var _swInflightWritten = false; var _swInflightT = null;\n' +
      ["_swInflightPersist", "_swInflightStart", "_swInflightEnd", "_swLostNote"].map((n) => fnSrc(bg, n)).join("\n"),
      ctx,
    );
    vm.runInContext('var f1 = _swInflightStart("judge"); var f2 = _swInflightStart("merge_send");', ctx);
    vm.runInContext("_swInflightEnd(f1);", ctx);
    ok("短く済んだ待ちは書かない", !store.axlx_sw_inflight);
    fakeNow.t += 3100;
    vm.runInContext("_swInflightT = null;", ctx);
    timers.shift().fn();
    ok("3秒を超えた待ちは書く", store.axlx_sw_inflight && store.axlx_sw_inflight.list.length === 1 && store.axlx_sw_inflight.list[0].n === "merge_send");
    vm.runInContext("_swInflightEnd(f2);", ctx);
    ok("済んだら消す", !store.axlx_sw_inflight);

    const note = vm.runInContext('_swLostNote({ at: 1000000 + 40000, list: [{ n: "merge_send", at: 1000000 }] }, 1000000 + 3100 - 25000, "wait_batch_done", "2.8.378", "2.8.379")', ctx);
    ok("起き直しの1行: 心拍・待っていた物・段・版", /最後の心拍 25秒前/.test(note) && /待っていた物 merge_send 40s以上/.test(note) && /段=wait_batch_done/.test(note) && /版 2\.8\.378→2\.8\.379（再読み込み）/.test(note));
    ok("材料が無ければ空", vm.runInContext("_swLostNote(null, null, null, '2.8.379', '2.8.379')", ctx) === "");
  }
  ok("API の待ちを測る所で印を付ける", /var fid = _swInflightStart\(name\);[\s\S]{0,400}finally \{\r?\n\s*_swInflightEnd\(fid\);/.test(fnSrc(bg, "_timedFetch")));
  ok("送付の資料取り込みと merge に印", /_swInflightStart\("pdf_up"\)/.test(bg) && /_swInflightStart\("merge_send"\)/.test(bg));
  ok("起き直した一括の回へ sw_lost_inflight", /"sw_lost_inflight", lostNote/.test(bg));

  console.log("\n■ ③ 再読み込みで戻せなかった回を閉じる（段は送らない）");
  {
    const posts = [];
    const ctx = { String, self: { AxlxSearchAudit: { post: (b) => posts.push(b) } } };
    vm.createContext(ctx);
    vm.runInContext(fnSrc(bg, "_auditCloseOrphanBulkRun"), ctx);
    vm.runInContext('_auditCloseOrphanBulkRun({ run_id: "x1", site: "realpro" }, "拡張の再読み込み")', ctx);
    ok("finished を loop_lost で送る", posts.length === 1 && posts[0].phase === "finished" && posts[0].error_kind === "loop_lost" && posts[0].brain === true);
    ok("段・版を送らない（DB の段と元の版を上書きしない）", !("steps" in posts[0]) && !("ext_version" in posts[0]));
  }
  {
    const written = [];
    const ctx = { Date, Number, String, Array, chrome: { storage: { local: { set: (o) => written.push(o) } } } };
    vm.createContext(ctx);
    vm.runInContext('var AUDIT_BULK_INDEX_KEY = "axlx_audit_bulk_open"; var _auditBulkIndexReady = false; var _auditBulkIndexSig = null;\n' + fnSrc(bg, "_auditBulkIndexSync"), ctx);
    const runs = [{ run_id: "a", trigger: "bulk_manual", site: "realpro", started_at: 5, steps: [1, 2] }, { run_id: "s", trigger: "single" }];
    vm.runInContext("_auditBulkIndexSync(" + JSON.stringify(runs) + ")", ctx);
    ok("戻しの読み取りが済むまでは書かない", written.length === 0);
    vm.runInContext("_auditBulkIndexReady = true; _auditBulkIndexSync(" + JSON.stringify(runs) + ")", ctx);
    ok("一括の回の番号だけ（段は持たない）", written.length === 1 && written[0].axlx_audit_bulk_open.runs.length === 1 && !("steps" in written[0].axlx_audit_bulk_open.runs[0]));
    vm.runInContext("_auditBulkIndexSync(" + JSON.stringify(runs) + ")", ctx);
    ok("番号の並びが同じなら書かない", written.length === 1);
  }
  ok("戻しで index にあって戻せなかった回を閉じる", /_auditCloseOrphanBulkRun\(e, why/.test(bg) && /AUDIT_ORPHAN_CLOSE_MAX_MS = 3 \* 3600 \* 1000/.test(bg));

  console.log("\n■ ④ 起き直し後の見張りの待ちを残す");
  ok("sw_wd_wait を1回目と5回ごと", /if \(_swTry === 0 \|\| _swTry % 5 === 4\)/.test(bg) && /"sw_wd_wait"/.test(bg));
  ok("新しい段の名前は点検で切られない（KEEP_STEP）", /\|bulk_loop_lost\|sw_lost_inflight\|sw_wd_wait[|)]/.test(audit));

  console.log("\n■ ⑤ 送付完了の合図（batch_done）だけを「送付済み」の正本にする（2.8.399）");
  {
    const now = Date.now();
    const steps = [];
    const fins = [];
    const open = [
      // 送付完了の合図を受け取った → 送付0件でも「送付済み（回を閉じる）」＝loop_lost にしない
      { run_id: "e", trigger: "bulk_manual", site: "realpro", steps: [{ k: "dl:send_bar_show", at: now - 1000 }], result: { batch_done: true, sent_count: 0, count_number: 289 } },
      // 合図が無く、件数は読めた（289）が送付0件 → 送付の途中で裏が落ちた止まり（loop_lost）
      { run_id: "f", trigger: "bulk_manual", site: "realpro", steps: [{ k: "dl:send_bar_show", at: now - 1000 }], result: { sent_count: 0, count_number: 289 } },
    ];
    const ctx = {
      Date, Math, Number, String, Array, RegExp,
      self: { AxlxSearchAudit: { siteKey: (s) => (s === "realnetpro" ? "realpro" : s) } },
      _auditTracker: { listOpen: () => open.slice() },
      _auditStep: (rid, k, d) => steps.push({ rid, k, d }),
      _auditFinish: (rid, x) => fins.push({ rid, x }),
    };
    vm.createContext(ctx);
    const m = /var BULK_RESUME_MARK_STEP = [^\n]+\n/.exec(bg);
    vm.runInContext(m[0] + fnSrc(bg, "_auditCloseLostBulkRuns"), ctx);
    vm.runInContext('_auditCloseLostBulkRuns("sw_restart", "realnetpro")', ctx);
    ok("合図あり（batch_done）は loop_lost にしない（送付0件でも）",
      fins.find((f) => f.rid === "e") && !fins.find((f) => f.rid === "e").x.error_kind
      && steps.some((s) => s.rid === "e" && s.k === "kick_advance_finished"));
    ok("合図なし・送付0件・件数ありは loop_lost で止まりを検知する",
      fins.find((f) => f.rid === "f") && fins.find((f) => f.rid === "f").x.error_kind === "loop_lost"
      && steps.some((s) => s.rid === "f" && s.k === "bulk_loop_lost"));
  }

  console.log(failed ? "\n❌ " + failed + " 件失敗" : "\n✅ 全部通った");
  process.exit(failed ? 1 : 0);
})();
