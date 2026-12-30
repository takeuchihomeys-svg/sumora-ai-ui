// npx tsx app/lib/__tests__/brain-read-first.test.ts
// 2026-12-29 作業員W1（台帳 #2064 案2・BRAIN_READ_FIRST 既定 off）: ブレインを2回呼ぶ入れ物（② 読む→③〜⑤ の数→一手）。作り文だけ（お客様の文は入れない）。
//   構造を見る: off と2回目以降は今と同じ送る文（同じ配列・同じ見出し）／on の1回目は地図の行を外して ② の頼みを最後に・2回目は同じ頭＋② の読み＋③〜⑤ の数＋一手の頼み／
//   分かれ道「1回目が使えたか」の全部の枝（時間切れ・落ちた・JSON 崩れ・読みの欄が無い・地図の行が見つからない・層・申込以降・地図が空）が今の1回に合流／
//   2回目の JSON 崩れは答えのまま返して取り直しの道へ／2回目が落ちたら投げる／読みの欄は1回目・決める欄は2回目／駅が食い違う番は両方を見せる／
//   手の順は ENTRY_ORDER から読む（配列が崩れたら使わない）／brain-core は callBrain の式だけ（送る文の形を固定）
// 2026-12-29 17時台 作業員W1（統括役の頼み 2つ）: ① 配列は entry-order.ts（ブレインの入口から linkage-map.ts に届かない・entry-order.ts は何も読まない・連携の地図は同じ物を出し直す）
//   ② 判断の記録の1語 rfs は on の脚の全部の枝で flow_marks に書き、off は書かない・toFreshDigest が digest.rfs に写す
// 2026-12-29 18時台 作業員W1（統括役の頼みの変更「② の形を3案で比べる」）: 案1（入口の統括の ② の読みを待つ→ブレイン1回）・案3（1回のまま答えの順）も同じ入れ物・同じ印の書き方。
//   案ごとの全部の枝（決めた・合流した）の印・rfs（案|印|読みの駅|決まりの駅）・rft（② に足した ms）・送る文の形・2つ以上 on の番は 2:multi で今の1回・表とスイッチの名簿が食い違わない
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  READ_FIRST_READ_MS, READ_INTAKE_WAIT_MS, READ_PLANS, READ_SUB_FIELDS, READ_TOP_FIELDS, brainReadFirstCaller, decideTaskText, intakeDecideTaskText, mergeReadFirst, orderTaskText,
  parseBrainJsonObject, readFirstMsOf, readFirstOn, readFirstStepsOf, readIntakeOn, readOrderOn, readPlanOf, readPlansOn, readWrittenLate, withoutReadStation,
  readFirstDigestOf, readStationOf, readTaskText, sumUsage, withoutRouteText, type IntakeReadLike, type IntakeRunLike, type ReadFirstRecord, type ReadFirstTurn, type ReadPlanId,
} from "../brain-read-first";
import { ENTRY_ORDER, ENTRY_INDICATORS, type EntryStep } from "../entry-order";
import * as linkageMap from "../linkage-map";
import { toFreshDigest } from "../brain-layers";
import { ROUTE_NODES } from "../apply-route-map";
import { STAGED_SWITCHES } from "../switch-stage";
import { SWITCH_TARGET_MARK } from "../../../scripts/lib/exam-snapshot-need";
import { FLOW_PLACEMENT } from "../../../scripts/lib/flow-placement";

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
/** 入口の答え（作り文・読みの1行に伏せる名前を入れて伏せを確かめる） */
const INTAKE = (read: IntakeReadLike | null): IntakeRunLike => ({ answer: { read } });
const IREAD = { station: "viewing_arrange", why: "内覧の日を相談中", note: "山田様は内覧の日を決めたい・前向き" };
/** 案3 の答え（読みの欄→駅→一手の順の字） */
const ORDERED = '{"checkpoint_stage": "viewing", "customer_intent": "decision", "ai_summary_json": {"emotion": "前向き"}, "read_station": "viewing_arrange", "read_station_why": "内覧の日を相談中", "action": "内覧日の確定", "aix": "viewing_invite"}';

