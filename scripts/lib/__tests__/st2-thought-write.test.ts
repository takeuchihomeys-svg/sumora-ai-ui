// scripts/lib/__tests__/st2-thought-write.test.ts — 2027-01-02 作業員W1（台帳 #1667 ①・#1882 ④）第2の竹内の考えの表へ書く道の純関数
//   実行: npx tsx scripts/lib/__tests__/st2-thought-write.test.ts
//   値は全部つくり物（問いの id・番の id・時刻・一手の符号・考えの id と名前・つくった答えの字だけ。お客様の言葉も竹内さんの答えの本文も使わない）。
//   見る物: 字の整え（答えの芯・題の芯・値らしい字・版の id）／足す（確かから・仮・門）／直す（新しい版・種は書き換えない・確かめ待ちには作らない）／
//   本番の番の決まり（1件から広げない・前半と後半）／上限 5本／行き先（確か・退く・元の版を退く・確かの外れ2は変えない）／確かめの問い（形・取り込みで採点できる）。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  answerCoreOf, topicCoreOf, valueLikeIn, versionIdOf, customerSceneOfKb, questionAddCand, questionFixCand, halfCheckOf, sendAddCand, writePlanOf, skipCountsOf, loopEvidenceOf,
  parenThoughtIdsIn, explicitUseIdsOf, lifecycleOf, askedThoughtIdsOf, verifyAskOf, isVerifyQuestion, sceneFallbackJa, POINTING_ANSWER_RE,
  ST2_LOOP_CREATED_BY, ST2_WRITE_MAX, ST2_VERIFY_TOPIC, ST2_VERIFY_OPTIONS, ST2_CONFIRM_RULE, ST2_RETIRE_RULE,
  type QuestionMaterial, type ThoughtFull, type QuestionFull, type SendTurnLite, type WriteCand, type WriteSkip,
} from "../st2-thought-write";
import type { St2Draft, PredRowLite } from "../st2-loop";
import { parseVerdictText, questionPrediction, ST2_THOUGHT_ID_RE, type QuestionRowIn } from "../../../app/lib/second-takeuchi-records";
import { ST2_THOUGHT_CREATED_BY } from "../second-takeuchi-thoughts";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }
const U = (n: number) => `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`;
const K = (c: string) => `${c.repeat(4)}1111-0000-4000-8000-000000000000`;
const draft = (x: Partial<St2Draft>): St2Draft => ({ act: "足す", thought: null, candidates: [], kind_hint: "principle", group: "足す:aaaa1111", refs: [`oq:${U(1)}`], evidence_refs: [`oq:${U(1)}`], kb8: ["aaaa1111"], breadth: "狭い", why_broad: null, certainty: "確か", from: "問い", ...x });
const kbOk = (c: string) => ({ id: K(c), title: "つくった決め", tags: ["場面:内覧", "AIX"], is_current: true });
const mat = (n: number, x: { answer?: string; topic?: string; kb?: ReturnType<typeof kbOk> | null; verbatim?: boolean; rec?: boolean; at?: string } = {}): QuestionMaterial => ({
  q: { id: U(n), topic: x.topic ?? "【つくった題】（つくった場面の決め）", answer: "ア つくった選び", answered_at: x.at ?? `2027-01-01T0${n % 10}:00:00Z`, kb_id: (x.kb === undefined ? kbOk("a") : x.kb)?.id ?? null },
  rec: x.rec === false ? null : { id: 100 + n, origin_ref: `oq:${U(n)}`, quote: `竹内さん 01/01 12時台「${x.answer ?? "つくった答え"}」｜出所の字`, verbatim: x.verbatim ?? true, scene: "viewing", kb_ids: [] },
  kb: x.kb === undefined ? kbOk("a") : x.kb, kbRecIds: [200 + n],
});

