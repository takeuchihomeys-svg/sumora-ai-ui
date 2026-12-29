// npx tsx app/lib/__tests__/brain-read-first.test.ts
// 2026-12-29 作業員W1（台帳 #2064 案2・BRAIN_READ_FIRST 既定 off）: ブレインを2回呼ぶ入れ物（② 読む→③〜⑤ の数→一手）。作り文だけ（お客様の文は入れない）。
//   構造を見る: off と2回目以降は今と同じ送る文（同じ配列・同じ見出し）／on の1回目は地図の行を外して ② の頼みを最後に・2回目は同じ頭＋② の読み＋③〜⑤ の数＋一手の頼み／
//   分かれ道「1回目が使えたか」の全部の枝（時間切れ・落ちた・JSON 崩れ・読みの欄が無い・地図の行が見つからない・層・申込以降・地図が空）が今の1回に合流／
//   2回目の JSON 崩れは答えのまま返して取り直しの道へ／2回目が落ちたら投げる／読みの欄は1回目・決める欄は2回目／駅が食い違う番は両方を見せる／
//   手の順は ENTRY_ORDER から読む（配列が崩れたら使わない）／brain-core は callBrain の式だけ（送る文の形を固定）
// 2026-12-29 17時台 作業員W1（統括役の頼み 2つ）: ① 配列は entry-order.ts（ブレインの入口から linkage-map.ts に届かない・entry-order.ts は何も読まない・連携の地図は同じ物を出し直す）
//   ② 判断の記録の1語 rfs（印|② の読みの駅|決まりの駅）は on の脚の全部の枝で flow_marks に書き、off は書かない・toFreshDigest が digest.rfs に写す
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  READ_FIRST_READ_MS, READ_SUB_FIELDS, READ_TOP_FIELDS, brainReadFirstCaller, decideTaskText, mergeReadFirst, parseBrainJsonObject, readFirstOn, readFirstStepsOf,
  readFirstDigestOf, readStationOf, readTaskText, sumUsage, withoutRouteText, type ReadFirstRecord, type ReadFirstTurn,
} from "../brain-read-first";
import { ENTRY_ORDER, ENTRY_INDICATORS, type EntryStep } from "../entry-order";
import * as linkageMap from "../linkage-map";
import { toFreshDigest } from "../brain-layers";
import { ROUTE_NODES } from "../apply-route-map";

let n = 0;
const ok = (name: string, f: () => void | Promise<void>) => Promise.resolve(f()).then(() => { n++; }, (e) => { console.error(`✗ ${name}`); throw e; });

type B = { type: "text"; text: string; cache_control?: { type: "ephemeral" } };
type Msg = { content: Array<{ type: string; text?: string }>; usage: Record<string, number>; stop_reason: string; model: string };
const ROUTE = "\n【申込までの地図（決定論の位置・材料）】本線: 問い合わせ→［内覧調整］\n今どこ: 内覧調整\n申込へ向けた次の一手の候補: 日時を決める（合う AIX: viewing_invite）\n※位置は網。";
const mask = (s: string) => s.replace(/山田/g, "〇〇");
const blocks = (): B[] => [
  { type: "text", text: "会話の塊（作り文）", cache_control: { type: "ephemeral" } },
  { type: "text", text: `材料の頭（作り文）${ROUTE}\n材料の尻（作り文）` },
];
const msg = (text: string, u: Partial<Msg["usage"]> = {}): Msg => ({ content: [{ type: "text", text }], usage: { input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 50, ...u }, stop_reason: "end_turn", model: "m" });
const READ = { read_station: "viewing_arrange", read_station_why: "内覧の日を相談中", checkpoint_stage: "viewing", customer_intent: "decision", latent_intent: null, customer_questions: ["何時から？"], engagement_stance: null, ai_summary_json: { emotion: "前向き", purchase_signal_level: "strong", urgency: "今月中" } };
const DECIDE = { action: "内覧日の確定", reason: "日程の相談", aix: "viewing_invite", reply_direction: "内覧日を確定する", checkpoint_stage: "proposing", customer_intent: "question", ai_summary_json: { situation: "内覧の日程調整中", emotion: "不安", next_action: "日時を伺う" }, read_station: "pickup" };
const HEAD = { "x-sumora-llm-action": "brain_fresh" };

