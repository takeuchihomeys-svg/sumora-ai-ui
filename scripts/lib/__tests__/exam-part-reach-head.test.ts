// npx tsx scripts/lib/__tests__/exam-part-reach-head.test.ts — 両脚で on の部品の1行を見出しで当てる（台帳 #1770 (3)・2026-12-30 統括役・純関数＋ファイルを読むだけ）
//   確かめる事（文言の有無でなく構造）: 見出しが何回出ても中身が全部同じ時だけ当てる（脳の呼び出しの1層目・2層目に同じ材料）・違えば当てず split に／
//   block は続く行を空行か次の【で止める（20行まで）／差で当てた行は二度使わない／見出しの名前（毎回同じ字）は目印にしない（当て方によらず落とす）／
//   examPairsOf は両脚に印がある部品にも1行を付ける（差の当ては前のまま・off のプロンプトは差が要る時だけ読む）／当てた1行で「使う」が数えられる／
//   見出しの字が1行を作るファイルにある（字が変わったら止める）／見出しどうしが前の字で重ならない／悪い入力（短い見出し・表に無い鍵）
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PART_LINE_HEADS, attributeByHead, examPairsOf, examRowKey, stripHeadLabel, stripHeadLabels, type ExamRow, type PartLineHead } from "../exam-part-reach";
import { PART_ROWS, PART_SPEC, anchorsOf, partReachTable } from "../../../app/lib/part-reach";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => {
  try { fn(); pass++; console.log(`ok ${name}`); } catch (e) { fail++; console.log(`NG ${name}\n  ${e instanceof Error ? e.message : String(e)}`); }
};

const MOVE = "【入居の時期と期限】1/31（登録）・あと 32日（会話）・申込の目安は入居の30〜45日前";
const MOVE_BODY = "1/31（登録）・あと 32日（会話）・申込の目安は入居の30〜45日前";
const TIERS = "【物件出しの条件の段（お客様の答えから・事実だけ。第一で探し、第一で少ない時は第二の段で広げる。要確認は決めつけずに確かめる）】";
const CHECK = "【確かめる順番（材料・竹内さんの型「お礼・了承だけの番」）】この一通は次の順で確かめる: ①お客様の今の一通で何を言われたか ②こちらが前に約束した事で読みを確かめる。なぜ: 了承の中身は言葉に無い";
const UA = "【まだ答えていない事（前の番まで・事実の一覧。今の番で答えるか、AIX で送るか、まだ触れないかは決めるのはあなた）: 「駐車場の空き」への答え（3日前）】";

