// scripts/lib/__tests__/st2-loop.test.ts — 2027-01-02 作業員W1（台帳 #1667 ①②・#1882 ④・#2227）第2の竹内が外れから育つ輪の純関数
//   実行: npx tsx scripts/lib/__tests__/st2-loop.test.ts
//   値は全部つくり物（問いの id・番の id・時刻・一手の符号・考えの id だけ。お客様の言葉も竹内さんの答えの本文も使わない）。
//   採点できない訳の分け・本番の番の予想の行・外れと考えの結び・直す／足す案の広さ・毎日の4問の並びと形・4つの物差し（エが 0 でも書く）・晩の鎖の置き場を見る。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  unscoredReasonOf, unscoredCountsOf, freeTextJobsOf, freeTextCostLine, watchPredictionOf, watchTypeKeyOf, sendMissLinkOf, actThoughtCandidates, sceneWordsOf,
  draftsOf, askListOf, loopCountsOf, loopQdRows, loopLineOf, loopMorningLineOf, thoughtUsedHits, isChangedThought, questionMissInOf, dayWindowMs, nightWindowMs, actJa, putDropJa,
  tpoGistOf, customerGistOf, hasCustomerGist, sidesJaOf, usedIdsOf, AIX_BUTTON_JA, SCENE_GIST, NO_GIST,
  ST2_WATCH_PREDICTED_BY, ST2_WATCH_VERDICT_BY, ST2_LOOP_METRICS, ST2_ASK_MAX, ST2_ASK_FALLBACK, WATCH_MISS_LAYER,
  type PredRowLite, type QuestionLite, type ThoughtLite, type WatchTurnLite, type AskSourceIn, type QuestionMissIn,
} from "../st2-loop";
import { missLayerOf, MISS_LAYER_ORDER, type MissLayerMark } from "../../../app/lib/miss-layer";
import { parseVerdictText, optionMarkOf, questionPrediction, type QuestionRowIn } from "../../../app/lib/second-takeuchi-records";
import { ST2_THOUGHT_CREATED_BY } from "../second-takeuchi-thoughts";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }
const U = (n: number) => `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`;
const okMark: MissLayerMark = missLayerOf({ ok: true, flags: [], seen: [] });
const markOf = (layer: MissLayerMark["layer"]): MissLayerMark => (layer ? { ok: false, layer, sub: "x", brk: null, flags: [], unseen: [], notes: ["n1"] } : okMark);

console.log("1 採点できない訳");
{
  const q = (id: number, x: Partial<QuestionLite> = {}): QuestionLite => ({ id: U(id), status: "answered", answer: "ア はい", answered_at: "2026-12-30T01:00:00Z", owner_verdict: null, ...x });
  const r = (id: number, x: Partial<PredRowLite> = {}): PredRowLite => ({ target_kind: "owner_question", target_ref: `oq:${U(id)}`, predicted_by: "oq.ai_verdict", verdict: null, verdict_by: null, ...x });
  const withAi = new Set([`oq:${U(6)}`]);
  t("採点済みは訳なし", unscoredReasonOf(r(1, { verdict: "当たり" }), q(1), { refsWithAiVerdict: withAi }) === null);
  t("問いが無い", unscoredReasonOf(r(2), null, { refsWithAiVerdict: withAi }) === "問いが無い");
  t("問いが退いた（obsolete）", unscoredReasonOf(r(3), q(3, { status: "obsolete" }), { refsWithAiVerdict: withAi }) === "問いが退いた");
  t("任せた（verdict_by owner_verdict・verdict 空）", unscoredReasonOf(r(4, { verdict_by: "owner_verdict" }), q(4, { owner_verdict: "任せた" }), { refsWithAiVerdict: withAi }) === "任せた");
  t("答え待ち", unscoredReasonOf(r(5), q(5, { status: "open", answer: null, answered_at: null }), { refsWithAiVerdict: withAi }) === "答え待ち");
  t("同じ問いに ai_verdict の行がある古い おすすめ の行", unscoredReasonOf(r(6, { predicted_by: "oq.recommended" }), q(6), { refsWithAiVerdict: withAi }) === "同じ問いの新しい行");
  t("owner_verdict の印が読めない（推奨・省く・ア）", ["推奨", "省く", "ア"].every((ov) => unscoredReasonOf(r(7), q(7, { owner_verdict: ov }), { refsWithAiVerdict: withAi }) === "印が読めない"));
  t("印で始まらない答え＝自由文（規則で当てない）", unscoredReasonOf(r(8), q(8, { answer: "推奨の通りで進めて" }), { refsWithAiVerdict: withAi }) === "自由文");
  t("本番の番: 外す は 正解の揺れ・ほかは 送信の採点待ち", unscoredReasonOf({ target_kind: "send", target_ref: "turn:1", predicted_by: ST2_WATCH_PREDICTED_BY, verdict: null, elements: { layer: "set_aside" } }, null, { refsWithAiVerdict: withAi }) === "正解の揺れ"
    && unscoredReasonOf({ target_kind: "send", target_ref: "turn:2", predicted_by: ST2_WATCH_PREDICTED_BY, verdict: null, elements: {} }, null, { refsWithAiVerdict: withAi }) === "送信の採点待ち");
  t("試験の行の採点なし＝当てすぎを見る問題", unscoredReasonOf({ target_kind: "send", target_ref: "q:q1", predicted_by: "exam:x", verdict: null }, null, { refsWithAiVerdict: withAi }) === "試験の当てすぎを見る");
  const rows = [r(8), r(9, { predicted_by: "oq.recommended" }), r(1, { verdict: "当たり" })];
  const qById = new Map([q(8, { answer: "推奨の通り", options: [{ label: "ア" }, { label: "イ" }] }), q(9, { answer: "その形で" }), q(1)].map((x) => [x.id, x] as const));
  const c = unscoredCountsOf(rows, qById);
  t("訳の数え（自由文 2・採点済みは数えない）", c["自由文"] === 2 && Object.values(c).reduce((a, b) => a + b, 0) === 2, JSON.stringify(c));
  const jobs = freeTextJobsOf(rows, qById);
  t("自由文の一覧は問いの id の頭8字・選択肢の数・答えの字数だけ", jobs.length === 2 && jobs.every((j) => j.ref8.length === 8 && !("answer" in j)) && jobs.find((j) => j.ref8 === U(8).slice(0, 8))?.options === 2);
  t("見込みの1行に本数と額", freeTextCostLine(78).includes("78本") && freeTextCostLine(78).includes("$0.023"));
}