console.log("字の整え");
{
  t("答えの芯: 竹内さん…「…」の中・出所（｜の後）を外す", answerCoreOf("竹内さん 12/28 0時台「つくった答え」｜竹内さんの選び") === "つくった答え");
  t("答えの芯: （その他に入力）・→ 設計知見・日付の括弧を外す", answerCoreOf("（その他に入力）つくった答え → 設計知見 abcd1234") === "つくった答え" && answerCoreOf("つくった答え（12/28 13時台 選択式）") === "つくった答え");
  t("答えの芯: 括弧の長い出所の頭（竹内さん 12/28 12時台（選択式の…）「…」・「…」の無い: の形）も外す", answerCoreOf(`竹内さん 12/28 12時台（選択式の${"つ".repeat(50)}）「つくった答え」`) === "つくった答え" && answerCoreOf("竹内さん 12/28 12時台（選択式）: つくった答え") === "つくった答え");
  t("答えの芯は160字まで・空は空", answerCoreOf("あ".repeat(300)).length === 160 && answerCoreOf(null) === "");
  t("答えの芯: 選択肢の印だけの頭（印＋空き・印＋【）を外す・語の頭のカナは外さない", answerCoreOf("竹内さん 12/28 0時台「イ【つくったボタン】」→ 設計知見 abcd1234") === "【つくったボタン】" && answerCoreOf("ア つくった選び") === "つくった選び" && answerCoreOf("イメージどおり") === "イメージどおり");
  t("指すだけの答え（いまのままで・このままで良い・今まで通り・はい・お任せします・それでいい・同じで）", ["いまのまま", "このままで良い", "今まで通り", "はい", "お任せします", "おまかせします", "それでいい", "同じで", "そのまま。"].every((s) => POINTING_ANSWER_RE.test(s)));
  t("指すだけでない答え（言い分のある短い答え）は通す", !["毎回は入れない", "案内だけにする", "約束は入れない", "新着＋案内", "このまま送らずに確かめる", "はい、内覧へ誘う"].some((s) => POINTING_ANSWER_RE.test(s)));
  t("題の芯: 【】・（〇〇の決め）・（12/09 …）を外す・40字まで", topicCoreOf("【つくった題】（お礼の番の決め）") === "つくった題" && topicCoreOf("つくった題（12/09 の問い）") === "つくった題" && topicCoreOf("い".repeat(60)).length === 40);
  t("値らしい字（金額・電話・時刻・日付・郵便・号室・URL）", ["8万円", "090-1234-5678", "10:30", "1/5", "〒", "302号室", "https://x"].every((s) => valueLikeIn(`つくった${s}`)) && !valueLikeIn("つくった答え（扉だけにする）"));
  t("版の id（_vN を付け替え・40字に収める・形の外は null）", versionIdOf("ax:certainty", 2) === "ax:certainty_v2" && versionIdOf("ax:certainty_v2", 3) === "ax:certainty_v3"
    && ST2_THOUGHT_ID_RE.test(versionIdOf(`pr:${"a".repeat(40)}`, 12)!) && versionIdOf(`pr:${"a".repeat(40)}`, 12)!.endsWith("_v12") && versionIdOf("bad", 2) === null);
  t("お客様の番の決め＝札「場面:」があり現行", customerSceneOfKb(kbOk("a")).ok && !customerSceneOfKb({ ...kbOk("a"), tags: ["AIX"] }).ok && !customerSceneOfKb({ ...kbOk("a"), is_current: false }).ok && !customerSceneOfKb(null).ok);
}

