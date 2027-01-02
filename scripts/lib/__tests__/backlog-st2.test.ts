// scripts/lib/__tests__/backlog-st2.test.ts — 放置の地図の「第2の竹内の見立て係」（#2233 の子・KB 09fb006e・2fc83c3a）
// 実行: npx tsx scripts/lib/__tests__/backlog-st2.test.ts
// 台帳の行は本番の id と段・日時・親・つながりの形だけを使う（題は作った文・お客様の情報なし）
import assert from "node:assert/strict";
import {
  titleHeadOf, kbRefsOf, switchNamesOf, ownerRequestOf, bundleIndexOf, st2LedgerQueueOf, st2LedgerPlanRow, st2LedgerPlan, st2Counts, st2QuestionDrafts, overlapHits,
  ST2_BUNDLE_RULE_KB, ST2_UNTOUCHED_DAYS, ST2_WEEKLY_MAX, ST2_MISS_PER, ST2_HOLD_ACT_KB,
  type St2Ctx, type St2Kb, type St2LedgerRow, type St2PlanRow,
} from "../backlog-st2";
import { ST2_SURE_MIN_N } from "../backlog-queues";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
// 2027-01-01 20:00 JST
const NOW = Date.parse("2027-01-01T11:00:00.000Z");
const at = (s: string) => `2026-${s}:00+09:00`; // "11-23T13:14"
const row = (x: Partial<St2LedgerRow> & { id: number }): St2LedgerRow => ({ title: null, stage: "todo", origin: "found_gap", owner: "統括役", parent_id: null, created_at: at("11-23T13:14"), kb_ids: [], ...x });
const kbMap = (xs: St2Kb[]) => new Map(xs.map((k) => [k.id8, k]));
const KB_BASE: St2Kb[] = [
  { id8: ST2_BUNDLE_RULE_KB, priority: 1, current: true },
  { id8: "d2f73ddf", priority: 1, current: true },
  { id8: "f64e0f5d", priority: 1, current: true },
];
const ctxOf = (rows: St2LedgerRow[], extra: Partial<St2Ctx> = {}): St2Ctx => ({ rows, kb: kbMap(KB_BASE), nowMs: NOW, ...extra });
const planOf = (id: number, c: St2Ctx) => st2LedgerPlanRow(c.rows.find((r) => r.id === id)!, c);

t("題の頭: 先頭の【…】・最初の「:」の前の最初の語・無ければ null・束の行は型にしない", () => {
  assert.equal(titleHeadOf("地図の穴: 駅の名の欄が空"), "地図の穴");
  assert.equal(titleHeadOf("統括の受け持ち 約束: 反映が欠け（x.y）"), "統括の受け持ち");
  assert.equal(titleHeadOf("連携の地図の段 next: 値の来る所が決まっていない行 2"), "連携の地図の段");
  assert.equal(titleHeadOf("【抜けの棚卸し】KB c50f8b12: 決めの写し"), "【抜けの棚卸し】");
  assert.equal(titleHeadOf("手元の main を最新に合わせる"), null);
  assert.equal(titleHeadOf("束: 「連携」13 本（柱 #1778 の分）"), null);
  assert.equal(titleHeadOf(null), null);
});

t("決めの id8: kb_ids（8字と36字が混ざる）と題・次の一手の1行目の「KB xxxxxxxx」・重ねない・並べる", () => {
  assert.deepEqual(kbRefsOf({ title: "【抜けの棚卸し】KB c50f8b12: 決めの写し", kb_ids: ["e237c114-ec28-45a5-811b-920e68a18bee", "c50f8b12"], next_step: "今: 見る（KB 7a706284）\n2行目 KB 11111111" }), ["7a706284", "c50f8b12", "e237c114"]);
  assert.deepEqual(kbRefsOf({ title: "x", kb_ids: null, next_step: null }), []);
});

t("題のスイッチ名: 大文字と _ の続きだけ（AIX・q179・sha は拾わない）", () => {
  assert.deepEqual(switchNamesOf("地図→統括の指示書（ROUTE_TO_BRIEF・#467・53a04ada3）が既定 off のまま"), ["ROUTE_TO_BRIEF"]);
  assert.deepEqual(switchNamesOf("作業場所の途中: 案A（BRAIN_DEMOTE_VIEWING_DATE_WISH・CONDUCTOR_INTAKE_OUR_SIDE・conductor-1105）"), ["BRAIN_DEMOTE_VIEWING_DATE_WISH", "CONDUCTOR_INTAKE_OUR_SIDE"]);
  assert.deepEqual(switchNamesOf("AIX の q179 を直す"), []);
});

t("竹内さんの頼み: 見張り（isOwnerRequestRow）と同じ定め＝origin owner_request・meeting・題の竹内さんの印（#807・#808 は origin が空でも竹内さんの頼み）", () => {
  assert.equal(ownerRequestOf({ origin: "owner_request", title: "x" }), true);
  assert.equal(ownerRequestOf({ origin: "meeting", title: "決めたのに入っていない: 作った文" }), true, "打ち合わせの行も竹内さんが閉じる");
  assert.equal(ownerRequestOf({ origin: "found_gap", title: "作った文（竹内さん 12/26 夜）" }), true, "題の（竹内さん 月/日）も印");
  assert.equal(ownerRequestOf({ origin: "found_gap", title: "作った文（竹内さん　12/26 夜）" }), true, "全角の空白は NFKC でそろえる");
  assert.equal(ownerRequestOf({ origin: null, title: "【11/27 竹内さん・地図の次の土台】時間の地図" }), true);
  assert.equal(ownerRequestOf({ origin: "found_gap", title: "【抜けの棚卸し】KB c50f8b12: x" }), false);
  assert.equal(ownerRequestOf({ origin: "found_gap", title: "竹内さんの一手と 0/7（中の語は印にしない）" }), false);
});

