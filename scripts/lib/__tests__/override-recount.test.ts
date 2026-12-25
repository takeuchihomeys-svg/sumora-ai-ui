// scripts/lib/__tests__/override-recount.test.ts — 決め打ちの上書き（H6）を竹内さん本人の番で数え直す（#1732・LLM 0・DB 0）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  LA_FROM_MS, LEDGER_RULES, OVERRIDE_MIN_N, actKeyOf, decActOf, recountRows, ruleKeyOf, ruleStatsOf, takeuchiActOf, verdictOf,
  type DecisionIn, type RecountTurn,
} from "../override-recount";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };

const H = 3_600_000, D = 86_400_000, MIN = 60_000;
const B = Date.parse("2026-11-10T03:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const turn = (conv: string, ms: number, act: string, joined = "first", scope = "in"): RecountTurn => ({ conv, at: iso(ms), act, joined, scope });
const dec = (conv: string, turnAtMs: number, ds: string | null, fin: string | null, la: string | null, o: { created?: number; dm?: number } = {}): DecisionIn =>
  ({ conv, turnAtMs, createdAtMs: o.created ?? turnAtMs + MIN, ds, fin, la, dm: o.dm ?? 0 });

t("ruleKeyOf: no_aix: を外す・+ の後は捨てる・家族は括弧の前・細かい型は括弧の中", () => {
  assert.deepEqual(ruleKeyOf("no_aix:rule:two_stage_promise(brought_estimate)+two_choice_narrow(x)"), { rule: "rule:two_stage_promise(brought_estimate)", fam: "rule:two_stage_promise", sub: "brought_estimate" });
  assert.deepEqual(ruleKeyOf("rule:answerable_direct"), { rule: "rule:answerable_direct", fam: "rule:answerable_direct", sub: null });
  assert.deepEqual(ruleKeyOf("no_aix:rule:answerable_direct"), ruleKeyOf("rule:answerable_direct"), "返信にした時も同じ決まりの名");
  assert.deepEqual(ruleKeyOf("signal:viewing_flow_date_wish"), { rule: "signal:viewing_flow_date_wish", fam: "signal:viewing_flow_date_wish", sub: null });
  assert.deepEqual(ruleKeyOf("rule:two_stage_promise(pickup_unl"), { rule: "rule:two_stage_promise(pickup_unl)", fam: "rule:two_stage_promise", sub: "pickup_unl" }, "閉じ括弧の無い切れた名");
});
t("ruleKeyOf: LLM そのもの・空は決まりでない／llm+X は LLM と混ぜず llm+X の名", () => {
  for (const x of ["", "llm", null, undefined, "no_aix:", "  "]) assert.equal(ruleKeyOf(x as string | null), null, String(x));
  assert.deepEqual(ruleKeyOf("llm+estimate_to_reply"), { rule: "llm+estimate_to_reply", fam: "llm+estimate_to_reply", sub: null });
  assert.equal(ruleKeyOf("llm+viewing_to_reply+two_choice_narrow(y)")?.rule, "llm+viewing_to_reply");
});
t("一手の形: 判断（null＝返信）・竹内さん（reply:* は返信・aix:unknown は分からない）・物件の束は1つの鍵", () => {
  assert.equal(decActOf(null), "reply"); assert.equal(decActOf(""), "reply"); assert.equal(decActOf(" estimate_sheet "), "aix:estimate_sheet");
  assert.equal(takeuchiActOf("reply:promise"), "reply"); assert.equal(takeuchiActOf("aix:unknown"), null);
  assert.equal(takeuchiActOf("aix:estimate_sheet"), "aix:estimate_sheet"); assert.equal(takeuchiActOf(""), null); assert.equal(takeuchiActOf("weird"), null);
  assert.equal(actKeyOf("aix:property_send"), actKeyOf("aix:property_recommendation"), "オススメ＋ピックアップは1つの束（two-message-plan.aixFamilyKey）");
  assert.notEqual(actKeyOf("aix:property_send"), actKeyOf("aix:property_check_result"));
  assert.equal(actKeyOf("reply"), "reply"); assert.equal(actKeyOf(null), null);
});

// 表（竹内さんの番）と判断
const turns: RecountTurn[] = [
  turn("c1aaaaaa", B, "aix:estimate_sheet"), turn("c1aaaaaa", B + 24 * H, "reply:answer"),
  turn("c2bbbbbb", B, "reply:promise", "after_other"),
  turn("c3cccccc", B, "aix:viewing_invite", "first", "out"),
  turn("c4dddddd", B, "reply:answer"), turn("c4dddddd", B + 5 * H, "aix:estimate_sheet"),
  turn("c5eeeeee", B, "aix:property_recommendation"),
  turn("c6ffffff", B, "aix:unknown"),
  turn("c7gggggg", Date.parse("2026-09-20T03:00:00Z"), "reply:answer"),
  turn("c8hhhhhh", B, "aix:property_recommendation"),
  turn("c9iiiiii", B, "reply:answer"),
];
const decisions: DecisionIn[] = [
  dec("c1aaaaaa", B - 30 * MIN, "promise:pickup", "property_send", "property_send"),            // 同じ番の古い方（近い方が勝つ）
  dec("c1aaaaaa", B - 10 * MIN, "no_aix:rule:answerable_direct", null, "estimate_sheet"),       // 上書き・LLM が合う
  dec("c1aaaaaa", B + 24 * H - 5 * MIN, "llm", null, null),                                     // 決まりでない
  dec("c2bbbbbb", B - 5 * MIN, "rule:answerable_direct", null, "estimate_sheet"),               // 従業員の後の番
  dec("c3cccccc", B - 5 * MIN, "rule:answerable_direct", null, "viewing_invite"),               // 申込以降
  dec("c4dddddd", B - 5 * MIN, "no_aix:rule:answerable_direct", null, "estimate_sheet"),        // 上書き・決まりが合う・LLM の AIX は 5時間後に出た
  dec("c5eeeeee", B - 5 * MIN, "rule:two_stage_promise(pickup_unless_ack)", "property_send", null), // 上書き（AIX に）・束で決まりが合う
  dec("c6ffffff", B - 5 * MIN, "rule:answerable_direct", null, "estimate_sheet"),               // 竹内さんの一手が分からない
  dec("c7gggggg", Date.parse("2026-09-20T02:55:00Z"), "rule:answerable_direct", null, null, { created: Date.parse("2026-09-20T02:56:00Z") }), // LLM の記録の前
  dec("c8hhhhhh", B - 5 * MIN, "rule:two_stage_promise(pickup_unless_ack)", "property_send", "property_recommendation"), // 束の中の違い＝上書きでない
  dec("c9iiiiii", B - 5 * MIN, "rule:answerable_direct", null, null, { dm: 1 }),                // LLM と同じ・下げた上書きあり
  dec("zzzzzzzz", B, "rule:answerable_direct", null, null),                                      // 会話が表に無い
  dec("c1aaaaaa", B - 8 * D, "rule:answerable_direct", null, null),                              // 7日の内に番が無い
];
const { rows, stats } = recountRows(turns, decisions);
const rowOf = (conv: string) => rows.filter((r) => r.conv === conv);

t("recountRows: 届きの数（会話が無い・7日の外・従業員の後・申込以降・決まりでない）", () => {
  assert.deepEqual(stats, { decisions: 13, matched: 10, noConv: 1, outside: 1, notFirst: 1, outScope: 1, noRule: 1, rows: 7 });
  assert.equal(rowOf("c2bbbbbb").length, 0); assert.equal(rowOf("c3cccccc").length, 0);
});
t("recountRows: 同じ番に2つの判断なら近い方・上書きの当たり（決まり／LLM）", () => {
  const c1 = rowOf("c1aaaaaa");
  assert.equal(c1.length, 1); assert.equal(c1[0].rule, "rule:answerable_direct", "近い方（10分前）の判断");
  assert.equal(c1[0].overridden, true); assert.equal(c1[0].ruleHit, false); assert.equal(c1[0].llmHit, true); assert.equal(c1[0].llmLater, false);
  const c4 = rowOf("c4dddddd")[0];
  assert.equal(c4.overridden, true); assert.equal(c4.ruleHit, true); assert.equal(c4.llmHit, false);
  assert.equal(c4.llmLater, true, "LLM の AIX が竹内さんの 72時間の内の後の一手に出た＝順番");
});
t("recountRows: 物件の束・竹内さんの一手が分からない・LLM の記録の前・下げた上書き", () => {
  const c5 = rowOf("c5eeeeee")[0];
  assert.equal(c5.overridden, true); assert.equal(c5.ruleHit, true, "決まりの property_send と竹内さんの property_recommendation は束で同じ"); assert.equal(c5.llmHit, false);
  const c8 = rowOf("c8hhhhhh")[0];
  assert.equal(c8.overridden, false, "束の中の違いは上書きでない");
  const c6 = rowOf("c6ffffff")[0];
  assert.equal(c6.t, null); assert.equal(c6.ruleHit, null); assert.equal(c6.llmHit, null);
  const c7 = rowOf("c7gggggg")[0];
  assert.equal(c7.hasLa, false); assert.equal(c7.la, null); assert.equal(c7.overridden, false); assert.equal(c7.month, "2026-09");
  assert.equal(rowOf("c9iiiiii")[0].demoted, 1);
});
t("recountRows: 窓を狭めると後の一手は数えない", () => {
  const r = recountRows(turns, decisions, { windowH: 4 }).rows.find((x) => x.conv === "c4dddddd");
  assert.equal(r?.llmLater, false);
});

t("verdictOf: 線より少ないは決めない・LLM が2倍以上で下げる候補・決まりが LLM 以上で残す・ほかは決まらない", () => {
  assert.equal(OVERRIDE_MIN_N, 5);
  assert.equal(verdictOf(0, 1, 1).verdict, "数が少ない");
  assert.equal(verdictOf(1, 4, 0).verdict, "下げる候補");
  assert.equal(verdictOf(2, 4, 0).verdict, "下げる候補", "ちょうど2倍");
  assert.equal(verdictOf(0, 5, 0).verdict, "下げる候補");
  assert.equal(verdictOf(0, 1, 4).verdict, "決まらない", "決まりが0でも LLM が1つだけなら下げない（2以上）");
  assert.equal(verdictOf(2, 3, 1).verdict, "決まらない");
  assert.equal(verdictOf(3, 3, 0).verdict, "残す");
  assert.equal(verdictOf(0, 0, 6).verdict, "残す", "どちらも外れなら決まりを外す理由にならない");
  assert.equal(verdictOf(1, 1, 0, 2).verdict, "残す", "線を変えられる");
  assert.match(verdictOf(1, 4, 0).why, /LLM が合う 4・決まりが合う 1/);
});
t("ruleStatsOf: 決まりごとの表（LLM の記録なし・同じ・上書き・当たり・分からない・後に出た・下げた・月・向き）と並び", () => {
  const rs = ruleStatsOf(rows);
  assert.deepEqual(rs.map((s) => s.rule), ["rule:answerable_direct", "rule:two_stage_promise(pickup_unless_ack)"], "上書きの多い順");
  const a = rs[0];
  assert.deepEqual(
    { n: a.n, noLa: a.noLa, same: a.same, over: a.over, ruleHit: a.ruleHit, llmHit: a.llmHit, neither: a.neither, unknown: a.unknown, llmLater: a.llmLater, sameHit: a.sameHit, demotedTurns: a.demotedTurns },
    { n: 5, noLa: 1, same: 1, over: 3, ruleHit: 1, llmHit: 1, neither: 0, unknown: 1, llmLater: 1, sameHit: 1, demotedTurns: 1 },
  );
  assert.deepEqual(a.months, { "2026-11": { over: 2, ruleHit: 1, llmHit: 1 } });
  assert.deepEqual({ noLaHit: a.noLaHit, noLaKnown: a.noLaKnown }, { noLaHit: 1, noLaKnown: 1 }, "LLM の記録の前の番は決まりの合い方だけ（c7: 返信＝返信）");
  assert.deepEqual(a.dir, { toReply: { over: 2, ruleHit: 1, llmHit: 1 }, toAix: { over: 0, ruleHit: 0, llmHit: 0 } });
  assert.equal(a.verdict, "数が少ない");
  const p = rs[1];
  assert.deepEqual({ n: p.n, same: p.same, over: p.over, ruleHit: p.ruleHit, sameHit: p.sameHit }, { n: 2, same: 1, over: 1, ruleHit: 1, sameHit: 1 });
  assert.deepEqual(p.dir.toAix, { over: 1, ruleHit: 1, llmHit: 0 });
  assert.equal(ruleStatsOf(rows, 2)[0].verdict, "残す", "線 2 なら答えが出る（決まり 1・LLM 1）");
});
t("LEDGER_RULES: 台帳が名を挙げた4つが本番の出どころの名に当たる（ほかの名に当たらない）", () => {
  const names = ["signal:viewing_flow_date_wish", "signal:viewing_flow_meeting_too_early", "rule:answerable_direct", "rule:two_stage_promise(brought_estimate)", "rule:two_stage_promise(brought_both)", "promise:estimate"];
  const hit = Object.fromEntries(LEDGER_RULES.map((k) => [k.key, names.filter((n) => k.re.test(n))]));
  assert.deepEqual(hit, {
    date_wish: ["signal:viewing_flow_date_wish"], meeting_too_early: ["signal:viewing_flow_meeting_too_early"],
    answerable_direct: ["rule:answerable_direct"], brought_estimate: ["rule:two_stage_promise(brought_estimate)"],
  });
});
t("LA_FROM_MS は DB で確かめた la の入り始め（2026-10-09 02:46 UTC）", () => {
  assert.equal(new Date(LA_FROM_MS).toISOString(), "2026-10-09T02:46:51.000Z");
});

// 台本の形（写しは CRLF のことがある＝\r?\n で切る）
const src = readFileSync(join(__dirname, "..", "..", "override-recount.ts"), "utf8");
const lines = src.split(/\r?\n/);
t("台本: 全部の行の読みは夜だけ・本文の列を読まない・会話は頭8字・判断の id は置かない", () => {
  const f = src.slice(src.indexOf("async function fetchAll"), src.indexOf("// ─── 手元の物を読む"));
  assert.ok(/if \(!fitNightOk\(Date\.now\(\)\)\)/.test(f), "夜の関所");
  assert.ok(/\.order\("id"\)\.range\(i, i \+ 999\)/.test(f), "頁で読む（1,000行で静かに切れない）");
  const sel = lines.filter((l) => /\.select\("/.test(l)).join("\n");
  assert.ok(!/staff_texts|materials|customer_name|reply_text|context|quote|message/.test(sel), "本文の列を選ばない");
  assert.ok(/slice\(0, 8\)/.test(f), "会話は頭8字");
  assert.ok(/rows\.push\(\{ conv: w\.conv, turnAtMs: w\.turnAtMs, \.\.\.d \}\)/.test(f), "置く行に判断の id を入れない");
  assert.ok(!/did:/.test(f.slice(f.indexOf("const rows: DecisionIn[]"))), "置く物に did が無い");
});
t("台本: --run と --plan は DB を読まない・LLM の口を読み込まない", () => {
  const body = src.slice(src.indexOf("// ─── 手元の物を読む"));
  assert.ok(!/createClient|\.from\("/.test(body), "手元の物だけ");
  assert.ok(!/llm-cassette|openai|deepseek|anthropic/i.test(lines.filter((l) => /^import /.test(l)).join("\n")), "LLM の口を読み込まない");
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