console.log("足す（問いの外れで考えに結べない）");
{
  const nowIso = "2027-01-02T16:00:00.000Z";
  const c = questionAddCand(draft({}), [mat(1)], { existing: new Set(), nowIso });
  t("1問の答え＝竹内さんの答えの字そのまま＝確か（rule:st2_owner_words）", c.ok && c.row.status === "confirmed" && c.row.confirmed_by === `${ST2_CONFIRM_RULE.ownerWords}:oq:${U(1).slice(0, 8)}` && c.row.confirmed_at === nowIso, JSON.stringify(c));
  if (c.ok) {
    t("id は pr:q_<問いの頭8字>・表の形・輪の印・版 1", c.row.id === `pr:q_${U(1).slice(0, 8)}` && ST2_THOUGHT_ID_RE.test(c.row.id) && c.row.created_by === ST2_LOOP_CREATED_BY && c.row.version === 1 && c.row.supersedes === null);
    t("名前は題の芯・言い分に答えの芯・根拠の記録（答え＋決め）・決めの id", c.row.name === "つくった題" && c.row.statement.includes("つくった答え") && c.row.evidence_record_ids.join() === "101,201" && c.row.kb_ids.includes(K("a")));
    t("足す・問い・効く外れの数", c.act === "足す" && c.from === "問い" && c.effects === 1);
  }
  const g = questionAddCand(draft({ refs: [`oq:${U(1)}`, `oq:${U(2)}`], certainty: "仮説", breadth: "広い" }), [mat(1), mat(2, { answer: "別のつくった答え" })], { existing: new Set(), nowIso });
  t("同じ決めの答えが2つ＝仮（確かめる）・新しい答えを言い分に・別の答えは当たらない時へ", g.ok && g.row.status === "hypothesis" && g.row.confirmed_by === null && g.row.statement.includes("別のつくった答え") && (g.row.when_no ?? "").includes("つくった答え"), JSON.stringify(g));
  const kind = questionAddCand(draft({ kind_hint: "order" }), [mat(1)], { existing: new Set(), nowIso });
  t("外れの層が順番なら or:", kind.ok && kind.row.id.startsWith("or:q_") && kind.row.kind === "order");
  const why = (x: WriteCand | WriteSkip) => (x.ok ? "書く" : x.why);
  t("お客様の番の決めでない（札「場面:」なし）は書かない", why(questionAddCand(draft({}), [mat(1, { kb: { ...kbOk("a"), tags: ["費用"] } })], { existing: new Set(), nowIso })) === "お客様の場面でない");
  t("決めの無い問いは書かない", why(questionAddCand(draft({}), [mat(1, { kb: null })], { existing: new Set(), nowIso })) === "お客様の場面でない");
  t("根拠の記録が無い・字そのままでない記録は書かない", why(questionAddCand(draft({}), [mat(1, { rec: false })], { existing: new Set(), nowIso })) === "根拠の記録が無い" && why(questionAddCand(draft({}), [mat(1, { verbatim: false })], { existing: new Set(), nowIso })) === "根拠の記録が無い");
  t("値らしい字の答えは書かない", why(questionAddCand(draft({}), [mat(1, { answer: "つくった 8万円 の答え" })], { existing: new Set(), nowIso })) === "値らしい字");
  t("指すだけの答え（下書き・選択肢を指す）は書かない＝考えの言い分だけで読めない", why(questionAddCand(draft({}), [mat(1, { answer: "今のままで" })], { existing: new Set(), nowIso })) === "答えが指すだけ");
  t("もうある id は書かない", why(questionAddCand(draft({}), [mat(1)], { existing: new Set([`pr:q_${U(1).slice(0, 8)}`]), nowIso })) === "もうある");
  // 次の晩: 問いの外れは採点が変わらないので残る＝足した考えに決めの id で結ばれて「直す」になる。同じ答えから v2 を作らない
  if (c.ok) {
    const written: ThoughtFull = { ...c.row, created_at: nowIso, when_yes: c.row.when_yes, when_no: c.row.when_no };
    const used = loopEvidenceOf([written, { created_by: ST2_THOUGHT_CREATED_BY, evidence_record_ids: [999] }]);
    t("輪の考えの根拠の答え（退いた物も）＝もう使った（種の根拠は入れない）", used.has(101) && used.has(201) && !used.has(999));
    t("次の晩: 同じ答えから足した考えの版を作らない", why(questionFixCand(draft({ act: "直す", thought: written.id, group: `直す:${written.id}` }), [mat(1)], { base: written, thoughts: [written], existing: new Set([written.id]), used })) === "もう使った");
    t("次の晩: 同じ答えから別の id でも足さない", why(questionAddCand(draft({ kind_hint: "order" }), [mat(1)], { existing: new Set([written.id]), nowIso, used })) === "もう使った");
    const fresh = questionFixCand(draft({ act: "直す", thought: written.id, group: `直す:${written.id}`, refs: [`oq:${U(1)}`, `oq:${U(5)}`] }), [mat(1), mat(5, { answer: "新しいつくった答え" })], { base: written, thoughts: [written], existing: new Set([written.id]), used });
    t("新しい答えがあれば、その答えだけで版を作る（使った答えは例外に入れない）", fresh.ok && (fresh.row.when_no ?? "").includes("新しいつくった答え") && !(fresh.row.when_no ?? "").includes("「つくった答え」") && fresh.row.supersedes === written.id, JSON.stringify(fresh));
  }
}