t("入口: 一度も進んでいない未着手 14日（untouchedTodos と同じ）・竹内さんの頼み（origin）を外す・古い順", () => {
  const rows = [
    row({ id: 234, created_at: at("11-18T10:00") }),
    row({ id: 66, created_at: at("11-18T09:00") }),
    row({ id: 2227, created_at: at("12-31T10:00") }), // 14日に満たない
    row({ id: 2224, origin: "owner_request", created_at: at("11-20T10:00") }), // 竹内さんの頼み
    row({ id: 1966, stage: "testing", created_at: at("11-20T10:00") }),
    row({ id: 838, created_at: at("11-28T10:00"), progress_at: at("12-01T10:00") }), // 一度進んだ
  ];
  assert.deepEqual(st2LedgerQueueOf(rows, NOW).map((r) => r.id), [66, 234]);
  assert.equal(ST2_UNTOUCHED_DAYS, 14);
});

t("済んだ行の出し直し（#651 と済んだ #487・#603）: やめる・先 #603・決めの KB が無いので仮説＝週1の選択式", () => {
  const title = "連携の地図の段 next: 値の来る所が決まっていない行 2";
  const c = ctxOf([
    row({ id: 487, stage: "done", title, parent_id: null, created_at: at("11-21T16:17"), done_at: null, updated_at: at("11-22T08:04") }),
    row({ id: 603, stage: "done", title, created_at: at("11-23T00:57"), done_at: null, updated_at: at("11-23T01:00") }),
    row({ id: 651, title, parent_id: 1778, created_at: at("11-23T13:14") }),
    row({ id: 1778, stage: "building", title: "【絶対・柱3】連携と反映", origin: "owner_request" }),
  ]);
  const p = planOf(651, c);
  assert.equal(p.action, "drop");
  assert.equal(p.basis, "redetect_done");
  assert.equal(p.target, 603);
  assert.equal(p.certainty, "仮説");
  assert.equal(p.authority, "ask_batch");
  assert.match(p.reason, /#487・#603/);
});

t("済んだ行の出し直し: 済んだ行に竹内さんの決め（P1）があれば分かる＝統括役が動く／済んだのがこの行より後なら出し直しでない", () => {
  const title = "数え方を実物で照らしていない: scripts/check-conductor.ts";
  const c = ctxOf([
    row({ id: 633, stage: "done", title, created_at: at("11-23T06:35"), done_at: at("11-28T13:08"), kb_ids: ["d2f73ddf"] }),
    row({ id: 863, title, parent_id: 1776, created_at: at("11-29T06:45") }),
  ]);
  const p = planOf(863, c);
  assert.equal(p.basis, "redetect_done");
  assert.equal(p.certainty, "分かる");
  assert.equal(p.authority, "act");
  const c2 = ctxOf([
    row({ id: 633, stage: "done", title, created_at: at("11-23T06:35"), done_at: at("11-30T13:08") }),
    row({ id: 863, title, parent_id: 1776, created_at: at("11-29T06:45") }),
  ]);
  assert.notEqual(planOf(863, c2).basis, "redetect_done");
});

t("束の中より先に出し直し（#906 は束 #1870 の中で、済んだ #699 と同じ題）→ やめる", () => {
  const title = "数え方を実物で照らしていない: scripts/audit-promise-kept.ts";
  const c = ctxOf([
    row({ id: 699, stage: "done", title, created_at: at("11-25T06:43"), done_at: at("11-28T13:08") }),
    row({ id: 1870, title: "束: 「数え方を実物で照らしていない」8 本（柱 #1785 の分・12/26 16:37 に柱の外から集めた）", created_at: at("12-26T16:37"), kb_ids: [ST2_BUNDLE_RULE_KB] }),
    row({ id: 906, title, parent_id: 1870, created_at: at("12-02T06:45") }),
  ]);
  const p = planOf(906, c);
  assert.equal(p.action, "drop");
  assert.equal(p.basis, "redetect_done");
  assert.ok(p.evidence.some((e) => e.type === "bundle_parent" && e.ref === "#1870"), "束の証拠も残す");
});

t("スイッチ: on の行（#654→#467）はやめる・作り中（#888→#1220 built_off）は束ねる・やめた行（#234→#407 訳なし）はやめる。スイッチの行の KB は段に数えない＝仮説", () => {
  const c = ctxOf([
    row({ id: 467, stage: "on", switch_name: "ROUTE_TO_BRIEF", kb_ids: ["f64e0f5d"], title: "地図の細分化" }),
    row({ id: 654, parent_id: 2013, title: "地図→統括の指示書（ROUTE_TO_BRIEF・#467）が既定 off のまま" }),
    row({ id: 1220, stage: "built_off", switch_name: "BRAIN_RAG_EXAMPLES", title: "BRAIN_RAG_EXAMPLES: x" }),
    row({ id: 888, origin: "meeting", parent_id: 1777, title: "作業場所の途中: お手本を手打ちだけに（BRAIN_RAG_EXAMPLES・rag-deep）" }),
    row({ id: 407, stage: "dropped", switch_name: "SEND_COMBO_TABLE", blocker: null, title: "SEND_COMBO_TABLE（既定 off）" }),
    row({ id: 234, parent_id: 1778, title: "統括の土台 ⑤: 組の表（SEND_COMBO_TABLE）の悪化を直して on" }),
  ]);
  const a = planOf(654, c), b = planOf(888, c), d = planOf(234, c);
  assert.deepEqual([a.action, a.basis, a.target, a.certainty, a.authority], ["drop", "switch_closed", 467, "仮説", "ask_batch"]);
  // #888 は打ち合わせ（meeting）の行＝竹内さんが閉じる（見張りの isOwnerRequestRow と同じ定め・統括役の問2）。見立てと確かさは変わらない
  assert.deepEqual([b.action, b.basis, b.target, b.certainty, b.authority, b.ownerRequest], ["bundle", "switch_open", 1220, "仮説", "owner_confirm", true]);
  assert.deepEqual([d.action, d.basis, d.target, d.authority], ["drop", "switch_dropped", 407, "ask_batch"]);
  assert.match(d.reason, /訳なし/);
});

t("スイッチがコードにも台帳にも無い（#897）→ 分からない＝聞く。コードにある物は聞かない", () => {
  const rows = [row({ id: 897, origin: "meeting", parent_id: 1778, title: "作業場所の途中: 書き方（WRITER_STAFF_STYLE_TIME・writer-style）" })];
  const p = planOf(897, ctxOf(rows, { switchInCode: () => false }));
  // 打ち合わせ（meeting）の行なので竹内さんが閉じる（owner_confirm）。同じ形の頼みでない行は週1の選択式（ask_batch）
  assert.deepEqual([p.action, p.basis, p.authority], ["ask", "switch_absent", "owner_confirm"]);
  const gap = [row({ id: 897, origin: "found_gap", parent_id: 1778, title: "作業場所の途中: 書き方（WRITER_STAFF_STYLE_TIME・writer-style）" })];
  assert.equal(planOf(897, ctxOf(gap, { switchInCode: () => false })).authority, "ask_batch");
  assert.notEqual(planOf(897, ctxOf(rows, { switchInCode: () => true })).basis, "switch_absent");
  assert.notEqual(planOf(897, ctxOf(rows)).basis, "switch_absent", "コードを見ない時は出さない");
});

t("束の中（#701 は束 #1854）: 束ねる（済み）・「同じ型は束ねる」の決め（P1）で分かる＝統括役が動く。束が済んだら束ねる先にしない", () => {
  const rows = [
    row({ id: 1854, title: "束: 「地図の穴」14 本（柱 #1779 の分・12/26 16:37 に柱の外から集めた）", created_at: at("12-26T16:37"), kb_ids: ["e237c114-ec28-45a5-811b-920e68a18bee"] }),
    row({ id: 701, parent_id: 1854, title: "地図の穴: 作った文" }),
  ];
  const p = planOf(701, ctxOf(rows));
  assert.deepEqual([p.action, p.basis, p.target, p.already, p.certainty, p.authority], ["bundle", "bundle_parent", 1854, true, "分かる", "act"]);
  const done = [{ ...rows[0], stage: "done" }, rows[1]];
  assert.notEqual(planOf(701, ctxOf(done)).basis, "bundle_parent");
});

t("同じ柱の束へ: 柱の直の子で題の頭が束の「<型>」と柱に合う → その束へ（分かる）", () => {
  const rows = [
    row({ id: 1846, title: "束: 「地図の穴」18 本（柱 #1778 の分・12/26 16:37 に柱の外から集めた）", created_at: at("12-26T16:37") }),
    row({ id: 1778, stage: "building", title: "【絶対・柱3】連携と反映", origin: "owner_request" }),
    row({ id: 702, parent_id: 1778, title: "地図の穴: 作った文" }),
    row({ id: 703, parent_id: 1779, title: "地図の穴: 作った文（別の柱）" }),
  ];
  const c = ctxOf(rows);
  assert.deepEqual(Object.fromEntries(bundleIndexOf(rows)), { "地図の穴|1778": 1846 });
  const p = planOf(702, c);
  assert.deepEqual([p.action, p.basis, p.target, p.certainty, p.authority], ["bundle", "bundle_match", 1846, "分かる", "act"]);
  assert.notEqual(planOf(703, c).basis, "bundle_match");
});

t("同じ親・同じ型（#689〜#697「統括の受け持ち」）: ほかは一番古い #689 へ束ねる（分かる）・#689 を残すのは仮説（続けるかは束ねるの決めで決まらない）。on の行は束ねる先にしない", () => {
  const rows = [689, 690, 691].map((id) => row({ id, parent_id: 1778, title: `統括の受け持ち 作った名${id}: 反映が欠け` }));
  rows.push(row({ id: 600, stage: "on", parent_id: 1778, title: "統括の受け持ち 古い: on の行" }));
  rows.push(row({ id: 682, origin: "owner_request", parent_id: 1778, title: "統括の受け持ち 学び: 竹内さんの頼みの行" }));
  const c = ctxOf(rows);
  const a = planOf(689, c), b = planOf(691, c);
  assert.deepEqual([a.action, a.basis, a.certainty, a.authority], ["keep", "same_head", "仮説", "reversible_only"]);
  assert.deepEqual([b.action, b.basis, b.target, b.certainty], ["bundle", "same_head", 689, "分かる"]);
  assert.match(b.reason, /開いた行 4 本（先 #689）/, "竹内さんの頼みの #682 は古くても束ねる先にしない");
});

t("今も有効な決め（#979 は KB d2f73ddf P1）→ 残す・分かる。決めが全部退役 → やめる（上書き済み）・新しい決めの段で分かる", () => {
  // 証拠の形を見る試験なので origin は竹内さんの頼みでない物にする（打ち合わせの行は下で owner_confirm を確かめる）
  const rows = [row({ id: 979, origin: "found_gap", parent_id: 1778, title: "決めたのに入っていない: 作った文", kb_ids: ["d2f73ddf"] })];
  const p = planOf(979, ctxOf(rows));
  assert.deepEqual([p.action, p.basis, p.certainty, p.authority], ["keep", "kb_current", "分かる", "act"]);
  const m = planOf(979, ctxOf([{ ...rows[0], origin: "meeting" }]));
  assert.deepEqual([m.action, m.certainty, m.authority], ["keep", "分かる", "owner_confirm"], "打ち合わせの行は見立てが同じでも竹内さんが閉じる");
  const kb = kbMap([...KB_BASE.filter((k) => k.id8 !== "d2f73ddf"), { id8: "d2f73ddf", priority: 1, current: false, retiredBy: "aaaaaaaa-0000" }, { id8: "aaaaaaaa", priority: 1, current: true }]);
  const q = planOf(979, { ...ctxOf(rows), kb });
  assert.deepEqual([q.action, q.basis, q.certainty, q.authority], ["drop", "kb_retired", "分かる", "act"]);
  assert.match(q.reason, /d2f73ddf は退役（→ aaaaaaaa）/);
  const kb3 = kbMap([...KB_BASE.filter((k) => k.id8 !== "d2f73ddf"), { id8: "d2f73ddf", priority: 2, current: false, retiredBy: null }]);
  assert.equal(planOf(979, { ...ctxOf(rows), kb: kb3 }).certainty, "仮説", "置き換え先の無い退役は仮説");
});

t("重ねでやめた題の出し直し（#1000）→ 残す（弱さがまだ出る）・仮説＝戻せる手だけ", () => {
  const title = "連携: 作った文";
  const rows = [row({ id: 1000, title, parent_id: 1843 }), row({ id: 1500, stage: "dropped", title }), row({ id: 1600, stage: "dropped", title })];
  const p = planOf(1000, ctxOf(rows));
  assert.deepEqual([p.action, p.basis, p.certainty, p.authority], ["keep", "redetect_dropped", "仮説", "reversible_only"]);
  assert.match(p.reason, /2 回出て/);
});

t("竹内さんの言葉の重なり → 残す・仮説（語の重なりは direct にしない）。語1つだけの重なりは数えない", () => {
  const rows = [row({ id: 801, parent_id: 1778, title: "内覧の後48時間の申込のご案内（手打ち）" })];
  const records = [
    { id: "aaaaaaaa-1", kind: "decision", quote: "内覧の後は申込のご案内を早めに" },
    { id: "bbbbbbbb-1", kind: "answer", quote: "内覧は大阪府の中だけ" },
  ];
  const p = planOf(801, ctxOf(rows, { records }));
  assert.deepEqual([p.action, p.basis, p.certainty, p.authority], ["keep", "records", "仮説", "reversible_only"]);
  assert.ok(p.evidence.some((e) => e.type === "records" && e.ref === "decision:aaaaaaaa"));
  assert.ok(!p.evidence.some((e) => e.ref === "answer:bbbbbbbb"), "語1つ（内覧）だけは数えない");
  assert.equal(p.st2.direct, false);
});

t("前例の当たりが 8 件以上・8割以上（同じ話題の問い）→ 分かる。考えは全部仮説なら仮説どまり", () => {
  const rows = [row({ id: 801, parent_id: 1778, title: "内覧の後48時間の申込のご案内（手打ち）" })];
  const records = [{ id: "aaaaaaaa-1", kind: "decision", quote: "内覧の後は申込のご案内を早めに" }];
  const track = Array.from({ length: ST2_SURE_MIN_N }, (_, i) => ({ id: `t${i}`, text: "内覧の後の申込のご案内を送りますか", hit: true }));
  assert.equal(planOf(801, ctxOf(rows, { records, track })).certainty, "分かる");
  const thoughts = [{ id: "cccccccc", scenes: ["work"], status: "hypothesis", hit_n: 0, miss_n: 0, text: "内覧の後は申込のご案内を先に" }];
  const p = planOf(801, ctxOf(rows, { records, thoughts }));
  assert.equal(p.certainty, "仮説");
  assert.ok(p.evidence.some((e) => e.type === "thoughts" && e.ref === "cccccccc"));
});

t("材料なし → 分からない＝週1の選択式。前例の当たりが多くても見立てが無ければ分からない（#807 の形）", () => {
  const p = planOf(400, ctxOf([row({ id: 400, parent_id: 1783, title: "手元の main を最新に合わせる" })]));
  assert.deepEqual([p.action, p.basis, p.certainty, p.confidence, p.authority], ["ask", "none", "分からない", "低", "ask_batch"]);
  const track = Array.from({ length: ST2_SURE_MIN_N }, (_, i) => ({ id: `t${i}`, text: "時間の地図の予定表を作りますか", hit: true }));
  const q = planOf(807, ctxOf([row({ id: 807, origin: null, parent_id: 1781, title: "時間の地図の予定表（入居の期限・内覧の日）" })], { track }));
  assert.deepEqual([q.action, q.certainty], ["ask", "分からない"]);
  assert.ok(q.evidence.some((e) => e.type === "track"), "前例は証拠には残す");
});

t("問いの下書き: 済んだ行の出し直しは先が違っても1問（#604→#488・#605→#489）", () => {
  const rows = [
    row({ id: 488, stage: "done", title: "連携の地図の段 tool_cond: 作った文", created_at: at("11-21T16:17"), done_at: at("11-22T08:04") }),
    row({ id: 489, stage: "done", title: "連携の地図の段 tool_rank: 作った文", created_at: at("11-21T16:17"), done_at: at("11-22T08:04") }),
    row({ id: 604, title: "連携の地図の段 tool_cond: 作った文", parent_id: 1778, created_at: at("11-23T00:57") }),
    row({ id: 605, title: "連携の地図の段 tool_rank: 作った文", parent_id: 1778, created_at: at("11-23T00:57") }),
  ];
  const qs = st2LedgerPlan(ctxOf(rows), { day: "2027-01-01" }).questions.filter((q) => q.lane === "ask_batch");
  assert.equal(qs.length, 1);
  assert.deepEqual(qs[0].ids, [604, 605]);
  assert.match(qs[0].question, /#604→#488・#605→#489（済んだ行と同じ題の出し直し）/);
});

t("竹内さんの印のある題（#808）は見立てが分かるでも竹内さんの確認", () => {
  const rows = [row({ id: 808, origin: null, parent_id: 1780, title: "【11/27 竹内さん・地図の次の土台】時間の地図", kb_ids: ["d2f73ddf"] })];
  const p = planOf(808, ctxOf(rows));
  assert.equal(p.certainty, "分かる");
  assert.equal(p.ownerRequest, true);
  assert.equal(p.authority, "owner_confirm");
});

t("数え: 見立て×確かさ×動ける範囲・束の中の数", () => {
  const rows: St2PlanRow[] = [
    { id: 1, action: "bundle", certainty: "分かる", authority: "act", basis: "bundle_parent", already: true } as St2PlanRow,
    { id: 2, action: "bundle", certainty: "分かる", authority: "act", basis: "same_head" } as St2PlanRow,
    { id: 3, action: "ask", certainty: "分からない", authority: "ask_batch", basis: "none" } as St2PlanRow,
  ];
  const c = st2Counts(rows);
  assert.equal(c.total, 3);
  assert.deepEqual(c.cross, { "bundle|分かる|act": 2, "ask|分からない|ask_batch": 1 });
  assert.equal(c.already, 1);
  assert.deepEqual(c.byBasis, { bundle_parent: 1, same_head: 1, none: 1 });
});

t("問いの下書き: 同じ見立て・同じ証拠・同じ先を1問に・竹内さんの頼みが先・オススメを付ける・題を書かない・上限・任せた物の抜き取り", () => {
  const title = "連携の地図の段 next: 値の来る所が決まっていない行 2";
  const rows = [
    row({ id: 487, stage: "done", title, updated_at: at("11-22T08:04"), created_at: at("11-21T16:17") }),
    row({ id: 651, title, parent_id: 1778 }),
    row({ id: 400, parent_id: 1783, title: "手元の main を最新に合わせる" }),
    row({ id: 724, parent_id: 1783, title: "試験の削りの案（差なし）" }),
    row({ id: 808, origin: null, parent_id: 1780, title: "【11/27 竹内さん・地図の次の土台】時間の地図" }),
    row({ id: 979, origin: "meeting", parent_id: 1778, title: "決めたのに入っていない: 作った文", kb_ids: ["d2f73ddf"] }),
    row({ id: 863, origin: "found_gap", parent_id: 1778, title: "決めの写しが来ない: 作った文", kb_ids: ["f64e0f5d"] }),
  ];
  const plan = st2LedgerPlan(ctxOf(rows), { day: "2027-01-01" });
  const qs = plan.questions;
  assert.deepEqual(qs.filter((q) => q.lane === "owner_confirm").map((q) => q.ids), [[808], [979]], "竹内さんの頼み（印・打ち合わせ）が先");
  assert.equal(qs[0].lane, "owner_confirm");
  assert.equal(plan.rows.find((r) => r.id === 979)!.authority, "owner_confirm", "打ち合わせの行は任せない");
  const none = qs.find((q) => q.ids.includes(400))!;
  assert.deepEqual(none.ids, [400, 724], "材料なしの同じ柱は1問");
  assert.equal(none.recommended, "ア");
  assert.match(none.ai_verdict, /自信: 低/);
  const drop = qs.find((q) => q.ids.includes(651))!;
  assert.equal(drop.recommended, "ウ");
  assert.equal(drop.source_kind, "st2_backlog");
  for (const q of qs) assert.ok(!q.question.includes("値の来る所") && !q.question.includes("時間の地図"), "題を問いに書かない");
  const audit = qs.filter((q) => q.lane === "audit");
  assert.deepEqual(audit.map((q) => q.ids[0]), [863], "任せた物は抜き取りで聞く");
  assert.equal(qs.filter((q) => q.lane === "held_act").length, 0, "止めない時は held_act を出さない");
  const many: St2PlanRow[] = Array.from({ length: 30 }, (_, i) => ({ id: 3000 + i, parent_id: 5000 + i, action: "ask", target: null, reason: "材料なし", basis: "none", certainty: "分からない", confidence: "低", authority: "ask_batch", ownerRequest: false, evidence: [{ type: "none", ref: "-" }], ageDays: 20, st2: {} } as St2PlanRow));
  assert.equal(st2QuestionDrafts(many, { day: "2027-01-01" }).length, ST2_WEEKLY_MAX);
});

t("答え待ちで止める（holdAct）: 一人で動ける見立ても選択式の下書き（held_act）・週の上限の外・抜き取りしない・行に held・竹内さんの頼みと聞く物は今まで通り", () => {
  const title = "連携の地図の段 next: 値の来る所が決まっていない行 2";
  const rows = [
    row({ id: 487, stage: "done", title, updated_at: at("11-22T08:04"), created_at: at("11-21T16:17") }),
    row({ id: 651, title, parent_id: 1778 }),
    row({ id: 400, parent_id: 1783, title: "手元の main を最新に合わせる" }),
    row({ id: 863, origin: "found_gap", parent_id: 1778, title: "決めの写しが来ない: 作った文", kb_ids: ["f64e0f5d"] }),
    row({ id: 864, origin: "found_gap", parent_id: 1778, title: "決めの写しが遅い: 作った文", kb_ids: ["f64e0f5d"] }),
    row({ id: 808, origin: null, parent_id: 1780, title: "【11/27 竹内さん・地図の次の土台】時間の地図" }),
    row({ id: 1870, title: "束: 「数え方を実物で照らしていない」8 本（柱 #1785 の分）" }),
    row({ id: 906, title: "数え方を実物で照らしていない: 作った文", parent_id: 1870 }),
    row({ id: 907, title: "数え方を実物で照らしていない: 作った別の文", parent_id: 1870 }),
  ];
  const free = st2LedgerPlan(ctxOf(rows), { day: "2027-01-01" });
  const held = st2LedgerPlan(ctxOf(rows), { day: "2027-01-01", holdAct: true });
  const acts = free.rows.filter((r) => r.authority === "act" || r.authority === "reversible_only").map((r) => r.id).sort((a, b) => a - b);
  assert.ok(acts.length >= 3, "任せる見立てがある入力");
  assert.deepEqual(held.rows.filter((r) => r.held).map((r) => r.id).sort((a, b) => a - b), acts, "任せる見立ての行だけに held");
  assert.deepEqual(held.rows.map((r) => [r.id, r.action, r.authority]), free.rows.map((r) => [r.id, r.action, r.authority]), "見立てと動ける範囲は変えない（止めるのは動きだけ）");
  assert.equal(held.counts.held, acts.length);
  const hq = held.questions.filter((q) => q.lane === "held_act");
  assert.deepEqual(hq.flatMap((q) => q.ids).sort((a, b) => a - b), acts, "止めた行は全部どれかの下書きに入る");
  assert.deepEqual(hq.find((q) => q.ids.includes(906))!.ids, [906, 907], "同じ束の中は1問");
  for (const q of hq) {
    assert.match(q.why, new RegExp(ST2_HOLD_ACT_KB.join("・")));
    assert.ok(["ア", "イ", "ウ"].includes(q.recommended));
    assert.ok(!q.question.includes("作った"), "題を問いに書かない");
  }
  assert.equal(held.questions.filter((q) => q.lane === "audit").length, 0, "動いていないので抜き取りしない");
  const others = (qs: typeof held.questions) => qs.filter((q) => q.lane === "ask_batch" || q.lane === "owner_confirm").map((q) => q.dedupe_key);
  assert.deepEqual(others(held.questions), others(free.questions), "聞く物と竹内さんの頼みは今まで通り");
  const many: St2PlanRow[] = Array.from({ length: 30 }, (_, i) => ({ id: 3000 + i, parent_id: 5000 + i, action: "ask", target: null, reason: "材料なし", basis: "none", certainty: "分からない", confidence: "低", authority: "ask_batch", ownerRequest: false, evidence: [{ type: "none", ref: "-" }], ageDays: 20, st2: {} } as St2PlanRow));
  const manyAct: St2PlanRow[] = Array.from({ length: 5 }, (_, i) => ({ id: 4000 + i, parent_id: 6000 + i, action: "keep", target: null, reason: "決め", basis: "kb_current", certainty: "分かる", confidence: "高", authority: "act", ownerRequest: false, evidence: [{ type: "kb_current", ref: "f64e0f5d" }], ageDays: 20, st2: {} } as St2PlanRow));
  const qm = st2QuestionDrafts([...many, ...manyAct], { day: "2027-01-01", holdAct: true });
  assert.equal(qm.filter((q) => q.lane !== "held_act").length, ST2_WEEKLY_MAX, "週の上限は聞く物だけで数える");
  assert.equal(qm.filter((q) => q.lane === "held_act").length, 5, "止めた物は上限の外");
});

t("任せた物の抜き取り: act から5件に1件（竹内さん 01/01 の答え ア）・見立て×証拠の型ごとに1問・抜き取った行を全部並べる・聞く物を押し出さない", () => {
  const act = (id: number, basis: "bundle_parent" | "kb_current", action: "bundle" | "keep"): St2PlanRow => ({ id, parent_id: 7000, action, target: action === "bundle" ? 1854 : null, reason: "作った訳", basis, certainty: "分かる", confidence: "高", authority: "act", ownerRequest: false, evidence: [{ type: basis, ref: "-" }], ageDays: 20, order: 0, rank: 0, miss: 0, st2: {} } as St2PlanRow);
  const rows = [...Array.from({ length: 12 }, (_, i) => act(100 + i, "bundle_parent", "bundle")), ...Array.from({ length: 3 }, (_, i) => act(200 + i, "kb_current", "keep"))];
  const asks: St2PlanRow[] = Array.from({ length: 30 }, (_, i) => ({ id: 3000 + i, parent_id: 5000 + i, action: "ask", target: null, reason: "材料なし", basis: "none", certainty: "分からない", confidence: "低", authority: "ask_batch", ownerRequest: false, evidence: [{ type: "none", ref: "-" }], ageDays: 20, st2: {} } as St2PlanRow));
  const qs = st2QuestionDrafts([...rows, ...asks], { day: "2027-01-01" });
  const audit = qs.filter((q) => q.lane === "audit");
  // 15本を id の順に並べて 0・5・10 番目＝#100・#105・#110（3本とも 束の中 の型）
  const sampled = audit.flatMap((q) => q.ids).sort((a, b) => a - b);
  assert.deepEqual(sampled, [100, 105, 110], "15本から5件に1件＝3本");
  assert.equal(audit.length, 1, "同じ型は1問");
  assert.deepEqual(audit.find((q) => q.ids.includes(100))!.ids, sampled.filter((id) => id < 200), "同じ型の抜き取りは1問に並べる");
  assert.equal(qs.length, ST2_WEEKLY_MAX, "上限は変えない");
  assert.equal(qs.filter((q) => q.lane === "ask_batch").length, ST2_WEEKLY_MAX - audit.length, "抜き取りは型ごとの数だけ枠を使う");
  assert.equal(st2QuestionDrafts([...rows, ...asks], { day: "2027-01-01", holdAct: true }).filter((q) => q.lane === "audit").length, 0, "止めた時は抜き取らない");
});

t("並び＝質への効き目の順: 柱の列の点＋外れの件数×ST2_MISS_PER・高い順・同点は古い順。外れは証拠にも残す", () => {
  const rows = [
    row({ id: 400, parent_id: 1783, title: "手元の main を最新に合わせる", created_at: at("11-18T10:00") }),
    row({ id: 724, parent_id: 1783, title: "試験の削りの案", created_at: at("11-25T10:00") }),
    row({ id: 801, parent_id: 1778, title: "内覧の後の申込のご案内", created_at: at("11-26T10:00") }),
    row({ id: 802, parent_id: 1778, title: "押しすぎの合図", created_at: at("11-26T10:00") }),
  ];
  const c = ctxOf(rows, {
    rankOf: (r) => (r.id === 724 ? 40 : 10),
    missOf: (r) => (r.id === 801 ? { n: 7, refs: ["B21"] } : { n: 0, refs: [] }),
  });
  const plan = st2LedgerPlan(c, { day: "2027-01-01" });
  assert.deepEqual(plan.rows.map((r) => r.id), [801, 724, 400, 802]);
  const p801 = plan.rows[0];
  assert.deepEqual([p801.rank, p801.miss, p801.order], [10, 7, 10 + ST2_MISS_PER * 7]);
  assert.ok(p801.evidence.some((e) => e.type === "miss_root" && e.ref.includes("B21")));
  assert.equal(plan.questions[0].ids.includes(801), true, "問いも効き目の高い束から");
  const bare = st2LedgerPlan(ctxOf(rows), { day: "2027-01-01" });
  assert.deepEqual(bare.rows.map((r) => r.order), [0, 0, 0, 0], "点を渡さない時は 0＝古い順");
  assert.deepEqual(bare.rows.map((r) => r.id), [400, 724, 801, 802]);
});

t("採った証拠が先頭・ほかに当たった証拠も順に残す（#906: 出し直し→束の中）", () => {
  const title = "数え方を実物で照らしていない: scripts/audit-promise-kept.ts";
  const c = ctxOf([
    row({ id: 699, stage: "done", title, created_at: at("11-25T06:43"), done_at: at("11-28T13:08") }),
    row({ id: 1870, title: "束: 「数え方を実物で照らしていない」8 本（柱 #1785 の分）", created_at: at("12-26T16:37") }),
    row({ id: 906, title, parent_id: 1870, created_at: at("12-02T06:45") }),
  ]);
  const p = planOf(906, c);
  assert.deepEqual(p.evidence.slice(0, 2).map((e) => e.type), ["redetect_done", "bundle_parent"]);
});

t("地図の穴の行（01/02 夜 統括役の分け）: 証拠 0＝根の行の表に当たる葉は根の行へ束ねる・根の行そのものは残す・先が済めば次の証拠へ", () => {
  // 題の葉の鍵は作った値（形だけ本番と同じ: 根の metric＋/dim=値）。#701・#1966 は根の行の表の番号
  const equip = (f: string) => `地図の穴: pickup:understand/kind=equip/field=${f}`;
  const rows = [
    row({ id: 1846, title: "束: 「地図の穴」9 本（柱 #1778 の分）", parent_id: 1778, created_at: at("12-26T16:37") }),
    row({ id: 1854, title: "束: 「地図の穴」10 本（柱 #1779 の分）", parent_id: 1779, created_at: at("12-26T16:37") }),
    row({ id: 701, title: equip("aa"), parent_id: 1846, created_at: at("11-25T06:43") }),
    row({ id: 702, title: equip("bb"), parent_id: 1846, created_at: at("11-25T06:43") }),
    row({ id: 1966, stage: "testing", title: "駅の進みの根の行（作った文）", created_at: at("12-28T09:00") }),
    row({ id: 704, title: "地図の穴: route:progress_60d/station=st1", parent_id: 1854, created_at: at("11-25T06:43") }),
  ];
  const c = ctxOf(rows);
  const p701 = planOf(701, c);
  assert.deepEqual([p701.action, p701.target, p701.basis], ["keep", null, "map_hole_root"], "根の行は止まった束へ入れず残す");
  assert.deepEqual(p701.evidence.slice(0, 2).map((e) => e.type), ["map_hole_root", "bundle_parent"], "束の中の証拠も並びに残す");
  const p702 = planOf(702, c);
  assert.deepEqual([p702.action, p702.target, p702.basis, p702.certainty, p702.authority], ["bundle", 701, "map_hole_root", "仮説", "reversible_only"],
    "統括役の分けは竹内さんの決めでない＝仮説・戻せる手だけ");
  const p704 = planOf(704, c);
  assert.deepEqual([p704.action, p704.target, p704.basis], ["bundle", 1966, "map_hole_root"]);
  const c2 = ctxOf(rows.map((r) => (r.id === 1966 ? { ...r, stage: "done" } : r)));
  assert.deepEqual([planOf(704, c2).action, planOf(704, c2).target, planOf(704, c2).basis], ["bundle", 1854, "bundle_parent"], "根の行が済んだら使わない");
  const other = planOf(705, ctxOf([...rows, row({ id: 705, title: "地図の穴: situation:match/scene=made", parent_id: 1854 })]));
  assert.notEqual(other.basis, "map_hole_root", "表に無い葉は証拠 0 を使わない");
});

t("地図の穴の行は やめる を採らない（やめると次の朝に同じ鍵の行が立つ）・やめるの証拠は並びに残す・地図の穴でない行は今まで通りやめる", () => {
  const done = (id: number, title: string) => row({ id, stage: "done", title, created_at: at("11-20T06:45"), done_at: at("11-22T06:45") });
  const rows = [
    row({ id: 1854, title: "束: 「地図の穴」10 本（柱 #1779 の分）", parent_id: 1779, created_at: at("12-26T16:37") }),
    row({ id: 730, title: "地図の穴: situation:match/scene=made", parent_id: 1854, created_at: at("12-02T06:45") }), done(600, "地図の穴: situation:match/scene=made"),
    row({ id: 731, title: "作った文の行", parent_id: 1854, created_at: at("12-02T06:45") }), done(601, "作った文の行"),
    row({ id: 732, title: "地図の穴: situation:match/scene=made2", parent_id: null, created_at: at("12-02T06:45") }), done(602, "地図の穴: situation:match/scene=made2"),
  ];
  const c = ctxOf(rows);
  const p730 = planOf(730, c);
  assert.deepEqual([p730.action, p730.target, p730.basis], ["bundle", 1854, "bundle_parent"], "やめるを飛ばして次の証拠へ");
  assert.deepEqual(p730.evidence.slice(0, 2).map((e) => `${e.type}:${e.ref}`), ["bundle_parent:#1854", "redetect_done:#600"]);
  assert.match(p730.reason, /地図の穴の行はやめない.*redetect_done は採らない/);
  const p731 = planOf(731, c);
  assert.deepEqual([p731.action, p731.target, p731.basis], ["drop", 601, "redetect_done"], "地図の穴でない行は今まで通り");
  const p732 = planOf(732, c);
  assert.deepEqual([p732.action, p732.basis], ["ask", "none"], "やめるしか無ければ 聞く（材料なし）");
  assert.ok(p732.evidence.some((e) => e.type === "redetect_done" && e.ref === "#602"));
});

t("自己点検: 悪い入力を止める（語の重なりの線・題の無い行・親の無い行）", () => {
  assert.deepEqual(overlapHits([{ q: "内覧" }], (x) => x.q, ["内覧", "申込"]), [], "語1つは当たりにしない");
  const p = planOf(1, ctxOf([row({ id: 1, title: null, parent_id: null })]));
  assert.equal(p.basis, "none");
  assert.equal(p.authority, "ask_batch");
});

console.log(`ok ${ok}`);