console.log("3 竹内さん本人の番の予想の行");
{
  const w: WatchTurnLite = { id: 90160, customer_turn_at: "2026-12-20T03:00:00Z", brain_at: "2026-12-20T03:00:40Z", staff_first_at: "2026-12-20T03:10:00Z", verdict: "different", scene_key: "返信:内覧調整", missing_acts: ["meeting_detail"], extra_acts: ["estimate_promise", "estimate_promise"], staff_aix_types: ["greeting_viewing"] };
  const miss = watchPredictionOf(w, markOf("thinking"))!;
  t("send・turn:<id>・watch.brain・外れ・規則の採点", miss.target_kind === "send" && miss.target_ref === "turn:90160" && miss.predicted_by === ST2_WATCH_PREDICTED_BY && miss.verdict === "外れ" && miss.verdict_by === ST2_WATCH_VERDICT_BY);
  t("下書きが竹内さんの送信より前＝made_before", miss.made_before === true && miss.predicted_at === "2026-12-20T03:00:40.000Z" && miss.resolved_at === "2026-12-20T03:10:00.000Z");
  t("予想と答えの欄は場面と一手の字だけ（日本語の字・重なりは1つ）", miss.predicted === "下書き: 余分 見積の約束／足りない 待ち合わせの詳細" && miss.actual === "竹内さん: 返信:内覧調整・AIX greeting_viewing", miss.predicted);
  t("考え方の層の外れは miss_layer 空（考えの種類は 2 で決める）・考えは使っていない", miss.miss_layer === null && miss.miss_thought_id === null && miss.thought_ids.length === 0);
  const el = miss.elements as Record<string, unknown>;
  t("elements に層・型の鍵・一手の符号", el.layer === "thinking" && el.type_key === watchTypeKeyOf(w) && JSON.stringify(el.extra_acts) === '["estimate_promise"]');
  t("届き・土台の層は material・出口と書き手は style", watchPredictionOf(w, markOf("parts"))!.miss_layer === "material" && watchPredictionOf(w, markOf("exit_writer"))!.miss_layer === "style" && watchPredictionOf(w, markOf("no_decision"))!.miss_layer === "material");
  t("層の写しは本番の層を全部持つ", MISS_LAYER_ORDER.every((l) => l in WATCH_MISS_LAYER));
  const aside = watchPredictionOf(w, markOf("set_aside"))!;
  t("外す（正解の揺れ）は当たり外れを付けない", aside.verdict === null && aside.verdict_by === null && aside.resolved_at === null && aside.note!.includes("正解の揺れ"));
  const hit = watchPredictionOf({ ...w, verdict: "same", missing_acts: [], extra_acts: [] }, okMark)!;
  t("一致の番は当たり", hit.verdict === "当たり" && hit.miss_layer === null && hit.predicted.includes("竹内さんと同じ"));
  t("id が数字でない・時刻が読めない番は作らない", watchPredictionOf({ ...w, id: "x" }, okMark) === null && watchPredictionOf({ ...w, customer_turn_at: "bad" }, okMark) === null);
  t("下書きが後（または時刻なし）は made_before false", watchPredictionOf({ ...w, brain_at: null }, okMark)!.made_before === false && watchPredictionOf({ ...w, brain_at: "2026-12-20T03:20:00Z" }, okMark)!.made_before === false);
  t("知らない符号はそのまま", actJa("new_act") === "new_act" && actJa("pickup_promise") === "探す約束");
}