type Call = { content: B[]; headers: Record<string, string> };
function rig(o: { on?: boolean; turn?: Partial<ReadFirstTurn>; replies?: Array<Msg | Error | "hang">; content?: () => B[]; readMs?: number }) {
  const calls: Call[] = [];
  const recs: ReadFirstRecord[] = [];
  const marks: Record<string, number> = {};
  const flow: Record<string, string | undefined> = {};
  const replies = [...(o.replies ?? [])];
  const base = o.content ?? (() => { const b = blocks(); return () => b; })();
  const turn: ReadFirstTurn = { fresh: true, postApply: false, route: ROUTE, mask, ruleNode: "viewing_arrange", customerText: "作り文の問い", conversationId: "conv-test", marks, flow, ...o.turn };
  const call = brainReadFirstCaller<B, Msg>({
    send: (content, headers) => { calls.push({ content, headers }); const r = replies.shift() ?? msg(JSON.stringify(DECIDE)); return r === "hang" ? new Promise<Msg>(() => {}) : r instanceof Error ? Promise.reject(r) : Promise.resolve(r); },
    content: base, headers: HEAD, turn: () => turn,
  }, { on: () => o.on ?? true, readMs: o.readMs ?? 50, log: (r) => recs.push({ ...r }), reads: async () => ({ stationExpect: null, mapTree: null }) });
  return { call, calls, recs, marks, flow, base };
}
const textOf = (m: Msg) => m.content.find((c) => c.type === "text")?.text ?? "";