t("当てる: 見出しで始まる行（前の空白は許す）・見出しの名前は落とす", () => {
  assert.deepEqual(attributeByHead(["共通", `  ${MOVE}`, "共通2"], ["move_in_line"]), { move_in_line: [MOVE_BODY] });
});
t("block: 見出しの行の後に続く行を入れ、空行か次の【で止める（見出しだけの行は名前を落とすと消える）", () => {
  const lines = ["前", TIERS, "第一: 家賃 8万円まで・駅 徒歩10分", "第二: 家賃 9万円まで", "", "別の行"];
  assert.deepEqual(attributeByHead(lines, ["condition_tiers"]), { condition_tiers: ["第一: 家賃 8万円まで・駅 徒歩10分", "第二: 家賃 9万円まで"] });
  const stopAtHead = [TIERS, "第一: 家賃 8万円まで", "【別の塊】中身"];
  assert.deepEqual(attributeByHead(stopAtHead, ["condition_tiers"]), { condition_tiers: ["第一: 家賃 8万円まで"] });
  const long = [TIERS, ...Array.from({ length: 30 }, (_, i) => `段の行 ${i}`)];
  assert.equal(attributeByHead(long, ["condition_tiers"]).condition_tiers?.length, 20, "見出し＋20行まで（見出しの行は落ちる）");
  assert.deepEqual(attributeByHead([TIERS, ""], ["condition_tiers"]), {}, "中身の行が無ければ当てない");
});
t("block でない部品は見出しの1行だけ（続く行を足さない）", () => {
  assert.deepEqual(attributeByHead([MOVE, "続きに見える別の部品の行"], ["move_in_line"]), { move_in_line: [MOVE_BODY] });
});
t("2回以上: 中身が全部同じなら当てる（1層目と2層目）・違えば当てず split に入れる・見出しが無ければ当てない", () => {
  assert.deepEqual(attributeByHead([MOVE, "間", MOVE, "後", `  ${MOVE}`], ["move_in_line"]), { move_in_line: [MOVE_BODY] });
  assert.deepEqual(attributeByHead([TIERS, "第一: A", "", "x", TIERS, "第一: A"], ["condition_tiers"]), { condition_tiers: ["第一: A"] });
  const sp = new Set<string>();
  assert.deepEqual(attributeByHead([MOVE, "間", MOVE.replace("32日", "40日")], ["move_in_line"], PART_LINE_HEADS, new Set(), sp), {});
  assert.deepEqual([...sp], ["move_in_line"]);
  const sp2 = new Set<string>();
  assert.deepEqual(attributeByHead([TIERS, "第一: A", "", TIERS, "第一: B"], ["condition_tiers"], PART_LINE_HEADS, new Set(), sp2), {}, "block の続く行が違っても当てない");
  assert.deepEqual([...sp2], ["condition_tiers"]);
  const sp3 = new Set<string>();
  assert.deepEqual(attributeByHead(["共通", "入居の時期と期限 だけの行"], ["move_in_line"], PART_LINE_HEADS, new Set(), sp3), {});
  assert.equal(sp3.size, 0, "見出しが無いのは split でない");
});
t("skip: 差で当てた行の字は使わない（同じ行を二度使わない）", () => {
  assert.deepEqual(attributeByHead([MOVE], ["move_in_line"], PART_LINE_HEADS, new Set([MOVE])), {});
  assert.deepEqual(attributeByHead([MOVE, MOVE.replace("32日", "40日")], ["move_in_line"], PART_LINE_HEADS, new Set([MOVE])), { move_in_line: [MOVE_BODY.replace("32日", "40日")] }, "skip で外れた行は中身の比べにも入れない");
});
t("見出しの名前を落とす: bracket は見出しを閉じる 】まで・】で終わる見出しは字だけ・prefix は字だけ・見出しで始まらない行はそのまま", () => {
  const ck = stripHeadLabel(CHECK, PART_LINE_HEADS.check_order_guide);
  assert.ok(ck.startsWith("この一通は次の順で確かめる"), ck);
  assert.equal(stripHeadLabel(MOVE, PART_LINE_HEADS.move_in_line), MOVE_BODY);
  assert.equal(stripHeadLabel(TIERS, PART_LINE_HEADS.condition_tiers), "");
  const ua = stripHeadLabel(UA, PART_LINE_HEADS.unanswered);
  assert.ok(ua.includes("「駐車場の空き」") && !ua.startsWith("【"), ua);
  assert.equal(stripHeadLabel("第一: 家賃 8万円まで", PART_LINE_HEADS.condition_tiers), "第一: 家賃 8万円まで");
});
t("見出しの名前は目印にならない（確かめる順番の型の名前・まだ答えていない事の中身は残る）", () => {
  const before = anchorsOf(CHECK).map((a) => a.s);
  assert.ok(before.includes("お礼・了承だけの番"), "落とす前は型の名前が目印になっていた（12/28 m の組で 0/32 の元）");
  const after = anchorsOf(attributeByHead([CHECK], ["check_order_guide"]).check_order_guide?.join("\n")).map((a) => a.s);
  assert.ok(!after.includes("お礼・了承だけの番") && !after.some((s) => s.startsWith("確かめる順番")), JSON.stringify(after));
  const ua = anchorsOf(attributeByHead([UA], ["unanswered"]).unanswered?.join("\n")).map((a) => a.s);
  assert.ok(ua.includes("駐車場の空き"), JSON.stringify(ua));
});
t("差で当てた1行からも見出しの名前を落とす（見出しの表の部品だけ・空になった部品は消す）", () => {
  assert.deepEqual(stripHeadLabels({ move_in_line: [MOVE], d1103_n20: ["【会社の事実】中身"], condition_tiers: [TIERS] }), { move_in_line: [MOVE_BODY], d1103_n20: ["【会社の事実】中身"] });
});
t("悪い入力: 表に無い鍵・短すぎる見出しは当てない", () => {
  assert.deepEqual(attributeByHead([MOVE], ["no_such_part"]), {});
  const bad: Record<string, PartLineHead> = { x: { head: "【", file: "app/lib/x.ts" }, y: { head: "", file: "app/lib/y.ts" } };
  assert.deepEqual(attributeByHead(["【ほげ】", "ふが"], ["x", "y"], bad), {});
});