type Call = { content: B[]; headers: Record<string, string> };
function rig(o: { on?: boolean; plan?: ReadPlanId; plans?: ReadPlanId[]; turn?: Partial<ReadFirstTurn>; replies?: Array<Msg | Error | "hang">; content?: () => B[]; readMs?: number; intakeWaitMs?: number }) {
  const calls: Call[] = [];
  const recs: ReadFirstRecord[] = [];
  const marks: Record<string, number> = {};
  const flow: Record<string, string | undefined> = {};
  const replies = [...(o.replies ?? [])];
  const base = o.content ?? (() => { const b = blocks(); return () => b; })();
  const turn: ReadFirstTurn = { fresh: true, postApply: false, route: ROUTE, mask, ruleNode: "viewing_arrange", customerText: "作り文の問い", conversationId: "conv-test", marks, flow, ...o.turn };
  const ids = o.on === false ? [] : (o.plans ?? [o.plan ?? "p2"]);
  const call = brainReadFirstCaller<B, Msg>({
    send: (content, headers) => { calls.push({ content, headers }); const r = replies.shift() ?? msg(JSON.stringify(DECIDE)); return r === "hang" ? new Promise<Msg>(() => {}) : r instanceof Error ? Promise.reject(r) : Promise.resolve(r); },
    content: base, headers: HEAD, turn: () => turn,
  }, { plans: () => ids.map(readPlanOf), readMs: o.readMs ?? 50, intakeWaitMs: o.intakeWaitMs ?? 50, log: (r) => recs.push({ ...r }), reads: async () => ({ stationExpect: null, mapTree: null }) });
  return { call, calls, recs, marks, flow, base };
}
const textOf = (m: Msg) => m.content.find((c) => c.type === "text")?.text ?? "";
const lastText = (c: Call) => c.content[c.content.length - 1].text;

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

  await ok("案2 on: 1回目は地図の行を外して ② の頼みを最後に・2回目は同じ頭＋② の読み＋③〜⑤ の数＋一手の頼み", async () => {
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
    const t1 = lastText(c1), t2 = lastText(c2);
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
    assert.deepEqual(Object.keys(r.marks), ["read_first"], "on の案の印だけ");
    assert.equal(r.flow.rfs, "p2|1|viewing_arrange|viewing_arrange", "判断の記録の1語: 案|印|② の読みの駅|決まりの駅");
    assert.ok(/^\d+$/.test(r.flow.rft ?? ""), "rft＝1回目の ms（整数の字）");
    assert.deepEqual(Object.keys(r.flow).sort(), ["rfs", "rft"], "flow_marks に書くのは rfs と rft だけ");
    assert.equal(r.recs.length, 1);
    assert.deepEqual({ ...r.recs[0], ms1: 0, ms2: 0 }, { tag: "brain:read-first", plan: "p2", v: "rf1", conversationId: "conv-test", ran: true, why: null, ms1: 0, ms2: 0, station: "viewing_arrange", rule: "viewing_arrange", diff: false, alt: false });
    // 2回目以降の呼び出し（取り直し等）は今の1回の形
    await r.call();
    assert.equal(r.calls.length, 3);
    assert.equal(r.calls[2].content, r.base());
  });

  await ok("案2 on: ② の読みの駅が決まりの駅と違う番は両方を見せる（読みの駅でも今の地図の行の作りで引く）", async () => {
    const r = rig({ replies: [msg(JSON.stringify({ ...READ, read_station: "interested" })), msg(JSON.stringify(DECIDE))] });
    await r.call();
    const t2 = lastText(r.calls[1]);
    assert.ok(t2.includes(`（決まりの駅「${ROUTE_NODES.viewing_arrange.name}」で引いた地図の行）${ROUTE}`));
    assert.ok(t2.includes(`② の読みの駅「${ROUTE_NODES.interested.name}」は決まりの駅と違う＝両方を並べる`));
    assert.ok(t2.includes("【申込までの地図（② の読みの駅で引いた位置・材料）】"), "見出しを替える");
    assert.ok(t2.includes(`今どこ: ${ROUTE_NODES.interested.name}`));
    assert.ok(t2.includes(ROUTE_NODES.interested.next.label), "読みの駅の次の一手の候補（今の地図の行と同じ作り）");
    assert.equal(r.marks.read_first, 3);
    assert.equal(r.flow.rfs, "p2|3|interested|viewing_arrange", "読みの駅と決まりの駅を並べて残す");
    assert.equal(r.recs[0].diff, true); assert.equal(r.recs[0].alt, true); assert.equal(r.recs[0].station, "interested");
  });

  await ok("案2 on: 1回目が使えない枝は全部今の1回に合流（off と同じ送る文・印 2・訳を残す）", async () => {
    const cases: Array<{ why: string; replies: Array<Msg | Error | "hang">; turn?: Partial<ReadFirstTurn>; calls: number; ms: boolean }> = [
      { why: "read_timeout", replies: ["hang"], calls: 2, ms: true },
      { why: "read_error", replies: [new Error("x")], calls: 2, ms: false },
      { why: "read_json", replies: [msg("読めない文")], calls: 2, ms: true },
      { why: "read_json", replies: [msg(JSON.stringify({ customer_intent: "question" }))], calls: 2, ms: true },
      { why: "layer", replies: [], turn: { fresh: false }, calls: 1, ms: false },
      { why: "post_apply", replies: [], turn: { postApply: true }, calls: 1, ms: false },
      { why: "no_route", replies: [], turn: { route: "  " }, calls: 1, ms: false },
      { why: "route_not_found", replies: [], turn: { route: "\n【申込までの地図（決定論の位置・材料）】別の文" }, calls: 1, ms: false },
    ];
    for (const c of cases) {
      const r = rig({ replies: [...c.replies, msg('{"aix":null}')], turn: c.turn });
      const out = await r.call();
      assert.equal(r.calls.length, c.calls, c.why);
      assert.equal(r.calls[r.calls.length - 1].content, r.base(), `${c.why}: 最後は今の1回（同じ配列）`);
      assert.equal(r.calls[r.calls.length - 1].headers, HEAD);
      assert.equal(textOf(out), '{"aix":null}', c.why);
      assert.equal(r.marks.read_first, 2, c.why);
      assert.equal(r.flow.rfs, `p2|2:${c.why}|-|viewing_arrange`, `${c.why}: 合流した番も訳と決まりの駅を残す`);
      assert.equal("rft" in r.flow, c.ms, `${c.why}: 1回目を呼んで答えが来た番だけ rft`);
      assert.equal(r.recs[0].why, c.why);
      assert.equal(r.recs[0].ran, false);
    }
  });

  await ok("案2 on: 1回目の時間切れは READ_FIRST_READ_MS（既定 20秒）・案1 の待ちは READ_INTAKE_WAIT_MS（既定 8秒）", () => {
    assert.equal(READ_FIRST_READ_MS, 20_000);
    assert.equal(READ_INTAKE_WAIT_MS, 8_000);
  });

  await ok("案2 on: 2回目の JSON 崩れは答えのまま返す（usage は和）→ brain-core の取り直しは今の1回の形", async () => {
    const r = rig({ replies: [msg(JSON.stringify(READ)), msg("崩れた答え", { output_tokens: 7 }), msg('{"aix":"x"}')] });
    const out = await r.call();
    assert.equal(textOf(out), "崩れた答え");
    assert.equal(out.usage.output_tokens, 17);
    assert.equal(r.marks.read_first, 2);
    assert.equal(r.recs[0].why, "decide_json");
    assert.equal(r.flow.rfs, "p2|2:decide_json|viewing_arrange|viewing_arrange", "2回目が崩れた番も読みの駅は残す");
    const retry = await r.call();
    assert.equal(r.calls.length, 3);
    assert.equal(r.calls[2].content, r.base());
    assert.equal(textOf(retry), '{"aix":"x"}');
  });

  await ok("案2 on: 2回目が落ちたら投げる（今の1回が落ちた時と同じ）", async () => {
    const r = rig({ replies: [msg(JSON.stringify(READ)), new Error("落ちた")] });
    await assert.rejects(() => r.call(), /落ちた/);
    assert.equal(r.calls.length, 2);
  });

  await ok("案1 on: 入口の ② の読みを待って1回だけ呼ぶ（地図の行を外して最後に ② の読み＋③〜⑤＋一手）・答えはブレインのまま・読みの1行は伏せる", async () => {
    const r = rig({ plan: "p1", turn: { intake: Promise.resolve(INTAKE(IREAD)) }, replies: [msg(JSON.stringify(DECIDE))] });
    const out = await r.call();
    assert.equal(r.calls.length, 1, "ブレインは1回");
    const c = r.calls[0];
    assert.equal(c.headers, HEAD);
    assert.equal(c.content.length, r.base().length + 1);
    assert.ok(!c.content.slice(0, -1).some((b) => b.text.includes("申込までの地図")), "頭に地図の行が無い");
    assert.deepEqual(c.content[0], r.base()[0]);
    const t = lastText(c);
    assert.ok(t.startsWith("【② 今の番の読み（入口の統括が地図と木より先に読んだ物・参考に使う）】"));
    assert.ok(t.includes(`今の駅: ${ROUTE_NODES.viewing_arrange.name}（viewing_arrange）`));
    assert.ok(t.includes("〇〇様は内覧の日を決めたい") && !t.includes("山田"), "入口の読みの1行は伏せてから渡す");
    assert.ok(t.includes(`（決まりの駅「${ROUTE_NODES.viewing_arrange.name}」で引いた地図の行）${ROUTE}`));
    assert.ok(!t.includes("② の読みの駅で引いた位置"), "駅が同じ番は1つだけ");
    assert.ok(t.includes("欄は全部あなたが書く"), "読みの欄はブレインが書く（上書きしない）");
    assert.equal(textOf(out), JSON.stringify(DECIDE), "答えはブレインの答えのまま（読みの欄を上書きしない・駅の欄も触らない）");
    assert.deepEqual(Object.keys(r.marks), ["read_intake"]);
    assert.equal(r.marks.read_intake, 1);
    assert.equal(r.flow.rfs, "p1|1|viewing_arrange|viewing_arrange");
    assert.ok(/^\d+$/.test(r.flow.rft ?? ""), "rft＝入口の答えを待った ms");
    assert.deepEqual({ ...r.recs[0], ms1: 0, ms2: 0 }, { tag: "brain:read-first", plan: "p1", v: "ri1", conversationId: "conv-test", ran: true, why: null, ms1: 0, ms2: 0, station: "viewing_arrange", rule: "viewing_arrange", diff: false, alt: false });
    await r.call();
    assert.equal(r.calls[1].content, r.base(), "2回目以降は今の1回の形");
  });

  await ok("案1 on: 入口の読みの駅が決まりの駅と違う番は両方を見せる（印 3）・駅の一覧の外の駅は 決められない（印 1・-）", async () => {
    const r = rig({ plan: "p1", turn: { intake: Promise.resolve(INTAKE({ ...IREAD, station: "interested" })) } });
    await r.call();
    const t = lastText(r.calls[0]);
    assert.ok(t.includes(`② の読みの駅「${ROUTE_NODES.interested.name}」は決まりの駅と違う＝両方を並べる`));
    assert.ok(t.includes("【申込までの地図（② の読みの駅で引いた位置・材料）】"));
    assert.equal(r.marks.read_intake, 3);
    assert.equal(r.flow.rfs, "p1|3|interested|viewing_arrange");
    const r2 = rig({ plan: "p1", turn: { intake: Promise.resolve(INTAKE({ ...IREAD, station: "toString" })) } });
    await r2.call();
    assert.ok(lastText(r2.calls[0]).includes("今の駅: 決められない"));
    assert.equal(r2.marks.read_intake, 1);
    assert.equal(r2.flow.rfs, "p1|1|-|viewing_arrange");
  });

  await ok("案1 on: 入口の読みが使えない枝は全部今の1回に合流（印 2・訳・待った番は rft）", async () => {
    const hang = new Promise<IntakeRunLike | null>(() => {});
    // 入口の答えはその番で作る（落ちる約束を先に作ると、前の番を待つ間に受け手の無い失敗になる）
    const cases: Array<{ why: string; intake: () => ReadFirstTurn["intake"]; ms: boolean }> = [
      { why: "no_intake", intake: () => null, ms: false },
      { why: "intake_timeout", intake: () => hang, ms: true },
      { why: "intake_error", intake: () => Promise.reject(new Error("x")), ms: true },
      { why: "intake_none", intake: () => Promise.resolve(null), ms: true },
      { why: "intake_none", intake: () => Promise.resolve({ answer: null }), ms: true },
      { why: "intake_read", intake: () => Promise.resolve({ answer: {} }), ms: true },
      { why: "intake_read", intake: () => Promise.resolve({ answer: { read: null } }), ms: true },
    ];
    for (const c of cases) {
      const r = rig({ plan: "p1", turn: { intake: c.intake() }, replies: [msg('{"aix":null}')], intakeWaitMs: 30 });
      const out = await r.call();
      assert.equal(r.calls.length, 1, c.why);
      assert.equal(r.calls[0].content, r.base(), `${c.why}: 今の1回（同じ配列）`);
      assert.equal(textOf(out), '{"aix":null}');
      assert.equal(r.marks.read_intake, 2, c.why);
      assert.equal(r.flow.rfs, `p1|2:${c.why}|-|viewing_arrange`, c.why);
      assert.equal("rft" in r.flow, c.ms, `${c.why}: 待った番だけ rft`);
      if (c.why === "intake_timeout") assert.ok(Number(r.flow.rft) >= 25, "上限まで待った ms");
    }
    for (const turn of [{ fresh: false }, { postApply: true }, { route: " " }]) {
      const r = rig({ plan: "p1", turn: { ...turn, intake: Promise.resolve(INTAKE(IREAD)) } });
      await r.call();
      assert.equal(r.calls[0].content, r.base(), "層・申込以降・地図が空は入口を待たずに今の1回");
      assert.equal(r.marks.read_intake, 2);
      assert.equal("rft" in r.flow, false);
    }
  });

  await ok("案1 on: ブレインの答えの JSON 崩れは答えのまま返す（印 2:decide_json・読みの駅は残す）・ブレインが落ちたら投げる", async () => {
    const r = rig({ plan: "p1", turn: { intake: Promise.resolve(INTAKE(IREAD)) }, replies: [msg("崩れた答え")] });
    const out = await r.call();
    assert.equal(textOf(out), "崩れた答え");
    assert.equal(r.marks.read_intake, 2);
    assert.equal(r.flow.rfs, "p1|2:decide_json|viewing_arrange|viewing_arrange");
    const r2 = rig({ plan: "p1", turn: { intake: Promise.resolve(INTAKE(IREAD)) }, replies: [new Error("落ちた")] });
    await assert.rejects(() => r2.call(), /落ちた/);
  });

  await ok("案3 on: 1回のまま地図の行を最後のブロックへ移し答えの順を頼む・答えから駅の欄を外す・考えのブロックはそのまま", async () => {
    const think = { type: "thinking", thinking: "x" };
    const reply: Msg = { ...msg(ORDERED), content: [think, { type: "text", text: ORDERED }] };
    const r = rig({ plan: "p3", replies: [reply] });
    const out = await r.call();
    assert.equal(r.calls.length, 1);
    const c = r.calls[0];
    assert.equal(c.content.length, r.base().length + 1);
    assert.ok(!c.content.slice(0, -1).some((b) => b.text.includes("申込までの地図")), "頭に地図の行が無い");
    const t = lastText(c);
    assert.ok(t.startsWith("【この呼び出しの答えの順: ② → ③④⑤ → 一手】"));
    assert.ok(t.includes(ENTRY_ORDER.map((x) => `${x.no} ${x.label}`).join(" → ")), "順は配列のまま");
    const i1 = t.indexOf("1. ②"), i2 = t.indexOf('2. 続けて "read_station"'), i3 = t.indexOf("3. ③④⑤"), i4 = t.indexOf("4. 最後に 一手");
    assert.ok(i1 > 0 && i1 < i2 && i2 < i3 && i3 < i4, "読み→駅→指標→一手の順");
    assert.ok(t.endsWith(`（決まりの駅「${ROUTE_NODES.viewing_arrange.name}」で引いた地図の行）${ROUTE}`), "地図の行は最後");
    for (const id of Object.keys(ROUTE_NODES)) assert.ok(t.includes(`${id}（`), id);
    assert.equal(out.content[0], think, "考えのブロックはそのまま");
    const j = JSON.parse(textOf(out));
    assert.equal(j.read_station, undefined); assert.equal(j.read_station_why, undefined);
    assert.equal(j.aix, "viewing_invite"); assert.equal(j.checkpoint_stage, "viewing");
    assert.deepEqual(Object.keys(r.marks), ["read_order"]);
    assert.equal(r.marks.read_order, 1);
    assert.equal(r.flow.rfs, "p3|1|viewing_arrange|viewing_arrange");
    assert.equal("rft" in r.flow, false, "案3 は ② に足す呼び出しが無い＝rft なし");
    assert.equal(r.recs[0].plan, "p3"); assert.equal(r.recs[0].v, "ro1");
  });

  await ok("案3 on: 駅が食い違えば 3・順を守らない（一手が駅より先）は 2:order_late・駅の欄が無いは 2:order_station・崩れは 2:order_json（答えのまま）", async () => {
    const r = rig({ plan: "p3", replies: [msg(ORDERED.replace('"read_station": "viewing_arrange"', '"read_station": "interested"'))] });
    await r.call();
    assert.equal(r.marks.read_order, 3);
    assert.equal(r.flow.rfs, "p3|3|interested|viewing_arrange");
    const late = '{"action": "内覧日の確定", "aix": "viewing_invite", "checkpoint_stage": "viewing", "read_station": "viewing_arrange"}';
    const r2 = rig({ plan: "p3", replies: [msg(late)] });
    const o2 = await r2.call();
    assert.equal(r2.marks.read_order, 2);
    assert.equal(r2.flow.rfs, "p3|2:order_late|viewing_arrange|viewing_arrange");
    assert.equal(JSON.parse(textOf(o2)).read_station, undefined, "順を守らない番も駅の欄は外す");
    const r3 = rig({ plan: "p3", replies: [msg('{"action": "x", "aix": null}')] });
    await r3.call();
    assert.equal(r3.flow.rfs, "p3|2:order_station|-|viewing_arrange");
    const r4 = rig({ plan: "p3", replies: [msg("崩れた答え")] });
    const o4 = await r4.call();
    assert.equal(textOf(o4), "崩れた答え");
    assert.equal(r4.flow.rfs, "p3|2:order_json|-|viewing_arrange");
    const r5 = rig({ plan: "p3", replies: [msg('{"checkpoint_stage": "viewing", "read_station": null, "action": "x"}')] });
    await r5.call();
    assert.equal(r5.flow.rfs, "p3|1|-|viewing_arrange", "駅を決められない（null）は読みの後なら届いた（-）");
    const r6 = rig({ plan: "p3", turn: { fresh: false } });
    await r6.call();
    assert.equal(r6.calls[0].content, r6.base(), "層は今の1回");
    assert.equal(r6.flow.rfs, "p3|2:layer|-|viewing_arrange");
  });

  await ok("2つ以上 on の番は全部の案の印を 2:multi にして今の1回（統括役 OK）", async () => {
    const r = rig({ plans: ["p1", "p3"], turn: { intake: Promise.resolve(INTAKE(IREAD)) }, replies: [msg('{"aix":null}')] });
    const out = await r.call();
    assert.equal(r.calls.length, 1);
    assert.equal(r.calls[0].content, r.base());
    assert.equal(textOf(out), '{"aix":null}');
    assert.deepEqual(r.marks, { read_intake: 2, read_order: 2 });
    assert.equal(r.flow.rfs, "p1+p3|2:multi|-|viewing_arrange");
    assert.equal(r.recs[0].v, "multi");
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

  await ok("読みと決めの合わせ: 読みの欄だけ1回目・ai_summary_json は中の読みの欄だけ・無い欄は2回目のまま・駅の欄を外す", () => {
    const m = mergeReadFirst({ checkpoint_stage: null, emotion_extra: 1 }, { checkpoint_stage: "hearing", aix: "a", ai_summary_json: { emotion: "x" } });
    assert.deepEqual(m, { checkpoint_stage: null, aix: "a", ai_summary_json: { emotion: "x" } }, "null の読みも1回目（読んだ結果）・読みの欄でない物は入れない");
    const m2 = mergeReadFirst({ ai_summary_json: { emotion: "y", situation: "読みでない" } }, { ai_summary_json: "壊れ" });
    assert.deepEqual(m2.ai_summary_json, { emotion: "y" });
    assert.deepEqual(withoutReadStation({ a: 1, read_station: "x", read_station_why: "y" }), { a: 1 });
  });

  await ok("駅の読み・JSON の読み・usage の和・2回目の頼みの欄・案1 と案3 の頼みの欄・順の読み", () => {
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
    const ti = intakeDecideTaskText(s, { station: null, why: "", note: "" }, null, ROUTE, null, null);
    assert.ok(ti.includes("今の駅: 決められない・訳: -・今の番の読み: -"));
    for (const m of s.marks) assert.ok(ti.includes(m.label), m.id);
    const to = orderTaskText(s, ROUTE, null);
    for (const k of [...READ_TOP_FIELDS, ...READ_SUB_FIELDS]) assert.ok(to.includes(k), k);
    assert.ok(to.includes("（決まりの駅で引いた地図の行）"));
    assert.equal(readWrittenLate('{"checkpoint_stage": 1, "read_station": "a", "action": "x"}'), false);
    assert.equal(readWrittenLate('{"aix": null, "read_station": "a"}'), true, "一手の欄が先");
    assert.equal(readWrittenLate('{"ai_summary_json": {"next_action": "x"}, "read_station": "a", "alt_actions": [], "action": "y"}'), false, "名前の一部（next_action・alt_actions）は一手の欄に数えない");
    assert.equal(readWrittenLate('{"action": "x"}'), false, "駅の欄が無い番は order_station で数える");
  });

  await ok("判断の記録の1語 rfs（案|印|読み|決まり・無い駅は -）・rft（整数の ms）と toFreshDigest が digest に写す（無い番は欄なし）", () => {
    assert.equal(readFirstDigestOf("p2", 1, null, "pickup", "pickup"), "p2|1|pickup|pickup");
    assert.equal(readFirstDigestOf("p1", 3, null, "interested", "viewing_arrange"), "p1|3|interested|viewing_arrange");
    assert.equal(readFirstDigestOf("p3", 2, "layer", null, null), "p3|2:layer|-|-");
    assert.equal(readFirstDigestOf("p2", 2, null, null, ""), "p2|2|-|-");
    assert.equal(readFirstDigestOf("p1+p2", 2, "multi", null, "pickup"), "p1+p2|2:multi|-|pickup");
    assert.ok(readFirstDigestOf("p2", 2, "x".repeat(80), "a", "b").length <= 60, "60字まで");
    assert.equal(readFirstMsOf(4210.6), "4211"); assert.equal(readFirstMsOf(-3), "0");
    const dg = toFreshDigest({ flow_marks: { rfs: "p1|3|interested|viewing_arrange", rft: "4211", sxt: "c|1" } }, null) as Record<string, unknown>;
    assert.equal(dg.rfs, "p1|3|interested|viewing_arrange");
    assert.equal(dg.rft, "4211");
    assert.equal(dg.sxt, "c|1", "ほかの flow_marks の欄はそのまま");
    const none = toFreshDigest({ flow_marks: { sxt: "c|1" } }, null) as Record<string, unknown>;
    assert.equal("rfs" in none || "rft" in none, false, "rfs・rft の無い番（off）は欄なし");
    assert.equal("rfs" in (toFreshDigest({}, null) as Record<string, unknown>), false);
  });

  await ok("配列は entry-order.ts: 連携の地図は同じ物を出し直す・ブレインの入口から linkage-map.ts に届かない（型だけの取り込みも辿る線で）・entry-order.ts は何も読まない", async () => {
    assert.equal(linkageMap.ENTRY_ORDER, ENTRY_ORDER, "連携の地図の ENTRY_ORDER は同じ物（今の読み手はそのまま）");
    assert.equal(linkageMap.ENTRY_INDICATORS, ENTRY_INDICATORS);
    assert.deepEqual(linkageMap.entryOrderProblems(ENTRY_ORDER), [], "連携の地図の点検は分けた配列でも通る");
    const { reach, workingFiles, importSpecs, BRAIN_ENTRIES } = await import("../../../scripts/lib/exam-scope");
    const files = workingFiles(join(__dirname, "..", "..", ".."));
    const got = reach(BRAIN_ENTRIES, files);
    assert.ok(got.has("app/lib/brain-read-first.ts") && got.has("app/lib/entry-order.ts") && got.has("app/lib/read-intake.ts"), "ブレインの道に入れ物と配列と案1 の部品がある");
    assert.equal(got.has("app/lib/linkage-map.ts"), false, "ブレインの入口から linkage-map.ts に届かない");
    assert.deepEqual(importSpecs(files.get("app/lib/entry-order.ts") ?? "x"), [], "entry-order.ts は何も読まない（型だけの取り込みも無い）");
    // 自己点検: 線は型だけの取り込みと出し直しも辿る＝型だけでも linkage-map を読むと届く（悪い入力を止める）
    assert.deepEqual(importSpecs('import type { A } from "./x";\nexport type { B } from "./y";\nexport { C } from "./z";'), ["./x", "./y", "./z"]);
    const bad = new Map(files);
    bad.set("app/lib/entry-order.ts", `${files.get("app/lib/entry-order.ts")}\nimport type { StageId } from "./linkage-map";\n`);
    assert.equal(reach(BRAIN_ENTRIES, bad).has("app/lib/linkage-map.ts"), true, "型だけの取り込みでも届く＝試験が止める");
  });

  await ok("スイッチは3つとも既定 off・on で入る・案の表と名簿（段の名簿・印の表・流れの置き場）が食い違わない", () => {
    assert.equal(readFirstOn({}), false); assert.equal(readIntakeOn({}), false); assert.equal(readOrderOn({}), false);
    assert.equal(readFirstOn({ BRAIN_READ_FIRST: "on" }), true);
    assert.equal(readIntakeOn({ BRAIN_READ_INTAKE: "on" }), true);
    assert.equal(readOrderOn({ BRAIN_READ_ORDER: "on" }), true);
    assert.equal(readFirstOn({ BRAIN_READ_FIRST: "off" }), false);
    assert.deepEqual(readPlansOn({}), []);
    assert.deepEqual(readPlansOn({ BRAIN_READ_ORDER: "on", BRAIN_READ_INTAKE: "on" }).map((p) => p.id), ["p1", "p3"], "表の順");
    assert.deepEqual(READ_PLANS.map((p) => p.id), ["p1", "p2", "p3"]);
    assert.equal(new Set(READ_PLANS.map((p) => p.mark)).size, 3, "印の名前は案ごとに別");
    for (const p of READ_PLANS) {
      assert.ok(STAGED_SWITCHES.some((s) => s.name === p.switch && s.defaultStage.kind === "off"), `${p.switch} は段の名簿に既定 off`);
      assert.equal(SWITCH_TARGET_MARK[p.switch], p.mark, `${p.switch} の印の表`);
      assert.equal(FLOW_PLACEMENT[p.switch], "brain_read", `${p.switch} は流れの ② に置く`);
      for (const k of ["KEY", "SECRET", "TOKEN"]) assert.ok(!p.switch.includes(k), `${p.switch} の名前に ${k} を使わない`);
    }
  });

  await ok("brain-core は callBrain の式だけを入れ物に替えた（送る文の形は今のまま・入口の答えと今の番の発言（#2003 L2 の3段目 turnMsg）は turn の中で渡すだけ）", () => {
    const src = readFileSync(join(__dirname, "../brain-core.ts"), "utf8").replace(/\r\n/g, "\n");
    const i = src.indexOf("    const callBrain = brainReadFirstCaller({\n");
    assert.ok(i > 0);
    const body = src.slice(i, src.indexOf("\n    });\n", i));
    assert.ok(body.includes("send: (content: typeof userContent, headers: Record<string, string>) => client.messages.create({\n        ...brainRequestBase(sys),\n        max_tokens: 4000,\n        messages: [{ role: \"user\", content }],\n      }, { headers }),"));
    assert.ok(body.includes("content: () => userContent,"));
    assert.ok(body.includes("headers: brainHeaders,"));
    assert.ok(/turn: \(\) => \(\{ fresh: isFreshLayer, postApply: isPostApplyStatus\(convStatus\), route: applyRouteText, mask: maskBrain, ruleNode: shadowLoc\?\.node \?\? null,[^\n]*marks: materialMarks, flow: flowMarks, intake: intakeP, turnMsg: typedMessages\[0\] \}\),/.test(body));
    assert.ok(src.includes("...(Object.keys(flowMarks).length ? { flow_marks: flowMarks } : {}),"), "flowMarks は meta.flow_marks に入る（digest.rfs の元）");
    assert.ok(/^  const flowMarks: \{[^\n]*\} = \{\};/m.test(src), "flowMarks は大きな関数の頭の入れ物（同じ物を渡す）");
    assert.ok(/^  let intakeP: Promise</m.test(src), "intakeP は大きな関数の頭の入れ物（入口の統括の答え）");
    assert.ok(!src.includes("const callBrain = (headers: Record<string, string> = brainHeaders) =>"), "前の式は残さない");
    assert.equal(src.split("brainReadFirstCaller(").length - 1, 1, "呼ぶのは1か所");
  });

  console.log(`brain-read-first: ${n} 件 OK`);
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
