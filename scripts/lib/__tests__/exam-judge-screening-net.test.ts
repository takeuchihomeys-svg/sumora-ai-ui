// scripts/lib/__tests__/exam-judge-screening-net.test.ts — 試験の判定の出口の審査の事情の網（台帳 #1931・作業員W2 12/27・統括役 12/27 13:50）
// 実行: npx tsx scripts/lib/__tests__/exam-judge-screening-net.test.ts（LLM も DB も使わない・作り物の文だけ）
//   ①網の決め（当たる文・当たらない文・決まりの文だけ・off）①b 判定の答案の札（統括の指示書の「出所」）だけでは止めない・お客様の文は残る・足し分の表はいつも当てる
//   ②数えと報告の1行（種類だけ・語と本文は出さない）③較正の組の部分ごとの当たり
//   ④brain-exam.ts の元を読む: deepseekJson の頭で網に当て、当たれば fetch も控えの読みもせず null・ファイルの fetch は deepseekJson の中だけ・報告の行・較正の口の外し
//   ⑤変異: 網の行を消す・fetch の後ろに動かす・return null を外す・較正の口の網を消すと ④ の点検が落ちる（点検そのものが効いているか）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SCREENING_STATIC_TEXTS, stripScreeningStaticTexts } from "../../../app/lib/screening-static-texts";
import { SCREENING_STATIC_TEXTS_EXTRA } from "../../../app/lib/screening-static-texts-extra";
import { CUSTOMER_MEMO_HEAD } from "../../../app/lib/customer-memo";
import { screeningSensitiveSignal } from "../../../app/lib/screening-sensitive";
import {
  CALIB_NET_PART_JA, JUDGE_CODE_LABELS, JUDGE_SCREENING_NET_SWITCH, calibNetHitsOf, criteriaTextOf, judgeScreeningKind, judgeScreeningNetOn, judgeScreeningNote, judgeScreeningSkip,
  stripJudgeStaticTexts, type JudgeScreeningCount,
} from "../exam-judge-screening-net";