t("対: 両脚に印がある部品にも見出しで1行を付ける・差の当ては前のまま・数", () => {
  const L = "**新しい事実は 3,500円**";
  const on: ExamRow[] = [
    { id: "q1", rep: 0, brain: { reply_mode: "reply", material_marks: { move_in_line: MOVE.length, d1103_n20: L.length }, reply_direction: "入居まであと 32日 なので候補を急ぐ・3,500円 を伝える" }, score: { pass: true } },
    { id: "q2", rep: 0, brain: { reply_mode: "reply", material_marks: { move_in_line: MOVE.length }, reply_direction: "急ぐ" }, score: { pass: true } },
  ];
  const off: ExamRow[] = [
    { id: "q1", rep: 0, brain: { reply_mode: "reply", material_marks: { move_in_line: MOVE.length }, reply_direction: "確かめる" }, score: { pass: false } },
    { id: "q2", rep: 0, brain: { reply_mode: "reply", material_marks: { move_in_line: MOVE.length }, reply_direction: "確かめる" }, score: { pass: true } },
  ];
  const prompts: Record<string, string> = {
    "q1#0#on": `共通\n${MOVE}\n${L}\n共通2`, "q1#0#off": `共通\n${MOVE}\n共通2`,
    "q2#0#on": `共通\n${MOVE}\n共通2\n${MOVE}`, "q2#0#off": `共通\n${MOVE}\n共通2`,
  };
  const calls: string[] = [];
  const promptOf = (r: ExamRow) => { const side = on.includes(r) ? "on" : "off"; calls.push(`${r.id}#${side}`); return prompts[`${examRowKey(r)}#${side}`] ?? null; };
  const { turns, pairs, stats } = examPairsOf(on, off, promptOf);
  assert.deepEqual(stats, { onRows: 2, offRows: 2, pairs: 2, withPrompt: 1, newMarks: 1, attributed: 1, headAttributed: 2, headSplit: 0 });
  assert.deepEqual(turns[0].lines, { d1103_n20: [L], move_in_line: [MOVE_BODY] });
  assert.deepEqual(turns[1].lines, { move_in_line: [MOVE_BODY] }, "q2 は2層に同じ1行＝当てる");
  assert.deepEqual(calls.sort(), ["q1#off", "q1#on", "q2#on"], "差の要らない q2 は off のプロンプトを読まない");
  const cs = partReachTable(turns, { rows: PART_ROWS.filter((r) => r.key === "move_in_line"), pairs });
  assert.deepEqual([cs[0].hold, cs[0].used.ok, cs[0].used.of], [2, 1, 2], "当てた1行の目印（32日 等）で使うを数える＝q1 は考えに出た・q2 は出ていない");
});
t("対: 2層の中身が違う番は当てず headSplit に数える", () => {
  const on: ExamRow[] = [{ id: "q3", rep: 0, brain: { reply_mode: "reply", material_marks: { move_in_line: MOVE.length } } }];
  const off: ExamRow[] = [{ id: "q3", rep: 0, brain: { reply_mode: "reply", material_marks: { move_in_line: MOVE.length } } }];
  const r = examPairsOf(on, off, () => `${MOVE}\n間\n${MOVE.replace("32日", "40日")}`);
  assert.equal(r.stats.headAttributed, 0); assert.equal(r.stats.headSplit, 1); assert.deepEqual(r.turns[0].lines, {});
});
t("対: 差で当てた見出しの部品の1行も見出しの名前を落とした形になる（当て方で目印を変えない）", () => {
  const on: ExamRow[] = [{ id: "q4", rep: 0, brain: { reply_mode: "reply", material_marks: { move_in_line: MOVE.length } } }];
  const off: ExamRow[] = [{ id: "q4", rep: 0, brain: { reply_mode: "reply", material_marks: {} } }];
  const r = examPairsOf(on, off, (row) => (on.includes(row) ? `共通\n${MOVE}\n共通2` : "共通\n共通2"));
  assert.equal(r.stats.attributed, 1); assert.equal(r.stats.headAttributed, 0);
  assert.deepEqual(r.turns[0].lines, { move_in_line: [MOVE_BODY] });
});
t("対: 見出しの部品の印が on に無い番はプロンプトを読まない（前のまま）", () => {
  const on: ExamRow[] = [{ id: "q9", rep: 0, brain: { material_marks: { fast_slow: 1 } } }];
  const off: ExamRow[] = [{ id: "q9", rep: 0, brain: { material_marks: { fast_slow: 1 } } }];
  let n = 0;
  const r = examPairsOf(on, off, () => { n++; return "x"; });
  assert.equal(n, 0); assert.equal(r.stats.headAttributed, 0); assert.deepEqual(r.turns[0].lines, {});
});

t("見張り: 見出しの字は1行を作るファイルにある（字が変わったらここで止める）・部品は表にあり印と型（fact/rule）を持つ", () => {
  for (const [k, h] of Object.entries(PART_LINE_HEADS)) {
    const p = join(process.cwd(), h.file);
    assert.ok(existsSync(p), `${k}: ${h.file} が無い`);
    assert.ok(readFileSync(p, "utf8").includes(h.head.replace(/^【/, "")), `${k}: 見出し「${h.head}」が ${h.file} に無い`);
    assert.ok(h.head.startsWith("【") && h.head.length >= 6, `${k}: 見出しは【で始まる6字以上`);
    const row = PART_ROWS.find((r) => r.key === k);
    assert.ok(row && row.mark, `${k}: 部品の表に印のある行が無い`);
    assert.ok(PART_SPEC[k]?.kind === "fact" || PART_SPEC[k]?.kind === "rule", `${k}: 型が fact か rule でない（1行の目印で使うを数える部品だけ）`);
  }
});
t("見張り: 見出しどうしが前の字で重ならない（1つの行が2つの部品に当たらない）", () => {
  const hs = Object.values(PART_LINE_HEADS).map((h) => h.head);
  for (const a of hs) for (const b of hs) if (a !== b) assert.ok(!a.startsWith(b), `「${a}」が「${b}」で始まる`);
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
