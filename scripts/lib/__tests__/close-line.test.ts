// scripts/lib/__tests__/close-line.test.ts — 線に届くまで閉じない門（台帳 #2093・KB e1b48e32）
// 実行: npx tsx scripts/lib/__tests__/close-line.test.ts
import assert from "node:assert/strict";
import {
  LINE_RULE_SINCE, LINE_FRESH_DAYS, FLOW_AUTO_PREFIX, PILLAR_HEAD, lineTextOf, parseLine, termMet, lineVerdictOf, lineVerdictText,
  lineTarget, lineRequired, closeLineFacts, closeLineVerdict, lineKeyOf, lineScopeOutsideOf, lineScopeOutsideText, type CloseLineRowIn,
} from "../close-line";
import { FLOW_LEDGER_PREFIX } from "../flow-ledger-sync";
import { isPillarTitle } from "../pillar-intake";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const H = 3_600_000, D = 24 * H;
const NOW = Date.parse("2026-12-30T00:00:00Z"); // JST 12/30 09:00
const iso = (ms: number) => new Date(ms).toISOString();
const latestOf = (xs: Array<[string, string, string, number | null]>) => new Map(xs.map(([m, s, day, v]) => [lineKeyOf(m, s), { day, value: v }]));

// ── 入れ物（決まり8 ③）: 同じ字を2か所で持つ所は字がそろっている事を見る
t("流れの点検の自動の行の頭が flow-ledger-sync と同じ", () => assert.equal(FLOW_AUTO_PREFIX, FLOW_LEDGER_PREFIX));
t("柱の頭が pillar-intake の isPillarTitle と同じ", () => { assert.ok(isPillarTitle(`${PILLAR_HEAD}8】やり切る仕組み`)); assert.ok(!isPillarTitle(`x${PILLAR_HEAD}`)); });
t("決めの始まりは 12/29 23時 JST", () => assert.equal(new Date(LINE_RULE_SINCE + 9 * H).toISOString().slice(0, 16), "2026-12-29T23:00"));

// ── どの線を取るか
t("線が無ければ null", () => { assert.equal(lineTextOf(null), null); assert.equal(lineTextOf("次は試験"), null); });
t("頭の線はその行の終わりまで", () => assert.equal(lineTextOf("【線】tidy:x ≦ 0\n[12/30 統括役] 手"), "tidy:x ≦ 0"));
t("文の中で線を指すだけの字より、行の頭の線を先に取る（#2092 の形）", () =>
  assert.equal(lineTextOf("[12/30 03:10 統括役] 【線】は今のまま（あり＞なし）。\n【線】① 3つの RAG とも当たりが上"), "① 3つの RAG とも当たりが上"));
t("行の頭に線が無ければ最初の線から", () => assert.equal(lineTextOf("前置き【線】reply_match_28d@takeuchi ≧ 90%\n次"), "reply_match_28d@takeuchi ≧ 90%"));
t("前の空白は行の頭に数える", () => assert.equal(lineTextOf("x\n  【線】a_b ≧ 1"), "a_b ≧ 1"));

// ── 数で読める項
t("全角の比べ・% ・scope・2つの項", () => {
  const p = parseLine("【線】reply_match_28d@takeuchi ≧ 90% ／ tidy:ledger_line_missing ≦ 0");
  assert.equal(p.has, true);
  assert.deepEqual(p.terms.map((x) => [x.metric, x.scope, x.op, x.value]), [["reply_match_28d", "takeuchi", ">=", 90], ["tidy:ledger_line_missing", "all", "<=", 0]]);
});
t("半角の比べ・小数・桁の点", () => {
  const p = parseLine("【線】grasp:substate:match >= 30.5・own:reach:n＞1,200・x:y < -2");
  assert.deepEqual(p.terms.map((x) => [x.metric, x.op, x.value]), [["grasp:substate:match", ">=", 30.5], ["own:reach:n", ">", 1200], ["x:y", "<", -2]]);
});
t("「:」も「_」も無い英字は物差しにしない", () => assert.deepEqual(parseLine("【線】印 on ＝ 6・v2 ≧ 22.2%").terms, []));
t("日本語の名前の線は文の線", () => { const p = parseLine("【線】線 ≧20%・締めの欠け 0"); assert.equal(p.has, true); assert.equal(p.terms.length, 0); });
t("名前の途中から拾わない", () => assert.deepEqual(parseLine("【線】Xreply_match ≧ 1").terms.map((x) => x.metric), []));
// 12/30 06:52 の本番の【線】（台帳 #2093・#2008・#2095・#1999 の線の頭）: どれも文の線＝数で読める項は無い（作った物差しの名前が入っていない）
for (const [id, s] of [
  [2093, "① 新しい頼みの行（段 0・owner_request）の線の埋まり 100% ② 線に届かずに閉じた行 0 ③ 決めの届きの点検が毎朝回る（14日で欠け 0）。"],
  [2008, "締めの欠け 0・狙いの1文のほかの文の消え 0・印 on 6/6・合格の ○→✕ 0。届かなければ段は上げない。"],
  [2095, "sg×表の駅の照らしで、first→hearing の外れ 15 → 0。同じ写し方であることを試験で止める"],
  [1999, "印 check_partial_ack_close の番が5番以上たまり、その下書きに「都度確認」と「引き続きピックアップ」の2つの約束が入る割合 80% 以上"],
] as Array<[number, string]>) t(`本番の線 #${id} は文の線`, () => assert.equal(parseLine(`【線】${s}`).terms.length, 0));