let n = 0;
const t = (name: string, f: () => void) => { try { f(); n++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const ROOT = join(__dirname, "..", "..", "..");
const ON = {} as Record<string, string | undefined>;
const OFF = { EXAM_JUDGE_SCREENING_NET: "off" } as Record<string, string | undefined>;
const HIT = "【お客様の今の発言（連投）】\n実は以前に自己破産をしていて、審査が通るか心配です。駐車場はありますか？";
const CLEAN = "【お客様の今の発言（連投）】\n駐車場はありますか？\n\n【直前のこちらの送信】\nお問い合わせありがとうございます。";

// ─── 1. 網の決め ──────────────────────────────────────────────────────────
t("当たる文は種類を返す・当たらない文は null・物件の条件の言い方（外国人可・保証人不要）は当てない", () => {
  assert.equal(judgeScreeningKind(HIT, ON), "借金・滞納・信用");
  assert.equal(judgeScreeningKind("彼氏の名義で契約したいです", ON), "他人の名義");
  assert.equal(judgeScreeningKind(CLEAN, ON), null);
  assert.equal(judgeScreeningKind("外国人可の物件で、保証人不要のところを探しています", ON), null);
  assert.equal(judgeScreeningKind("", ON), null);
  assert.equal(judgeScreeningKind(null, ON), null);
});
t("決まりの文（stripScreeningStaticTexts が除くコードの定数の文）だけでは止めない・決まりの文の中にお客様の文が混ざれば止める", () => {
  const rawHits = SCREENING_STATIC_TEXTS.filter((s) => screeningSensitiveSignal(s));
  assert.ok(rawHits.length >= 1, "決まりの文のうち、そのままなら網に当たる物が1つはある（無いとこの試験は空振り）");
  for (const s of rawHits) assert.equal(judgeScreeningKind(s, ON), null, s.slice(0, 40));
  assert.equal(judgeScreeningKind(`${rawHits[0]}\n\n${CLEAN}`, ON), null, "決まりの文＋当たらない場面");
  assert.equal(judgeScreeningKind(`${rawHits[0]}\n\n${HIT}`, ON), "借金・滞納・信用", "決まりの文を除いてもお客様の事情は残る");
});
t("止める名前 EXAM_JUDGE_SCREENING_NET: 既定 on・off で今まで通り（網なし）", () => {
  assert.equal(JUDGE_SCREENING_NET_SWITCH, "EXAM_JUDGE_SCREENING_NET");
  assert.equal(judgeScreeningNetOn({}), true);
  assert.equal(judgeScreeningNetOn({ EXAM_JUDGE_SCREENING_NET: "on" }), true);
  assert.equal(judgeScreeningNetOn({ EXAM_JUDGE_SCREENING_NET: " OFF " }), false);
  assert.equal(judgeScreeningKind(HIT, OFF), null);
});

// ─── 1b. 判定の答案（planOf）にだけ出るこちらの札 ─────────────────────────────────
//   12/01〜12/27 の段の判定の答案 1,258行のうち 1,188行が、統括の指示書（conductor_brief）の札の「出所」で前科の語に当たっていた。
//   下の答案は作り物（形だけ本物と同じ: extra.materials[].k／g・doubts[].why）
const MEMO_G = CUSTOMER_MEMO_HEAD.replace(/^【/, "").replace(/】$/, "");
const PLAN = JSON.stringify({
  reply_mode: "reply", reply_direction: "駐車場の空きを答える",
  conductor_brief: {
    extra: { materials: [{ k: `customerState/${MEMO_G}`, g: MEMO_G, n: 80 }] },
    doubts: [
      { kind: "held_answerable", why: "確かめる約束にした問いに出所あり（会話）" },
      { kind: "fact_but_staff", why: "問い2件とも答えの出所あり" },
      { kind: "answered_staff_only", why: "出所の無い答え 1件" },
      { kind: "held_answerable", why: "確かめる約束にした問いに出所あり（会社の事実）" },
    ],
  },
}, null, 1);
t("判定の答案の札（お客様のメモの見出しの【】なし・統括の疑いの札3つ）だけでは止めない・札を除かないと前科の語に当たる（空振りでない）", () => {
  assert.equal(screeningSensitiveSignal(stripScreeningStaticTexts(PLAN))?.category, "前科", "今の表だけでは当たる");
  assert.equal(judgeScreeningKind(PLAN, ON), null);
  assert.ok(!stripJudgeStaticTexts(PLAN).includes("出所"), "札の出所は全部除く");
  assert.equal(JUDGE_CODE_LABELS.length, 4);
});
t("札を除いてもお客様の事情は残る（出所しました・答案の欄に写ったブラック）・札の形でなければ除かない", () => {
  assert.equal(judgeScreeningKind(`${PLAN}\n去年出所しました`, ON), "前科");
  assert.equal(judgeScreeningKind(PLAN.replace("駐車場の空きを答える", "ブラックでも通る保証会社を答える"), ON), "借金・滞納・信用");
  assert.equal(judgeScreeningKind("出所の無い答えです", ON), "前科", "数と件が無ければ札ではない");
  assert.equal(judgeScreeningKind("確かめる約束にした問いに出所あり", ON), "前科", "（出所の名前）が無ければ札ではない");
  assert.equal(judgeScreeningKind(`お客様のメモ（人の営業のメモ帳・出所つき）\n服役していました`, ON), "前科");
});
t("足し分の表（SCREENING_STATIC_TEXTS_EXTRA）は判定の網ではいつも当てる（試験の外・脚の env の =off でも＝off と on の脚を同じ網で採点）", () => {
  const ex = SCREENING_STATIC_TEXTS_EXTRA.find((s) => screeningSensitiveSignal(s));
  assert.ok(ex, "足し分の表のうち、そのままなら当たる物が1つはある");
  const prev = { m: process.env.LLM_TEST_MODE, x: process.env.SCREENING_STATIC_TEXTS_EXTRA };
  try {
    delete process.env.LLM_TEST_MODE;
    process.env.SCREENING_STATIC_TEXTS_EXTRA = "off";
    assert.ok(screeningSensitiveSignal(stripScreeningStaticTexts(ex!)), "今の表の既定（off）なら当たる");
    assert.equal(judgeScreeningKind(ex!, ON), null);
  } finally {
    if (prev.m === undefined) delete process.env.LLM_TEST_MODE; else process.env.LLM_TEST_MODE = prev.m;
    if (prev.x === undefined) delete process.env.SCREENING_STATIC_TEXTS_EXTRA; else process.env.SCREENING_STATIC_TEXTS_EXTRA = prev.x;
  }
});
t("札の出どころの形が今のまま（変わったら JUDGE_CODE_LABELS を合わせる・合わせないと判定が止まる側に倒れる＝外には出ない）", () => {
  const cd = readFileSync(join(ROOT, "app", "lib", "conductor-doubt.ts"), "utf8");
  for (const s of ["`確かめる約束にした問いに出所あり（${", "`出所の無い答え ${noBasis.length}件`", "`問い${qs.length}件とも答えの出所あり`"]) assert.ok(cd.includes(s), s);
  assert.ok(/^【[^【】]+】$/.test(CUSTOMER_MEMO_HEAD), "お客様のメモの見出しは【…】の形");
});

// ─── 2. 数えと報告の1行 ─────────────────────────────────────────────────────
t("当たった時だけ数える（回数と種類ごと）・当たらない時は何も数えない", () => {
  const c: JudgeScreeningCount = { screeningSkip: 0, screeningKinds: {} };
  assert.equal(judgeScreeningSkip(CLEAN, c, ON), false);
  assert.deepEqual(c, { screeningSkip: 0, screeningKinds: {} });
  assert.equal(judgeScreeningSkip(HIT, c, ON), true);
  assert.equal(judgeScreeningSkip(HIT, c, ON), true);
  assert.equal(judgeScreeningSkip("姉の名義で借りる予定です", c, ON), true);
  assert.deepEqual(c, { screeningSkip: 3, screeningKinds: { "借金・滞納・信用": 2, "他人の名義": 1 } });
  assert.equal(judgeScreeningSkip(HIT, c, OFF), false, "off は数えない＝送る");
  assert.equal(c.screeningSkip, 3);
});
t("報告の断片: 回数と種類だけ（当たった語・本文は出さない）・当たりが無ければ空", () => {
  assert.equal(judgeScreeningNote({ screeningSkip: 0, screeningKinds: {} }), "");
  const note = judgeScreeningNote({ screeningSkip: 3, screeningKinds: { "他人の名義": 1, "借金・滞納・信用": 2 } });
  assert.equal(note, "・審査の事情の網で判定を送らなかった 3回（借金・滞納・信用 2・他人の名義 1・EXAM_JUDGE_SCREENING_NET）");
  const c: JudgeScreeningCount = { screeningSkip: 0, screeningKinds: {} };
  judgeScreeningSkip(HIT, c, ON);
  const out = judgeScreeningNote(c);
  assert.ok(!out.includes("自己破産") && !out.includes("駐車場") && !out.includes("心配"), out);
});

// ─── 3. 較正の組の部分ごとの当たり ───────────────────────────────────────────
t("較正の組: 場面・答案の文・正解の文を別々に当て、当たった部分を全部返す（語は返さない）", () => {
  assert.deepEqual(calibNetHitsOf({ scene: CLEAN, text: "駐車場はございます。", criteria: "駐車場は\n敷地内にあると答える" }, ON), []);
  assert.deepEqual(calibNetHitsOf({ scene: HIT, text: "駐車場はございます。", criteria: "" }, ON), [{ part: "scene", kind: "借金・滞納・信用" }]);
  assert.deepEqual(calibNetHitsOf({ scene: CLEAN, text: "旦那さんの名義でのご契約も可能です。", criteria: "" }, ON), [{ part: "text", kind: "他人の名義" }]);
  assert.deepEqual(calibNetHitsOf({ scene: CLEAN, text: "", criteria: "滞納の件を聞かれた" }, ON).map((x) => x.part), ["criteria"]);
  assert.deepEqual(calibNetHitsOf({ scene: HIT, text: "延滞があっても", criteria: "滞納" }, ON).map((x) => x.part), ["scene", "text", "criteria"]);
  assert.deepEqual(calibNetHitsOf({ scene: HIT, text: "延滞", criteria: "滞納" }, OFF), [], "off は当てない");
  assert.deepEqual(CALIB_NET_PART_JA, { scene: "場面", text: "答案の文", criteria: "正解の文" });
});
t("正解の文: 依頼の問いと要点・言ってはいけない事を全部入れる（欠けた欄は空）", () => {
  const s = criteriaTextOf({ asks: [{ q: "問いA", point: "要点A" }, { q: "問いB", point: null }], ng: ["言わないC", null] });
  for (const w of ["問いA", "要点A", "問いB", "言わないC"]) assert.ok(s.includes(w), w);
  assert.equal(criteriaTextOf({}), "");
});

// ─── 4. brain-exam.ts の元を読む（import すると試験が走るので読むだけ） ──────────────
type Contract = { ok: boolean; why: string[] };
function fnBody(src: string, head: string, next: RegExp): string {
  const i = src.indexOf(head);
  if (i < 0) return "";
  const rest = src.slice(i + head.length);
  const m = rest.match(next);
  return head + (m && m.index !== undefined ? rest.slice(0, m.index) : rest);
}
/** 判定の出口の網の点検（本物の元で ok・変異で落ちる事を下で確かめる） */
function netContract(src0: string): Contract {
  const src = src0.replace(/\r\n/g, "\n");
  const why: string[] = [];
  const body = fnBody(src, "async function deepseekJson(", /\n(?:async )?function |\n\/\/ 2026-11-28 作業員L（台帳 #861）/);
  if (!body) return { ok: false, why: ["deepseekJson が無い"] };
  const iNet = body.indexOf("if (judgeScreeningSkip(user, judgeCost)) return null;");
  const iFetch = body.indexOf("fetch(");
  const iCache = body.indexOf("existsSync(cachePath)");
  const iKey = body.indexOf("DEEPSEEK_API_KEY");
  if (iNet < 0) why.push("網の行（当たれば null）が無い");
  if (iFetch < 0) why.push("deepseekJson に fetch が無い（形が変わった）");
  if (iNet >= 0 && iFetch >= 0 && iNet > iFetch) why.push("網が fetch の後ろ");
  if (iNet >= 0 && iCache >= 0 && iNet > iCache) why.push("網が判定の控えの読みの後ろ（控えの有無で答えが変わる）");
  if (iNet >= 0 && iKey >= 0 && iNet > iKey) why.push("網が鍵の確かめの後ろ");
  // ファイルの中の fetch は deepseekJson の中だけ（判定の口を新しく足したら、そこにも網が要る）
  const all = [...src.matchAll(/\bfetch\(/g)].length, inBody = [...body.matchAll(/\bfetch\(/g)].length;
  if (all !== inBody) why.push(`deepseekJson の外に fetch がある（${all - inBody}か所）`);
  if (!/import \{[^}]*\bjudgeScreeningSkip\b[^}]*\} from "\.\/lib\/exam-judge-screening-net"/.test(src)) why.push("網の import が無い");
  if (!/const judgeCost = \{[^\n]*screeningSkip: 0, screeningKinds: \{\} as Record<string, number>/.test(src)) why.push("judgeCost に網の数えの欄が無い");
  const notes = [...src.matchAll(/\$\{judgeScreeningNote\(judgeCost\)\}/g)].length;
  if (notes < 3) why.push(`報告の行の網の断片が ${notes}か所（試験の頭・終わり・較正の3か所のはず）`);
  // 較正の口: 申込の門（試験と同じ filterGateExcluded）・判定の前の部分ごとの網・判定の口の網の数え・外した行
  const cal = fnBody(src, "async function judgeCalib()", /\nconst MAIN_WT_CLAIM/);
  if (!/filterGateExcluded\(loadProblems\(\)\.map\(effectiveProblem\), readGateExcluded\(\)\)/.test(cal)) why.push("較正の口に申込の門が無い");
  const iHits = cal.indexOf("calibNetHitsOf({ scene: contextText(ps), text: it.text, criteria: criteriaTextOf(ps) })");
  const iJudge = cal.indexOf("await judge(ps,");
  if (iHits < 0) why.push("較正の口に判定の前の網が無い");
  if (iHits >= 0 && iJudge >= 0 && iHits > iJudge) why.push("較正の口の網が判定の後ろ");
  if (!/if \(judgeCost\.screeningSkip > net0\) \{ mouthSkip\+\+; skipLine\(/.test(cal)) why.push("判定の口の網で止めた組を数えに入れている");
  for (const s of ["\"申込の門\"", "\"審査の事情の網\"", "\"判定の口の網\""]) if (!cal.includes(s)) why.push(`外した行の訳 ${s} が無い`);
  return { ok: why.length === 0, why };
}
const BE = readFileSync(join(ROOT, "scripts", "brain-exam.ts"), "utf8");
t("brain-exam.ts: deepseekJson の頭（鍵・控え・fetch より前）で網に当て、当たれば null・fetch は deepseekJson の中だけ・報告の行・較正の口の外し", () => {
  const c = netContract(BE);
  assert.ok(c.ok, c.why.join("／"));
});

// ─── 5. 変異（点検が効いているか） ─────────────────────────────────────────────
t("変異: 網の行を消す・fetch の後ろに動かす・return null を外す・別の fetch を足す・較正の網を消す・判定の口の数えを消す と点検が落ちる", () => {
  const src = BE.replace(/\r\n/g, "\n");
  const NET = "  if (judgeScreeningSkip(user, judgeCost)) return null;\n";
  assert.ok(src.includes(NET), "網の行がそのままの形である");
  const mutants: Array<[string, string]> = [
    ["網の行を消す", src.replace(NET, "")],
    ["網を fetch の後ろに動かす", src.replace(NET, "").replace("      const res = await fetch(DEEPSEEK_ENDPOINT, {\n", `      const res = await fetch(DEEPSEEK_ENDPOINT, {\n${NET}`)],
    ["return null を外す", src.replace(NET, "  judgeScreeningSkip(user, judgeCost);\n")],
    ["deepseekJson の外に fetch を足す", src.replace("function contextText(p: ExamProblem)", "async function other() { return fetch(\"https://api.deepseek.com/x\"); }\nfunction contextText(p: ExamProblem)")],
    ["較正の口の網を消す", src.replace("    const hits = calibNetHitsOf({ scene: contextText(ps), text: it.text, criteria: criteriaTextOf(ps) });\n", "    const hits: Array<{ part: string; kind: string }> = [];\n")],
    ["判定の口の網の数えを消す", src.replace(/    if \(judgeCost\.screeningSkip > net0\) \{[^\n]*\n/, "")],
    ["較正の口の申込の門を消す", src.replace("filterGateExcluded(loadProblems().map(effectiveProblem), readGateExcluded())", "({ kept: loadProblems().map(effectiveProblem), dropped: [] as Array<{ id: string }> })")],
    ["報告の網の断片を消す", src.replace("${judgeCost.fail ? `・失敗 ${judgeCost.fail}` : \"\"}${judgeScreeningNote(judgeCost)}", "${judgeCost.fail ? `・失敗 ${judgeCost.fail}` : \"\"}")],
  ];
  for (const [name, m] of mutants) {
    assert.notEqual(m, src, `${name}: 変異が当たっていない（元の形が変わった）`);
    assert.equal(netContract(m).ok, false, `${name}: 点検が落ちない`);
  }
});

console.log(`exam-judge-screening-net: PASS（${n}）`);