console.log("直す（問いの外れで考えに結べた＝新しい版）");
{
  const seed: ThoughtFull = { id: "ax:certainty", kind: "axis", name: "こちらが確かに言えるか", statement: "つくった言い分", when_yes: "つくった合図", when_no: null, status: "hypothesis", version: 1, created_by: ST2_THOUGHT_CREATED_BY, evidence_record_ids: [11], kb_ids: [K("b")], scenes: [], readers: ["question"] };
  const seedCopy = JSON.stringify(seed);
  const d = draft({ act: "直す", thought: "ax:certainty", group: "直す:ax:certainty", refs: [`oq:${U(3)}`] });
  const c = questionFixCand(d, [mat(3)], { base: seed, thoughts: [seed], existing: new Set(["ax:certainty"]) });
  t("新しい版: id _v2・版 2・supersedes 元・仮・名前は元と分ける", c.ok && c.row.id === "ax:certainty_v2" && c.row.version === 2 && c.row.supersedes === "ax:certainty" && c.row.status === "hypothesis" && c.row.name === "こちらが確かに言えるか（直した版 v2）", JSON.stringify(c));
  if (c.ok) {
    t("言い分・入る合図は元のまま・当たらない時に竹内さんの答えで分かった例外・根拠は元＋答え", c.row.statement === "つくった言い分" && c.row.when_yes === "つくった合図" && (c.row.when_no ?? "").startsWith("竹内さんの答えで分かった例外") && (c.row.when_no ?? "").includes("つくった答え")
      && c.row.evidence_record_ids.includes(11) && c.row.evidence_record_ids.includes(103) && c.row.kb_ids.includes(K("b")) && c.row.kb_ids.includes(K("a")));
    t("種は書き換えない（元の行はそのまま）", JSON.stringify(seed) === seedCopy);
  }
  const why = (x: WriteCand | WriteSkip) => (x.ok ? "書く" : x.why);
  const loopHyp: ThoughtFull = { ...seed, id: "pr:q_0000000a", kind: "principle", created_by: ST2_LOOP_CREATED_BY };
  t("輪の仮（確かめ待ち）には版を作らない", why(questionFixCand({ ...d, thought: loopHyp.id }, [mat(3)], { base: loopHyp, thoughts: [loopHyp], existing: new Set() })) === "輪の仮は版を作らない");
  const pending: ThoughtFull = { ...seed, id: "ax:certainty_v2", supersedes: "ax:certainty", created_by: ST2_LOOP_CREATED_BY, version: 2 };
  t("直しの版が確かめ待ちの元には次の版を作らない", why(questionFixCand(d, [mat(3)], { base: seed, thoughts: [seed, pending], existing: new Set() })) === "直しの版が確かめ待ち");
  t("元が無い・退いた元には作らない", why(questionFixCand(d, [mat(3)], { base: undefined, thoughts: [], existing: new Set() })) === "種の元が無い" && why(questionFixCand(d, [mat(3)], { base: { ...seed, status: "retired", retired_by: "x" }, thoughts: [], existing: new Set() })) === "種の元が無い");
  const loopSure: ThoughtFull = { ...pending, status: "confirmed" };
  const v3 = questionFixCand({ ...d, thought: loopSure.id }, [mat(4)], { base: loopSure, thoughts: [seed, loopSure], existing: new Set() });
  t("輪の確か（確かになった版）は次の版を作れる（_v3・名前の版も付け替え）", v3.ok && v3.row.id === "ax:certainty_v3" && v3.row.name === "こちらが確かに言えるか（直した版 v3）" && v3.row.supersedes === "ax:certainty_v2", JSON.stringify(v3));
  t("お客様の番の決めでない問いでは直さない", why(questionFixCand(d, [mat(3, { kb: { ...kbOk("a"), tags: [] } })], { base: seed, thoughts: [seed], existing: new Set() })) === "お客様の場面でない");
}