// ── 項の判定
t("比べ5つ", () => {
  assert.equal(termMet({ op: ">=", value: 90 }, 90), true); assert.equal(termMet({ op: ">=", value: 90 }, 89.9), false);
  assert.equal(termMet({ op: "<=", value: 0 }, 0), true); assert.equal(termMet({ op: "<=", value: 0 }, 1), false);
  assert.equal(termMet({ op: "=", value: 0 }, 0), true); assert.equal(termMet({ op: ">", value: 0 }, 0), false); assert.equal(termMet({ op: "<", value: 5 }, 4), true);
});
t("数が無ければ null", () => { assert.equal(termMet({ op: ">=", value: 1 }, null), null); assert.equal(termMet({ op: ">=", value: 1 }, Number.NaN), null); });

// ── 線の今（分かれ道: 届いた／届いていない／数が出ていない／文の線／線なし）
const P = parseLine("【線】a:b ≧ 50 ／ c_d@takeuchi ≦ 0");
t("線なし・文の線", () => { assert.equal(lineVerdictOf(parseLine("x"), new Map(), NOW).state, "none"); assert.equal(lineVerdictOf(parseLine("【線】締め 0"), new Map(), NOW).state, "text_only"); });
t("全部届けば met", () => assert.equal(lineVerdictOf(P, latestOf([["a:b", "all", "2026-12-30", 51], ["c_d", "takeuchi", "2026-12-29", 0]]), NOW).state, "met"));
t("1つでも届かなければ unmet（数の無い項があっても unmet が先）", () => {
  const v = lineVerdictOf(P, latestOf([["a:b", "all", "2026-12-30", 49]]), NOW);
  assert.equal(v.state, "unmet"); assert.deepEqual(v.unmet.map((x) => x.metric), ["a:b"]); assert.deepEqual(v.noData.map((x) => x.metric), ["c_d"]);
});
t("scope が違う行は数が無い扱い", () => assert.equal(lineVerdictOf(P, latestOf([["a:b", "all", "2026-12-30", 60], ["c_d", "all", "2026-12-30", 0]]), NOW).state, "no_data"));
t(`${LINE_FRESH_DAYS}日より古い数は数が出ていない扱い（JST の日で数える）`, () => {
  const fresh = latestOf([["a:b", "all", "2026-12-27", 60], ["c_d", "takeuchi", "2026-12-27", 0]]); // NOW は JST 12/30 → 12/27 は3日前＝まだ新しい
  assert.equal(lineVerdictOf(P, fresh, NOW).state, "met");
  const stale = latestOf([["a:b", "all", "2026-12-26", 60], ["c_d", "takeuchi", "2026-12-30", 0]]);
  assert.equal(lineVerdictOf(P, stale, NOW).state, "no_data");
});
t("値が null の行は数が出ていない", () => assert.equal(lineVerdictOf(parseLine("【線】a:b ≧ 1"), latestOf([["a:b", "all", "2026-12-30", null]]), NOW).state, "no_data"));
t("文に今の数と日が出る", () => {
  const s = lineVerdictText(lineVerdictOf(parseLine("【線】a:b ≧ 50"), latestOf([["a:b", "all", "2026-12-30", 40]]), NOW));
  assert.match(s, /届いていない/); assert.match(s, /今 40・2026-12-30/);
  assert.match(lineVerdictText(lineVerdictOf(parseLine("【線】a:b ≧ 50"), new Map(), NOW)), /行なし/);
});

