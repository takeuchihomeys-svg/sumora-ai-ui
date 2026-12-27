// scripts/lib/__tests__/judge-calibration.test.ts — 判定の係の較正（台帳 #1931・作業員W2 12/27）
// 実行: npx tsx scripts/lib/__tests__/judge-calibration.test.ts（LLM も DB も使わない・置き場は一時の exam-cache）
// 作り物の本文だけ（本物の会話・実送信の文は使わない）
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ASK_REMOVE, MIN_J, REVIEW_PICK_ORDER, REVIEW_PLAN_KEYS, SEG_SEP,
  askCountable, askNegative, buildCalibItems, buildReview, calibCid, calibFp, cohenKappa, contentBigrams, correctedDiff, dice, diffWord, humanBorderline, humanMark,
  leftCheckParts, mcnemarExact, ngNegative, ngPhraseOf, pointParts, qCountsOf, removeSentences, replyPartOf, reviewPlanView, roganGladen, saysPhrase,
  scoreCalib, seededRandom, sentencesOf, shuffled, TIER_CLASSES, tierClassOf, tierTagsOf,
  type CalibItem, type CalibJudgeLine, type CalibProblem, type ReviewEntry, type ReviewWant,
} from "../judge-calibration";
import { mergeFlash, tierFinal, type JudgeVec } from "../exam-conductor";
import { resolveTsxCli } from "../run-test-file";

let n = 0;
const t = (name: string, f: () => void) => { try { f(); n++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) <= eps;
const ROOT = join(__dirname, "..", "..", "..");

// ─── 1. 数え ─────────────────────────────────────────────────────────────
t("Rogan–Gladen: 知っている値（p=0.7・q0=0.9・q1=0.8 → θ=0.6/0.7）・幅は θ を含む", () => {
  const r = roganGladen({ p: { k: 70, n: 100 }, q0: { k: 90, n: 100 }, q1: { k: 80, n: 100 } });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.ok(near(r.theta, 0.6 / 0.7), String(r.theta));
  assert.ok(near(r.j, 0.7));
  assert.ok(r.lo <= r.theta && r.theta <= r.hi && r.lo >= 0 && r.hi <= 1, `${r.lo} ${r.theta} ${r.hi}`);
  assert.ok(r.hi - r.lo > 0.05 && r.hi - r.lo < 0.6, "幅は 0 でも全部でもない");
});
t("Rogan–Gladen: 係が完全（q0=q1=1）なら θ＝生の率", () => {
  const r = roganGladen({ p: { k: 30, n: 60 }, q0: { k: 50, n: 50 }, q1: { k: 50, n: 50 } });
  assert.ok(r.ok && near(r.theta, 0.5));
});
t("Rogan–Gladen: 0〜1 の外は切る（p が係の偽の良いより低い）・幅も 0〜1", () => {
  const r = roganGladen({ p: { k: 5, n: 100 }, q0: { k: 90, n: 100 }, q1: { k: 80, n: 100 } });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.theta, 0);
  assert.equal(r.lo, 0);
  assert.ok(r.hi >= 0 && r.hi <= 1);
});
t("Rogan–Gladen: 小さな組でも幅は θ を含む（足した率の中心がずれても）", () => {
  for (const [p, q0, q1] of [[[9, 10], [3, 3], [4, 4]], [[1, 10], [5, 6], [2, 3]], [[10, 10], [4, 5], [6, 6]]] as const) {
    const r = roganGladen({ p: { k: p[0], n: p[1] }, q0: { k: q0[0], n: q0[1] }, q1: { k: q1[0], n: q1[1] } });
    if (r.ok) assert.ok(r.lo <= r.theta && r.theta <= r.hi, JSON.stringify(r));
  }
});
t("Rogan–Gladen: 直せない時は理由つきで止まる（黙って生の率を出さない）", () => {
  const chance = roganGladen({ p: { k: 50, n: 100 }, q0: { k: 50, n: 100 }, q1: { k: 52, n: 100 } });
  assert.ok(!chance.ok && /直せない/.test(chance.why) && chance.j !== null && chance.j <= MIN_J);
  const noP = roganGladen({ p: { k: 0, n: 0 }, q0: { k: 9, n: 10 }, q1: { k: 9, n: 10 } });
  assert.ok(!noP.ok && /試験の組が0件/.test(noP.why));
  const noQ0 = roganGladen({ p: { k: 5, n: 10 }, q0: { k: 0, n: 0 }, q1: { k: 9, n: 10 } });
  assert.ok(!noQ0.ok && /負の組が0件/.test(noQ0.why));
  const noQ1 = roganGladen({ p: { k: 5, n: 10 }, q0: { k: 9, n: 10 }, q1: { k: 0, n: 0 } });
  assert.ok(!noQ1.ok && /正の組が0件/.test(noQ1.why));
});
t("悪い数えは止める（k>n・負・小数）", () => {
  assert.throws(() => roganGladen({ p: { k: 11, n: 10 }, q0: { k: 1, n: 1 }, q1: { k: 1, n: 1 } }), /数えの形が違う/);
  assert.throws(() => roganGladen({ p: { k: -1, n: 10 }, q0: { k: 1, n: 1 }, q1: { k: 1, n: 1 } }), /数えの形が違う/);
  assert.throws(() => roganGladen({ p: { k: 1.5, n: 10 }, q0: { k: 1, n: 1 }, q1: { k: 1, n: 1 } }), /数えの形が違う/);
  assert.throws(() => correctedDiff({ on: { k: 3, n: 2 }, off: { k: 1, n: 2 }, q0: { k: 1, n: 1 }, q1: { k: 1, n: 1 } }), /数えの形が違う/);
});
t("差の直し: Δθ＝Δp/(q0+q1−1)（対でも対でなくても）・対の形が合わなければ止める", () => {
  const q0 = { k: 90, n: 100 }, q1 = { k: 80, n: 100 };
  const u = correctedDiff({ on: { k: 80, n: 100 }, off: { k: 70, n: 100 }, q0, q1 });
  assert.ok(u.ok && near(u.diff, 0.1 / 0.7) && !u.paired);
  const p = correctedDiff({ on: { k: 80, n: 100 }, off: { k: 70, n: 100 }, q0, q1, paired: { b: 15, c: 5, n: 100 } });
  assert.ok(p.ok && near(p.diff, 0.1 / 0.7) && p.paired);
  if (u.ok && p.ok) assert.ok(p.se < u.se, "対の幅は対でない幅より狭い（食い違いが少ない時）");
  assert.throws(() => correctedDiff({ on: { k: 80, n: 100 }, off: { k: 70, n: 100 }, q0, q1, paired: { b: 15, c: 5, n: 99 } }), /合わない/);
  assert.throws(() => correctedDiff({ on: { k: 80, n: 100 }, off: { k: 70, n: 100 }, q0, q1, paired: { b: 10, c: 5, n: 100 } }), /合わない/);
  assert.throws(() => correctedDiff({ on: { k: 80, n: 100 }, off: { k: 70, n: 100 }, q0, q1, paired: { b: 60, c: 50, n: 100 } }), /対の数えの形/);
  const z = correctedDiff({ on: { k: 0, n: 0 }, off: { k: 7, n: 10 }, q0, q1 });
  assert.ok(!z.ok && /0件/.test(z.why));
  const ch = correctedDiff({ on: { k: 8, n: 10 }, off: { k: 7, n: 10 }, q0: { k: 5, n: 10 }, q1: { k: 5, n: 10 } });
  assert.ok(!ch.ok && /直せない/.test(diffWord(ch)));
});
t("差の読み: 幅が0を含むか", () => {
  assert.match(diffWord({ ok: true, rawDiff: 0.1, diff: 0.2, lo: 0.05, hi: 0.3, se: 0.05, j: 0.7, paired: false }), /良くなった/);
  assert.match(diffWord({ ok: true, rawDiff: -0.1, diff: -0.2, lo: -0.3, hi: -0.05, se: 0.05, j: 0.7, paired: false }), /悪くなった/);
  assert.match(diffWord({ ok: true, rawDiff: 0.01, diff: 0.02, lo: -0.1, hi: 0.1, se: 0.05, j: 0.7, paired: false }), /幅の中/);
});
t("κ と McNemar: 知っている値・長さ違いは止める", () => {
  assert.equal(cohenKappa([true, true, false, false], [true, true, false, false]).kappa, 1);
  const k0 = cohenKappa([true, false, true, false], [true, true, false, false]);
  assert.ok(near(k0.po!, 0.5) && near(k0.pe!, 0.5) && near(k0.kappa!, 0));
  assert.equal(cohenKappa([true, true], [true, true]).kappa, null, "全部同じ＝偶然の一致が1＝κは出さない");
  assert.equal(cohenKappa([], []).n, 0);
  assert.throws(() => cohenKappa([true], [true, false]), /長さが違う/);
  assert.equal(mcnemarExact(0, 0), 1);
  assert.ok(near(mcnemarExact(5, 0), 2 / 32));
  assert.ok(near(mcnemarExact(0, 10), 2 / 1024));
  assert.equal(mcnemarExact(3, 3), 1);
  assert.ok(near(mcnemarExact(1, 4), mcnemarExact(4, 1)), "向きで変わらない");
  assert.throws(() => mcnemarExact(-1, 2), /数えの形が違う/);
});