console.log("本番の番の決まり（1件から広げない・前半で作って後半で下がらない）");
{
  const turn = (n: number, staff: string[], dr: string[]): SendTurnLite => ({ id: String(n), at: `2026-12-${String(10 + n).padStart(2, "0")}T00:00:00Z`, staff_acts: staff, draft_acts: dr });
  const P = ["pickup_promise"];
  const good = [turn(1, P, []), turn(2, P, []), turn(3, P, P), turn(4, P, [])];
  const h = halfCheckOf(good, P, []);
  t("時刻の順に半分（前半 2・後半 2）・決まりと下書きの当たり", h.first.n === 2 && h.first.rule === 2 && h.first.draft === 0 && h.second.n === 2 && h.second.rule === 2 && h.second.draft === 1, JSON.stringify(h));
  const d = draft({ from: "本番の番", group: "返信:条件提示｜足りない pickup_promise｜余分 —", refs: ["turn:1", "turn:2"], kind_hint: null, certainty: "仮説", breadth: "広い" });
  const base = { scene: "返信:条件提示", missing: P, extra: [] as string[], sceneTurns: good, recIds: [301, 302], recScenes: ["conditions", ""], gist: "お客様が探す条件を伝えた番", existing: new Set<string>() };
  const c = sendAddCand(d, base);
  t("同じ型の外れ2番・前半で上がり後半で下がらない＝仮の決まり", c.ok && c.row.status === "hypothesis" && c.row.id.startsWith("pr:s_put_pickup_promise_") && ST2_THOUGHT_ID_RE.test(c.row.id) && c.row.evidence_record_ids.join() === "301,302" && c.row.scenes.join() === "conditions", JSON.stringify(c));
  if (c.ok) t("言い分は場面の要点と一手の字（番の中身・値は無い）", c.row.statement.startsWith("お客様が探す条件を伝えた番は、探す約束を入れる") && !valueLikeIn(c.row.statement) && c.from === "本番の番");
  t("同じ場面の字なら同じ id（晩をまたいで同じ行）", sendAddCand(d, base).ok && (sendAddCand(d, base) as WriteCand).row.id === (c as WriteCand).row.id);
  const why = (x: WriteCand | WriteSkip) => (x.ok ? "書く" : x.why);
  t("1件だけの外れからは広げない", why(sendAddCand({ ...d, refs: ["turn:1"] }, base)) === "1件から広げない");
  t("候補の考えがある（直す）＝届ける仕事で書かない", why(sendAddCand({ ...d, act: "直す", candidates: ["ax:volume"] }, base)) === "届いていない");
  t("一手の違いが無い番は書かない", why(sendAddCand(d, { ...base, missing: [], extra: [] })) === "一手の違いが無い");
  t("前半で下書きより上がらない決まりは書かない", why(sendAddCand(d, { ...base, sceneTurns: [turn(1, P, P), turn(2, [], []), turn(3, P, []), turn(4, P, [])] })) === "前半で上がらない");
  t("後半で下書きより下がる決まりは書かない", why(sendAddCand(d, { ...base, sceneTurns: [turn(1, P, []), turn(2, P, []), turn(3, [], []), turn(4, [], [])] })) === "後半で下がる");
  t("後半の番が無い決まりは書かない", why(sendAddCand(d, { ...base, sceneTurns: [turn(1, P, [])] })) === "後半が無い");
  t("根拠の記録（番の記録）が無い決まりは書かない", why(sendAddCand(d, { ...base, recIds: [] })) === "根拠の記録が無い");
  // 要点の無い場面（AIX の場面・tpo 無し）は型の符号を言い分に出さない（確かめの問いで竹内さんが読む）
  const ax = sendAddCand({ ...d, group: "AIX:viewing_invite｜足りない pickup_promise｜余分 —" }, { ...base, scene: "AIX:viewing_invite", gist: null });
  t("AIX の場面の言い分はボタンの名前（AIX:… の符号なし）", ax.ok && ax.row.statement.startsWith("AIX【内覧日調整】の場面は、") && !/AIX:/.test(`${ax.row.name}${ax.row.statement}`), JSON.stringify(ax));
  t("場面の名前の字（返信は頭を外す・知らない AIX は符号の字のまま括弧に）", sceneFallbackJa("返信:質問") === "質問" && sceneFallbackJa("AIX:zz_unknown") === "AIX【zz_unknown】の場面" && sceneFallbackJa("") === "");
}

console.log("上限（1晩 5本・効く外れの多い型から）");
{
  const cand = (id: string, effects: number, at: string): WriteCand => ({ ok: true, act: "足す", from: "問い", row: { id } as WriteCand["row"], effects, at, refs: [`oq:${id}`], note: "" });
  const cs: Array<WriteCand | WriteSkip> = [cand("pr:a1", 1, "2027-01-01"), cand("pr:a2", 3, "2027-01-01"), cand("pr:a3", 2, "2027-01-02"), cand("pr:a4", 2, "2027-01-01"), cand("pr:a5", 1, "2027-01-02"),
    cand("pr:a6", 1, "2026-12-30"), cand("pr:a2", 1, "2027-01-03"), { ok: false, group: "g", why: "1件から広げない", refs: [] }];
  const p = writePlanOf(cs);
  t("上限は 5本", ST2_WRITE_MAX === 5 && p.write.length === 5);
  t("効く外れの多い順・同じ数は新しい答えから", p.write.map((c) => c.row.id).join() === "pr:a2,pr:a3,pr:a4,pr:a5,pr:a1", p.write.map((c) => c.row.id).join());
  const sk = skipCountsOf(p.skipped);
  t("溢れは 上限・同じ id の2つ目は もうある・門の訳も数える", sk["上限"] === 1 && sk["もうある"] === 1 && sk["1件から広げない"] === 1, JSON.stringify(sk));
  t("上限 0 は書かない", writePlanOf(cs, 0).write.length === 0);
}