// ── 線を持たせる行（入口の例外: 柱の頭・自動の行・dropped・ほかの出どころ）
t("頼みと弱い所だけ", () => {
  assert.equal(lineTarget({ origin: "owner_request", title: "x", stage: "todo" }), true);
  assert.equal(lineTarget({ origin: "found_gap", title: "x", stage: "on" }), true);
  for (const origin of ["built_off", "meeting", null]) assert.equal(lineTarget({ origin, title: "x", stage: "todo" }), false);
  assert.equal(lineTarget({ origin: "owner_request", title: `${PILLAR_HEAD}8】やり切る仕組み`, stage: "todo" }), false);
  assert.equal(lineTarget({ origin: "found_gap", title: `${FLOW_AUTO_PREFIX}台帳の作業が投げ出されたまま`, stage: "todo" }), false);
  assert.equal(lineTarget({ origin: "found_gap", title: "x", stage: "dropped" }), false);
});
t("必ず線を持たせる行: 頼みは誰が持っても段によらず・弱い所は今いる人が持って始めた時", () => {
  assert.equal(lineRequired({ origin: "owner_request", title: "x", stage: "todo", owner: null }), true);
  assert.equal(lineRequired({ origin: "found_gap", title: "x", stage: "building", owner: "統括役" }), true);
  assert.equal(lineRequired({ origin: "found_gap", title: "x", stage: "done", owner: "作業員W1" }), true);
  // 見張りが作り自動の入口が統括役に渡した行（12/30 #2102・#2103）は todo のうちは求めない＝始める時に書く
  assert.equal(lineRequired({ origin: "found_gap", title: "x", stage: "todo", owner: "統括役" }), false);
  assert.equal(lineRequired({ origin: "found_gap", title: "x", stage: "building", owner: null }), false);
  assert.equal(lineRequired({ origin: "found_gap", title: "x", stage: "testing", owner: "作業員L" }), false);
  assert.equal(lineRequired({ origin: "owner_request", title: `${PILLAR_HEAD}1】x`, stage: "todo", owner: "統括役" }), false);
});

