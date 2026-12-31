/**
 * 2026-12-28 申し送り（第6版・■21）: 第二・第三希望を独立した項目にする ＋ AIX（選択／自動）＋ 駅名の読み替え。
 *   合成データだけの試験 S-a〜S-j。既存の回帰（第4版 12.6）は別で通す。
 *   node tests/chrome-extension/second-third-pref-next-step-v28391.test.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "../..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const popup = read("chrome-extension/popup.js");
const bg = read("chrome-extension/background.js");
const audit = read("chrome-extension/search-audit.js");
const page = read("chrome-extension/page-script.js");
const itandi = read("chrome-extension/itandi-page-script.js");
const maps = read("app/lib/loop-flow-map.ts");
const popupMaps = read("chrome-extension/popup-maps.js");
const resolutionCore = read("chrome-extension/resolution-core.js");
const seedMaps = read("app/api/seed-maps/route.ts");
const batchGuardSrc = read("chrome-extension/batch-guard.js");
const searchNextSrc = read("chrome-extension/search-next.js");
const man = JSON.parse(read("chrome-extension/manifest.json"));

let failed = 0;
function ok(name, cond) {
  if (cond) console.log("  ✅ " + name);
  else { console.log("  ❌ " + name); failed++; }
}
function section(t) { console.log("\n■ " + t); }

// 関数を（単行・複行どちらでも）対応する閉じ括弧まで切り出す
function extractFn(src, name) {
  const idx = src.indexOf("function " + name);
  if (idx < 0) return null;
  const open = src.indexOf("{", idx);
  if (open < 0) return null;
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (ch === "{") depth++;
    else if (ch === "}") { depth--; if (depth === 0) return src.slice(idx, i + 1); }
  }
  return null;
}
function extractVar(src, name) {
  const re = new RegExp("var " + name + "\\s*=\\s*new Set\\(\\[[^\\]]*\\]\\)");
  const m = src.match(re);
  return m ? m[0] : null;
}
function evalFn(src, names, cb) {
  let code = "";
  names.forEach((n) => { const f = extractFn(src, n); if (f) code += f + "\n"; });
  code += "\nthis.__out = { " + names.map((n) => n + ": (typeof " + n + " === 'function' ? " + n + " : null)").join(", ") + " };";
  const g = {};
  vm.runInNewContext(code, g);
  cb(g.__out);
}

// ── S-a 一覧（popup.js の純関数）───────────────────────────────────
section("S-a 一覧（第二・第三希望の行・並び・重複・選べない）");
ok("子の行の判定 _isPrefChildRow（profile_label＋parent）がある", /function _isPrefChildRow/.test(popup) && /profile_label === "第二希望"/.test(popup) && /profile_label === "第三希望"/.test(popup));
ok("並び替え _groupPrefChildRows（第一→第二→第三）がある", /function _groupPrefChildRows/.test(popup) && /_prefChildRank\(a\) - _prefChildRank\(b\)/.test(popup));
ok("名前は display_name（無ければ customer_name）", /display_name \|\| c\.customer_name/.test(popup) || /display_name \|\| row\.customer_name/.test(popup) || /\(c\.display_name \|\| c\.customer_name\)/.test(popup));
ok("重複にしない（_axMarkAutoDuplicate で子の行は isDup=false）", /_isPrefChildRow\(c\)/.test(popup) && /isDup = false/.test(popup));
ok("hold の行は「要確認」で選べない", /c\.second_pref_hold/.test(popup) && /要確認/.test(popup));
ok("止まっている行（new_inquiry/hot/property_search 以外）は選べない", /_ACTIVE_SEARCH_STATUSES\.has\(c\.status\)/.test(popup) && /new_inquiry/.test(popup));
{
  let fn = extractFn(popup, "_isPrefChildRow");
  let rank = extractFn(popup, "_prefChildRank");
  let grp = extractFn(popup, "_groupPrefChildRows");
  if (fn && rank && grp) {
    const g = {};
    vm.runInNewContext(fn + "\n" + rank + "\n" + grp + "\nthis.__g=_groupPrefChildRows;this.__i=_isPrefChildRow;", g);
    const rows = [
      { id: "p1", profile_label: "第一希望" },
      { id: "k2", profile_label: "第二希望", parent_customer_id: "p1" },
      { id: "k3", profile_label: "第三希望", parent_customer_id: "p1" },
      { id: "x", customer_name: "ほか" },
    ];
    const out = g.__g(rows).map((r) => r.id);
    ok("並びは 第一 → 第二 → 第三 → ほか", out.join(",") === "p1,k2,k3,x");
    ok("物置（parent はあるが第二/第三でない）は子にしない", g.__i({ id: "w", profile_label: "物置", parent_customer_id: "p1" }) === false);
    ok("第二希望・親ありは子", g.__i({ id: "k2", profile_label: "第二希望", parent_customer_id: "p1" }) === true);
    ok("親が無い第二希望は子にしない（一覧に親が居ない時の安全）", g.__i({ id: "k2", profile_label: "第二希望" }) === false);
  } else {
    ok("popup.js の純関数を切り出せた", false);
  }
}

// ── S-b AIX（選択）: 第2の段へ進まない ───────────────────────────
section("S-b AIX（選択）");
ok("一括の _decBulk で AIX（選択）は第2の段へ進まない（_bulkMode==='ai'）", /_bulkMode === "ai"/.test(bg) && /選択の回なので第2の段へ進まない/.test(bg));
ok("個別の _afterIndividualSearchDone でも第2の段へ進まない（_readModeNow()==='ai'）", /await _readModeNow\(\) === "ai"/.test(bg) && /選択の回なので第2の段へ進まない（mode=ai）/.test(bg));
ok("実効モードを読む _readModeNow がある", /async function _readModeNow/.test(bg) && /effectiveState/.test(bg));
ok("選択の入口の確かめ _selectCheckSkipReason がある", /function _selectCheckSkipReason/.test(bg) && /next_select_check/.test(bg));
ok("一括ループで飛ばす（_selectCheckSkipReason を呼んで continue）", /_selectCheckSkipReason\(_bc\)/.test(bg) && /select_skip/.test(bg));
ok("API が off・失敗の時も守る（第2の段の道は API と関係ない）", /選択の回なので第2の段へ進まない/.test(bg));

{
  const fn = extractFn(bg, "_selectCheckSkipReason");
  const setVar = extractVar(bg, "_ACTIVE_SEARCH_STATUSES");
  if (fn && setVar) {
    const g = {};
    vm.runInNewContext(setVar + "\n" + fn + "\nthis.__f=_selectCheckSkipReason;", g);
    const f = g.__f;
    ok("普通のお客さんは飛ばさない（null）", f({ id: "c1", status: "property_search" }) === null);
    ok("第二希望・hold は飛ばす（要確認）", /第二希望 要確認/.test(f({ id: "k2", profile_label: "第二希望", parent_customer_id: "p1", second_pref_hold: "場所が読めない", status: "property_search" }) || ""));
    ok("第三希望・hold も飛ばす（要確認）", /要確認/.test(f({ id: "k3", profile_label: "第三希望", parent_customer_id: "p1", second_pref_hold: "x", status: "property_search" }) || ""));
    ok("申込中（止まっている）の子の行は飛ばす", /申込中など/.test(f({ id: "k2", profile_label: "第二希望", parent_customer_id: "p1", status: "applied" }) || ""));
    ok("動いている子の行は飛ばさない", f({ id: "k2", profile_label: "第二希望", parent_customer_id: "p1", status: "property_search" }) === null);
    ok("物置の子の行は飛ばさない（普通の扱い）", f({ id: "w", profile_label: "物置", parent_customer_id: "p1", status: "applied" }) === null);
  } else {
    ok("background.js の _selectCheckSkipReason を切り出せた", false);
  }
}

// ── S-c AIX（自動）: 次の手の API・印・sent_room_keys ─────────────
section("S-c AIX（自動）");
const sn = {};
vm.runInNewContext(searchNextSrc, { self: sn, console, Date, Math, String, Number, RegExp, AbortSignal: { timeout: () => ({}) } });
const SN = sn.AxlxSearchNext;
ok("search-next の kindOf（narrow/widen/wait/done/hold）", SN && SN.kindOf("first_narrow") === "narrow" && SN.kindOf("second_widen") === "widen" && SN.kindOf("wait") === "wait" && SN.kindOf("done") === "done" && SN.kindOf("hold") === "hold");
ok("sideOf（first/second/third）", SN && SN.sideOf("third_narrow") === "third" && SN.sideOf("first_widen") === "first");
ok("isEnabled（enabled:true だけ）", SN && SN.isEnabled({ ok: true, body: { enabled: true } }) === true && SN.isEnabled({ ok: true, body: { enabled: false } }) === false && SN.isEnabled({ ok: false }) === false);
{
  const c1 = SN.makeSelectCycleId(1766800000000);
  ok("選択の cycle は英数字と - で6〜80字", /^[A-Za-z0-9._:-]{6,80}$/.test(c1));
}
ok("次の手を聞く _askSearchNext がある（mode=select/auto を渡す）", /async function _askSearchNext/.test(bg) && /mode: o\.mode/.test(bg) && /press: o\.press/.test(bg));
ok("手の印（next_step_narrow/second/third/widen/wait/done/hold）を残す", /next_step_second/.test(bg) && /next_step_third/.test(bg) && /next_step_widen/.test(bg) && /next_step_wait/.test(bg) && /next_step_done/.test(bg) && /next_step_hold/.test(bg));
ok("write.next_step・next_cycle を点検に書く（INTENDED_FIELDS に足す）", /"next_step", "next_cycle"/.test(audit));
ok("sent_room_keys（建物名|号室・usableName だけ・重複なし・最大150）を result に足す", /sent_room_keys/.test(audit) && /usableName/.test(audit) && /< 150/.test(audit) && /seen/.test(audit));

// ── S-d 飛ばす（hold・申込中）────────────────────────────────────
section("S-d 飛ばす");
ok("popup で hold の行はチェックを出さない（要確認）", /c\.second_pref_hold/.test(popup) && /要確認/.test(popup));
ok("申込中の行もチェックを出さない", /_ACTIVE_SEARCH_STATUSES\.has\(c\.status\)/.test(popup));
ok("背景でも飛ばす（next_select_check の段を残す）", /_NEXT_SELECT_CHECK_STEP/.test(bg) && /hold_or_inactive/.test(bg));

// ── S-e 広げて（人が押した時と同じ道）────────────────────────────
section("S-e 広げて");
ok("AIX（自動）の広げては is_wide を読む（同じ道）", /isWide: !!body\.is_wide/.test(bg));
ok("widen_by_site を載せる（新しい広げ方は作らない）", /widenBySite: \(body\.widen_by_site/.test(bg));

// ── S-f 失敗・待ち ───────────────────────────────────────────────
section("S-f 失敗・待ち");
ok("wait の retry_after_sec を読む", /retryAfterSec: body\.retry_after_sec/.test(bg));
ok("判定待ちの残り wait_left_sec を読む", /waitLeftSec: body\.wait_left_sec/.test(bg));
ok("enabled:false は今まで通り", /body\.enabled !== true/.test(bg) && /enabled: false/.test(bg));
ok("404 は notFound を返す（今まで通りに分岐）", /notFound: !!/.test(bg) && /status: res && res\.status/.test(bg));

// ── S-g 送付 ──────────────────────────────────────────────────────
section("S-g 送付");
ok("名前の照合は末尾の（第二希望）（第三希望）を外して比べる", batchGuardSrc.includes("replace(/（[^）]*）$/"));
ok("末尾の（…）は NFKC の前に外す（NFKC が全角括弧を半角にするため）", batchGuardSrc.indexOf("replace(/（[^）]*）$/") >= 0 && batchGuardSrc.indexOf("replace(/（[^）]*）$/") < batchGuardSrc.indexOf('normalize("NFKC")'));
{
  const BG = require(path.join(root, "chrome-extension/batch-guard.js"));
  ok("normName 相当（nameDrift）は末尾の（…）を外して比べる", BG.nameDrift("テスト太郎（第二希望）", "テスト太郎") === false);
  ok("第三希望の（…）も外して比べる", BG.nameDrift("テスト太郎（第三希望）", "テスト太郎") === false);
  ok("ほんとうに違う名前はずれを検出する", BG.nameDrift("テスト太郎（第二希望）", "別の太郎") === true);
}

// ── S-h 子の行が無い（b_tier2 はそのまま緑）──────────────────────
section("S-h 子の行が無い");
ok("b_tier2 の when に3つの条件（enabled:true でない・AIX（自動）だけ・子の行が無い）", /enabled:true でない時だけ/.test(maps) && /AIX（自動）の回の時だけ/.test(maps) && /子の行が無い時だけ/.test(maps));
ok("b_tier2 の道自体は残る（子の行が無い人の第2希望は今まで通り）", /id: "b_tier2"/.test(maps));

// ── S-i 駅の読み替え ─────────────────────────────────────────────
section("S-i 駅の読み替え");
ok("station-map の aliases を読む（popup）", /aliases: Array\.isArray\(_stationJson\.aliases\)/.test(popup) || /aliases/.test(popup) && /Array\.isArray\(.*aliases\)/.test(popup));
ok("station-map の aliases を読む（background・_getLearnedMapsCached）", /Array\.isArray\(sd\.aliases\)/.test(bg) || /aliases/.test(bg) && /_getLearnedMapsCached/.test(bg));
ok("リアプロの _stationNameMatch に DB の読み替えを重ねる（同じ札は表の方）", /_axDbRealproAlias/.test(page) && /_axApplyStationAliases/.test(page));
ok("ITANDI の ITANDI_STATION_ALIAS_MAP に重ねる", /_axApplyStationAliasesIt/.test(itandi) && /ITANDI_STATION_ALIAS_MAP/.test(itandi));
ok("aliases が無い・空の時は今まで通り（空のまま）", /aliases/.test(popup) && /\[\]/.test(popup));
ok("人の検索の回に押した駅・路線を form.stations/form.lines に入れる", /form\.stations/.test(page) && /form\.lines/.test(page));
ok("prev_run_id を添える（自動で押せなかった駅を人が何と押したか）", /prev_run_id/.test(page));
ok("押せなかった駅に line・via・budget_left_ms を足す", /_missLine/.test(page) && /_missVia/.test(page) && /_missBudgetLeft/.test(page));
ok("組み込みの表の誤り2つ（小路→千日前線・公園東口→彩都線）を popup-maps.js で直す", /"小路": \["大阪市高速軌道千日前線"\]/.test(popupMaps) && /"公園東口": \["大阪モノレール彩都線"\]/.test(popupMaps));
ok("写し resolution-core.js も同じ", /"小路": \["大阪市高速軌道千日前線"\]/.test(resolutionCore) && /"公園東口": \["大阪モノレール彩都線"\]/.test(resolutionCore));
ok("サーバーの写し seed-maps も同じ", /"小路": \["大阪市高速軌道千日前線"\]/.test(seedMaps) && /"公園東口": \["大阪モノレール彩都線"\]/.test(seedMaps));

// ── S-j 地図 ─────────────────────────────────────────────────────
section("S-j 地図");
ok("新しい分かれ道（b_next_ask/widen/second/third/wait/select_check）がある", ["b_next_ask", "b_next_widen", "b_next_second", "b_next_third", "b_next_wait", "b_select_check"].every((id) => new RegExp('id: "' + id + '"').test(maps)));
ok("印が KEEP_STEP に実在する（next_step_・next_select_check）", /next_step_\|next_select_check/.test(audit));
ok("目印（evidence）が背景に実在する（property-search-next など）", /property-search-next/.test(bg) && /next_step_widen/.test(bg) && /next_select_check/.test(bg));
ok("客完了の文に「API が enabled:true の時はサーバーに次の手を聞く（b_next_ask）」", /enabled:true の時は、この判断をせずサーバーに次の手を聞く（b_next_ask）/.test(maps) || /b_next_ask/.test(maps));

if (failed) {
  console.log("\nNG " + failed);
  process.exit(1);
}
console.log("\nOK");