console.log("2 外れ → 考え（本番の番）");
{
  const th: ThoughtLite[] = [
    { id: "or:promise_then_aix", kind: "order", name: "まだ無い結果は約束の返信が先→後で AIX", scenes: [] },
    { id: "ax:volume", kind: "axis", name: "送った量", axis_values: { values: ["複数→物件ピックアップ"] }, scenes: [] },
    { id: "st:nanitozo", kind: "style", name: "何卒", axis_values: { values: ["確認の約束→何卒なし"] }, scenes: [] },
    { id: "em:work_pickup", kind: "emphasis", name: "ピックアップの仕事", scenes: ["work"] },
    { id: "ax:old_pickup", kind: "axis", name: "古いピックアップ", status: "retired", scenes: [] },
    { id: "or:place_after_date_fixed", kind: "order", name: "内覧の日にちが決まった番は待ち合わせが先", scenes: ["viewing"] },
  ];
  t("一手の語で候補（仕事の進め方・退いた考えは入れない）", actThoughtCandidates(["pickup_promise"], th).join() === "ax:volume");
  t("確認の約束は約束の返信の考え（何卒の書き方の考えは拾わない）", actThoughtCandidates(["check_promise"], th).join() === "or:promise_then_aix");
  t("一手の違いが無い番は場面の語で", actThoughtCandidates([], th, "AIX:viewing_invite").join() === "or:place_after_date_fixed" && sceneWordsOf("返信:質問").includes("質問") && sceneWordsOf(null).length === 0);
  const p = (layer: string, acts: string[] = [], verdict: "外れ" | "当たり" = "外れ") => ({ verdict, elements: { layer, missing_acts: acts, extra_acts: [], scene: "返信:条件提示" } });
  t("考え方の外れ＋候補＝考えが届いていない（本番は考えを読まない）", JSON.stringify(sendMissLinkOf(p("thinking", ["pickup_promise"]), th)) === JSON.stringify({ link: "考えが届いていない", candidates: ["ax:volume"] }));
  t("候補の無い考え方の外れ＝考えが無い", sendMissLinkOf(p("thinking", ["photo"]), th)?.link === "考えが無い");
  t("分からない層も考えに当てる", sendMissLinkOf(p("unknown", ["pickup_promise"]), th)?.link === "考えが届いていない");
  t("届き・駅・木・書き手の外れ＝考えの外", ["parts", "station", "tree", "exit_writer", "no_decision"].every((l) => sendMissLinkOf(p(l, ["pickup_promise"]), th)?.link === "考えの外"));
  t("外す＝正解の揺れ・当たりは結ばない", sendMissLinkOf(p("set_aside"), th)?.link === "正解の揺れ" && sendMissLinkOf(p("thinking", ["pickup_promise"], "当たり"), th) === null);
}

console.log("2 直す・足すの案（1件から広げない）");
{
  const qm = (n: number, thought: string | null, x: Partial<QuestionMissIn> = {}) => ({ ref: `oq:${U(n)}`, q8: U(n).slice(0, 8), thought, how: thought ? "kb" : null, kb8: thought ? ["aaaa1111"] : ["bbbb2222"], candidates: thought ? [thought] : [], miss_layer: "principle", broadWord: false, kbId8: null, ...x });
  const ds = draftsOf({
    questions: [qm(1, "pr:aix_people_only"), qm(2, "pr:aix_people_only"), qm(3, null), qm(4, null, { kb8: ["cccc3333"], broadWord: true })],
    sends: [
      { ref: "turn:10", typeKey: "A", link: "考えが届いていない", candidates: ["ax:volume"], scene: "返信:条件提示" },
      { ref: "turn:11", typeKey: "A", link: "考えが届いていない", candidates: ["ax:timing"], scene: "返信:条件提示" },
      { ref: "turn:12", typeKey: "B", link: "考えが無い", candidates: [], scene: "返信:質問" },
      { ref: "turn:13", typeKey: "C", link: "考えの外", candidates: [], scene: "返信:質問" },
    ],
  });
  const fix = ds.find((d) => d.group === "直す:pr:aix_people_only")!;
  t("同じ考えの外れ2つ＝直す案1つ・広い・仮説・出所の決めの id", fix.act === "直す" && fix.refs.length === 2 && fix.breadth === "広い" && fix.certainty === "仮説" && fix.kb8.includes("aaaa1111") && fix.from === "問い");
  const one = ds.find((d) => d.group === "足す:bbbb2222")!;
  t("1件だけの答え＝足す案・狭い・確か", one.act === "足す" && one.breadth === "狭い" && one.certainty === "確か" && one.why_broad === null);
  const broad = ds.find((d) => d.group === "足す:cccc3333")!;
  t("竹内さんの言葉に「いつも・全部」＝1件でも広い・確か", broad.breadth === "広い" && broad.certainty === "確か" && broad.why_broad!.includes("いつも"));
  const a = ds.find((d) => d.group === "A")!;
  t("本番の同じ型の番2つ＝直す案（候補2つ・考えは決めない）・広い・仮説", a.act === "直す" && a.thought === null && a.candidates.join() === "ax:timing,ax:volume" && a.breadth === "広い" && a.certainty === "仮説" && a.from === "本番の番");
  t("候補の無い本番の番＝足す案・考えの外は案にしない", ds.find((d) => d.group === "B")?.act === "足す" && !ds.some((d) => d.group === "C"));
  t("並びは番の多い順", ds[0].refs.length >= ds[ds.length - 1].refs.length);
  const qmi = questionMissInOf({ target_kind: "owner_question", target_ref: `oq:${U(5)}`, predicted_by: "oq.ai_verdict", verdict: "外れ", miss_thought_id: null, miss_layer: "axis", elements: { miss_link: { how: null, kb8: ["dddd4444"], candidates: [] } } }, { id: U(5), answer: "全部その形で", kb_id: "eeee5555-0000-4000-8000-000000000000" });
  t("問いの外れの入力（決めの id8・問いの決め・いつも全部の有無だけ＝答えの字は持たない）", !!qmi && qmi.kb8.join() === "dddd4444" && qmi.kbId8 === "eeee5555" && qmi.broadWord === true && !("answer" in qmi));
  t("外れでない行は入力にしない", questionMissInOf({ target_kind: "owner_question", target_ref: "oq:x", predicted_by: "oq.ai_verdict", verdict: "当たり" }, null) === null);
}

