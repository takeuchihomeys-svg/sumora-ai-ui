// 2026-12-23 W2（KB_REACH_GAP_MORNING）: 竹内さんの P1 の決めにブレインへ届く道があるかの点検。行は 12/15・12/23 の実物の題と適用の欄の形
// 実行: npx tsx app/lib/__tests__/kb-reach-gap.test.ts
import assert from "node:assert/strict";
import { codeMarksOf, reachKindOf, kbReachSummary, kbReachMorningLine, kbReachGapMorningOn, type ReachRow, type CodeNames } from "../kb-reach-gap";
let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };

const names: CodeNames = { files: new Set(["hold-soft-next", "check-result-aims", "two-stage"]), switches: new Set(["HOLD_SOFT_1015", "TWO_STAGE_BROUGHT_BOTH"]) };
const row = (id: string, title: string, applied_to: string, created_at: string, insight = ""): ReachRow => ({ id, title, applied_to, created_at, insight, rationale: null, context: null });

// 12/15 の決め（適用の欄が「ブレイン・返信」だけ＝コードの印なし）
const r216 = row("216ef0bb-0000", "【決定】送った部屋が「募集なし」と返した後のお礼だけの番は「都度確認＋引き続きピックアップ」で締める", "ブレイン・返信（物件確認の結果の後のお礼）", "2026-12-15T05:00:00Z");
// 10/15 の決め（適用の欄にファイルとスイッチ）
const ra7a = row("a7a7ae4c-0000", "【決定】送った物件が刺さっているかはブレインが読む", "app/lib/hold-soft-next.ts（isThanksOnly）・戻す HOLD_SOFT_1015=off", "2026-10-15T05:00:00Z");
// 12/15 の決め（適用の欄にファイルの名前だけ＝コードにある basename）
const r735 = row("73fac451-0000", "【決定】物件確認した で入居できる日を伝えた後は内覧へ", "check-result-aims・ブレイン", "2026-12-15T06:00:00Z");
// コードに無い kebab の語・スイッチに見える大文字の語（コードに無い）は印にしない
const rfake = row("0b82e4b1-0000", "【決定】質を上げるのが最優先", "統括役の見回り・self-improve-dream・ANY_THING_NEW", "2026-12-20T06:00:00Z");
// 状況の表にだけある決め
const rsit = row("9b8dbfca-0000", "【決定】お客様の時期の質問には今の状況を整理し不動産の知識で答える", "ブレイン・返信", "2026-11-20T06:00:00Z");
// 本文の道でもコードの印
const rbody = row("44fd05d5-0000", "【決定】持ち込み物件の約束は確認＋見積の両方", "two-stage", "2026-10-07T06:00:00Z", "→ app/lib/two-stage.ts に brought。戻す: TWO_STAGE_BROUGHT_BOTH=off");

t("ブレイン・返信だけは印なし", codeMarksOf(r216, names).length === 0);
t("ファイルの道とスイッチは印", codeMarksOf(ra7a, names).includes("HOLD_SOFT_1015") && codeMarksOf(ra7a, names).some((x) => x.includes("hold-soft-next")));
t("コードにある basename は印", codeMarksOf(r735, names).includes("check-result-aims"));
t("コードに無い名前は印にしない", codeMarksOf(rfake, names).length === 0);
t("本文の道も印", reachKindOf(rbody, new Set(), names) === "code");

// コードの注記が id8 を引いている決めは、欄に印が無くてもコードの印（216ef0bb は 12/15 に CHECK_PARTIAL_ACK_CLOSE で作られた）
t("注記の id8 は印", reachKindOf(r216, new Set(), { ...names, cited: new Set(["216ef0bb"]) }) === "code" && codeMarksOf(r216, { ...names, cited: new Set(["216ef0bb"]) })[0] === "kb:216ef0bb");

const sit = new Set(["9b8dbfca-0000", "a7a7ae4c-0000", "retired-0000"]);
t("216ef0bb は道なし", reachKindOf(r216, sit, names) === "none");
t("状況の表だけ", reachKindOf(rsit, sit, names) === "situation");
t("コードの印は状況の表より先", reachKindOf(ra7a, sit, names) === "code");

const now = Date.parse("2026-12-23T00:00:00Z");
const s = kbReachSummary([r216, ra7a, r735, rfake, rsit, rbody], sit, names, { nowMs: now, sitStage: "off" });
t("数", s.n === 6 && s.code === 3 && s.situation === 1 && s.none === 2);
t("14日の内の道なし（12/15・12/20）", s.noneRecent === 2);
t("表の古い行（写しに無い）", s.sitStale === 1);
t("道なしは新しい順", s.noneTop[0].id8 === "0b82e4b1" && s.noneTop[1].id8 === "216ef0bb");
t("題の【決定】は外す", !s.noneTop[0].title.startsWith("【"));
const line = kbReachMorningLine(s);
t("1行", !line.includes("\n") && line.startsWith("- 決めがブレインに届く道"));
t("off の時は届かないと書く", line.includes("off の間は状況の表も届かない") && line.includes("道なし 2"));
t("段が on なら段を書く", kbReachMorningLine({ ...s, sitStage: "pct:50" }).includes("BRAIN_PRIORITY_KB_SITUATION=pct:50"));
t("段が読めない", kbReachMorningLine({ ...s, sitStage: null }).includes("=読めない"));
t("既定 on・=off で止まる", kbReachGapMorningOn({}) === true && kbReachGapMorningOn({ KB_REACH_GAP_MORNING: "off" }) === false);
console.log(`ok ${n}`);