// ── 台帳の全部の行から事実を作る
const AFTER = iso(LINE_RULE_SINCE + H), BEFORE = iso(LINE_RULE_SINCE - D);
const row = (id: number, o: Partial<CloseLineRowIn>): CloseLineRowIn => ({ id, title: `行${id}`, owner: "統括役", origin: "found_gap", stage: "todo", created_at: AFTER, next_step: null, ...o });
const ROWS: CloseLineRowIn[] = [
  row(1, { origin: "owner_request" }),                                                               // 決めの後・線なし → missing
  row(2, { next_step: "【線】a:b ≧ 50" }),                                                            // 開いている・届いた → openMet
  row(3, { next_step: "【線】締めの欠け 0" }),                                                        // 文の線
  row(4, { origin: "owner_request", created_at: BEFORE }),                                            // 決めの前・線なし → 数えない
  row(5, { created_at: BEFORE, stage: "done", done_at: iso(NOW - 3 * H), next_step: "【線】a:b ≧ 99" }), // 決めの前に作り決めの後に閉じた・届いていない → unmet
  row(6, { created_at: BEFORE, stage: "on", done_at: iso(LINE_RULE_SINCE - H), next_step: "【線】a:b ≧ 99" }), // 決めの前に閉じた → 数えない
  row(7, { stage: "done", progress_at: iso(NOW - 2 * H), next_step: "【線】e:f ≧ 1" }),                 // 閉じた・数が無い → noData（done_at が無ければ progress_at）
  row(8, { title: `${FLOW_AUTO_PREFIX}x` }),                                                          // 自動の行 → 数えない
  row(9, { title: `${PILLAR_HEAD}8】x`, origin: "owner_request" }),                                   // 柱の頭 → 数えない
  row(10, { stage: "dropped" }),                                                                       // 取り下げ → 数えない
  row(11, { next_step: "【線】a:b ≧ 99" }),                                                            // 開いている・まだ → openUnmet
  row(12, { stage: "done", done_at: iso(NOW - H), next_step: "【線】a:b ≧ 10" }),                       // 閉じた・届いた → closed だけ
  row(13, { origin: "built_off" }),                                                                    // 出どころが違う → 数えない
  row(14, { owner: null, stage: "building" }),                                                         // 見張りが作った弱い所（人が持っていない）・線なし → deferred（赤にしない）
  row(15, { owner: "作業員W2" }),                                                                      // 人が持つがまだ始めていない（todo）・線なし → deferred
  row(16, { owner: "作業員L", stage: "testing" }),                                                     // 今いない持ち主の弱い所・線なし → deferred
  row(17, { origin: "owner_request", owner: null }),                                                   // 竹内さんの頼みは持ち主が空でも todo でも → missing
  row(18, { owner: "作業員W1", stage: "building" }),                                                   // 人が持って始めた弱い所・線なし → missing
];
const F = closeLineFacts(ROWS, latestOf([["a:b", "all", "2026-12-30", 50]]), NOW);
t("決めの後に作った行の数と線なし（必ず持たせる行だけ赤・まだ始めていない行は数だけ）", () => {
  assert.equal(F.made, 11); assert.deepEqual(F.missing.map((r) => r.id), [18, 17, 1]); assert.equal(F.deferredMissing, 3);
});
t("判定: 線なしは赤・まだ始めていない行の数は文に出す", () => {
  const v = closeLineVerdict(F);
  assert.equal(v.state, "bad"); assert.match(v.why, /線なし 3本/); assert.match(v.why, /線に届かずに閉じた 1本（#5〔a:b ≧ 99〕）/); assert.match(v.why, /まだ始めていない弱い所の行の線なし 3本/);
  assert.equal(closeLineVerdict(null).state, "unknown");
  assert.equal(closeLineVerdict(closeLineFacts([row(40, {})], new Map(), NOW)).state, "ok"); // todo の弱い所の線なしだけ＝緑
  assert.equal(closeLineVerdict(closeLineFacts([row(41, { stage: "building" })], new Map(), NOW)).state, "bad"); // 始めたら赤
});
t("数で読める線と文の線", () => { assert.equal(F.readable, 4); assert.equal(F.textOnly, 1); });
t("7日に閉じた線のある行と、届いていない・数が出ていない行", () => {
  assert.equal(F.closed, 3);
  assert.deepEqual(F.unmet.map((r) => [r.id, r.terms]), [[5, ["a:b ≧ 99"]]]);
  assert.deepEqual(F.noData.map((r) => [r.id, r.terms]), [[7, ["e:f ≧ 1"]]]);
});
t("開いた行で届いた物とまだの物", () => { assert.deepEqual(F.openMet.map((r) => r.id), [2]); assert.equal(F.openUnmet, 1); });
t("7日より前の閉じは数えない（6日前は数える）", () => {
  const closedAt = (ms: number) => row(20, { created_at: iso(NOW - 40 * D), stage: "done", done_at: iso(ms), next_step: "【線】a:b ≧ 99" });
  assert.equal(closeLineFacts([closedAt(NOW - 8 * D)], new Map(), NOW, { sinceMs: NOW - 30 * D }).closed, 0);
  assert.equal(closeLineFacts([closedAt(NOW - 6 * D)], new Map(), NOW, { sinceMs: NOW - 30 * D }).closed, 1);
});
t("悪い入力: 線を2行目に書き足しても1本目（行の頭の最初）を読む", () => {
  const f = closeLineFacts([row(30, { stage: "done", done_at: iso(NOW - H), next_step: "【線】a:b ≧ 99\n[12/30] 直した\n【線】a:b ≧ 10" })], latestOf([["a:b", "all", "2026-12-30", 50]]), NOW);
  assert.deepEqual(f.unmet.map((r) => r.id), [30]);
});

// 2027-01-02 作業員W1（#2282）: 01/01 の #2217 の線の形（@exam は quality_daily_scope_chk の外＝数が来ない）
t("線の項の scope が決まりの外（@exam）を見つける・内（@takeuchi・既定 all）は出さない・文に出す", () => {
  const p = parseLine("【線】miss_layer:coverage@takeuchi ≧ 90 ／ miss_layer:coverage@exam ≧ 90 ／ miss_layer:top_owned_days ≧ 7（文）");
  assert.deepEqual(lineScopeOutsideOf(p).map((x) => x.raw), ["miss_layer:coverage@exam ≧ 90"]);
  const w = lineScopeOutsideText(lineScopeOutsideOf(p));
  assert.ok(w && w.includes("quality_daily_scope_chk") && w.includes("miss_layer:coverage@exam ≧ 90") && !w.includes("@takeuchi"));
  assert.equal(lineScopeOutsideText(lineScopeOutsideOf(parseLine("【線】a:b@all ≧ 1 ／ c:d ≧ 2"))), null);
  const v = lineVerdictOf(p, latestOf([["miss_layer:coverage", "takeuchi", "2026-12-30", 95], ["miss_layer:top_owned_days", "all", "2026-12-30", 7]]), NOW);
  assert.equal(v.state, "no_data");
  assert.ok(lineVerdictText(v).includes("miss_layer:coverage@exam ≧ 90（今 —・行なし・scope が決まりの外＝数が来ない）"), lineVerdictText(v));
});

console.log(`close-line: ok ${ok}`);