console.log("5 毎日の4問（形）");
{
  const names: Record<string, string> = { "ax:volume": "送った量", "ax:timing": "時期と時刻", "ax:stage": "お客様の段", "ax:certainty": "こちらが確かに言えるか", "ax:temperature": "お客様の温度", "or:promise_then_aix": "約束の返信が先" };
  const src = (ref: string, x: Partial<AskSourceIn>): AskSourceIn => ({ ref, scene: "返信:条件提示", typeKey: ref, layer: "thinking", link: "考えが届いていない", candidates: ["ax:volume"], actual: "竹内さん: 返信:条件提示", predicted: "下書き: 足りない 探す約束", at: "2026-12-20T00:00:00Z", ...x });
  const items = askListOf([
    src("turn:1", { link: "正解の揺れ", layer: "set_aside", typeKey: "T1", candidates: [] }),
    src("turn:2", { link: "正解の揺れ", layer: "set_aside", typeKey: "T2", candidates: [], at: "2026-12-21T00:00:00Z" }),
    src("turn:3", { typeKey: "T2", at: "2026-12-19T00:00:00Z" }),
    src("turn:4", { layer: "unknown", typeKey: "T4", candidates: [] }),
    src("turn:5", { typeKey: "T5", candidates: ["ax:volume", "ax:timing"] }),
    src("turn:6", { typeKey: "T6", candidates: ["ax:volume"] }),
    src("turn:7", { link: "考えの外", layer: "parts", typeKey: "T7", candidates: [] }),
    src("turn:8", { link: "正解の揺れ", layer: "set_aside", typeKey: "T8", candidates: [] }),
  ], { asked: new Set(["turn:8"]), nameOf: (id) => names[id] ?? null, fallback: ST2_ASK_FALLBACK });
  t("4問まで", items.length === ST2_ASK_MAX, String(items.length));
  t("自信の低い物が先・同じ自信なら効く外れの多い型が先", items[0].confidence === "低" && items[0].turn === "2" && items[0].effects.join() === "2,3", JSON.stringify(items.map((x) => [x.turn, x.confidence, x.effects.length])));
  t("もう問いのある番・考えの外の番・候補が1つだけの番は出さない", !items.some((x) => ["8", "7", "6"].includes(x.turn)));
  t("同じ型は1問だけ（答えは型の全部の番に効く）", new Set(items.map((x) => x.type_key)).size === items.length && !items.some((x) => x.turn === "3"));
  t("種の3つ（正解が割れた・根が分からない・迷った）", ["正解が割れた", "根が分からない", "迷った"].every((k) => items.some((x) => x.kind === k)), JSON.stringify(items.map((x) => x.kind)));
  const unk = items.find((x) => x.kind === "根が分からない")!;
  t("候補の無い番は既定の軸3つ＋どれでもない", unk.options.length === 4 && unk.options[0] === "ア お客様の段" && unk.options[3].startsWith("エ どれでもない"), JSON.stringify(unk.options));
  const mayou = items.find((x) => x.kind === "迷った")!;
  t("候補が2つ以上の迷った番は 自信 中", mayou.confidence === "中" && mayou.options.length === 3);
  t("どの問いもオススメなし（一手の問い・KB 7349b51e）・予想と効く外れの番号つき", items.every((x) => x.recommended === null && !!x.predicted && x.effects.length >= 1));
  t("予想は ai_verdict の形で読めて、予想は選択肢の印で始まる（答えの後に印で採点できる）", items.every((x) => !!parseVerdictText(x.ai_verdict) && optionMarkOf(parseVerdictText(x.ai_verdict)!.predicted) === "ア"), JSON.stringify(items.map((x) => x.ai_verdict)));
  // 統括役 01/02 15時台「番の番号や型の名でなく、場面が分かる文に: お客様が何と言った番か → 竹内さんが送った文の要点 → AI の下書きの要点 → 聞く事1つ」
  t("問いの字は場面の要点から（番の番号・型の名・場面の符号・会話の id・本文なし）", items.every((x) => !/[0-9a-f]{8}-[0-9a-f]{4}/.test(x.question) && !x.question.includes(`番 ${x.turn}`) && !/返信:|AIX:|｜/.test(x.question)
    && x.question.startsWith("お客様が探す条件を伝えた番です。竹内さんは") && x.question.includes("。AI の下書き")), JSON.stringify(items.map((x) => x.question)));
  t("番の番号・型の鍵は控え（turn・type_key）に残る", items.every((x) => !!x.turn && !!x.type_key && x.topic.startsWith("第2の竹内の問い（")));
  // 答えが来た後の採点（問いに写した後・取り込みと同じ関数）
  const aq = items[0];
  const q: QuestionRowIn = { id: U(90), topic: "t", question: aq.question, recommended: null, status: "answered", answer: "ア 竹内さんの送り方で", answered_at: "2027-01-03T03:00:00Z", kb_id: null, created_at: "2027-01-03T01:00:00Z", ai_verdict: aq.ai_verdict, owner_verdict: null };
  const pr = questionPrediction(q, { axes: new Set(), principles: new Set(), names: [] })!;
  t("答えが来たら同じ日に印で採点される（1 へ戻る）", pr.verdict === "当たり" && pr.verdict_by === "rule:option_mark" && pr.confidence === "低");
  // 一手の違いは「入れる・入れない」の字で問う（「足りない」は下書きから見た言い方＝竹内さんに読みにくい・01/02 の dry の問1）
  t("一手の違いは入れる・入れないの字（重なりは1つ・過去の形も）", putDropJa(["pickup_promise"], ["estimate_promise", "estimate_promise"]) === "探す約束を入れる・見積の約束を入れない" && putDropJa([], ["photo"], true) === "写真を入れなかった" && putDropJa([], []) === "");
  const it2 = askListOf([
    src("turn:11", { link: "正解の揺れ", layer: "set_aside", typeKey: "U1", candidates: [], missing: ["pickup_promise"], extra: [] }),
    src("turn:12", { link: "正解の揺れ", layer: "set_aside", typeKey: "U2", candidates: [], missing: [], extra: [] }),
    src("turn:13", { link: "考えが無い", typeKey: "U3", candidates: [], missing: [], extra: ["estimate_promise"] }),
    src("turn:14", { layer: "unknown", typeKey: "U4", candidates: [], missing: ["check_promise"], extra: [] }),
  ], { asked: new Set(), nameOf: (id) => names[id] ?? null, fallback: ST2_ASK_FALLBACK });
  const a11 = it2.find((x) => x.turn === "11"), a12 = it2.find((x) => x.turn === "12"), a13 = it2.find((x) => x.turn === "13"), a14 = it2.find((x) => x.turn === "14");
  t("割れた番: 選択肢は一手の中身が先（入れる・入れない）・誰の送り方かは後ろ", a11?.options[0] === "ア 探す約束を入れる（竹内さんの送り方）" && a11?.options[1] === "イ 探す約束を入れない（下書きの送り方）" && a11?.options[2].startsWith("ウ 場合で分ける"), JSON.stringify(a11?.options));
  t("一手が同じで言い回しだけ割れた番: 数えるか数えないかの2択（予想は印で始まる）", !!a12 && a12.question.endsWith("言い回しの違いを外れに数えますか？") && a12.options.length === 2 && a12.options[1].startsWith("イ 数えない") && optionMarkOf(a12.predicted) === "ア", JSON.stringify(a12));
  t("竹内さんの一手と下書きの一手を別の文で（余分・足りないの字を出さない）", !!a13 && a13.question.includes("竹内さんは返信で「見積の約束」は入れませんでした。AI の下書きは「見積の約束」を入れました。") && !!a14 && a14.question.includes("竹内さんは返信で「確認の約束」を入れました。AI の下書きは「確認の約束」は入れませんでした。")
    && ![a13, a14].some((x) => /余分|足りない/.test(x!.question)), JSON.stringify([a13?.question, a14?.question]));
  // 選択肢の考えは「名前（言い分の頭）」＝軸の名前だけだと違いが一目で分からない
  const it3 = askListOf([src("turn:21", { link: "考えが無い", typeKey: "V1", candidates: [], missing: ["photo"], extra: [] })], { asked: new Set(), nameOf: (id) => names[id] ?? null, statementOf: (id) => (id === "ax:stage" ? "お客様がどこまで進んでいるか（問い合わせ・内覧・申込）で一手を変えるのが竹内さんのやり方" : null), fallback: ST2_ASK_FALLBACK, max: 3 });
  t("考えの選択肢に言い分の頭（34字まで）・言い分の無い考えは名前だけ", it3[0]?.options[0].startsWith("ア お客様の段（お客様がどこまで") && it3[0].options[0].endsWith("…）") && it3[0].options[1] === "イ こちらが確かに言えるか", JSON.stringify(it3[0]?.options));
  // 同じ自信・同じ効く外れの数なら、場面の要点がある番を先に（問いだけで竹内さんが答えられる）
  const ctx = askListOf([
    src("turn:41", { link: "正解の揺れ", layer: "set_aside", typeKey: "X1", candidates: [], scene: "AIX:viewing_invite", missing: [], extra: [], staffAix: ["property_check_result"], draftAix: "viewing_invite", at: "2026-12-30T00:00:00Z" }),
    src("turn:42", { link: "正解の揺れ", layer: "set_aside", typeKey: "X2", candidates: [], scene: "返信:質問", missing: [], extra: [], at: "2026-12-20T00:00:00Z" }),
  ], { asked: new Set(), nameOf: (id) => names[id] ?? null, max: 1 });
  t("4問の並び: 同じ数なら場面の要点がある番が先（新しさより先）", ctx.length === 1 && ctx[0].turn === "42", JSON.stringify(ctx.map((x) => x.turn)));
  t("上限は呼ぶ側が決める（確かめの問いがある日は 3）", askListOf([src("turn:31", { typeKey: "W1", candidates: ["ax:volume", "ax:timing"] }), src("turn:32", { typeKey: "W2", candidates: ["ax:volume", "ax:timing"] }), src("turn:33", { typeKey: "W3", candidates: ["ax:volume", "ax:timing"] }), src("turn:34", { typeKey: "W4", candidates: ["ax:volume", "ax:timing"] })], { asked: new Set(), nameOf: (id) => names[id] ?? null, max: 3 }).length === 3);
}