async function main() {
  await ok("手の順は ENTRY_ORDER から（② の読み・③〜⑤ の指標・一手）", () => {
    const s = readFirstStepsOf();
    assert.ok(s);
    assert.equal(s!.read.id, "brain_read");
    assert.deepEqual(s!.marks.map((m) => m.id), [...ENTRY_INDICATORS]);
    assert.equal(s!.act.id, "act");
    // 配列が崩れたら使わない（今の1回）: 指標が ② より前・② が無い・一手が ② より前
    const mv = (xs: EntryStep[], from: number, to: number) => { const a = [...xs]; const [x] = a.splice(from, 1); a.splice(to, 0, x); return a; };
    const ri = ENTRY_ORDER.findIndex((x) => x.stage === "read");
    const mi = ENTRY_ORDER.findIndex((x) => x.id === ENTRY_INDICATORS[0]);
    assert.equal(readFirstStepsOf(mv([...ENTRY_ORDER], mi, ri)), null, "指標が ② より前");
    assert.equal(readFirstStepsOf(ENTRY_ORDER.filter((x) => x.stage !== "read")), null, "② が無い");
    assert.equal(readFirstStepsOf(mv([...ENTRY_ORDER], ENTRY_ORDER.findIndex((x) => x.id === "act"), ri)), null, "一手が ② より前");
    assert.equal(readFirstStepsOf(ENTRY_ORDER, []), null, "指標が無い");
  });

  await ok("1回目の頼みは ENTRY_ORDER の順と ② の手の名を読む・地図の行を含まない・読みの欄と駅の一覧", () => {
    const s = readFirstStepsOf()!;
    const t = readTaskText(s);
    assert.ok(t.includes(ENTRY_ORDER.map((x) => `${x.no} ${x.label}`).join(" → ")), "順は配列のまま");
    assert.ok(t.startsWith(`【いまの手: ${s.read.no} ${s.read.label}】`));
    for (const k of [...READ_TOP_FIELDS, ...READ_SUB_FIELDS, "read_station"]) assert.ok(t.includes(`"${k}"`), k);
    for (const k of ["action", "aix", "reply_direction"]) assert.ok(!t.includes(`"${k}"`), `決める欄 ${k} は頼まない`);
    for (const id of Object.keys(ROUTE_NODES)) assert.ok(t.includes(`${id}（`), id);
    assert.ok(!t.includes("申込までの地図"));
  });

  await ok("off は今と同じ送る文（同じ配列・同じ見出し・1回だけ）", async () => {
    const r = rig({ on: false, replies: [msg("{}")] });
    const out = await r.call();
    assert.equal(r.calls.length, 1);
    assert.equal(r.calls[0].content, r.base(), "同じ配列（作り直さない）");
    assert.equal(r.calls[0].headers, HEAD, "既定の見出し");
    assert.equal(textOf(out), "{}");
    assert.deepEqual(r.marks, {}, "off は印を付けない");
    assert.deepEqual(r.flow, {}, "off は判断の記録の1語も書かない（flow_marks・digest は今と同じ）");
    assert.equal(r.recs.length, 0);
    const h2 = { a: "b" };
    await r.call(h2);
    assert.equal(r.calls[1].headers, h2, "渡した見出しはそのまま");
  });

  await ok("on: 1回目は地図の行を外して ② の頼みを最後に・2回目は同じ頭＋② の読み＋③〜⑤ の数＋一手の頼み", async () => {
    const r = rig({ replies: [msg(JSON.stringify(READ), { output_tokens: 20 }), msg(JSON.stringify(DECIDE), { output_tokens: 30, cache_read_input_tokens: 90 })] });
    const out = await r.call();
    assert.equal(r.calls.length, 2);
    const [c1, c2] = r.calls;
    assert.equal(c1.headers, HEAD); assert.equal(c2.headers, HEAD);
    // 同じ頭（キャッシュの範囲）: 最後のブロックの手前まで同じ・地図の行は外れている
    assert.deepEqual(c1.content.slice(0, -1), c2.content.slice(0, -1));
    assert.equal(c1.content.length, r.base().length + 1);
    assert.ok(!c1.content.slice(0, -1).some((b) => b.text.includes("申込までの地図")), "1回目の頭に地図の行が無い");
    assert.equal(c1.content[1].text, "材料の頭（作り文）\n材料の尻（作り文）");
    assert.deepEqual(c1.content[0], r.base()[0], "ほかのブロックはそのまま（区切りも）");
    const t1 = c1.content[c1.content.length - 1].text, t2 = c2.content[c2.content.length - 1].text;
    assert.ok(t1.startsWith("【いまの手: ② "));
    assert.ok(t2.includes("＝1回目の答え（このまま使う）】") && t2.includes('"checkpoint_stage":"viewing"'));
    assert.ok(t2.includes(`（決まりの駅「${ROUTE_NODES.viewing_arrange.name}」で引いた地図の行）${ROUTE}`), "③〜⑤ は今の地図の行のまま");
    assert.ok(!t2.includes("② の読みの駅で引いた位置"), "駅が同じ番は1つだけ");
    assert.ok(t2.includes("【いまの手: 一手（"));
    // 答え: 読みの欄は1回目・決める欄は2回目・駅の欄は入れない・usage は和
    const j = JSON.parse(textOf(out));
    assert.equal(j.checkpoint_stage, "viewing"); assert.equal(j.customer_intent, "decision"); assert.deepEqual(j.customer_questions, ["何時から？"]);
    assert.equal(j.aix, "viewing_invite"); assert.equal(j.reply_direction, "内覧日を確定する");
    assert.equal(j.read_station, undefined); assert.equal(j.read_station_why, undefined);
    assert.deepEqual(j.ai_summary_json, { situation: "内覧の日程調整中", emotion: "前向き", next_action: "日時を伺う", purchase_signal_level: "strong", urgency: "今月中" });
    assert.deepEqual(out.usage, { input_tokens: 200, output_tokens: 50, cache_read_input_tokens: 140 });
    assert.equal(out.stop_reason, "end_turn");
    assert.equal(r.marks.read_first, 1);
    assert.equal(r.flow.rfs, "1|viewing_arrange|viewing_arrange", "判断の記録の1語: 印|② の読みの駅|決まりの駅");
    assert.deepEqual(Object.keys(r.flow), ["rfs"], "flow_marks に書くのは rfs だけ");
    assert.equal(r.recs.length, 1);
    assert.deepEqual({ ...r.recs[0], ms1: 0, ms2: 0 }, { tag: "brain:read-first", v: "rf1", conversationId: "conv-test", ran: true, why: null, ms1: 0, ms2: 0, station: "viewing_arrange", rule: "viewing_arrange", diff: false, alt: false });
    // 2回目以降の呼び出し（取り直し等）は今の1回の形
    await r.call();
    assert.equal(r.calls.length, 3);
    assert.equal(r.calls[2].content, r.base());
  });

  await ok("on: ② の読みの駅が決まりの駅と違う番は両方を見せる（読みの駅でも今の地図の行の作りで引く）", async () => {
    const r = rig({ replies: [msg(JSON.stringify({ ...READ, read_station: "interested" })), msg(JSON.stringify(DECIDE))] });
    await r.call();
    const t2 = r.calls[1].content[r.calls[1].content.length - 1].text;
    assert.ok(t2.includes(`（決まりの駅「${ROUTE_NODES.viewing_arrange.name}」で引いた地図の行）${ROUTE}`));
    assert.ok(t2.includes(`② の読みの駅「${ROUTE_NODES.interested.name}」は決まりの駅と違う＝両方を並べる`));
    assert.ok(t2.includes("【申込までの地図（② の読みの駅で引いた位置・材料）】"), "見出しを替える");
    assert.ok(t2.includes(`今どこ: ${ROUTE_NODES.interested.name}`));
    assert.ok(t2.includes(ROUTE_NODES.interested.next.label), "読みの駅の次の一手の候補（今の地図の行と同じ作り）");
    assert.equal(r.marks.read_first, 3);
    assert.equal(r.flow.rfs, "3|interested|viewing_arrange", "読みの駅と決まりの駅を並べて残す");
    assert.equal(r.recs[0].diff, true); assert.equal(r.recs[0].alt, true); assert.equal(r.recs[0].station, "interested");
  });

  await ok("on: 1回目が使えない枝は全部今の1回に合流（off と同じ送る文・印 2・訳を残す）", async () => {
    const cases: Array<{ why: string; replies: Array<Msg | Error | "hang">; turn?: Partial<ReadFirstTurn>; calls: number }> = [
      { why: "read_timeout", replies: ["hang"], calls: 2 },
      { why: "read_error", replies: [new Error("x")], calls: 2 },
      { why: "read_json", replies: [msg("読めない文")], calls: 2 },
      { why: "read_json", replies: [msg(JSON.stringify({ customer_intent: "question" }))], calls: 2 },
      { why: "layer", replies: [], turn: { fresh: false }, calls: 1 },
      { why: "post_apply", replies: [], turn: { postApply: true }, calls: 1 },
      { why: "no_route", replies: [], turn: { route: "  " }, calls: 1 },
      { why: "route_not_found", replies: [], turn: { route: "\n【申込までの地図（決定論の位置・材料）】別の文" }, calls: 1 },
    ];
    for (const c of cases) {
      const r = rig({ replies: [...c.replies, msg('{"aix":null}')], turn: c.turn });
      const out = await r.call();
      assert.equal(r.calls.length, c.calls, c.why);
      assert.equal(r.calls[r.calls.length - 1].content, r.base(), `${c.why}: 最後は今の1回（同じ配列）`);
      assert.equal(r.calls[r.calls.length - 1].headers, HEAD);
      assert.equal(textOf(out), '{"aix":null}', c.why);
      assert.equal(r.marks.read_first, 2, c.why);
      assert.equal(r.flow.rfs, `2:${c.why}|-|viewing_arrange`, `${c.why}: 合流した番も訳と決まりの駅を残す`);
      assert.equal(r.recs[0].why, c.why);
      assert.equal(r.recs[0].ran, false);
    }
  });

  await ok("on: 1回目の時間切れは READ_FIRST_READ_MS（既定 20秒）で打ち切る", () => {
    assert.equal(READ_FIRST_READ_MS, 20_000);
  });

  await ok("on: 2回目の JSON 崩れは答えのまま返す（usage は和）→ brain-core の取り直しは今の1回の形", async () => {
    const r = rig({ replies: [msg(JSON.stringify(READ)), msg("崩れた答え", { output_tokens: 7 }), msg('{"aix":"x"}')] });
    const out = await r.call();
    assert.equal(textOf(out), "崩れた答え");
    assert.equal(out.usage.output_tokens, 17);
    assert.equal(r.marks.read_first, 2);
    assert.equal(r.recs[0].why, "decide_json");
    assert.equal(r.flow.rfs, "2:decide_json|viewing_arrange|viewing_arrange", "2回目が崩れた番も読みの駅は残す");
    const retry = await r.call();
    assert.equal(r.calls.length, 3);
    assert.equal(r.calls[2].content, r.base());
    assert.equal(textOf(retry), '{"aix":"x"}');
  });

  await ok("on: 2回目が落ちたら投げる（今の1回が落ちた時と同じ）", async () => {
    const r = rig({ replies: [msg(JSON.stringify(READ)), new Error("落ちた")] });
    await assert.rejects(() => r.call(), /落ちた/);
    assert.equal(r.calls.length, 2);
  });

  await ok("地図の行を外す: 伏せた形→元の形の順・最初の1か所だけ・ほかのブロックは同じ", () => {
    const b: B[] = [{ type: "text", text: "A〇〇X" }, { type: "text", text: "B山田X〇〇X" }];
    const r1 = withoutRouteText(b, "山田X", mask);
    assert.equal(r1.cut, "〇〇X");
    assert.deepEqual(r1.blocks.map((x) => x.text), ["A", "B山田X〇〇X"]);
    assert.equal(r1.blocks[1], b[1], "触らないブロックは同じ物");
    const r2 = withoutRouteText([{ type: "text", text: "山田X" }], "山田X", (s) => s);
    assert.equal(r2.cut, "山田X"); assert.equal(r2.blocks[0].text, "");
    assert.equal(withoutRouteText(b, "無い", mask).cut, null);
    assert.equal(withoutRouteText(b, " ", mask).cut, null);
    const r3 = withoutRouteText([{ type: "text", text: "a$&b" }], "$&", (s) => s);
    assert.equal(r3.blocks[0].text, "ab", "置き換えの $ を読まない");
  });

  await ok("読みと決めの合わせ: 読みの欄だけ1回目・ai_summary_json は中の読みの欄だけ・無い欄は2回目のまま", () => {
    const m = mergeReadFirst({ checkpoint_stage: null, emotion_extra: 1 }, { checkpoint_stage: "hearing", aix: "a", ai_summary_json: { emotion: "x" } });
    assert.deepEqual(m, { checkpoint_stage: null, aix: "a", ai_summary_json: { emotion: "x" } }, "null の読みも1回目（読んだ結果）・読みの欄でない物は入れない");
    const m2 = mergeReadFirst({ ai_summary_json: { emotion: "y", situation: "読みでない" } }, { ai_summary_json: "壊れ" });
    assert.deepEqual(m2.ai_summary_json, { emotion: "y" });
  });

  await ok("駅の読み・JSON の読み・usage の和・2回目の頼みの欄", () => {
    assert.equal(readStationOf({ read_station: " pickup " }), "pickup");
    assert.equal(readStationOf({ read_station: "toString" }), null);
    assert.equal(readStationOf({ read_station: "condition_change" }), null, "分かれ道は v1 では読まない");
    assert.equal(readStationOf(null), null);
    assert.deepEqual(parseBrainJsonObject('前 {"a": "改\n行"} 後'), { a: "改\n行" });
    assert.equal(parseBrainJsonObject("[1]"), null);
    assert.deepEqual(sumUsage({ a: 1, b: { x: 1 } }, { a: 2, c: 3, b: { y: 2 } }), { a: 3, c: 3, b: { y: 2 } });
    const s = readFirstStepsOf()!;
    const t = decideTaskText(s, { ...READ, action: "読みの答えに混ざった決め" }, ROUTE, null, null);
    assert.ok(!t.includes("読みの答えに混ざった決め"), "1回目の答えは読みの欄だけ見せる");
    assert.ok(t.includes("（決まりの駅で引いた地図の行）"));
    for (const m of s.marks) assert.ok(t.includes(m.label), m.id);
  });

  await ok("判断の記録の1語 rfs: 形（印|読み|決まり・無い駅は -）と toFreshDigest が digest.rfs に写す（無い番は欄なし）", () => {
    assert.equal(readFirstDigestOf(1, null, "pickup", "pickup"), "1|pickup|pickup");
    assert.equal(readFirstDigestOf(3, null, "interested", "viewing_arrange"), "3|interested|viewing_arrange");
    assert.equal(readFirstDigestOf(2, "layer", null, null), "2:layer|-|-");
    assert.equal(readFirstDigestOf(2, null, null, ""), "2|-|-");
    assert.equal(readFirstDigestOf(1, null, null, "pickup"), "1|-|pickup", "読みの駅が無い（null・駅の一覧の外）番は -");
    assert.ok(readFirstDigestOf(2, "x".repeat(80), "a", "b").length <= 60, "60字まで");
    const dg = toFreshDigest({ flow_marks: { rfs: "3|interested|viewing_arrange", sxt: "c|1" } }, null) as Record<string, unknown>;
    assert.equal(dg.rfs, "3|interested|viewing_arrange");
    assert.equal(dg.sxt, "c|1", "ほかの flow_marks の欄はそのまま");
    assert.equal("rfs" in (toFreshDigest({ flow_marks: { sxt: "c|1" } }, null) as Record<string, unknown>), false, "rfs の無い番（off）は欄なし");
    assert.equal("rfs" in (toFreshDigest({}, null) as Record<string, unknown>), false);
  });

  await ok("配列は entry-order.ts: 連携の地図は同じ物を出し直す・ブレインの入口から linkage-map.ts に届かない（型だけの取り込みも辿る線で）・entry-order.ts は何も読まない", async () => {
    assert.equal(linkageMap.ENTRY_ORDER, ENTRY_ORDER, "連携の地図の ENTRY_ORDER は同じ物（今の読み手はそのまま）");
    assert.equal(linkageMap.ENTRY_INDICATORS, ENTRY_INDICATORS);
    assert.deepEqual(linkageMap.entryOrderProblems(ENTRY_ORDER), [], "連携の地図の点検は分けた配列でも通る");
    const { reach, workingFiles, importSpecs, BRAIN_ENTRIES } = await import("../../../scripts/lib/exam-scope");
    const files = workingFiles(join(__dirname, "..", "..", ".."));
    const got = reach(BRAIN_ENTRIES, files);
    assert.ok(got.has("app/lib/brain-read-first.ts") && got.has("app/lib/entry-order.ts"), "ブレインの道に入れ物と配列がある");
    assert.equal(got.has("app/lib/linkage-map.ts"), false, "ブレインの入口から linkage-map.ts に届かない");
    assert.deepEqual(importSpecs(files.get("app/lib/entry-order.ts") ?? "x"), [], "entry-order.ts は何も読まない（型だけの取り込みも無い）");
    // 自己点検: 線は型だけの取り込みと出し直しも辿る＝型だけでも linkage-map を読むと届く（悪い入力を止める）
    assert.deepEqual(importSpecs('import type { A } from "./x";\nexport type { B } from "./y";\nexport { C } from "./z";'), ["./x", "./y", "./z"]);
    const bad = new Map(files);
    bad.set("app/lib/entry-order.ts", `${files.get("app/lib/entry-order.ts")}\nimport type { StageId } from "./linkage-map";\n`);
    assert.equal(reach(BRAIN_ENTRIES, bad).has("app/lib/linkage-map.ts"), true, "型だけの取り込みでも届く＝試験が止める");
  });

  await ok("スイッチ BRAIN_READ_FIRST は既定 off・on で入る", () => {
    assert.equal(readFirstOn({}), false);
    assert.equal(readFirstOn({ BRAIN_READ_FIRST: "on" }), true);
    assert.equal(readFirstOn({ BRAIN_READ_FIRST: "off" }), false);
  });

  await ok("brain-core は callBrain の式だけを入れ物に替えた（送る文の形は今のまま）", () => {
    const src = readFileSync(join(__dirname, "../brain-core.ts"), "utf8").replace(/\r\n/g, "\n");
    const i = src.indexOf("    const callBrain = brainReadFirstCaller({\n");
    assert.ok(i > 0);
    const body = src.slice(i, src.indexOf("\n    });\n", i));
    assert.ok(body.includes("send: (content: typeof userContent, headers: Record<string, string>) => client.messages.create({\n        ...brainRequestBase(sys),\n        max_tokens: 4000,\n        messages: [{ role: \"user\", content }],\n      }, { headers }),"));
    assert.ok(body.includes("content: () => userContent,"));
    assert.ok(body.includes("headers: brainHeaders,"));
    assert.ok(/turn: \(\) => \(\{ fresh: isFreshLayer, postApply: isPostApplyStatus\(convStatus\), route: applyRouteText, mask: maskBrain, ruleNode: shadowLoc\?\.node \?\? null,[^\n]*marks: materialMarks, flow: flowMarks \}\),/.test(body));
    assert.ok(src.includes("...(Object.keys(flowMarks).length ? { flow_marks: flowMarks } : {}),"), "flowMarks は meta.flow_marks に入る（digest.rfs の元）");
    assert.ok(/^  const flowMarks: \{[^\n]*\} = \{\};/m.test(src), "flowMarks は大きな関数の頭の入れ物（同じ物を渡す）");
    assert.ok(!src.includes("const callBrain = (headers: Record<string, string> = brainHeaders) =>"), "前の式は残さない");
    assert.equal(src.split("brainReadFirstCaller(").length - 1, 1, "呼ぶのは1か所");
  });

  console.log(`brain-read-first: ${n} 件 OK`);
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