console.log("使われた考え（はっきり使った物だけ）");
{
  const ids = ["ax:certainty", "ax:certainty_v2", "pr:q_00000001"];
  t("（id）の字: 頭あり・なしとも・表にある物だけ・重なりなし", parenThoughtIdsIn("軸: 名前（certainty_v2）｜原則: 名前（pr:q_00000001）（certainty_v2）（nothing）", ids).join() === "ax:certainty_v2,pr:q_00000001");
  const r: PredRowLite = { target_kind: "owner_question", target_ref: `oq:${U(9)}`, predicted_by: "oq.ai_verdict", verdict: "当たり", thought_ids: ["ax:certainty"], elements: { used: ["pr:q_00000001"] } };
  const qById = new Map<string, Pick<QuestionFull, "ai_verdict">>([[U(9), { ai_verdict: "予想: ア｜軸: （certainty_v2）｜原則: —｜自信: 中" }]]);
  const used = explicitUseIdsOf(r, qById, ids);
  t("thought_ids と問いの予想の（id）の字だけ（名前・決めで結んだ elements.used は数えない）", used.includes("ax:certainty") && used.includes("ax:certainty_v2") && !used.includes("pr:q_00000001"), JSON.stringify(used));
  t("もう確かめに出した考え（退いた問いは数えない）", [...askedThoughtIdsOf([{ ai_verdict: "予想: ア｜軸: —｜原則: x（q_00000001）｜自信: 中", status: "open" }, { ai_verdict: "予想: ア｜軸: （certainty_v2）｜原則: —｜自信: 中", status: "obsolete" }], ids)].join() === "pr:q_00000001");
}

console.log("行き先（確か・退く）");
{
  const at0 = "2027-01-02T16:00:00Z";
  const loop = (id: string, x: Partial<ThoughtFull> = {}): ThoughtFull => ({ id, kind: id.startsWith("ax:") ? "axis" : "principle", name: `名前 ${id}`, statement: "つくった言い分", when_yes: null, when_no: null, status: "hypothesis", version: 1, created_by: ST2_LOOP_CREATED_BY, created_at: at0, ...x });
  const seed: ThoughtFull = { ...loop("ax:certainty"), created_by: ST2_THOUGHT_CREATED_BY, created_at: "2026-12-24T00:00:00Z" };
  const seed2: ThoughtFull = { ...loop("ax:stage"), created_by: ST2_THOUGHT_CREATED_BY, created_at: "2026-12-24T00:00:00Z" };
  const thoughts = [seed, seed2, loop("pr:q_0000000a"), loop("ax:certainty_v2", { supersedes: "ax:certainty", version: 2 }), loop("pr:q_0000000c"), loop("pr:q_0000000d"), loop("pr:q_0000000f"),
    loop("pr:q_0000000e", { status: "confirmed" }), loop("pr:q_0000000g"), loop("pr:q_0000000h"), loop("pr:q_0000000i")];
  let n = 0;
  const pred = (ids: string[], verdict: "当たり" | "外れ", at: string, x: Partial<PredRowLite> = {}): PredRowLite => ({ target_kind: "owner_question", target_ref: `oq:${U(500 + ++n)}`, predicted_by: "oq.ai_verdict", predicted_at: at, verdict_at: at, verdict, thought_ids: ids, ...x });
  const vq: QuestionFull = { id: U(900), topic: ST2_VERIFY_TOPIC, answer: "ウ ちがう", status: "answered", ai_verdict: "予想: ア 合っている（このまま使う）｜軸: —｜原則: 名前（q_0000000d）｜自信: 中" };
  const vq2: QuestionFull = { id: U(901), topic: "統括役が付けた別の題", answer: "ウ", status: "answered", options: [...ST2_VERIFY_OPTIONS], ai_verdict: "予想: ア 合っている（このまま使う）｜軸: —｜原則: 名前（q_0000000h）｜自信: 中" };
  const preds: PredRowLite[] = [
    pred(["pr:q_0000000a"], "当たり", "2027-01-03T01:00:00Z"),
    pred(["ax:certainty_v2"], "当たり", "2027-01-03T01:00:00Z"),
    pred(["pr:q_0000000c"], "外れ", "2027-01-03T01:00:00Z"), pred(["pr:q_0000000c"], "外れ", "2027-01-04T01:00:00Z"),
    { target_kind: "owner_question", target_ref: `oq:${U(900)}`, predicted_by: "oq.ai_verdict", predicted_at: "2027-01-03T01:00:00Z", verdict_at: "2027-01-03T03:00:00Z", verdict: "外れ", thought_ids: [] },
    { target_kind: "owner_question", target_ref: `oq:${U(901)}`, predicted_by: "oq.ai_verdict", predicted_at: "2027-01-03T01:00:00Z", verdict_at: "2027-01-03T03:00:00Z", verdict: "外れ", thought_ids: [] },
    pred(["pr:q_0000000e"], "外れ", "2027-01-03T01:00:00Z"), pred(["pr:q_0000000e"], "外れ", "2027-01-04T01:00:00Z"),
    pred(["pr:q_0000000f"], "当たり", "2027-01-01T01:00:00Z"),
    pred([], "当たり", "2027-01-03T01:00:00Z", { elements: { used: ["pr:q_0000000g"] } }),
    pred(["pr:q_0000000i"], "外れ", "2027-01-03T01:00:00Z"),
    pred(["ax:stage"], "外れ", "2027-01-03T01:00:00Z"), pred(["ax:stage"], "外れ", "2027-01-04T01:00:00Z"),
    pred(["pr:q_0000000c"], "外れ", "2027-01-05T01:00:00Z", { verdict: null }),
  ];
  const life = lifecycleOf({ thoughts, preds, qs: [vq, vq2] });
  const to = (id: string) => life.changes.filter((c) => c.id === id).map((c) => `${c.to}:${c.by}`).join();
  t("仮が使われて当たった＝確か（rule:st2_used_hit）", to("pr:q_0000000a") === `confirmed:${ST2_CONFIRM_RULE.usedHit}`, JSON.stringify(life.changes));
  t("直した版が確かになった＝元の版を退く（retired_by＝新しい版・元の文は残す）", to("ax:certainty_v2") === `confirmed:${ST2_CONFIRM_RULE.usedHit}` && to("ax:certainty") === "retired:ax:certainty_v2");
  t("使われて2回続けて外れた仮＝退く（採点の無い行は数えない）", to("pr:q_0000000c") === `retired:${ST2_RETIRE_RULE.usedMiss2}`);
  t("確かめの問いで竹内さんが「ちがう」＝1回でも退く（題が変わっても選択肢で分かる）", to("pr:q_0000000d") === `retired:${ST2_RETIRE_RULE.ownerNo}` && to("pr:q_0000000h") === `retired:${ST2_RETIRE_RULE.ownerNo}`);
  t("確かの考えの外れ2は変えない（統括役へ）", to("pr:q_0000000e") === "" && life.warns.some((w) => w.id === "pr:q_0000000e" && w.why === "確かの外れ2"));
  t("作る前の予想・名前で結んだ予想・外れ1回は動かさない", to("pr:q_0000000f") === "" && to("pr:q_0000000g") === "" && to("pr:q_0000000i") === "");
  t("種（輪の外の考え）は外れても動かさない", to("ax:stage") === "");
  t("確かめの問いの見分け（題・選択肢の字・物の選択肢）", isVerifyQuestion({ topic: ST2_VERIFY_TOPIC }) && isVerifyQuestion({ topic: "x", options: [{ label: ST2_VERIFY_OPTIONS[2] }] }) && !isVerifyQuestion({ topic: "x", options: ["ウ ほか"] }) && !isVerifyQuestion(null));
}