console.log("5 問いの文の部品（場面の要点・両側の一手・AIX の名前）");
{
  const tpo = "検討中フォロー（物件送付後）（往復: 物件送付 → 検討中｜台帳: 物件送付12件／見積未／ピックアップ約束なし／内覧=実施済み( 16:00)）";
  t("tpo の往復と約束の状態だけで要点（数・時刻は捨てる）", tpoGistOf(tpo) === "こちらが物件を送った後に、お客様が「検討します」と保留した番（探す約束はしていない・内覧は済んだ）" && !/[0-9０-９]/.test(tpoGistOf(tpo)!), String(tpoGistOf(tpo)));
  t("往復の無い tpo・往復に数字のある tpo は使わない", tpoGistOf("検討中フォロー（台帳: 見積未）") === null && tpoGistOf("往復: 物件送付3件 → 検討中") === null && tpoGistOf(null) === null);
  t("知らない前の一手・番の種類は字のまま括弧で", tpoGistOf("往復: つくった手 → つくった番｜台帳: 確認約束未履行") === "こちらが「つくった手」の後に、お客様が「つくった番」の返事をした番（確認の約束をまだ果たしていない）");
  t("要点の順: tpo → 返信の場面の字 → 知らない返信の場面の字そのまま → 記録が無い（AIX の場面の字は繰り返さない）", customerGistOf({ customer: "X の番", scene: "返信:質問" }) === "X の番" && customerGistOf({ customer: null, scene: "返信:質問" }) === "お客様が質問した番"
    && customerGistOf({ scene: "AIX:viewing_invite" }) === NO_GIST && customerGistOf({ scene: "返信:つくった場面" }) === "お客様の番（場面: つくった場面）" && customerGistOf({ scene: null }) === NO_GIST
    && hasCustomerGist({ scene: "返信:質問" }) && !hasCustomerGist({ scene: "AIX:viewing_invite" }) && hasCustomerGist({ customer: "X の番", scene: "AIX:viewing_invite" }));
  const s1 = sidesJaOf({ missing: [], extra: [], staffAix: ["greeting_viewing"], draftAix: "viewing_invite" });
  t("AIX が違う番: 竹内さんの AIX と下書きの AIX をボタンの名前で", s1.staff === "竹内さんは AIX【内覧挨拶】 を送りました" && s1.draft === "AI の下書きは AIX【内覧日調整】 を選びました", JSON.stringify(s1));
  const s2 = sidesJaOf({ missing: ["meeting_detail"], extra: [], staffAix: ["meeting_place"], draftAix: "meeting_place" });
  t("同じ AIX で文の一手が違う番: AIX と文の一手を両方", s2.staff === "竹内さんは AIX【待ち合わせ】 を送りました。文では「待ち合わせの詳細」を入れました" && s2.draft === "AI の下書きは「待ち合わせの詳細」は入れませんでした", JSON.stringify(s2));
  const s3 = sidesJaOf({ missing: [], extra: [], staffAix: ["estimate_sheet"], draftAix: null });
  t("下書きの AIX の記録が無い番は「返信にした」と言わない（記録が無いと書く）", s3.staff === "竹内さんは AIX【見積書送る】 を送りました" && s3.draft === "AI の下書きは文の一手が同じで、言い回しが違いました（下書きの AIX の記録は無い）" && !s3.draft.includes("返信"), JSON.stringify(s3));
  t("両方とも返信で一手が同じ＝言い回しの違い", sidesJaOf({}).staff === "竹内さんは返信しました" && sidesJaOf({}).draft === "AI の下書きは一手が同じで、言い回しが違いました");
  t("同じ AIX・一手も同じ＝言い回しの違い", sidesJaOf({ staffAix: ["estimate_sheet"], draftAix: "estimate_sheet" }).draft === "AI の下書きも同じ AIX【見積書送る】 で、言い回しが違いました");
  // AIX のボタンの名前の写しが正本（app/lib/aix-button-view.ts の BRAIN_AIX_LABELS）と同じ字か（重い import を避けて字で読む）
  const view = readFileSync(join(__dirname, "..", "..", "..", "app", "lib", "aix-button-view.ts"), "utf8");
  const block = view.slice(view.indexOf("export const BRAIN_AIX_LABELS"), view.indexOf("};", view.indexOf("export const BRAIN_AIX_LABELS")));
  const labels = Object.fromEntries([...block.matchAll(/^\s*(\w+):\s*"AIX (.+?)",?\s*$/gm)].map((m) => [m[1], m[2]]));
  t("AIX のボタンの名前の写しは正本と同じ（種類も字も）", Object.keys(labels).length >= 10 && JSON.stringify(Object.entries(labels).sort()) === JSON.stringify(Object.entries(AIX_BUTTON_JA).sort()), JSON.stringify({ labels, AIX_BUTTON_JA }));
  t("場面の字の要点は7つの返信の場面", Object.keys(SCENE_GIST).length === 7 && Object.keys(SCENE_GIST).every((k) => k.startsWith("返信:")));
}

