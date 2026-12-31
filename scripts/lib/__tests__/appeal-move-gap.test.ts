// 訴求の段×竹内さん本人のその番の一手の食い違い（台帳 #2076・作業員W2・2026-12-31・LLM 0・DB 0・作った会話だけ＝本番の文を使わない）
// 実行: npx tsx scripts/lib/__tests__/appeal-move-gap.test.ts
//   ① 一手の種類: 返信の締めの種類（内覧・申込・ほか）・誘いの AIX の型・型から読めない AIX・空や形の違う物
//   ② 1つの番: A（必須なのに誘いなし・次の番にも無いか）・B（入れないのに誘った）・C（種類違い）・食い違いでない番・比べない訳の3つ（どれが先か）
//   ③ 集まり: off と on を別に数える・葉の鍵・場面の内訳（off の食い違いだけ）・q404 の形になり得る番・on で必須でなくなった A
//   ④ 晩の1行: 6つの区切り・B の場面を日本語の名で多い順に3つ・多い葉の3つ・数の並び
//   ⑤ 入口: 流して読む（文字列の中の括弧と \" ・1MB の区切りをまたぐ \" と字・閉じない配列）・会話と AIX の時刻・退去予定の「今」・env を戻す・回し直しは本番の口と同じ答え
//   ⑥ 台本: spec の欄の読み・書く物の形・import をたどって段の表（rollout）・switch-stage・supabase に届かない（DB 0・段はコードの既定と env だけ）
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  moveKindOf, gapOf, appealMoveGapAggOf, appealMoveGapLineOf, leafKeyOf, isViewingSuggestReplyNone, SCENE_JA, GAP_KINDS, VIEWING_MOVES, APPLY_MOVES,
  type AppealView, type GapRow,
} from "../appeal-move-gap";
import { jsonArrayItems, appealInputsOf, appealViewsOf, type ProblemLike } from "../appeal-move-gap-input";
import { resolveAppealFromConversation } from "../../../app/lib/appeal-timing";
import { specFieldsOf, cacheRootOf } from "../../appeal-move-gap";
import { importSpecsOf, resolveSpec } from "../changed-tests";
import { namedImportsOf } from "../llm-reach";
export {};
let passed = 0, failed = 0;
const t = (name: string, ok: boolean, extra?: unknown) => { if (ok) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name}`, extra ?? ""); } };
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const v = (kind: "apply" | "viewing" | "none", level: "must" | "suggest" | "avoid", scene: string | null = null): AppealView => ({ kind, level, scene });

// ① 一手の種類
{
  t("内覧の誘いの一手は4つ（返信の内覧の誘い・日にちを聞く・AIX の内覧の誘い・あいさつの内覧）", eq([...VIEWING_MOVES], ["reply:invite_viewing", "reply:ask_schedule", "aix:viewing_invite", "aix:greeting_viewing"]) && VIEWING_MOVES.every((m) => moveKindOf(m) === "viewing"));
  t("申込の誘いの一手は2つ（返信の申込の誘い・AIX の申込へ）", eq([...APPLY_MOVES], ["reply:invite_apply", "aix:application_push"]) && APPLY_MOVES.every((m) => moveKindOf(m) === "apply"));
  t("ほかの返信は誘いなし（答える・約束・待つ・見積の誘い）", ["reply:answer", "reply:promise", "reply:wait", "reply:invite_estimate"].every((m) => moveKindOf(m) === "reply_none"));
  t("誘いの型でない AIX は型から読めない（物件を送る・確かめた結果・見積・型の分からない AIX）", ["aix:property_send", "aix:property_check_result", "aix:estimate_sheet", "aix:unknown"].every((m) => moveKindOf(m) === "aix_unread"));
  t("前後の空白は外して読む", moveKindOf("  reply:answer ") === "reply_none" && moveKindOf(" aix:viewing_invite") === "viewing");
  t("形の違う物は一手なし（空・null・大文字・種類の無い返信と AIX・前に字）", [null, undefined, "", "reply:", "aix:", "REPLY:ANSWER", "x reply:answer", "reply", "aix"].every((m) => moveKindOf(m) === "unknown"));
}

// ② 1つの番
{
  const A = gapOf(v("viewing", "must"), ["reply:answer", "reply:promise"]);
  t("A: 内覧が必須で返信で誘わない＝必須なのに誘いなし・次の番も誘いなし", A.gap === "must_no_invite" && A.nextAlsoNone === true && A.unread === null && A.move === "reply_none", A);
  t("A: 次の番が内覧の誘い（返信・AIX）なら「次の番にも無い」に数えない", gapOf(v("viewing", "must"), ["reply:answer", "reply:invite_viewing"]).nextAlsoNone === false && gapOf(v("viewing", "must"), ["reply:answer", "aix:viewing_invite"]).nextAlsoNone === false);
  t("A: 次の番が無い・申込の誘い・読めない AIX は「次の番にも無い」に数える", gapOf(v("viewing", "must"), ["reply:answer"]).nextAlsoNone && gapOf(v("viewing", "must"), ["reply:answer", "reply:invite_apply"]).nextAlsoNone && gapOf(v("viewing", "must"), ["reply:answer", "aix:property_send"]).nextAlsoNone);
  t("A: 申込が必須で返信で誘わないのも A", gapOf(v("apply", "must"), ["reply:promise"]).gap === "must_no_invite");
  t("必須で同じ種類に誘った番は食い違いでない（返信・AIX）", gapOf(v("viewing", "must"), ["reply:invite_viewing"]).gap === null && gapOf(v("viewing", "must"), ["aix:greeting_viewing"]).gap === null && gapOf(v("apply", "must"), ["aix:application_push"]).gap === null);
  t("C: 必須の種類と違う種類に誘った（内覧が必須で申込・申込が必須で内覧）", gapOf(v("viewing", "must"), ["reply:invite_apply"]).gap === "kind_differs" && gapOf(v("apply", "must"), ["reply:ask_schedule"]).gap === "kind_differs");
  t("C: 材料（suggest）の種類と違う種類に誘った", gapOf(v("viewing", "suggest"), ["aix:application_push"]).gap === "kind_differs" && gapOf(v("apply", "suggest"), ["aix:viewing_invite"]).gap === "kind_differs");
  t("材料（suggest）で誘わない・同じ種類に誘ったは食い違いでない", gapOf(v("viewing", "suggest"), ["reply:answer"]).gap === null && gapOf(v("viewing", "suggest"), ["reply:invite_viewing"]).gap === null && gapOf(v("apply", "suggest"), ["reply:wait"]).gap === null);
  t("B: 入れない（avoid）のに内覧・申込に誘った（返信でも AIX でも）", ["reply:invite_viewing", "aix:viewing_invite", "reply:invite_apply", "aix:application_push"].every((m) => gapOf(v("none", "avoid"), [m]).gap === "avoid_invited") && gapOf(v("viewing", "avoid"), ["reply:ask_schedule"]).gap === "avoid_invited");
  t("入れない（avoid）で誘わないのは食い違いでない", gapOf(v("none", "avoid"), ["reply:answer"]).gap === null && gapOf(v("none", "avoid"), ["reply:invite_estimate"]).gap === null);
  t("種類が none の必須・材料は誘っても誘わなくても食い違いでない（B は avoid だけ）", gapOf(v("none", "must"), ["reply:answer"]).gap === null && gapOf(v("none", "suggest"), ["reply:invite_viewing"]).gap === null && gapOf(v("none", "must"), ["reply:invite_apply"]).gap === null);
  t("比べない: 訴求を決めない番（null）は一手が何でも no_verdict が先", gapOf(null, ["reply:answer"]).unread === "no_verdict" && gapOf(null, []).unread === "no_verdict" && gapOf(null, ["aix:property_send"]).unread === "no_verdict");
  t("比べない: 一手の無い・形の違う番は no_move（配列でない・空・null）", gapOf(v("viewing", "must"), []).unread === "no_move" && gapOf(v("viewing", "must"), null).unread === "no_move" && gapOf(v("viewing", "must"), undefined).unread === "no_move" && gapOf(v("viewing", "must"), ["?"]).unread === "no_move");
  t("比べない: 型から読めない AIX は aix_unread（必須でも食い違いに入れない）", gapOf(v("viewing", "must"), ["aix:property_send"]).unread === "aix_unread" && gapOf(v("viewing", "must"), ["aix:property_send"]).gap === null && gapOf(v("none", "avoid"), ["aix:estimate_sheet"]).unread === "aix_unread");
  t("この番の一手だけで決める（次の番の誘いで A を消さない・B を作らない）", gapOf(v("viewing", "must"), ["reply:answer", "reply:invite_viewing"]).gap === "must_no_invite" && gapOf(v("none", "avoid"), ["reply:answer", "reply:invite_viewing"]).gap === null);
  t("q404 の形になり得る番: 内覧が材料で返信で誘わない番だけ", isViewingSuggestReplyNone(v("viewing", "suggest"), gapOf(v("viewing", "suggest"), ["reply:answer"]))
    && !isViewingSuggestReplyNone(v("viewing", "must"), gapOf(v("viewing", "must"), ["reply:answer"]))
    && !isViewingSuggestReplyNone(v("apply", "suggest"), gapOf(v("apply", "suggest"), ["reply:answer"]))
    && !isViewingSuggestReplyNone(v("viewing", "suggest"), gapOf(v("viewing", "suggest"), ["reply:invite_viewing"]))
    && !isViewingSuggestReplyNone(v("viewing", "suggest"), gapOf(v("viewing", "suggest"), ["aix:property_send"]))
    && !isViewingSuggestReplyNone(v("viewing", "avoid"), gapOf(v("viewing", "avoid"), ["reply:answer"]))
    && !isViewingSuggestReplyNone(null, gapOf(null, ["reply:answer"])));
}

// ③ 集まり
const row = (id: string, off: AppealView, on: AppealView, moves: string[], leaf: string | null = "va_invite", hole: string | null = null): GapRow => ({ id, leaf, hole, moves, off, on });
const rows: GapRow[] = [
  row("q1", v("viewing", "must", "after_recommend"), v("viewing", "suggest", "after_recommend"), ["reply:answer"]), // off A → on 材料（q404 の形）
  row("q2", v("viewing", "must", "after_check"), v("viewing", "must", "after_check"), ["reply:promise", "reply:invite_viewing"], "va_schedule"), // off も on も A（次の番に誘い）
  row("q3", v("none", "avoid", "post_apply"), v("none", "avoid", "post_apply"), ["reply:invite_viewing"], null, "scope:post_apply"), // B
  row("q4", v("none", "avoid", "post_apply"), v("none", "avoid", "post_apply"), ["aix:application_push"], null, "scope:post_apply"), // B
  row("q5", v("none", "avoid", "viewing_confirmed"), v("none", "avoid", "other"), ["reply:ask_schedule"]), // B（場面は off の物で数える＝on の場面は違ってよい）
  row("q6", v("apply", "suggest", "after_check"), v("apply", "suggest", "after_check"), ["reply:invite_viewing"], "va_schedule"), // C
  row("q7", v("viewing", "suggest", "after_pickup"), v("viewing", "suggest", "after_pickup"), ["reply:wait"], null, null), // 食い違いでない・q404 の形
  row("q8", v("viewing", "must", "after_estimate"), v("viewing", "must", "after_estimate"), ["aix:property_send"]), // 読めない AIX
  row("q9", null, null, ["reply:answer"]), // 訴求を決めない
  row("q10", v("viewing", "must", "after_check"), v("viewing", "must", "after_check"), []), // 一手なし
];
const agg = appealMoveGapAggOf(rows);
{
  t("問題の数・比べた番（読めない AIX・決めない・一手なしを除く）", agg.problems === 10 && agg.off.compared === 7 && agg.on.compared === 7, { p: agg.problems, c: agg.off.compared });
  t("off: A 2（次の番にも無い 1）・B 3・C 1", agg.off.must_no_invite === 2 && agg.off.must_no_invite_next_none === 1 && agg.off.avoid_invited === 3 && agg.off.kind_differs === 1, agg.off);
  t("on: A 1（q1 は材料になった）・B 3・C 1", agg.on.must_no_invite === 1 && agg.on.must_no_invite_next_none === 0 && agg.on.avoid_invited === 3 && agg.on.kind_differs === 1, agg.on);
  t("比べない訳は off と on で同じ数え（読めない AIX 1・決めない 1・一手なし 1）", agg.off.aix_unread === 1 && agg.off.no_verdict === 1 && agg.off.no_move === 1 && agg.on.aix_unread === 1 && agg.on.no_verdict === 1 && agg.on.no_move === 1);
  t("番号: off の A は q1・q2・on の A は q2・B と C は両方同じ", eq(agg.ids.off.must_no_invite, ["q1", "q2"]) && eq(agg.ids.on.must_no_invite, ["q2"]) && eq(agg.ids.off.avoid_invited, ["q3", "q4", "q5"]) && eq(agg.ids.on.avoid_invited, ["q3", "q4", "q5"]) && eq(agg.ids.off.kind_differs, ["q6"]) && eq(agg.ids.on.kind_differs, ["q6"]), agg.ids);
  t("on で必須でなくなった A は q1 だけ（q2 は on でも必須）", eq(agg.optionalFromA, ["q1"]), agg.optionalFromA);
  t("q404 の形になり得る番: off は q7・on は q1 と q7", eq(agg.viewingSuggestReplyNone.off, ["q7"]) && eq(agg.viewingSuggestReplyNone.on, ["q1", "q7"]) && agg.off.viewing_suggest_reply_none === 1 && agg.on.viewing_suggest_reply_none === 2, agg.viewingSuggestReplyNone);
  t("場面の内訳は off の食い違いだけ（B: 申込の後 2・内覧が決まった後 1／A: オススメの後 1・物件確認の後 1／C: 物件確認の後 1）", eq(agg.byScene.avoid_invited, { post_apply: 2, viewing_confirmed: 1 }) && eq(agg.byScene.must_no_invite, { after_recommend: 1, after_check: 1 }) && eq(agg.byScene.kind_differs, { after_check: 1 }), agg.byScene);
  t("場面の内訳の種類は食い違いの3つだけ", eq(Object.keys(agg.byScene).sort(), [...GAP_KINDS].sort()));
  t("葉の鍵: 葉・穴（穴:<種類>）・どちらも無い（葉なし）", leafKeyOf({ leaf: "va_invite", hole: "x" }) === "va_invite" && leafKeyOf({ leaf: null, hole: "scope:post_apply" }) === "穴:scope:post_apply" && leafKeyOf({ leaf: null, hole: null }) === "葉なし" && leafKeyOf({ leaf: null, hole: "" }) === "葉なし");
  t("葉ごと: 問題の数と off・on の食い違い", agg.byLeaf.va_invite.n === 5 && agg.byLeaf.va_invite.off.must_no_invite === 1 && agg.byLeaf.va_invite.on.must_no_invite === 0 && agg.byLeaf.va_invite.off.avoid_invited === 1
    && agg.byLeaf.va_schedule.n === 2 && agg.byLeaf.va_schedule.off.must_no_invite === 1 && agg.byLeaf.va_schedule.off.kind_differs === 1 && agg.byLeaf["穴:scope:post_apply"].off.avoid_invited === 2 && agg.byLeaf["葉なし"].n === 1, Object.keys(agg.byLeaf));
  t("段の数（kind/level の組・決めない）は問題の数と同じ合計", Object.values(agg.levels.off).reduce((a, b) => a + b, 0) === 10 && Object.values(agg.levels.on).reduce((a, b) => a + b, 0) === 10 && agg.levels.off["viewing/must"] === 4 && agg.levels.on["viewing/must"] === 3 && agg.levels.on["viewing/suggest"] === 2 && agg.levels.off["決めない"] === 1, agg.levels);
  const empty = appealMoveGapAggOf([]);
  t("空の集まり: 全部0・番号は空", empty.problems === 0 && empty.off.compared === 0 && GAP_KINDS.every((k) => empty.ids.off[k].length === 0 && empty.ids.on[k].length === 0) && empty.optionalFromA.length === 0);
}

// ④ 晩の1行
{
  const line = appealMoveGapLineOf(agg, { notInProblems: 6, withFields: 16 });
  const parts = line.split("｜");
  t("区切りは「｜」で6つ（off・B の場面・on・q404 の形・多い葉・比べない）", parts.length === 6, parts);
  t("1つ目: 作戦の欄のある数・問題集にある数・比べた数・off の A（次の番）・B・C", parts[0] === "訴求の段×竹内さんの一手（#2076・作戦の欄のある 16 問・問題集にある 10・比べた 7）: off 必須なのに誘いなし 2（次の番にも無い 1）・入れないのに誘った 3・種類違い 1", parts[0]);
  t("2つ目: B の場面を日本語の名で多い順", parts[1] === "入れないのに誘った場面（off）: 申込の後 2・内覧が決まった後 1", parts[1]);
  t("3つ目: on のスイッチの名と数・必須でなくなった A", parts[2] === "on（APPEAL_POSITIVE_VIEWING_OPTIONAL）必須なのに誘いなし 1（次の番にも無い 0）・入れないのに誘った 3・種類違い 1・off の必須なのに誘いなしが on で必須でなくなった 1", parts[2]);
  t("4つ目: q404 の形になり得る番の数（off・on）", parts[3] === "内覧の材料で竹内さんは返信で誘わない（q404 の形になり得る番）off 1・on 2", parts[3]);
  t("5つ目: 食い違いの多い葉（off の A＋B＋C・多い順・同じ数は名の順・3つまで）", parts[4] === "食い違いの多い葉（off）: va_invite 2・va_schedule 2・穴:scope:post_apply 2", parts[4]);
  t("6つ目: 比べない訳と問題集に無い数", parts[5] === "比べない: AIX の型から読めない 1・訴求を決めない 1・一手なし 1・問題集に無い 6", parts[5]);
  const e = appealMoveGapLineOf(appealMoveGapAggOf([]), { notInProblems: 0, withFields: 0 }).split("｜");
  t("食い違いが無い晩は場面と葉を「なし」", e[1].endsWith("なし") && e[4].endsWith("なし") && e.length === 6, e);
  const many = appealMoveGapAggOf(["a", "b", "c", "d"].flatMap((leaf, k) => Array.from({ length: k + 1 }, (_, j) => row(`${leaf}${j}`, v("none", "avoid", ["post_apply", "after_check", "other", "after_pickup"][k]), null, ["reply:invite_viewing"], leaf))));
  const tie = appealMoveGapLineOf(appealMoveGapAggOf([row("t1", v("none", "avoid", "other"), null, ["reply:invite_apply"], "b"), row("t2", v("none", "avoid", "after_check"), null, ["reply:invite_apply"], "a")]), { notInProblems: 0, withFields: 2 }).split("｜");
  t("同じ数は名の順（入った順でない・場面は appeal-timing の名の順）", tie[4] === "食い違いの多い葉（off）: a 1・b 1" && tie[1] === "入れないのに誘った場面（off）: 物件確認の後 1・その他 1", tie);
  const mp = appealMoveGapLineOf(many, { notInProblems: 0, withFields: 10 }).split("｜");
  t("場面も葉も多い方から3つだけ（4つ目は出さない）", mp[1] === "入れないのに誘った場面（off）: ピックアップの後 4・その他 3・物件確認の後 2" && mp[4] === "食い違いの多い葉（off）: d 4・c 3・b 2", mp);
  t("場面の名: appeal-timing の場面の10と場面なし（名の無い場面はそのままの字）", ["after_recommend", "after_pickup", "after_estimate", "after_check", "viewing_adjusting", "viewing_confirmed", "post_viewing", "after_apply_push", "post_apply", "other", "場面なし"].every((k) => typeof SCENE_JA[k] === "string" && SCENE_JA[k].length > 0)
    && appealMoveGapLineOf(appealMoveGapAggOf([row("z", v("none", "avoid", "new_scene"), null, ["reply:invite_apply"])]), { notInProblems: 0, withFields: 1 }).split("｜")[1].endsWith("new_scene 1"));
  t("場面の無い食い違いは「場面なし」に数える", eq(appealMoveGapAggOf([row("z", v("none", "avoid"), null, ["reply:invite_apply"])]).byScene.avoid_invited, { 場面なし: 1 }));
}

// ⑤ 入口
const dir = mkdtempSync(join(tmpdir(), "appeal-move-gap-"));
const collect = async (path: string) => { const out: unknown[] = []; let err: string | null = null; try { for await (const x of jsonArrayItems(path)) out.push(x); } catch (e) { err = e instanceof Error ? e.message : String(e); } return { out, err }; };
async function streamTests() {
  const items = [{ id: "a", t: "x{y}[z]\"q\\" }, { id: "b", n: [1, { k: "}" }], s: "]]" }, { id: "c", ja: "あいう{" }];
  const p1 = join(dir, "p1.json"); writeFileSync(p1, JSON.stringify(items));
  const r1 = await collect(p1);
  t("流して読む: 文字列の中の括弧・\\\" ・\\\\ を数えない（1行の配列）", eq(r1.out, items) && r1.err === null, r1);
  const p2 = join(dir, "p2.json"); writeFileSync(p2, JSON.stringify(items, null, 2).replace(/\n/g, "\r\n"));
  const r2 = await collect(p2);
  t("流して読む: 字下げと CRLF の配列も同じ", eq(r2.out, items) && r2.err === null);
  const p3 = join(dir, "p3.json"); writeFileSync(p3, "[]");
  const r3 = await collect(p3);
  t("流して読む: 空の配列は0件・誤りなし", r3.out.length === 0 && r3.err === null);
  const p4 = join(dir, "p4.json"); writeFileSync(p4, '[{"id":"a"},{"id":"b"');
  const r4 = await collect(p4);
  t("流して読む: 閉じない配列は閉じた所まで返してから投げる", eq(r4.out, [{ id: "a" }]) && /閉じていない/.test(r4.err ?? ""), r4);
  const p5 = join(dir, "p5.json"); writeFileSync(p5, '[1,"x{",{"a":1},null]');
  const r5 = await collect(p5);
  t("流して読む: 配列の中の物（オブジェクト・配列）だけ返す（問題は全部オブジェクト）", eq(r5.out, [{ a: 1 }]) && r5.err === null, r5);
  // 1MB（読みの区切り 1<<20）をまたぐ \" と、3バイトの字の並び
  const HEAD = '[{"id":"big","t":"';
  for (const off of [-2, -1, 0, 1]) {
    const filler = "{".repeat((1 << 20) + off - HEAD.length);
    const text = `${HEAD}${filler}\\"]}"},{"id":"after"}]`;
    const p = join(dir, `b${off}.json`); writeFileSync(p, text);
    const r = await collect(p);
    t(`流して読む: 区切りをまたぐ \\" （ずれ ${off}）`, r.err === null && r.out.length === 2 && (r.out[0] as { t: string }).t === `${filler}"]}` && eq(r.out[1], { id: "after" }), { err: r.err, n: r.out.length });
  }
  const ja = "あ{い}".repeat(300_000); // 2.4MB＝読みの区切りを2回またぐ（間の区切りの字を持ち越す）
  const pj = join(dir, "ja.json"); writeFileSync(pj, JSON.stringify([{ id: "ja", t: ja }, { id: "z" }]));
  const rj = await collect(pj);
  t("流して読む: 1MB を越える日本語の字（区切りで字が割れない）", rj.err === null && rj.out.length === 2 && (rj.out[0] as { t: string }).t === ja && eq(rj.out[1], { id: "z" }));
}

const AT = "2026-12-20T03:00:00.000Z";
const MIN = 60_000;
const STAFF_RECOMMEND = "🌟〇〇 201号室\n家賃管理費込63,000円・敷金礼金なしで〇〇さんにかなりオススメ出来るお部屋となります！！\nお気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます！！\nお手隙の際にご査収ください😊！！";
const prob = (o: Partial<ProblemLike> = {}): ProblemLike => ({
  id: "qt", at: AT,
  context: [{ s: "customer", t: "ここいいですね！", aix: false, ago: 0 }, { s: "staff", t: STAFF_RECOMMEND, aix: false, ago: 60 }],
  ledger: { aix_usage_logs: [{ ago: 61, row: { aix_type: "property_recommendation" } }] },
  ...o,
});
function inputTests() {
  const inp = appealInputsOf(prob());
  t("会話の時刻＝問題の時刻から ago 分前・古い順に並べ直す", !!inp && eq(inp.msgs.map((m) => [m.sender, m.createdAt]), [["staff", new Date(Date.parse(AT) - 60 * MIN).toISOString()], ["customer", AT]]), inp?.msgs);
  t("AIX の記録の時刻も ago 分前・型は row.aix_type", !!inp && eq(inp.aixLogs, [{ aixType: "property_recommendation", at: new Date(Date.parse(AT) - 61 * MIN).toISOString() }]), inp?.aixLogs);
  t("AIX の記録の row が無い時は型 null（落ちない）", eq(appealInputsOf(prob({ ledger: { aix_usage_logs: [{ ago: 5, row: null }] } }))?.aixLogs, [{ aixType: null, at: new Date(Date.parse(AT) - 5 * MIN).toISOString() }]));
  t("時刻の読めない・会話が配列でない問題は null（read false）", appealInputsOf(prob({ at: "x" })) === null && appealInputsOf(prob({ context: null })) === null && eq(appealViewsOf(prob({ at: undefined })), { off: null, on: null, read: false }));
  // 退去予定の「今」: 問題の時刻で読む（o.nowMs は比べるためだけ）
  const MOVE = prob({ at: "2026-06-01T03:00:00.000Z", context: [{ s: "customer", t: "見たいです", ago: 0 }, { s: "staff", t: "こちらのお部屋は6月20日退去予定です", ago: 30 }] });
  const atProblem = appealInputsOf(MOVE), later = appealInputsOf(MOVE, { nowMs: Date.parse("2026-08-01T03:00:00.000Z") });
  t("退去予定の「今」は問題の時刻（問題の時刻ではまだ見られない・後の今なら見られる）", atProblem?.notViewable === true && later?.notViewable === false, { a: atProblem?.notViewable, l: later?.notViewable });
  // 回し直しは本番の口（resolveAppealFromConversation）と同じ答え・off と on は env だけ違う
  const direct = (env: string | undefined) => {
    const prev = process.env.APPEAL_POSITIVE_VIEWING_OPTIONAL;
    if (env === undefined) delete process.env.APPEAL_POSITIVE_VIEWING_OPTIONAL; else process.env.APPEAL_POSITIVE_VIEWING_OPTIONAL = env;
    try { const r = resolveAppealFromConversation({ msgs: inp!.msgs, aixLogs: inp!.aixLogs, notViewable: inp!.notViewable }); return r ? { kind: r.verdict.kind, level: r.verdict.level, scene: r.input.scene ?? null } : null; }
    finally { if (prev === undefined) delete process.env.APPEAL_POSITIVE_VIEWING_OPTIONAL; else process.env.APPEAL_POSITIVE_VIEWING_OPTIONAL = prev; }
  };
  delete process.env.APPEAL_POSITIVE_VIEWING_OPTIONAL;
  const views = appealViewsOf(prob());
  t("off＝スイッチを消した本番の口・on＝スイッチ on の本番の口と同じ答え", views.read && eq(views.off, direct(undefined)) && eq(views.on, direct("on")), views);
  t("作った会話（オススメの後の前向き）: off は内覧が必須・on は材料（スイッチが効いている）", eq(views.off, { kind: "viewing", level: "must", scene: "after_recommend" }) && views.on?.level === "suggest" && views.on?.scene === "after_recommend", views);
  t("env を戻す: 元が無い時は消す", !("APPEAL_POSITIVE_VIEWING_OPTIONAL" in process.env));
  for (const pre of ["on", "off", " ON "]) {
    process.env.APPEAL_POSITIVE_VIEWING_OPTIONAL = pre;
    const w = appealViewsOf(prob());
    t(`env を戻す: 元が「${pre}」でも off は消して回し、終わったら元の字に戻す`, process.env.APPEAL_POSITIVE_VIEWING_OPTIONAL === pre && eq(w.off, views.off) && eq(w.on, views.on), { env: process.env.APPEAL_POSITIVE_VIEWING_OPTIONAL, w });
  }
  delete process.env.APPEAL_POSITIVE_VIEWING_OPTIONAL;
  const last = appealViewsOf(prob({ context: [{ s: "staff", t: STAFF_RECOMMEND, ago: 0 }, { s: "customer", t: "ここいいですね！", ago: 60 }] }));
  t("最後がこちらの発言の問題は訴求を決めない（読めたが null）", last.read && last.off === null && last.on === null, last);
  t("返す訴求は種類・段・場面の3つだけ（本文を持たない）", eq(Object.keys(views.off ?? {}).sort(), ["kind", "level", "scene"]));
}

// ⑥ 台本
async function scriptTests() {
  const specRows: Array<Record<string, unknown>> = [
    { id: "q1", strategy: { leaf: "va_invite", hole: null }, nextMoves: ["reply:answer", 3, "aix:viewing_invite"] },
    { id: "q2", strategy: { leaf: 5, hole: "scope:post_apply" }, nextMoves: [] },
    { id: "q3", strategy: null, nextMoves: ["reply:answer"] },
    { id: "q4", nextMoves: ["reply:answer"] },
    { id: "q5", strategy: { leaf: "x" }, nextMoves: "reply:answer" },
    { id: 6, strategy: { leaf: "x" }, nextMoves: [] },
    { id: "q7", strategy: "va_invite", nextMoves: [] },
  ];
  const f = specFieldsOf(specRows);
  t("spec の欄: 作戦の欄（オブジェクト）と nextMoves の配列がある問題だけ・葉と穴は字の時だけ・一手は字だけ", eq([...f.keys()], ["q1", "q2"]) && eq(f.get("q1"), { leaf: "va_invite", hole: null, moves: ["reply:answer", "aix:viewing_invite"] }) && eq(f.get("q2"), { leaf: null, hole: "scope:post_apply", moves: [] }), [...f.entries()]);
  const ROOT = join(__dirname, "..", "..", "..");
  const src = readFileSync(join(ROOT, "scripts/appeal-move-gap.ts"), "utf8").replace(/\r\n/g, "\n");
  t("書く物は数と番号だけ（時刻・日・問題集の名・数・投げた番号・1行・集まり）", /const out = \{ at: new Date\(now\)\.toISOString\(\), day, problemsFile: basename\(problemsPath\), withFields: fields\.size, notInProblems, threw, line, agg \};/.test(src));
  t("書く所は係の置き場の appeal-move-gap の日の json と summary.json・--dry は書かない", /const dir = join\(cacheRootOf\(\), "appeal-move-gap"\);/.test(src) && /writeFileSync\(join\(dir, `\$\{day\}\.json`\)/.test(src) && /writeFileSync\(join\(dir, "summary\.json"\)/.test(src) && /if \(dry\) return;\n/.test(src));
  t("出すのは1行（と投げた番号）だけ・問題の中身を出さない", (src.match(/console\.log\(/g) ?? []).length === 2 && !/console\.log\([^)]*\b(p|item)\b/.test(src));
  t("問題集が無い作業ツリーは何もしない（終わりの番号 0）・spec が無い・配列でない時は 1", /if \(!existsSync\(problemsPath\)\) \{ console\.log\(/.test(src) && (src.match(/process\.exitCode = 1;/g) ?? []).length === 3);
  t("同じ番号の問題は1回だけ数える・1問が投げてもほかは数える", /if \(!id \|\| !f \|\| seen\.has\(id\)\) continue;/.test(src) && /\} catch \{\n\s+threw\.push\(id\);/.test(src));
  const lib = readFileSync(join(ROOT, "scripts/lib/appeal-move-gap-input.ts"), "utf8");
  t("スイッチの名は直書き（APPEAL_POSITIVE_VIEWING_OPTIONAL）で off は消す・on は on", /delete process\.env\.APPEAL_POSITIVE_VIEWING_OPTIONAL;/.test(lib) && /process\.env\.APPEAL_POSITIVE_VIEWING_OPTIONAL = "on";/.test(lib) && /\} finally \{/.test(lib));
  // import をたどる（型だけの import はたどらない）: 段の表の読み（rollout）・switch-stage・supabase に届かない＝DB 0・段はコードの既定と env だけ
  const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT, p));
  const reach = (entry: string) => {
    const seen = new Set<string>(), bare = new Set<string>(), q = [entry];
    while (q.length) {
      const file = q.shift()!;
      if (seen.has(file)) continue;
      const s = read(file);
      if (s == null) continue;
      seen.add(file);
      const specs = importSpecsOf(s), named = namedImportsOf(s);
      for (const sp of new Set(specs)) {
        const all = specs.filter((x) => x === sp).length, typeN = named.filter((n) => n.spec === sp && n.typeOnly).length;
        if (typeN === all) continue;
        const r = resolveSpec(file, sp, has);
        if (r) q.push(r); else bare.add(sp);
      }
    }
    return { seen, bare };
  };
  const g = reach("scripts/appeal-move-gap.ts");
  t("たどれる（台本・数え・入口・訴求の段・物件の状態を通る）", ["scripts/appeal-move-gap.ts", "scripts/lib/appeal-move-gap.ts", "scripts/lib/appeal-move-gap-input.ts", "app/lib/appeal-timing.ts", "app/lib/property-send-state.ts"].every((x) => g.seen.has(x)), g.seen.size);
  t("段の表の読み（app/lib/rollout.ts）・switch-stage・supabase に届かない", !g.seen.has("app/lib/rollout.ts") && !g.seen.has("app/lib/switch-stage.ts") && ![...g.bare].some((b) => /^@supabase\//.test(b)), { rollout: g.seen.has("app/lib/rollout.ts"), sw: g.seen.has("app/lib/switch-stage.ts"), bare: [...g.bare].filter((b) => /supabase/.test(b)) });
  t("自己点検: 同じたどり方で switch-stage からは段の表の読みに届く（たどりが目隠しになっていない）", reach("app/lib/switch-stage.ts").seen.has("app/lib/rollout.ts"));
  t("自己点検: 録音の層（llm-cassette）からは switch-stage に届く（台本がこれを import すると段の表を読む＝import しない訳）", reach("scripts/lib/llm-cassette.ts").seen.has("app/lib/switch-stage.ts"));
  t("台本は録音の層（llm-cassette）を import しない", !importSpecsOf(src).some((s) => /llm-cassette/.test(s)), importSpecsOf(src));
  // 置き場: llm-cassette の examCacheRoot と同じ答え（ここで初めて読み込む＝上の回し直しの試験は段の口の無い所で回る）
  const { examCacheRoot } = await import("../llm-cassette");
  const dirEnv = { EXAM_CACHE_DIR: join(dir, "cache") };
  t("置き場は examCacheRoot と同じ答え（EXAM_CACHE_DIR・相対・空白だけ・無い時）", cacheRootOf(dirEnv) === examCacheRoot(dirEnv) && cacheRootOf({ EXAM_CACHE_DIR: "rel/cache" }) === examCacheRoot({ EXAM_CACHE_DIR: "rel/cache" }) && cacheRootOf({ EXAM_CACHE_DIR: "  " }) === examCacheRoot({ EXAM_CACHE_DIR: "  " }) && cacheRootOf({}) === examCacheRoot({}), { a: cacheRootOf({}), b: examCacheRoot({}) });
}

(async () => {
  try {
    await streamTests();
    inputTests();
    await scriptTests();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  console.log(`\nappeal-move-gap: ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