console.log("確かめの問い（毎日の4問のうち1問・取り込みでそのまま採点できる）");
{
  const at0 = "2027-01-02T16:00:00Z";
  const ax: ThoughtFull = { id: "ax:certainty_v2", kind: "axis", name: "こちらが確かに言えるか（直した版 v2）", statement: "つくった言い分", when_yes: null, when_no: "竹内さんの答えで分かった例外: 「つくった題」では竹内さんは「つくった答え」（問い 00000003）", status: "hypothesis", version: 2, supersedes: "ax:certainty", created_by: ST2_LOOP_CREATED_BY, created_at: at0, scenes: ["viewing"] };
  const pr: ThoughtFull = { id: "pr:q_00000001", kind: "principle", name: "つくった題", statement: "「つくった題」の番は、竹内さんの答えのとおりにする: つくった答え", when_yes: null, when_no: null, status: "hypothesis", version: 1, created_by: ST2_LOOP_CREATED_BY, created_at: "2027-01-02T15:00:00Z" };
  const seed: ThoughtFull = { id: "ax:stage", kind: "axis", name: "お客様の段", statement: "つくった", when_yes: null, when_no: null, status: "hypothesis", created_by: ST2_THOUGHT_CREATED_BY, created_at: "2026-12-24T00:00:00Z" };
  const eff: Record<string, string[]> = { "ax:certainty_v2": ["00000003", "00000004"], "pr:q_00000001": ["00000001"] };
  const v = verifyAskOf({ thoughts: [seed, pr, ax], asked: new Set(), effectsOf: (id) => eff[id] ?? [] })!;
  t("輪の仮のうち効く外れの多い物・種は出さない", v.candidates.join() === "ax:certainty_v2" && v.kind === "考えの確かめ" && v.topic === ST2_VERIFY_TOPIC, JSON.stringify(v));
  t("文は考えの名前・言い分・直した所・「この考えで合っていますか」（番の番号・会話の id・問いの id なし）", v.question.includes("こちらが確かに言えるか") && v.question.includes("直した所: 「つくった題」では竹内さんは「つくった答え」。") && v.question.endsWith("この考えで合っていますか？")
    && !/[0-9a-f]{8}-[0-9a-f]{4}/.test(v.question) && !v.question.includes("問い 0000") && v.turn === "", v.question);
  t("選択肢3つ・オススメなし・予想は ア（控え）", v.options.join() === ST2_VERIFY_OPTIONS.join() && v.recommended === null && v.predicted === ST2_VERIFY_OPTIONS[0]);
  const pv = parseVerdictText(v.ai_verdict);
  t("ai_verdict の形で読める・軸の考えは軸の欄に頭なしの（id）", !!pv && pv.axis.includes("（certainty_v2）") && pv.principle === "—" && pv.confidence === "中", v.ai_verdict);
  const v2 = verifyAskOf({ thoughts: [seed, pr, ax], asked: new Set(["ax:certainty_v2"]), effectsOf: (id) => eff[id] ?? [] })!;
  t("もう確かめに出した考えは出さない・原則の考えは原則の欄", v2.candidates.join() === "pr:q_00000001" && parseVerdictText(v2.ai_verdict)!.principle.includes("（q_00000001）") && parseVerdictText(v2.ai_verdict)!.axis === "—" && v2.question.includes("考えを足しました"));
  t("確かめる仮が無ければ問いは無い", verifyAskOf({ thoughts: [seed], asked: new Set() }) === null);
  // 問いに写して竹内さんが答えた後（取り込みと同じ関数）→ 行き先
  const live = [seed, pr, ax];
  const ask = (answer: string) => {
    const q: QuestionRowIn = { id: U(700), topic: ST2_VERIFY_TOPIC, question: v.question, recommended: null, status: "answered", answer, answered_at: "2027-01-03T03:00:00Z", kb_id: null, created_at: "2027-01-03T01:00:00Z", ai_verdict: v.ai_verdict, owner_verdict: null };
    const p = questionPrediction(q, { axes: new Set(live.filter((x) => x.id.startsWith("ax:")).map((x) => x.id.slice(3))), principles: new Set(live.filter((x) => x.id.startsWith("pr:")).map((x) => x.id.slice(3))), names: [], thoughts: live })!;
    return { p, life: lifecycleOf({ thoughts: live, preds: [p as unknown as PredRowLite], qs: [{ id: U(700), topic: ST2_VERIFY_TOPIC, answer, ai_verdict: v.ai_verdict, status: "answered", created_at: q.created_at }] }) };
  };
  const yes = ask("ア 合っている");
  t("「合っている」＝印で当たり・考えの id が thought_ids に・仮が確かへ", yes.p.verdict === "当たり" && yes.p.thought_ids.includes("ax:certainty_v2") && yes.life.changes.some((c) => c.id === "ax:certainty_v2" && c.to === "confirmed"), JSON.stringify(yes));
  t("確かになった版の元（種）が表に無い時は元を退かない（あれば退く）", !yes.life.changes.some((c) => c.id === "ax:certainty"));
  const no = ask("ウ ちがう");
  t("「ちがう」＝印で外れ・外れの考えに結ぶ・仮が退く", no.p.verdict === "外れ" && no.p.miss_thought_id === "ax:certainty_v2" && no.life.changes.some((c) => c.id === "ax:certainty_v2" && c.to === "retired" && c.by === ST2_RETIRE_RULE.ownerNo), JSON.stringify(no.life));
  const part = ask("イ 一部ちがう");
  t("「一部ちがう」＝外れの1回（すぐは退かない）", part.p.verdict === "外れ" && part.life.changes.length === 0);
}