console.log("4 物差し（ア・イ・ウ・エ）");
{
  const mk = (ref: string, x: Partial<PredRowLite> = {}): PredRowLite => ({ target_kind: "owner_question", target_ref: ref, predicted_by: "oq.ai_verdict", verdict: null, verdict_by: null, predicted_at: "2026-12-30T00:00:00Z", ...x });
  const before = [mk("oq:a", { verdict: "当たり" }), mk("oq:b"), mk("oq:c", { verdict: "外れ" })];
  const after = [
    mk("oq:a", { verdict: "当たり" }), mk("oq:b", { verdict: "外れ", miss_thought_id: "ax:certainty", elements: { miss_link: { how: "kb" } }, verdict_at: "2027-01-02T03:00:00Z" }), mk("oq:c", { verdict: "外れ" }),
    { target_kind: "send", target_ref: "turn:1", predicted_by: ST2_WATCH_PREDICTED_BY, verdict: "当たり", verdict_at: "2027-01-02T05:00:00Z" },
  ];
  const w = dayWindowMs("2027-01-02");
  const c0 = loopCountsOf({ before, after, thoughts: [], dayStartMs: w.start, dayEndMs: w.end, sendLinks: [{ link: "考えの外" }] });
  t("ア 新しく採点（前は空で後に付いた行・本番の番の新しい行も）", c0.scoredNew === 2 && c0.scoredAfter === 4 && c0.scoredBefore === 2 && c0.scoredNewBy["watch.brain"] === 1, JSON.stringify(c0));
  t("ア その日の答えの数（verdict_at が主の日）", c0.dayFlow === 2);
  t("イ 外れを考えに結んだ数・今回の増え・結び方", c0.missLinked === 1 && c0.missTotal === 2 && c0.missLinkedNew === 1 && c0.linkedBy.kb === 1);
  t("ウ・エ は考えを変えていない日は 0", c0.thoughtsChanged === 0 && c0.usedHit === 0);
  const rows = loopQdRows("2027-01-02", c0, { unscored: { 自由文: 3 }, freeText: 3, asks: 4, drafts: { fix: 1, add: 2 } });
  t("4行・名前・scope takeuchi・エが 0 でも書く", rows.length === 4 && rows.map((r) => r.metric).join() === [ST2_LOOP_METRICS.scored, ST2_LOOP_METRICS.linked, ST2_LOOP_METRICS.changed, ST2_LOOP_METRICS.usedHit].join() && rows.every((r) => r.scope === "takeuchi" && r.day === "2027-01-02") && rows[3].value === 0);
  t("朝の1行に ア〜エ と未採点の訳と見込み", ["ア 新しく採点 2", "イ 外れを考えに結んだ 1/2", "ウ 足した・直した考え 0", "エ その考えが次の予想で使われて当たった 0", "自由文 3", "毎日の4問 4"].every((x) => loopLineOf(c0, { unscored: { 自由文: 3 }, freeText: 3, asks: 4, drafts: { fix: 1, add: 2 } }).includes(x)));
  // エ: 変えた考えが変えた後の予想で使われて当たった数
  const th: ThoughtLite[] = [
    { id: "ax:certainty", created_by: ST2_THOUGHT_CREATED_BY, version: 1, created_at: "2026-12-24T00:00:00Z" },
    { id: "pr:new_one", created_by: "st2-loop", version: 1, created_at: "2027-01-01T00:00:00Z", updated_at: "2027-01-01T00:00:00Z" },
    { id: "ax:stage", created_by: ST2_THOUGHT_CREATED_BY, version: 2, created_at: "2026-12-24T00:00:00Z", updated_at: "2027-01-02T01:00:00Z" },
  ];
  t("変えた考え＝種の取り込みの外で入った物か版 2 以上", !isChangedThought(th[0]) && isChangedThought(th[1]) && isChangedThought(th[2]));
  const used = thoughtUsedHits([
    mk("oq:x", { predicted_at: "2027-01-01T05:00:00Z", verdict: "当たり", thought_ids: ["pr:new_one"] }),
    mk("oq:y", { predicted_at: "2026-12-31T05:00:00Z", verdict: "当たり", thought_ids: ["pr:new_one"] }),
    mk("oq:z", { predicted_at: "2027-01-02T05:00:00Z", verdict: "外れ", elements: { used: ["ax:stage"] } }),
    mk("oq:w", { predicted_at: "2027-01-02T06:00:00Z", verdict: "当たり", elements: { used: ["ax:stage"] } }),
    mk("oq:v", { predicted_at: "2027-01-02T06:00:00Z", verdict: "当たり", thought_ids: ["ax:certainty"] }),
  ], th);
  t("エ: 変えた後に使われて当たった物だけ（前の予想・外れ・変えていない考えは数えない）", used.hits === 2 && used.used === 3 && used.byThought["pr:new_one"] === 1 && used.byThought["ax:stage"] === 1, JSON.stringify(used));
  const c1 = loopCountsOf({ before, after: [...after, mk("oq:w", { predicted_at: "2027-01-02T06:00:00Z", verdict: "当たり", elements: { used: ["ax:stage"] } })], thoughts: th, dayStartMs: w.start, dayEndMs: w.end, sendLinks: [], usedHitBefore: 0 });
  t("ウ: 主の日に変えた考えの数（全部の変えた数は n）", c1.thoughtsChanged === 1 && c1.thoughtsChangedTotal === 2 && c1.usedHit === 1 && c1.usedHitNew === 1);
  // エの「使われた」は呼ぶ側が決める（台本は はっきり使った物＝thought_ids と問いの予想の（id）の字だけ・名前で結んだ elements.used は数えない）
  const explicitOnly = thoughtUsedHits([mk("oq:w", { predicted_at: "2027-01-02T06:00:00Z", verdict: "当たり", elements: { used: ["ax:stage"] } })], th, (r) => [...(r.thought_ids ?? [])]);
  t("エ: 使われた物の読みを差し替えられる（既定は thought_ids＋elements.used）", explicitOnly.hits === 0 && explicitOnly.used === 0 && usedIdsOf({ thought_ids: ["a"], elements: { used: ["b", "a"] } }).join() === "a,b");
  // 書いた後に確かにした考え（updated_at が動く）でも、エの線は作った時（版は1行ずつ＝変えた時は作った時）
  const promoted: ThoughtLite[] = [{ id: "pr:q_00000001", created_by: "scripts/st2-loop.ts", version: 1, created_at: "2027-01-01T16:00:00Z", updated_at: "2027-01-03T16:00:00Z", status: "confirmed" }];
  t("エ: 確かにした晩に線が後ろへずれない（その当たりが消えない）", thoughtUsedHits([mk("oq:p", { predicted_at: "2027-01-02T01:00:00Z", verdict: "当たり", thought_ids: ["pr:q_00000001"] })], promoted).hits === 1);
  // 晩の窓（正午〜翌正午）＝0時を回ってから書いた考え・答えも主の日に入る
  const nw = nightWindowMs("2027-01-02");
  t("晩の窓は主の日の正午から翌日の正午", nw.start === Date.parse("2027-01-02T12:00:00+09:00") && nw.end === Date.parse("2027-01-03T12:00:00+09:00")
    && Date.parse("2027-01-03T01:30:00+09:00") < nw.end && Date.parse("2027-01-03T01:30:00+09:00") >= nw.start && Date.parse("2027-01-02T09:00:00+09:00") < nw.start);
  const wi = { written: 2, confirmedNew: 1, promoted: 1, retired: 0, warns: 0, skipped: { お客様の場面でない: 5, 上限: 1 }, ids: ["pr:q_00000001", "ax:certainty_v2"] };
  const rowsW = loopQdRows("2027-01-02", c1, { unscored: {}, freeText: 0, asks: 4, drafts: { fix: 1, add: 1 }, write: wi });
  t("ウの行の detail に今晩書いた数（ほかの行には入れない）", (rowsW[2].detail as { write?: unknown }).write === wi && rowsW.filter((r) => "write" in r.detail).length === 1);
  t("台本の1行に今晩書いた数と書かなかった訳", loopLineOf(c1, { unscored: {}, freeText: 0, asks: 4, drafts: { fix: 1, add: 1 }, write: wi }).includes("今晩 書いた 2〔確かから 1〕・確かにした 1・退いた 0・書かなかった お客様の場面でない 5・上限 1"));
  // 朝の1枚の1行（quality_daily の新しい晩の4行だけ）
  const qd = (day: string, metric: string, value: number, n: number, detail: Record<string, unknown> = {}) => ({ day, metric, value, n, detail });
  t("朝の1行: 行が無ければ書いていないと出す（止まったのに気づく）", loopMorningLineOf([]).includes("st2_loop:* が無い") && loopMorningLineOf([qd("2027-01-02", "other:metric", 1, 1)]).includes("が無い"));
  const mornRows = [
    qd("2027-01-01", ST2_LOOP_METRICS.usedHit, 0, 0), qd("2027-01-01", ST2_LOOP_METRICS.scored, 9, 100),
    qd("2027-01-02", ST2_LOOP_METRICS.scored, 3, 103), qd("2027-01-02", ST2_LOOP_METRICS.linked, 4, 20), qd("2027-01-02", ST2_LOOP_METRICS.changed, 2, 2, { write: wi }), qd("2027-01-02", ST2_LOOP_METRICS.usedHit, 1, 2),
  ];
  const ml = loopMorningLineOf(mornRows);
  t("朝の1行: 新しい晩の ア〜エ・今晩書いた数・エの前の晩からの増え", ["#1667・2027-01-02", "ア 新しく採点 3（採点済み 103）", "イ 外れを考えに結んだ 4/20", "ウ 考えが変わった 2（今晩 書いた 2", "エ 変えた考えが次の予想で使われて当たった 1（使われた 2・前の晩から +1）"].every((x) => ml.includes(x)) && !ml.includes("まだ育っていない"), ml);
  t("朝の1行: エ 0 の晩は「まだ育っていない」と添える", loopMorningLineOf(mornRows.filter((r) => r.day === "2027-01-01")).includes("エ 0＝まだ育っていない"));
}

