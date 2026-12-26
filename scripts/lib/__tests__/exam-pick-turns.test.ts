// scripts/lib/__tests__/exam-pick-turns.test.ts — 新しく足す問題を竹内さんの全部の番から選ぶ部品（scripts/lib/exam-pick-turns.ts）と台本の形（scripts/exam-pick-turns.ts）
//   実行: npx tsx scripts/lib/__tests__/exam-pick-turns.test.ts（全部通れば exit 0）
// 2026-12-26 作業員W2（台帳 #1835 ②・KB 2c377b1d）。会話の id・時刻は作った物（本番の値は使わない）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  EXISTING_WINDOW_MS, PICK_DEFAULT_DECISION, PICK_N_MAX, PICK_SKIP, PICK_TYPE, acceptOfAct, custAtApproxMs, decisionArgOf, parsePickTurnLines, parseSeeds,
  pickOrder, pickSkipOf, specOfPick, specProblemOf, type PickCand, type PickGate, type PickTurn,
} from "../exam-pick-turns";
import { groupOfConv } from "../fit-loop";
import { MOVE_RE, QUOTE_MAX, checkProblemDecisions } from "../exam-problem-decisions";
import { solveKeyOf } from "../full-record-solve";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; } catch (e) { fail++; console.error(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`); } };

/** 組（fit／hold）が決まった頭8字を作る（fit-loop の線は会話の hash で決まる） */
const convOfGroup = (g: "fit" | "hold", skip = 0): string => {
  let seen = 0;
  for (let i = 1; i < 100_000; i++) { const c = i.toString(16).padStart(8, "0"); if (groupOfConv(c) === g && seen++ >= skip) return c; }
  throw new Error("組の会話が作れない");
};
const F1 = convOfGroup("fit"), F2 = convOfGroup("fit", 1), F3 = convOfGroup("fit", 2), H1 = convOfGroup("hold");
const full = (c8: string) => `${c8}-0000-4000-8000-000000000001`;
const turn = (o: Partial<PickTurn> = {}): PickTurn => ({ conv: F1, at: "2026-10-01T03:00:00.000+00:00", quietH: 0.5, scope: "in", status: "作り直せる（材料そろう）", scene: "cost", act: "reply:answer", joined: "first", routeType: "cost_question", station: "s1", ...o });
const gate = (o: Partial<PickGate> = {}): PickGate => ({ fullConvOf: (c) => full(c), isTest: () => false, existing: [], ...o });

t("表の行の読み: 選びに要る欄を残す・会話か時刻の無い行と崩れた行は数える", () => {
  const text = [
    JSON.stringify({ conv: F1, at: "2026-10-01T03:00:00+00:00", quietH: 1.2, scope: "in", status: "作り直せる（材料そろう）", scene: "cost", act: "reply:promise", joined: "first", routeType: "cost_question", station: "見積", burstText: "本文は読まない" }),
    JSON.stringify({ conv: F1, at: "bad" }), JSON.stringify({ at: "2026-10-01T03:00:00Z" }), "{broken", "",
  ].join("\n");
  const r = parsePickTurnLines(text);
  assert.equal(r.bad, 3);
  assert.equal(r.turns.length, 1);
  assert.deepEqual(r.turns[0], { conv: F1, at: "2026-10-01T03:00:00+00:00", quietH: 1.2, scope: "in", status: "作り直せる（材料そろう）", scene: "cost", act: "reply:promise", handInvite: null, joined: "first", routeType: "cost_question", station: "見積" });
  assert.ok(!("burstText" in r.turns[0]), "本文の欄は持たない");
});

t("正解の符号: AIX は族＋果たす約束・返信は約束＝2段／ほか＝返信・分からない一手は null・どれも決めの欄の一手の形", () => {
  assert.deepEqual(acceptOfAct("aix:property_check_result"), ["AIX:property_check_result", "2段:check"]);
  assert.deepEqual(acceptOfAct("aix:acknowledge_check"), ["AIX:property_check_result", "2段:check"]);
  assert.deepEqual(acceptOfAct("aix:property_send"), ["AIX:物件", "2段:pickup"]);
  assert.deepEqual(acceptOfAct("aix:property_recommendation"), ["AIX:物件", "2段:pickup"]);
  assert.deepEqual(acceptOfAct("aix:estimate_sheet"), ["AIX:estimate_sheet", "2段:estimate"]);
  assert.deepEqual(acceptOfAct("aix:viewing_invite"), ["AIX:viewing_invite"]);
  assert.deepEqual(acceptOfAct("reply:promise"), ["2段"]);
  for (const a of ["reply:answer", "reply:invite_viewing", "reply:wait", "reply:ask_schedule"]) assert.deepEqual(acceptOfAct(a), ["返信"], a);
  for (const a of ["aix:unknown", "", null, "aix", "reply:", "xyz:1"]) assert.equal(acceptOfAct(a as string | null), null, String(a));
  for (const a of ["aix:property_check_result", "aix:property_send", "aix:estimate_sheet", "aix:meeting_place", "aix:zenryoku_support", "reply:promise", "reply:answer"]) for (const c of acceptOfAct(a)!) assert.match(c, MOVE_RE, `${a} → ${c}`);
});

t("門: 順に1つ目の訳（申込以降 → 材料 → 続けての番 → 一手 → 会話 → テスト → 取っておいた組 → 場面 → 道の型 → もう試験にある → 近さ）", () => {
  assert.equal(pickSkipOf(turn(), gate()), null, "全部通る");
  assert.equal(pickSkipOf(turn({ scope: "post_apply", status: "対象外:申込以降", joined: "followup" }), gate()), PICK_SKIP.scope, "悪い所が3つでも最初の訳");
  assert.equal(pickSkipOf(turn({ scope: "timed_greeting" }), gate()), PICK_SKIP.scope);
  assert.equal(pickSkipOf(turn({ status: "穴:お客様の通が画像だけ（期限切れ・読みの文なし）" }), gate()), PICK_SKIP.status);
  assert.equal(pickSkipOf(turn({ joined: "followup" }), gate()), PICK_SKIP.joined);
  assert.equal(pickSkipOf(turn({ joined: "after_other" }), gate()), PICK_SKIP.joined);
  assert.equal(pickSkipOf(turn({ joined: null }), gate()), null, "古い行（joined の欄が無い）は最初の一手とみなす");
  assert.equal(pickSkipOf(turn({ act: "aix:unknown" }), gate()), PICK_SKIP.act);
  assert.equal(pickSkipOf(turn(), gate({ fullConvOf: () => null })), PICK_SKIP.conv, "頭8字が2つ以上");
  assert.equal(pickSkipOf(turn(), gate({ fullConvOf: () => undefined })), PICK_SKIP.conv, "会話が無い");
  assert.equal(pickSkipOf(turn(), gate({ isTest: () => true })), PICK_SKIP.test);
  assert.equal(pickSkipOf(turn({ conv: H1 }), gate()), PICK_SKIP.hold, "取っておいた組は問題にしない（#1682 と同じ線）");
  assert.equal(pickSkipOf(turn({ scene: "viewing" }), gate({ scenes: new Set(["cost"]) })), PICK_SKIP.scene);
  assert.equal(pickSkipOf(turn({ scene: null }), gate({ scenes: new Set(["なし"]) })), null, "場面の無い番は「なし」で選べる");
  assert.equal(pickSkipOf(turn({ routeType: "viewing_wish" }), gate({ routeTypes: new Set(["cost_question"]) })), PICK_SKIP.routeType);
});

t("もう試験にある: 同じ会話でお客様の時刻（at − quietH）が10分以内は外す・10分を超えれば通す・ほかの会話は通す", () => {
  const tt = turn({ at: "2026-10-01T03:30:00.000Z", quietH: 0.5 }); // お客様の時刻の見込み 03:00
  assert.equal(custAtApproxMs(tt), Date.parse("2026-10-01T03:00:00.000Z"));
  const ex = (at: string, conv = full(F1)) => gate({ existing: [{ conv, at }] });
  assert.equal(pickSkipOf(tt, ex("2026-10-01T03:09:59.000Z")), PICK_SKIP.existing);
  assert.equal(pickSkipOf(tt, ex("2026-10-01T02:50:01.000Z")), PICK_SKIP.existing);
  assert.equal(pickSkipOf(tt, ex(new Date(Date.parse("2026-10-01T03:00:00.000Z") + EXISTING_WINDOW_MS + 1000).toISOString())), null);
  assert.equal(pickSkipOf(tt, ex("2026-10-01T03:00:00.000Z", full(F2))), null);
});

t("近さで選ぶ時: 距離の無い番（表に無い・線の外）は外す", () => {
  const a = turn(), b = turn({ conv: F2 });
  const g = gate({ distanceOf: new Map([[solveKeyOf(a), 0.1]]) });
  assert.equal(pickSkipOf(a, g), null);
  assert.equal(pickSkipOf(b, g), PICK_SKIP.far);
});

const cand = (conv: string, at: string, o: Partial<PickCand> = {}): PickCand => { const tt = turn({ conv, at }); return { t: tt, key: solveKeyOf(tt), conv, at, scene: "cost", code: "reply:answer", distance: null, ...o }; };
t("並べ（近さ）: 近い順・同じ会話は1つまで→足りなければ緩める・同じ距離は鍵の順・同じ入力なら同じ答え", () => {
  const cs = [cand(F1, "2026-10-01T01:00:00Z", { distance: 0.05 }), cand(F1, "2026-10-02T01:00:00Z", { distance: 0.06 }), cand(F2, "2026-10-01T01:00:00Z", { distance: 0.2 }), cand(F3, "2026-10-01T01:00:00Z", { distance: 0.2 })];
  const p = pickOrder(cs, 3, 1);
  assert.deepEqual(p.map((x) => `${x.conv}|${x.distance}`), [`${F1}|0.05`, `${F2}|0.2`, `${F3}|0.2`], "同じ会話の2つ目は後ろ");
  assert.deepEqual(pickOrder(cs, 4, 1).map((x) => x.distance), [0.05, 0.2, 0.2, 0.06], "足りない時だけ同じ会話の2つ目");
  assert.deepEqual(pickOrder(cs, 4, 2).map((x) => x.distance), [0.05, 0.06, 0.2, 0.2], "上限2なら近い順のまま");
  assert.deepEqual(pickOrder([...cs].reverse(), 3, 1).map((x) => x.key), p.map((x) => x.key), "入力の順に依らない");
  assert.deepEqual(pickOrder(cs, 0, 1), []);
  assert.deepEqual(pickOrder([], 5, 1), []);
  assert.equal(pickOrder(cs, 99, 1).length, 4, "候補より多くは取らない");
});
t("並べ（近さ無し）: 場面を回す・場面の中は符号の列を多い順に回す（少なく取っても 返信 の列が残らない）・上限は PICK_N_MAX", () => {
  const cs = [cand(F1, "2026-10-01T01:00:00Z", { scene: "cost" }), cand(F2, "2026-10-01T02:00:00Z", { scene: "cost" }), cand(F3, "2026-10-01T03:00:00Z", { scene: "viewing" })];
  assert.deepEqual(pickOrder(cs, 2, 1).map((x) => x.scene).sort(), ["cost", "viewing"], "1つの場面に寄らない");
  // 12/26 の試し（場面 cost・5問）の悪い形: 名前の順で回すと AIX:* の列が先に並び、5問が全部 AIX になった
  let nextConv = 10; // 会話は全部ちがう（同じ会話の上限で列が飛ばないように）
  const lane = (code: string, k: number) => Array.from({ length: k }, (_, i) => cand(convOfGroup("fit", nextConv++), `2026-10-0${1 + (i % 9)}T01:00:00Z`, { code }));
  const mix = [...lane("AIX:application_push", 1), ...lane("AIX:estimate_sheet", 2), ...lane("AIX:viewing_invite", 1), ...lane("AIX:物件", 3), ...lane("返信", 6), ...lane("2段", 4)];
  const p5 = pickOrder(mix, 5, 1).map((x) => x.code);
  assert.deepEqual(p5.slice(0, 3), ["返信", "2段", "AIX:物件"], "多い列から1つずつ");
  assert.ok(p5.includes("返信") && p5.includes("2段"), "返信と約束が入る");
  assert.deepEqual(pickOrder([...mix].reverse(), 5, 1).map((x) => x.key), pickOrder(mix, 5, 1).map((x) => x.key), "入力の順に依らない");
  const many = Array.from({ length: PICK_N_MAX + 50 }, (_, i) => cand(convOfGroup("fit", i), "2026-10-01T01:00:00Z"));
  assert.equal(pickOrder(many, PICK_N_MAX + 50, 1).length, PICK_N_MAX);
});

t("決めの欄の引数: 既定は 2c377b1d・形の悪い物は訳", () => {
  assert.deepEqual(decisionArgOf(""), { ...PICK_DEFAULT_DECISION });
  assert.deepEqual(decisionArgOf("ABCDEF12|竹内さんの決めの言葉"), { kb: "abcdef12", quote: "竹内さんの決めの言葉" });
  assert.ok("why" in decisionArgOf("abc|言葉"));
  assert.ok("why" in decisionArgOf("abcdef12"));
  assert.ok("why" in decisionArgOf("abcdef12|  "));
  assert.ok("why" in decisionArgOf(`abcdef12|${"あ".repeat(QUOTE_MAX + 1)}`));
  assert.ok(PICK_DEFAULT_DECISION.quote.length <= QUOTE_MAX);
});

t("足す形: 正解は竹内さんの一手・言ってはいけない側は空・回す所 brain・決めの欄は正解の1つ目を許す（決めの門の形を通る）・本文を持たない", () => {
  const c = cand(F1, "2026-10-01T03:30:00.000Z", { distance: 0.12, t: turn({ conv: F1, at: "2026-10-01T03:30:00.000Z", act: "aix:property_check_result", actOrig: "reply:promise" }) });
  const s = specOfPick(c, { fullConv: full(F1), custAt: "2026-10-01T03:00:00.000Z", tag: "近さの試し", decision: PICK_DEFAULT_DECISION, seed: "q123" });
  assert.equal(s.type, PICK_TYPE);
  assert.deepEqual(s.accept, ["AIX:property_check_result", "2段:check"]);
  assert.deepEqual(s.mustNot, []);
  assert.equal(s.stage, "brain");
  assert.equal(s.conv, full(F1));
  assert.equal(s.at, "2026-10-01T03:00:00.000Z");
  assert.deepEqual(s.decisions, [{ kb: "2c377b1d", move: "AIX:property_check_result", polarity: "allow", quote: PICK_DEFAULT_DECISION.quote }]);
  assert.ok(s.tags!.includes("表から:近さの試し") && s.tags!.includes("書き手:竹内さん") && s.tags!.includes("今のボタンで読んだ") && s.tags!.includes("場面:cost"));
  assert.match(s.why, /近さ 0\.88（種 q123）/);
  assert.match(s.why, /元 reply:promise・今のボタンで読んだ #1826/);
  assert.equal(checkProblemDecisions(s as never).ok, true);
  assert.equal(specProblemOf(s, "2026-10-01T03:30:00.000Z"), null);
  assert.match(specProblemOf(s, "2026-10-01T02:59:00.000Z")!, /お客様の時刻が竹内さんの送信より後/, "悪い入力: お客様の時刻が送信より後");
  assert.match(specProblemOf({ ...s, accept: [] }, "2026-10-01T03:30:00.000Z")!, /正解/, "悪い入力: 正解が無い");
  assert.match(specProblemOf({ ...s, decisions: [{ ...s.decisions![0], move: "AIX:viewing_invite" }] }, "2026-10-01T03:30:00.000Z")!, /決めの欄/, "悪い入力: 決めの一手が正解に無い");
});

t("種の読み: q<番号>・msg:<送信の id>・ほかは読めない物として返す", () => {
  const r = parseSeeds(" q123 , msg:AAAAAAAA-0000-4000-8000-000000000001,x9, q12345,");
  assert.deepEqual(r.seeds, [{ kind: "q", id: "q123" }, { kind: "msg", key: "msg:aaaaaaaa-0000-4000-8000-000000000001" }]);
  assert.deepEqual(r.bad, ["x9", "q12345"]);
});

t("台本の形: LLM と埋め込みを呼ばない・spec と problems を書かない・本番と同じ RPC・会話の id を出さない・読みは頁か1通だけ", () => {
  const src = readFileSync(join(process.cwd(), "scripts/exam-pick-turns.ts"), "utf8");
  assert.doesNotMatch(src, /generateEmbedding|embeddings|anthropic|openai|deepseek|llm-test-harness/i, "LLM・埋め込みを呼ばない");
  assert.deepEqual(src.match(/writeFileSync\([^,]*,/g), ["writeFileSync(file,"], "書くのは足す形の1つだけ（spec・problems は書かない＝足すのは brain-exam-add --add-batch）");
  assert.match(src, /sb\.rpc\("match_conductor_focus"/);
  assert.match(src, /p_writer: "takeuchi"/);
  assert.match(src, /p_before: FAR_FUTURE/);
  const limits = src.match(/\.limit\(\d+\)/g) ?? [];
  assert.deepEqual(limits, [".limit(1)"], "切り捨ての読みはしない（1通だけの読みの1か所）");
  assert.match(src, /\.limit\(1\)\.maybeSingle\(\)/);
  assert.match(src, /fetchAllRows<\{ id: string \}>\(\(a, b\) => sb\.from\("conversations"\)/, "会話の id は頁で全部");
  assert.doesNotMatch(src, /console\.log\([^)]*(conversation_id|fullConv|full\b)/, "会話の id を出さない");
  assert.match(src, /Math\.min\(PICK_N_MAX/, "数の上限");
  // 足す入口の下見: 既定 on・addBatch と同じ門の順（決め → 作戦 → もう入っている → buildProblem）＋伏せた後の個人の値・brain-exam-add は値の import をしない（読み込みで台本が走らないように動的に）
  assert.match(src, /const check = !argv\.includes\("--no-check"\)/);
  assert.match(src, /decisionGateRefusal[\s\S]*strategyGateRefusal[\s\S]*もう入っている[\s\S]*buildProblem\(\{ \.\.\.s, id: "q000" \}[\s\S]*problemPiiLeft/, "門の順");
  assert.match(src, /await import\("\.\/brain-exam-add"\)/);
  assert.doesNotMatch(src, /^import \{[^}]*\} from "\.\/brain-exam-add"/m, "値の import をしない");
});

console.log(`exam-pick-turns: PASS ${pass} / FAIL ${fail}`);
if (fail) process.exit(1);