console.log("台本（書く所の門）");
{
  const cli = readFileSync(join(__dirname, "..", "..", "st2-loop.ts"), "utf8");
  t("考えの表は --write・予想のスイッチ・ST2_THOUGHT_WRITE の3つがそろう時だけ書く", cli.includes("const writeOn = wantWrite && predictOn && thoughtWriteOn()") && /ST2_THOUGHT_WRITE/.test(cli));
  t("足す行は ignoreDuplicates（種も前の晩の行も上書きしない）", /from\("takeuchi_thoughts"\)\.upsert\([^;]*ignoreDuplicates: true/.test(cli));
  t("確かにするのは輪の仮だけ（created_by と status で絞る）・退くのは退いていない行だけ", cli.includes('.eq("created_by", SOURCE).eq("status", "hypothesis")') && cli.includes('.is("retired_by", null)'));
  t("hit_n・miss_n（試験の列）と embedding は書かない", !/hit_n|miss_n|embedding/.test(cli.replace(/^\s*\/\/.*$/gm, "")));
  const lib = readFileSync(join(__dirname, "..", "st2-thought-write.ts"), "utf8");
  t("書く道の lib は DB・LLM を import しない", !/supabase|openai|deepseek|anthropic|fetch\(/.test(lib.replace(/^\s*\/\/.*$/gm, "")));
}

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