console.log("置き場（晩の鎖）");
{
  const src = readFileSync(join(__dirname, "..", "exam-night-jobs.ts"), "utf8");
  // 外れの層→事実の根→土台の穴の3段は隣り合わせ（exam-night-jobs.test の #2221）＝輪はその後ろ（層は台本が本番の番から自分で読む＝段の json は読まない）
  const g = src.indexOf('"scripts/foundation-gap-ledger.ts"'), b = src.indexOf('"scripts/st2-loop.ts"');
  const between = g > 0 && b > g ? src.slice(g, b) : "";
  t("土台の穴を台帳へのすぐ後（間に別の段が無い）", g > 0 && b > g && (between.match(/args: \[/g) ?? []).length === 1, `${g} ${b}`);
  t("書く・json・初めての晩は全部の記録", /"scripts\/st2-loop\.ts", "--json", "--write", "--all-if-empty"/.test(src));
  const cli = readFileSync(join(__dirname, "..", "..", "st2-loop.ts"), "utf8");
  t("台本の書き込みは夜だけの門を通る", cli.includes("daytime && (wantWrite || all)") && cli.includes("process.exitCode = 2"));
  t("予想の行は SECOND_TAKEUCHI_PREDICT が off なら書かない（cron と同じスイッチ）", cli.includes("secondTakeuchiPredictOn()") && /if \(wantWrite && predictOn\)/.test(cli));
  t("台本は LLM を呼ばない（送り口を import しない）", !/st2-llm|st2Send|openai|deepseek-client|anthropic/.test(cli.replace(/^\/\/.*$/gm, "")));
  const qch = readFileSync(join(__dirname, "..", "quality-chain-health.ts"), "utf8");
  t("止まったら次の朝に赤（NIGHT_JOBS に st2_loop:scored_new・読み口にも同じ metric・名前は lib の物差しと同じ字）", /re: \/\^st2_loop:scored_new\$\//.test(qch) && qch.includes('q.eq("metric", "st2_loop:scored_new")') && ST2_LOOP_METRICS.scored === "st2_loop:scored_new");
}

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