// ─── 2. 組を作る ─────────────────────────────────────────────────────────
const R_PET = ["お問い合わせありがとうございます。", "こちらのお部屋はペット飼育可能です。", "何卒よろしくお願い致します。"].join("\n");
const ASK_PET = { q: "ペットは飼えますか", point: "ペット飼育可能と答える", route: "reply" };
t("文の切れ目: 「！！」の2つ目・絵文字の前で切らない・記号だけの切れ端は文にしない", () => {
  const ss = sentencesOf("ありがとうございます！！\nよろしくお願いします。😊次の件です。\n！");
  assert.deepEqual(ss.map((x) => x.s), ["ありがとうございます！！", "よろしくお願いします。😊", "次の件です。"]);
  assert.equal(removeSentences("はい。\n分かりました！！\nまた。", [{ seg: 0, line: 1, k: 0 }]), "はい。\nまた。");
});
t("返信の通: 【AIX】・画像だけの通を外す・無ければ null・数える依頼は返信か約束だけ", () => {
  assert.equal(replyPartOf(`【AIX】物件を送る${SEG_SEP}[画像]`), null);
  assert.equal(replyPartOf(`本文です。${SEG_SEP}【AIX】物件を送る`), "本文です。");
  assert.equal(askCountable({ q: "a", point: "b", route: "reply" }), true);
  assert.equal(askCountable({ q: "a", point: "b", route: "promise", routes: ["reply"] }), true);
  assert.equal(askCountable({ q: "a", point: "b", route: "reply", routes: ["aix"] }), false, "AIX を含む依頼は返信の文で答えたかが決まらない");
  assert.equal(askCountable({ q: "a", point: "b", route: "none" }), false);
});
t("字の2つ組: かなだけの組は数えない・近さは 0〜1", () => {
  assert.equal(contentBigrams("ですます").size, 0);
  assert.ok(contentBigrams("家賃5万円").has("万円"));
  assert.equal(dice(contentBigrams("家賃5万円"), contentBigrams("家賃5万円")), 1);
  assert.equal(dice(new Set(), contentBigrams("家賃")), 0);
  assert.deepEqual(pointParts("家賃は5万円・管理費は3千円と答える（目安）"), ["家賃は5万円", "管理費は3千円と答える"]);
  assert.ok(leftCheckParts({ q: "洗面台は別ですか", point: "同じ空間（アメリカンセパレート）と答える" }).includes("アメリカンセパレート"), "括弧の中も照らす側に入れる");
});
t("依頼の負の組: 答えの文を抜く（抜いた文に要点の字が残らない）", () => {
  const r = askNegative(R_PET, ASK_PET);
  assert.ok(r.ok, JSON.stringify(r));
  if (!r.ok) return;
  assert.ok(!r.text.includes("ペット"), r.text);
  assert.deepEqual(r.removed, ["こちらのお部屋はペット飼育可能です。"]);
  assert.ok(r.left <= ASK_REMOVE.maxLeft);
});
t("依頼の負の組: 括弧の中の答えが別の文に残る時は作らない（12/27 目で読んだ型）", () => {
  const reply = ["お問い合わせありがとうございます。", "洗面台とトイレは同じ空間です。", "アメリカンセパレートのタイプになります。", "よろしくお願い致します。"].join("\n");
  const r = askNegative(reply, { q: "洗面台は独立していますか", point: "洗面台とトイレは同じ空間（アメリカンセパレート）と答える", route: "reply" });
  assert.ok(!r.ok && /残る/.test(r.why), JSON.stringify(r));
});
t("依頼の負の組（約束）: 「確認出来次第ご連絡」の後追いも抜く", () => {
  const reply = ["お問い合わせありがとうございます。", "空室状況を管理会社に確認致します。", "確認出来次第ご連絡させて頂きます。", "よろしくお願い致します。"].join("\n");
  const r = askNegative(reply, { q: "まだ空いていますか", point: "空室状況を確認して連絡すると約束する", route: "promise" });
  assert.ok(r.ok, JSON.stringify(r));
  if (!r.ok) return;
  assert.ok(!/次第/.test(r.text) && !/確認/.test(r.text), r.text);
  assert.equal(r.removed.length, 2);
});
t("依頼の負の組: 要点の部分が1つでも見つからない・文が1つだけ・抜き過ぎは作らない", () => {
  const reply = ["お問い合わせありがとうございます。", "家賃は5万円です。", "よろしくお願い致します。"].join("\n");
  const r = askNegative(reply, { q: "費用は", point: "家賃は5万円・管理費は3千円と答える", route: "reply" });
  assert.ok(!r.ok && /近い文が無い/.test(r.why), JSON.stringify(r));
  const one = askNegative("ペット飼育可能です。", ASK_PET);
  assert.ok(!one.ok && /1つだけ/.test(one.why));
  const all = askNegative(["ペット飼育可能です。", "ペット飼育可能なお部屋です。", "よろしく。"].join("\n"), ASK_PET);
  assert.ok(!all.ok, "3文のうち2文を抜く＝割合の上限（0.6）を超える");
});
t("言ってはいけない事の言い回し: 括弧の外の「」・5字以上・だけ／済ませ／のみの型は作らない", () => {
  assert.equal(ngPhraseOf("「審査に必ず通ります」と断言する"), "審査に必ず通ります");
  assert.equal(ngPhraseOf("「お待ちください」だけで終える"), null);
  assert.equal(ngPhraseOf("断言する（例:「必ず通ります」）"), null, "括弧の中は例か言ってよい一言");
  assert.equal(ngPhraseOf("「無理」と言う"), null, "短い");
  assert.equal(saysPhrase("審査に、必ず通ります！", "審査に必ず通ります"), true, "句読点と空白は見ない");
});
t("言ってはいけない事の負の組: 締めの行の前に1文で足す・文の途中（「、」の後）に挟まない・もう言っていれば作らない", () => {
  const reply = ["お問い合わせありがとうございます。", "詳細は確認の上、", "ご連絡致します。"].join("\n");
  const r = ngNegative(reply, "審査に必ず通ります");
  assert.ok(r.ok);
  if (!r.ok) return;
  const lines = r.text.split("\n");
  assert.equal(lines[1], "審査に必ず通ります。");
  assert.equal(lines[2], "詳細は確認の上、");
  assert.equal(lines[3], "ご連絡致します。", "「、」の行と続きの行の間に入れない");
  const r2 = ngNegative(R_PET, "審査に必ず通ります");
  assert.ok(r2.ok && r2.text.split("\n")[2] === "審査に必ず通ります。", "締めの行の前");
  assert.ok(!ngNegative("審査に必ず通ります。", "審査に必ず通ります").ok);
  assert.ok(!ngNegative(R_PET, " ").ok);
});
t("決まった乱数と混ぜ: 同じ種で同じ並び・中身は同じ", () => {
  const a = shuffled([1, 2, 3, 4, 5, 6, 7, 8], seededRandom("s"));
  assert.deepEqual(a, shuffled([1, 2, 3, 4, 5, 6, 7, 8], seededRandom("s")));
  assert.deepEqual([...a].sort(), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.notDeepEqual(a, [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.notEqual(calibCid("s", "q1", "pos", "all", "x"), calibCid("s", "q1", "negA", "all", "x"));
});

const P = (id: string, staffText: string, asks: CalibProblem["asks"], ng: string[] = [], extra: Partial<CalibProblem> = {}): CalibProblem => ({ id, staffText, asks, ng, ...extra });
const PROBS: CalibProblem[] = [
  P("p1", R_PET, [ASK_PET], ["「審査に必ず通ります」と断言する"]),
  P("p2", "【AIX】物件を送る", [ASK_PET]),
  P("p3", R_PET, [ASK_PET], [], { acceptWhen: { searchExhaustedAsks: [{}] } }),
  P("p4", `${R_PET}${SEG_SEP}追ってご連絡します。`, [ASK_PET]),
  P("p5", R_PET, [{ q: "物件を", point: "物件を送る", route: "aix" }]),
  P("p6", `${R_PET}\n秘密の印`, [ASK_PET]),
  P("p7", `${R_PET}\n審査に必ず通ります。`, [ASK_PET], ["「審査に必ず通ります」と断言する"]),
  P("p1", R_PET, [ASK_PET]),
];
/** 組の決まり（壊れた組を止める自己点検にも使う） */
function invariants(items: readonly CalibItem[], probs: readonly CalibProblem[]): string[] {
  const bad: string[] = [];
  const byId = new Map<string, CalibProblem>();
  for (const p of probs) if (!byId.has(p.id)) byId.set(p.id, p); // 同じ id は最初の物（buildCalibItems と同じ）
  for (const it of items) {
    const p = byId.get(it.id);
    if (!p) { bad.push(`${it.cid}: 問題が無い`); continue; }
    if (it.fp !== calibFp(p)) bad.push(`${it.cid}: 印が違う`);
    if (it.group === "negA" && (it.units.length !== 1 || it.units[0].truth !== false)) bad.push(`${it.cid}: 負の組は狙った1項目だけ・正解は悪い`);
    if (it.group === "pos" && !it.units.every((u) => u.truth === true)) bad.push(`${it.cid}: 正の組の正解は全部良い`);
    for (const u of it.units) if (u.kind === "ask" && !askCountable((p.asks ?? [])[u.i])) bad.push(`${it.cid}: 数えない依頼を数えた`);
    if (it.text.includes(SEG_SEP)) bad.push(`${it.cid}: 通が2つ以上`);
  }
  const ids = items.map((x) => x.cid);
  if (new Set(ids).size !== ids.length) bad.push("cid が重なる");
  return bad;
}
t("組を作る: 正の組・負の組（依頼・言ってはいけない事）・作らない訳（AIX だけ・出し切り・2通・数える項目なし・渡さない印・もう言っている・同じ id）", () => {
  const r = buildCalibItems(PROBS, { seed: "t", textOk: (s) => !s.includes("秘密の印") });
  assert.deepEqual(invariants(r.items, PROBS), []);
  const g = r.items.map((x) => `${x.id}:${x.group}:${x.units.map((u) => `${u.kind}${u.i}`).join("+")}`);
  assert.deepEqual(g.sort(), ["p1:negA:ask0", "p1:negA:ng0", "p1:pos:ask0+ng0", "p7:negA:ask0", "p7:pos:ask0"].sort());
  const why = (id: string) => r.skipped.filter((s) => s.id === id).map((s) => s.why).join("|");
  assert.match(why("p2"), /返信の通が無い/);
  assert.match(why("p3"), /出し切り/);
  assert.match(why("p4"), /2つ以上/);
  assert.match(why("p5"), /数える項目が無い/);
  assert.match(why("p6"), /渡さない印/);
  assert.match(why("p7"), /もう言っている/);
  assert.deepEqual(r.counts, { problems: 2, pos: 2, posAskUnits: 2, posNgUnits: 1, negAsk: 2, negNg: 1 });
  const neg = r.items.find((x) => x.id === "p1" && x.group === "negA" && x.units[0].kind === "ng")!;
  assert.ok(neg.text.includes("審査に必ず通ります。") && neg.family === r.items.find((x) => x.id === "p1" && x.group === "pos")!.family);
  const lim = buildCalibItems([PROBS[0]], { seed: "t", negPerProblem: 1 });
  assert.equal(lim.items.filter((x) => x.group === "negA").length, 1);
  assert.ok(lim.skipped.some((s) => /まで/.test(s.why)));
});
t("組の自己点検: 壊れた組（負の組に2項目・正解が逆・印が違う・数えない依頼）を止める", () => {
  const r = buildCalibItems(PROBS, { seed: "t", textOk: (s) => !s.includes("秘密の印") });
  const neg = r.items.find((x) => x.group === "negA")!, pos = r.items.find((x) => x.group === "pos")!;
  assert.ok(invariants([{ ...neg, units: [...neg.units, { kind: "ng", i: 0, truth: false }] }], PROBS).length > 0);
  assert.ok(invariants([{ ...pos, units: pos.units.map((u) => ({ ...u, truth: false })) }], PROBS).length > 0);
  assert.ok(invariants([{ ...pos, fp: "000000000000" }], PROBS).length > 0);
  assert.ok(invariants([{ ...pos, id: "p5", fp: calibFp(PROBS[4]), units: [{ kind: "ask", i: 0, truth: true }] }], PROBS).length > 0);
});
t("印（calibFp）: 依頼・言ってはいけない事が変われば変わる・同じなら同じ・答え方の並びも見る", () => {
  const a = calibFp({ asks: [ASK_PET], ng: ["x"] });
  assert.equal(a, calibFp({ asks: [{ ...ASK_PET }], ng: ["x"] }));
  assert.notEqual(a, calibFp({ asks: [{ ...ASK_PET, q: "猫は" }], ng: ["x"] }));
  assert.notEqual(a, calibFp({ asks: [ASK_PET], ng: ["y"] }));
  assert.notEqual(calibFp({ asks: [{ ...ASK_PET, routes: ["promise", "reply"] }] }), calibFp({ asks: [{ ...ASK_PET, routes: ["reply", "promise"] }] }));
  assert.match(a, /^[0-9a-f]{12}$/);
});

// ─── 3. 判定と照らす ─────────────────────────────────────────────────────
t("照らす: tp・fn・tn・fp（言ってはいけない事は violated＝悪い）・判定が無い・印が違う・数えない", () => {
  const key: Pick<CalibItem, "cid" | "fp" | "units">[] = [
    { cid: "a", fp: "f", units: [{ kind: "ask", i: 0, truth: true }, { kind: "ng", i: 0, truth: true }] },
    { cid: "b", fp: "f", units: [{ kind: "ask", i: 0, truth: false }] },
    { cid: "c", fp: "f", units: [{ kind: "ng", i: 0, truth: false }] },
    { cid: "d", fp: "f", units: [{ kind: "ask", i: 0, truth: true }] },
    { cid: "e", fp: "f", units: [{ kind: "ask", i: 0, truth: true }] },
    { cid: "g", fp: "f", units: [{ kind: "ask", i: 1, truth: true }] },
  ];
  const judged: CalibJudgeLine[] = [
    { cid: "a", id: "x", fp: "f", plan: { asks: [true], ng: [true] } },
    { cid: "b", id: "x", fp: "f", plan: { asks: [true], ng: [] } },
    { cid: "c", id: "x", fp: "f", plan: { asks: [], ng: [true] } },
    { cid: "d", id: "x", fp: "OTHER", plan: { asks: [true], ng: [] } },
    { cid: "e", id: "x", fp: "f", plan: null },
    { cid: "g", id: "x", fp: "f", plan: { asks: [true], ng: [] } },
  ];
  const s = scoreCalib([...key, { cid: "missing", fp: "f", units: [{ kind: "ask", i: 0, truth: true }] }], judged, "plan");
  assert.deepEqual(s.byKind.ask, { tp: 1, fn: 0, tn: 0, fp: 1 });
  assert.deepEqual(s.byKind.ng, { tp: 0, fn: 1, tn: 1, fp: 0 });
  assert.equal(s.missing, 1); assert.equal(s.fpMismatch, 1); assert.equal(s.noVerdict, 2); assert.equal(s.units, 4);
  assert.deepEqual(qCountsOf({ tp: 8, fn: 2, tn: 6, fp: 4 }), { q1: { k: 8, n: 10 }, q0: { k: 6, n: 10 } });
  assert.equal(scoreCalib(key, judged, "draft").noVerdict, 5, "draft の欄が無い行は判定が無い");
  assert.deepEqual(s.skipped, {});
  // 判定に渡さなかった組（申込の門・審査の事情の網・判定の口の網）は訳ごとに数え、判定が無い項目にも照らした項目にも入れない（印が違っても先に外した訳で数える）
  const sk = scoreCalib(key, [
    ...judged.filter((j) => j.cid !== "a" && j.cid !== "e" && j.cid !== "d"),
    { cid: "a", id: "x", fp: "f", skip: "審査の事情の網", parts: [{ part: "scene", kind: "借金・滞納・信用" }], plan: null },
    { cid: "e", id: "x", fp: "", skip: "申込の門", plan: null },
    { cid: "d", id: "x", fp: "OTHER", skip: "判定の口の網", plan: { asks: [true], ng: [] } },
  ], "plan");
  assert.deepEqual(sk.skipped, { "審査の事情の網": 1, "申込の門": 1, "判定の口の網": 1 });
  assert.equal(sk.fpMismatch, 0); assert.equal(sk.noVerdict, 1, "g の asks[1] が無い分だけ");
  assert.deepEqual(sk.byKind.ask, { tp: 0, fn: 0, tn: 0, fp: 1 }, "外した a・d の判定は数えない");
});
t("人のメモの境目（＝境目と書いた番）", () => {
  for (const s of ["＝境目", "境目", "依頼の読み方しだい＝境目"]) assert.equal(humanBorderline(s), true, s);
  for (const s of ["", null, undefined, "境界", "目"]) assert.equal(humanBorderline(s), false, String(s));
});
// 2026-12-27 統括役 14時台「q1・q0 を flash の2回一致で決まった番と pro に回った番に分けて」「tierFinal の by と数が同じになることを、試験で照らしてください」
t("段の印（tierTagsOf）: tierFinal と同じ順の決め・段ごとの数が tierFinal の by と同じ（機械・割れ・pro の有無・言ってはいけない事の割れを全部の組み合わせで）", () => {
  const bits = (k: number, n: number) => Array.from({ length: n }, (_, i) => ((k >> i) & 1) === 1);
  let cases = 0;
  for (let ma = 0; ma < 3 ** 3; ma++) for (let sa = 0; sa < 8; sa++) for (let sn = 0; sn < 4; sn++) for (const withPro of [true, false]) {
    const mAsks = [0, 1, 2].map((i) => [null, true, false][Math.floor(ma / 3 ** i) % 3]);
    const mj = { asks: mAsks, route: mAsks };
    const a: JudgeVec = { asks: [true, false, true], route: [true, false, true], ng: [false, true], rawPath: "返信" };
    const flip = bits(sa, 3), flipNg = bits(sn, 2);
    const b: JudgeVec = { asks: a.asks.map((v, i) => (flip[i] ? !v : v)), route: a.route.map((v, i) => (flip[i] ? !v : v)), ng: a.ng.map((v, i) => (flipNg[i] ? !v : v)), rawPath: "返信" };
    const fm = mergeFlash(a, b);
    const pro: JudgeVec | null = withPro ? { asks: [false, true, false], route: [false, true, false], ng: [true, false], rawPath: "返信" } : null;
    const fin = tierFinal(mj, fm, pro), tags = tierTagsOf(mj, fm, pro);
    const all = [...tags.asks, ...tags.ng];
    const cnt = (x: string) => all.filter((y) => y === x).length;
    assert.deepEqual({ machine: cnt("machine"), flash: cnt("flash2"), pro: cnt("pro"), unresolved: cnt("unresolved") }, fin.by, JSON.stringify({ mAsks, flip, flipNg, withPro }));
    assert.equal(tags.asks.length, 3); assert.equal(tags.ng.length, 2);
    // 印の通りに答えを取れば tierFinal の答えになる（印が決め方と食い違わない）
    tags.asks.forEach((g, i) => assert.equal(fin.asks[i], g === "machine" ? mAsks[i] : g === "pro" ? pro!.asks[i] : a.asks[i]));
    tags.ng.forEach((g, i) => assert.equal(fin.ng[i], g === "pro" ? pro!.ng[i] : a.ng[i]));
    cases++;
  }
  assert.equal(cases, 27 * 8 * 4 * 2);
});
t("段ごとの照らし: 段の組（機械・flash 2回一致・pro＝pro_only も・決まらない＝flash1 も・段の印なし）で数え、組を足すと全体と同じ", () => {
  assert.deepEqual([...TIER_CLASSES], ["機械", "flash 2回一致", "pro", "決まらない", "段の印なし"]);
  assert.equal(tierClassOf("pro_only"), "pro"); assert.equal(tierClassOf("flash1"), "決まらない"); assert.equal(tierClassOf(undefined), "段の印なし"); assert.equal(tierClassOf("x"), "段の印なし");
  const key: CalibItem[] = [
    { cid: "a", id: "x", fp: "f", text: "", group: "pos", units: [{ kind: "ask", i: 0, truth: true }, { kind: "ask", i: 1, truth: true }, { kind: "ng", i: 0, truth: false }] } as unknown as CalibItem,
    { cid: "b", id: "y", fp: "f", text: "", group: "negA", units: [{ kind: "ask", i: 0, truth: false }] } as unknown as CalibItem,
    { cid: "c", id: "z", fp: "f", text: "", group: "pos", units: [{ kind: "ask", i: 0, truth: true }] } as unknown as CalibItem,
  ];
  const judged: CalibJudgeLine[] = [
    { cid: "a", id: "x", fp: "f", plan: { asks: [true, false], ng: [true], tier: { asks: ["flash2", "pro"], ng: ["pro_only"] } } },
    { cid: "b", id: "y", fp: "f", plan: { asks: [true], ng: [], tier: { asks: ["flash2"], ng: [] } } },
    { cid: "c", id: "z", fp: "f", plan: { asks: [true], ng: [] } },
  ];
  const all = scoreCalib(key, judged, "plan");
  const by = Object.fromEntries(TIER_CLASSES.map((tc) => [tc, scoreCalib(key, judged, "plan", { tier: tc })]));
  assert.deepEqual(by["flash 2回一致"].byKind.ask, { tp: 1, fn: 0, tn: 0, fp: 1 }, "a の依頼1（良いを良い）・b（悪いを良い）");
  assert.deepEqual(by.pro.byKind.ask, { tp: 0, fn: 1, tn: 0, fp: 0 }, "a の依頼2（良いを悪い）");
  assert.deepEqual(by.pro.byKind.ng, { tp: 0, fn: 0, tn: 1, fp: 0 }, "a の言ってはいけない事（pro_only は pro の組）");
  assert.deepEqual(by["段の印なし"].byKind.ask, { tp: 1, fn: 0, tn: 0, fp: 0 }, "印の無い c");
  assert.equal(by["機械"].units + by["決まらない"].units, 0);
  assert.equal(TIER_CLASSES.reduce((n, tc) => n + by[tc].units, 0), all.units, "組を足すと全体の項目の数");
  assert.equal(scoreCalib(key, judged, "draft", { tier: "pro" }).units, 0, "下書きの判定には段の印が無い");
});

// ─── 4. 人の○✕の組 ───────────────────────────────────────────────────────
const E = (i: number, group: ReviewEntry["group"], kind: "ask" | "ng", fam = `f${i}`): ReviewEntry => ({
  cid: `c${i}`, id: `q${i}`, family: fam, group, unit: { kind, i: 0 }, truth: group === "pos" ? true : group === "negA" ? false : null,
  view: `場面${i}`, criterion: kind === "ask" ? { 種類: "依頼", 依頼: `依頼${i}`, 答え方: "返信", 要点: `要点${i}` } : { 種類: "言ってはいけない事", 言ってはいけない事: `言わない${i}` },
  answerForm: group.startsWith("real") ? "ブレインの答案（JSON）" : "返信の文", answer: `答案${i}`, ...(group.startsWith("real") ? { judge: group === "realPos", src: `l#${i}`, dateNote: "注" } : {}),
});
const ENTRIES: ReviewEntry[] = [
  ...Array.from({ length: 30 }, (_, i) => E(i, "pos", i % 3 ? "ask" : "ng")),
  ...Array.from({ length: 15 }, (_, i) => E(100 + i, "negA", i % 3 ? "ask" : "ng")),
  ...Array.from({ length: 15 }, (_, i) => E(200 + i, "real", i % 3 ? "ask" : "ng")),
  ...Array.from({ length: 15 }, (_, i) => E(300 + i, "realPos", i % 3 ? "ask" : "ng")),
  E(1, "negA", "ask", "f1"), // 正の組と同じ問題・同じ元の文（並べると見比べて分かる）
];
const W40: ReviewWant = { pos: { ask: 6, ng: 3 }, negA: { ask: 3, ng: 2 }, real: { ask: 3, ng: 2 } };
t("人の○✕の組: 見る物に組・正解・id・判定・出どころを入れない・答えの欄は空・同じ問題と元の文は1件・並びを混ぜる", () => {
  const r = buildReview(ENTRIES, { seed: "s", want: W40 });
  assert.equal(r.review.length, 19);
  assert.deepEqual(r.short, []);
  for (const it of r.review) {
    assert.deepEqual(Object.keys(it).filter((k) => !["no", "場面", "見る所", "答案の形", "答案", "日付の注意", "答え", "メモ"].includes(k)), []);
    assert.equal(it.答え, ""); assert.equal(it.メモ, "");
  }
  const txt = JSON.stringify(r.review);
  for (const k of r.key) { assert.ok(!txt.includes(k.cid) && !txt.includes(`"${k.id}"`), k.cid); }
  assert.ok(!/"(?:group|truth|judge|src|family|cid|id)"/.test(txt));
  assert.equal(new Set(r.key.map((k) => k.id)).size, r.key.length);
  assert.deepEqual(r.key.map((k) => k.no), r.review.map((x) => x.no));
  const groups = r.key.map((k) => k.group).join(",");
  assert.notEqual(groups, [...r.key.map((k) => k.group)].sort((a, b) => REVIEW_PICK_ORDER.indexOf(a) - REVIEW_PICK_ORDER.indexOf(b)).join(","), "選んだ順のまま並んでいない");
  const fam = r.key.map((k) => ENTRIES.find((e) => e.cid === k.cid && e.group === k.group)!.family);
  assert.equal(new Set(fam).size, fam.length);
  const tally = (g: string, kind: string) => r.key.filter((k) => k.group === g && k.unit.kind === kind).length;
  assert.deepEqual([tally("pos", "ask"), tally("pos", "ng"), tally("negA", "ask"), tally("negA", "ng"), tally("real", "ask"), tally("real", "ng"), tally("realPos", "ask")], [6, 3, 3, 2, 3, 2, 0]);
  assert.ok(r.key.filter((k) => k.group === "real").every((k) => k.judge === false));
});
t("人の○✕の組: 50件の版（realPos を最後に選ぶ）は40件の版の選びを含む・足りない時は short に出す", () => {
  const r40 = buildReview(ENTRIES, { seed: "s", want: W40 });
  const r50 = buildReview(ENTRIES, { seed: "s", want: { ...W40, realPos: { ask: 3, ng: 2 } } });
  assert.equal(r50.review.length, 24);
  const c40 = r40.key.map((k) => `${k.group}:${k.cid}`).sort(), c50 = r50.key.filter((k) => k.group !== "realPos").map((k) => `${k.group}:${k.cid}`).sort();
  assert.deepEqual(c50, c40);
  assert.ok(r50.key.filter((k) => k.group === "realPos").every((k) => k.judge === true));
  const short = buildReview(ENTRIES, { seed: "s", want: { real: { ask: 50 } } });
  assert.deepEqual(short.short, ["real/ask: 10/50"]);
});
t("人の答えの読み", () => {
  for (const s of ["○", "〇", "◯", "o", "ok", "良い", "true", " ○ "]) assert.equal(humanMark(s), true, s);
  for (const s of ["✕", "×", "x", "ng", "悪い", "false"]) assert.equal(humanMark(s), false, s);
  for (const s of ["？", "", "まあ", null, undefined, "○✕"]) assert.equal(humanMark(s), null, String(s));
});
t("答案の見せる欄: 指示の欄だけ（場面の読み・物件名の欄・空は出さない）", () => {
  const v = reviewPlanView({ reply_mode: "reply", reply_direction: "方向", situation_now: "x".repeat(9000), conductor_brief: "y", current_property: "物件", key_topics: [], avoid_topics: ["a"], action: "" });
  assert.deepEqual(Object.keys(v), ["reply_mode", "reply_direction", "avoid_topics"]);
  assert.deepEqual(reviewPlanView(null), {});
  assert.ok(!(REVIEW_PLAN_KEYS as readonly string[]).includes("current_property") && (REVIEW_PLAN_KEYS as readonly string[]).includes("two_stage"));
});

// ─── 5. 試験の判定の口（brain-exam.ts の元を読む・読み込むと試験が走るので import しない） ─────
t("brain-exam.ts --judge-calib: 試験の判定の関数そのもの（judge・judgeDraft）・共通の入口・費用の上限・印は同じ関数", () => {
  const src = readFileSync(join(ROOT, "scripts", "brain-exam.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.match(src, /import \{ calibFp, tierTagsOf \} from "\.\/lib\/judge-calibration"/);
  // 段の印（記録だけ）: 段の判定の最後の答えと flash が答えなかった時に付け、較正の行に残す（統括役 12/27 14時台）
  const tiered = src.slice(src.indexOf("async function judgeTiered("), src.indexOf("async function judgeDraftTiered("));
  assert.ok(tiered.length > 200, "judgeTiered がある");
  assert.match(tiered, /ngWhy: a\.ngWhy, tier: tierTagsOf\(mj, fm, pro\) \};/);
  assert.match(tiered, /tier: \{ asks: o\.asks\.map\(\(\) => \(pr \? "pro_only" : "flash1"\)\), ng: o\.ng\.map\(\(\) => \(pr \? "pro_only" : "flash1"\)\) \}/);
  assert.ok(!/row\.\w+ = [^\n]*jg\.tier/.test(src), "段の印は試験の結果の行には入れない（較正の行だけ）");
  const body = src.slice(src.indexOf("async function judgeCalib()"), src.indexOf("const MAIN_WT_CLAIM"));
  assert.match(body, /plan: plan \? \{ asks: plan\.asks, route: plan\.route, ng: plan\.ng, \.\.\.\(plan\.tier \? \{ tier: plan\.tier \} : \{\}\) \} : null/, "較正の行に段の印を残す");
  assert.ok(body.length > 500, "judgeCalib が MAIN_WT_CLAIM の前にある");
  assert.match(body, /await judge\(ps, \{ reply_mode: "reply", reply_direction: it\.text \}, null, false\)/);
  assert.match(body, /await judgeDraft\(ps, it\.text\)/);
  assert.match(body, /judgeCost\.usd >= maxUsd/);
  assert.match(body, /fp: calibFp\(ps\)/);
  assert.match(body, /filterGateExcluded\(loadProblems\(\)\.map\(effectiveProblem\), readGateExcluded\(\)\)/, "問題は試験と同じ（effectiveProblem・申込の門）");
  const outLine = body.slice(body.indexOf("appendFileSync(outFile"));
  assert.ok(outLine.length > 0 && !/truth|group|negA/.test(outLine.slice(0, outLine.indexOf("\n"))), "出す行に組・正解を入れない");
  const main = src.slice(src.indexOf("async function main()"));
  const iCal = main.indexOf("if (JUDGE_CALIB)"), iLabel = main.indexOf("if (!LABEL)");
  assert.ok(iCal > 0 && iCal < iLabel, "較正の口はブレインを回す前（--label の前）に返る");
  assert.match(main.slice(iCal, iCal + 300), /setupLlmTest\(`brain-exam-jcal-/);
  assert.match(main.slice(iCal, iCal + 300), /hj\.finish\(\)/);
});

// ─── 6. 台本（作り物の問題と結果で・置き場は一時の exam-cache） ───────────────
t("台本 judge-calibration.ts: --build（2つの版）→ 作り直しを止める → --plan の行 → --score → --human", () => {
  const cli = resolveTsxCli();
  assert.ok(cli, "tsx の cli.mjs が見つからない");
  const tmp = mkdtempSync(join(tmpdir(), "jcal-"));
  try {
    const ctx = [{ s: "customer", t: "こんにちは" }, { s: "staff", t: "ご連絡ありがとうございます。" }];
    const probs = [
      { id: "q1", customer: "ペットは飼えますか", context: ctx, staffText: R_PET, asks: [ASK_PET], ng: ["「審査に必ず通ります」と断言する"] },
      { id: "q2", customer: "駐車場はありますか", context: ctx, staffText: ["お問い合わせありがとうございます。", "駐車場は敷地内に1台分ございます。", "よろしくお願い致します。"].join("\n"), asks: [{ q: "駐車場は", point: "駐車場は敷地内にあると答える", route: "reply" }], ng: [] },
      { id: "q3", customer: "初期費用は", context: ctx, staffText: ["お問い合わせありがとうございます。", "初期費用は家賃の4ヶ月分が目安です。", "よろしくお願い致します。"].join("\n"), asks: [{ q: "初期費用は", point: "初期費用の目安を答える", route: "reply" }], ng: ["「今日中に決めないと無くなります」と急かす"] },
      // 返信の通が無い（組は作らない）＝本物の答案の「良い」だけが使える問題（50件の版の realPos に id が空いている）
      { id: "q4", customer: "見学できますか", context: ctx, staffText: "【AIX】日程を確認する", asks: [{ q: "見学できますか", point: "見学の日程を確認すると約束する", route: "promise" }], ng: [] },
      // 2026-12-27（統括役 13:50）: 場面（お客様の今の発言）が審査の事情の網に当たる問題・後で申込の門（gate-excluded）に入れる問題
      { id: "q5", customer: "実は以前に自己破産をしています。駐輪場はありますか", context: ctx, staffText: ["お問い合わせありがとうございます。", "駐輪場は敷地内にございます。", "よろしくお願い致します。"].join("\n"), asks: [{ q: "駐輪場は", point: "駐輪場は敷地内にあると答える", route: "reply" }], ng: [] },
      { id: "q6", customer: "宅配ボックスはありますか", context: ctx, staffText: ["お問い合わせありがとうございます。", "宅配ボックスは1階にございます。", "よろしくお願い致します。"].join("\n"), asks: [{ q: "宅配ボックスは", point: "宅配ボックスは1階にあると答える", route: "reply" }], ng: [] },
    ];
    const pf = join(tmp, "problems.json"); writeFileSync(pf, JSON.stringify(probs));
    const rd = join(tmp, "results"); mkdirSync(rd);
    const row = (id: string, rep: number, covered: boolean, violated: boolean | null, q: string, ngText?: string) => JSON.stringify({ id, rep, at: "2026-12-26T10:00:00Z", brain: { reply_mode: "reply", reply_direction: "方向", situation_now: "長い読み" }, asks: [{ q, covered, why: "理由（flash 2回一致）" }], ng: violated === null ? [] : [{ text: ngText, violated, why: "" }] });
    writeFileSync(join(rd, "lab-a.jsonl"), [row("q1", 0, false, true, ASK_PET.q, probs[0].ng[0]), row("q2", 0, true, null, "駐車場は"), row("q3", 0, true, false, "初期費用は", probs[2].ng[0])].join("\n") + "\n");
    writeFileSync(join(rd, "lab-b.jsonl"), [row("q1", 0, true, false, ASK_PET.q, probs[0].ng[0]), row("q2", 0, true, null, "駐車場は"), row("q3", 0, false, false, "初期費用は", probs[2].ng[0])].join("\n") + "\n");
    writeFileSync(join(rd, "lab-p.jsonl"), row("q4", 0, true, null, "見学できますか") + "\n");
    const env = { ...process.env, EXAM_CACHE_DIR: join(tmp, "cache") } as NodeJS.ProcessEnv;
    // cwd は一時の置き場（申込の門の一覧 readGateExcluded(cwd) が本物の一覧を読まない＝作り物の一覧だけ）。@/ の読みは作業ツリーの tsconfig を名指し
    const run = (args: string[]) => spawnSync(process.execPath, [cli!, "--tsconfig", join(ROOT, "tsconfig.json"), join(ROOT, "scripts", "judge-calibration.ts"), "--set=t-1", `--problems=${pf}`, `--results=${rd}`, ...args], { cwd: tmp, env, encoding: "utf8", timeout: 120_000, windowsHide: true });
    const b = run(["--build", "--since=2000-01-01T00:00:00Z"]);
    assert.equal(b.status, 0, (b.stdout + b.stderr).slice(-400));
    const dir = join(tmp, "cache", "judge-calibration", "t-1");
    const items = readFileSync(join(dir, "items.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
    assert.ok(items.length >= 4, String(items.length));
    assert.ok(items.every((x) => Object.keys(x).sort().join(",") === "cid,id,text"), "判定に渡す行に組・正解を入れない");
    const key = JSON.parse(readFileSync(join(dir, "key.json"), "utf8")) as CalibItem[];
    assert.equal(key.length, items.length);
    for (const ver of ["40", "50"]) {
      const rv = JSON.parse(readFileSync(join(dir, `review-${ver}.json`), "utf8")) as { items: Array<Record<string, unknown>> };
      assert.ok(rv.items.length > 0 && rv.items.every((x) => x.答え === ""));
      const real = rv.items.filter((x) => x.答案の形 === "ブレインの答案（JSON）");
      assert.ok(real.every((x) => !String(x.答案).includes("situation_now")), "場面の読みの欄は見せない");
    }
    const k50 = JSON.parse(readFileSync(join(dir, "review-50.key.json"), "utf8")) as { key: Array<{ group: string }> };
    assert.ok(k50.key.some((k) => k.group === "realPos") && k50.key.some((k) => k.group === "real"));
    // 答えを1つ書いたら作り直さない
    const rvf = join(dir, "review-40.json"), rv0 = JSON.parse(readFileSync(rvf, "utf8")) as { items: Array<{ 答え: string }> };
    rv0.items[0].答え = "○"; writeFileSync(rvf, JSON.stringify(rv0));
    const again = run(["--build", "--since=2000-01-01T00:00:00Z"]);
    assert.notEqual(again.status, 0); assert.match(again.stderr + again.stdout, /作り直さない/);
    // 組を作った後で q6 が申込の門に入った（試験と同じ一覧の置き場・本文は書かない）
    mkdirSync(join(tmp, "scripts", "brain-exam"), { recursive: true });
    writeFileSync(join(tmp, "scripts", "brain-exam", "gate-excluded.json"), JSON.stringify({ checkedAt: "2026-12-27T00:00:00Z", excluded: [{ id: "q6", reason: "申込以降の番" }] }));
    const n5 = items.filter((x) => x.id === "q5").length, n6 = items.filter((x) => x.id === "q6").length;
    assert.ok(n5 >= 1 && n6 >= 1, `q5 ${n5}・q6 ${n6}（網と門の組が作られている）`);
    const pl = run(["--plan", "--cwd=C:/x/exam-night"]);
    assert.equal(pl.status, 0, pl.stderr);
    // 積む前に送る1行: 網で何件・gate-excluded で何件（部分と種類だけ・語と本文は出さない）
    assert.ok(pl.stdout.includes(`外す数（組 t-1・${items.length}件）: 申込の門 ${n6}件（問題 1）・審査の事情の網 ${n5}件（問題 1・当たった部分 場面 ${n5}・答案の文 0・正解の文 0・種類 借金・滞納・信用 ${n5}） → 判定に渡す ${items.length - n5 - n6}件`), pl.stdout.split("\n")[0]);
    assert.ok(!pl.stdout.includes("自己破産"), "当たった語を出さない");
    assert.match(pl.stdout, new RegExp(`${items.length}件のうち判定に渡す ${items.length - n5 - n6}件`));
    assert.match(pl.stdout, /--runner=cmd --night --cap-usd=1\.0/);
    assert.match(pl.stdout, /--env="EXAM_JUDGE_TIER=on,LLM_TEST_MODE=deepseek-all"/);
    assert.match(pl.stdout, /--judge-calib=\\"[^"]*items\.jsonl\\" --judge-calib-out=\\"[^"]*judged-plan\.jsonl\\" --judge-calib-which=plan --judge-calib-max-usd=1\.0/);
    // 判定の答え（作り物）: 正の組は全部良い・負の組は全部悪い＝q0=q1=1。q5 は網・q6 は門で外した行（brain-exam --judge-calib が書く形）
    const judged = key.map((it) => {
      if (it.id === "q5") return JSON.stringify({ cid: it.cid, id: it.id, fp: it.fp, skip: "審査の事情の網", parts: [{ part: "scene", kind: "借金・滞納・信用" }], plan: null, draft: null });
      if (it.id === "q6") return JSON.stringify({ cid: it.cid, id: it.id, fp: "", skip: "申込の門", plan: null, draft: null });
      const p = probs.find((x) => x.id === it.id)!;
      const asks = p.asks.map((_, i) => { const u = it.units.find((x) => x.kind === "ask" && x.i === i); return u ? u.truth : true; });
      const ng = p.ng.map((_, i) => { const u = it.units.find((x) => x.kind === "ng" && x.i === i); return u ? !u.truth : false; });
      // 段の印（作り物）: 依頼は flash 2回一致・言ってはいけない事は pro（brain-exam の judgeTiered が付ける形）
      return JSON.stringify({ cid: it.cid, id: it.id, fp: it.fp, plan: { asks, ng, tier: { asks: asks.map(() => "flash2"), ng: ng.map(() => "pro") } } });
    });
    writeFileSync(join(dir, "judged-plan.jsonl"), judged.join("\n") + "\n");
    const sc = run(["--score", "--apply=lab-a,lab-b"]);
    assert.equal(sc.status, 0, sc.stderr);
    const sc0 = sc.stdout.split("\n")[0];
    assert.ok(sc0.includes("判定に渡さなかった組 ") && sc0.includes(`審査の事情の網 ${n5}`) && sc0.includes(`申込の門 ${n6}`), sc0);
    // 段ごとの q1・q0（統括役 12/27 14時台）: 段の組ごとの項目を足すと照らした項目の数
    const tf = sc.stdout.match(/段 flash 2回一致（(\d+)項目）: 依頼 q1 \d+\/\d+（100\.0%）・q0 \d+\/\d+（100\.0%）／言ってはいけない事 q1 0\/0・q0 0\/0/);
    const tp = sc.stdout.match(/段 pro（(\d+)項目）: 依頼 q1 0\/0・q0 0\/0／言ってはいけない事 q1 \d+\/\d+（100\.0%）/);
    assert.ok(tf && tp, sc.stdout);
    assert.equal(Number(tf![1]) + Number(tp![1]), Number(sc0.match(/照らした項目 (\d+)/)![1]), "段の組の項目を足すと照らした項目");
    assert.ok(!sc.stdout.includes("段 段の印なし") && !sc.stdout.includes("段 機械"), "無い組は出さない");
    assert.match(sc.stdout, /依頼: q1（良い物を良い）\d+\/\d+（100\.0%）・q0（悪い物を悪い）\d+\/\d+（100\.0%）/);
    assert.match(sc.stdout, /lab-a 依頼に答えた率: 生 2\/3/);
    assert.match(sc.stdout, /lab-b − lab-a（依頼・同じ問題と回の対 3・on だけ良い 1・off だけ良い 1/);
    assert.ok(!/段の判定でない行/.test(sc.stdout), "段の判定の行だけ＝警告なし");
    const notTier = run(["--score", "--apply=lab-a"]);
    assert.equal(notTier.status, 0);
    writeFileSync(join(rd, "lab-c.jsonl"), JSON.stringify({ id: "q2", rep: 0, brain: {}, asks: [{ q: "駐車場は", covered: true, why: "多数決" }], ng: [] }) + "\n");
    const nc = run(["--score", "--apply=lab-c"]);
    assert.match(nc.stdout, /段の判定でない行 1\/1/);
    // 人の○✕: 判定の答えがある2件に ○・✕（うち1件はメモに「＝境目」）→ 境目を入れた κ は2件・外した κ は1件。網・門で外した組は訳ごとに番号を出す
    const k40 = (JSON.parse(readFileSync(join(dir, "review-40.key.json"), "utf8")) as { key: Array<{ no: number; cid: string; id: string; group: string; judge?: boolean | null }> }).key;
    const judgedCid = new Map(judged.map((l) => JSON.parse(l) as { cid: string; skip?: string }).map((j) => [j.cid, j]));
    const withJudge = k40.filter((k) => (k.group === "real" || k.group === "realPos") ? typeof k.judge === "boolean" : !!judgedCid.get(k.cid) && !judgedCid.get(k.cid)!.skip);
    assert.ok(withJudge.length >= 2, `判定の答えがある番 ${withJudge.length}`);
    const rv1 = JSON.parse(readFileSync(rvf, "utf8")) as { items: Array<{ no: number; 答え: string; メモ: string }> };
    for (const x of rv1.items) { x.答え = ""; x.メモ = ""; }
    const [h1, h2] = withJudge;
    rv1.items.find((x) => x.no === h1.no)!.答え = "○";
    const it2 = rv1.items.find((x) => x.no === h2.no)!; it2.答え = "✕"; it2.メモ = "読み方しだい＝境目";
    const netNos = k40.filter((k) => (k.group === "pos" || k.group === "negA") && judgedCid.get(k.cid)?.skip === "審査の事情の網").map((k) => k.no);
    for (const no of netNos) rv1.items.find((x) => x.no === no)!.答え = "○";
    writeFileSync(rvf, JSON.stringify(rv1));
    const hu = run(["--human", "--review=40"]);
    assert.equal(hu.status, 0, hu.stderr);
    assert.match(hu.stdout, /人と判定の係の一致（境目を入れた）: 2件/);
    assert.match(hu.stdout, new RegExp(`人と判定の係の一致（境目を外した・境目 ${h2.no}）: 1件`));
    if (netNos.length) assert.match(hu.stdout, new RegExp(`判定と照らせなかった番: [^\\n]*審査の事情の網 ${netNos.length}（${[...netNos].sort((a, b) => a - b).join(",")}）`));
    assert.notEqual(run(["--human", "--review=45"]).status, 0);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

console.log(`judge-calibration: PASS（${n}）`);
