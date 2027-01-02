// 実行: npx tsx scripts/lib/__tests__/st2-brain-load.test.ts
// 2027-01-02 作業員W1（#2235 ブレイン v2）: 材料の読み（その番の行を結ぶ・近い番と近い決めはその番より前だけ・場面の割合・考えの元の番の材料）。偽の DB・値はすべて作った物
import type { SupabaseClient } from "@supabase/supabase-js";
import { brainLoadLine, loadBrainHead, loadBrainTails, loadOriginIn } from "../st2-brain-load";
import { originWhyOf, type St2OriginProblem } from "../st2-brain";
import type { St2Problem } from "../st2-move-predict";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note: unknown = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${typeof note === "string" ? note : JSON.stringify(note)}`); } }

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const C = (n: number) => `c0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const D = (n: number) => `d${n}000000-0000-4000-8000-000000000000`;
const Q = (n: number) => `e${n}000000-0000-4000-8000-000000000000`;
type Row = Record<string, unknown>;

// ── 表（作った値） ──
const turn = (n: number, conv: number, turnAt: string, scene: string, actual: Row, o: Row = {}): Row => ({
  source_key: `msg:${U(n)}`, conversation_id: C(conv), writer: "takeuchi", scene, turn_at: turnAt, actual, focus: actual.route === "aix" ? "propose" : "answer",
  next_customer_kind: null, next_at: null, situation: `場面: ${scene}\nお客様: 作った言葉 ${n}`, embedding_v2: "[1,0,0]", ...o,
});
const TURNS: Row[] = [
  turn(1, 1, "2026-12-20T09:55:00Z", "cost", { route: "reply" }), // q1 のその番（5分前）
  turn(2, 2, "2026-12-10T03:00:00Z", "cost", { route: "aix", aix: "estimate_sheet", picker: null }, { next_customer_kind: "thanks", next_at: "2026-12-10T05:00:00Z" }),
  turn(3, 2, "2026-12-11T03:00:00Z", "ack", { route: "reply" }), // 同じ会話の2つ目（遠い）
  turn(4, 3, "2026-12-19T03:00:00Z", "cost", { route: "reply" }, { next_customer_kind: "question", next_at: "2026-12-21T00:00:00Z" }), // その後は番より後
  turn(5, 4, "2026-12-20T09:00:00Z", "cost", { route: "aix", aix: "property_check_result", picker: "available" }), // 送信が番より後
  turn(6, 1, "2026-12-18T03:00:00Z", "cost", { route: "reply" }), // 同じ会話
  turn(7, 5, "2026-12-25T03:00:00Z", "cost", { route: "reply" }), // 番より後
  turn(9, 6, "2026-12-01T03:00:00Z", "cost", { route: "reply" }, { embedding_v2: null }),
  // 本線でない行（追客・ほかのスタッフの後・読めない型＝turn-row-kind の A3・embedding_v2 は持たない）。同じ場面・送信は番より前＝分けないと割合に混ざる
  turn(10, 7, "2026-12-15T03:00:00Z", "cost", { route: "aix", aix: "estimate_sheet", picker: null, turn: "followup" }, { embedding_v2: null, situation: "" }),
  turn(11, 1, "2026-12-20T09:59:00Z", "cost", { route: "reply", turn: "after_other" }, { embedding_v2: null, situation: "" }),
  turn(12, 7, "2026-12-16T03:00:00Z", "cost", { route: "reply", turn: "" }, { embedding_v2: null, situation: "" }),
];
const SENT: Record<number, string> = { 1: "2026-12-20T10:05:00Z", 2: "2026-12-10T03:10:00Z", 3: "2026-12-11T03:10:00Z", 4: "2026-12-19T03:10:00Z", 5: "2026-12-20T10:30:00Z", 6: "2026-12-18T03:10:00Z", 7: "2026-12-25T03:10:00Z", 9: "2026-12-01T03:10:00Z", 10: "2026-12-15T03:10:00Z", 11: "2026-12-20T09:59:30Z", 12: "2026-12-16T03:10:00Z" };
const MESSAGES: Row[] = Object.entries(SENT).map(([n, at]) => ({ id: U(Number(n)), created_at: at, text: "ありがとうございます。作った文です。" }));
const DIST: Record<string, number> = { [`msg:${U(2)}`]: 0.2, [`msg:${U(3)}`]: 0.3, [`msg:${U(4)}`]: 0.25, [`msg:${U(5)}`]: 0.1, [`msg:${U(6)}`]: 0.05, [`msg:${U(7)}`]: 0.05 };
const SDT: Row[] = [
  { id: D(1), is_current: true, priority: 1, tags: [], created_at: "2026-12-01T00:00:00Z", title: "決め1", insight: "中身1" },
  { id: D(2), is_current: true, priority: 1, tags: [], created_at: "2026-12-25T00:00:00Z", title: "決め2（番より後）", insight: "中身2" },
  { id: D(3), is_current: true, priority: 0, tags: ["絶対・最優先"], created_at: "2026-10-01T00:00:00Z", title: "P0 の決め", insight: "頭に入る" },
  { id: D(4), is_current: true, priority: 2, tags: ["竹内さんの決定"], created_at: "2026-11-01T00:00:00Z", title: "札の決め", insight: "中身4" },
  { id: D(5), is_current: true, priority: 2, tags: [], created_at: "2026-11-01T00:00:00Z", title: "実装の知見", insight: "決めではない" },
];
const THOUGHTS: Row[] = [
  { id: "or:a", name: "考えA", statement: "作った言い分", when_yes: null, when_no: null, scenes: [], retired_by: null, kb_ids: [D(1)], evidence_record_ids: [11] },
  { id: "em:w", name: "仕事の考え", statement: "頭の固定の部分", when_yes: null, when_no: null, scenes: ["work"], retired_by: null, kb_ids: [], evidence_record_ids: [12] },
];
const TABLES: Record<string, Row[]> = {
  conductor_turn_vectors: TURNS, messages: MESSAGES, system_design_thinking: SDT, takeuchi_thoughts: THOUGHTS,
  aix_registry: [{ key: "estimate_sheet", button: "見積書", picker_label: null, meaning: "作った意味", when_use: "作った時", boundary: "作った境目", is_current: true }],
  takeuchi_records: [{ id: 11, origin_ref: `oq:${Q(1)}` }, { id: 12, origin_ref: `kb:${D(5)}` }],
  owner_questions: [{ id: Q(1), kb_id: null, ref_exam_qid: "q7", ref_watch_turn_id: 55 }, { id: Q(2), kb_id: D(1), ref_exam_qid: "q8", ref_watch_turn_id: null }, { id: Q(3), kb_id: null, ref_exam_qid: "q9", ref_watch_turn_id: null }],
  line_watch_turns: [{ id: 55, conversation_id: C(7), customer_turn_at: "2026-12-15T01:00:00Z" }],
  takeuchi_compose_examples: [{ message_id: U(4), main_line: "作った要旨" }],
  // 立っている AIX（1行目が記録の始まり・q1 の番は 2026-12-20T10:00）
  aix_action_items: [
    { conversation_id: C(3), action: "estimate_sheet", check_pattern: null, status: "done", created_at: "2026-09-12T06:01:00Z", done_at: "2026-09-12T08:00:00Z", updated_at: "2026-09-12T08:00:00Z" },
    { conversation_id: C(1), action: "estimate_sheet", check_pattern: null, status: "pending", created_at: "2026-12-20T07:00:00Z", done_at: null, updated_at: "2026-12-20T07:00:00Z" },
    { conversation_id: C(1), action: "property_check_result", check_pattern: "available", status: "done", created_at: "2026-12-19T00:00:00Z", done_at: "2026-12-20T09:00:00Z", updated_at: "2026-12-20T09:00:00Z" },
    { conversation_id: C(1), action: "viewing_invite", check_pattern: null, status: "dismissed", created_at: "2026-12-20T09:59:50Z", done_at: null, updated_at: "2026-12-20T12:00:00Z" },
    { conversation_id: C(1), action: "meeting_place", check_pattern: null, status: "done", created_at: "2026-12-20T08:00:00Z", done_at: "2026-12-20T11:00:00Z", updated_at: "2026-12-20T11:00:00Z" },
    { conversation_id: C(2), action: "phone_call", check_pattern: null, status: "pending", created_at: "2026-12-20T07:00:00Z", done_at: null, updated_at: "2026-12-20T07:00:00Z" },
  ],
};

/** 表の列か、actual の中の鍵（PostgREST の JSON の道）。select の別名 turn は読む時に付ける（鍵が無い行は null） */
const colOf = (r: Row, c: string): unknown => (c === "actual->>turn" ? ((r.actual as Row | undefined)?.turn ?? null) : (r[c] ?? null));

function fakeDb() {
  const reads: Array<{ table: string; desc: string[] }> = [];
  const rpcs: Array<Record<string, unknown>> = [];
  const sb = {
    from: (table: string) => {
      const fs: Array<(r: Row) => boolean> = [], desc: string[] = [];
      let lo = 0, hi = Number.POSITIVE_INFINITY, lim = Number.POSITIVE_INFINITY, alias = false;
      const q: Record<string, unknown> = {};
      Object.assign(q, {
        select: (c: string) => { if (table === "conductor_turn_vectors" && String(c).includes("turn:actual->>turn")) { alias = true; desc.push("select.turn"); } return q; },
        eq: (c: string, v: unknown) => { fs.push((r) => r[c] === v); desc.push(`eq.${c}`); return q; },
        is: (c: string, v: unknown) => { fs.push((r) => colOf(r, c) === v); desc.push(`is.${c}`); return q; },
        not: (c: string, op: string, v: string) => { desc.push(`not.${c}.${op}.${v}`); if (op === "cs" && v === "{work}") fs.push((r) => !((r[c] as string[] | undefined) ?? []).includes("work")); return q; },
        in: (c: string, vs: unknown[]) => { fs.push((r) => vs.includes(r[c])); desc.push(`in.${c}`); return q; },
        order: () => q,
        range: (a: number, b: number) => { lo = a; hi = b; desc.push("range"); return q; },
        limit: (n: number) => { lim = n; desc.push("limit"); return q; },
        then: (res: (v: { data: Row[]; error: null }) => unknown) => {
          reads.push({ table, desc });
          const rows = (TABLES[table] ?? []).filter((r) => fs.every((f) => f(r)));
          return res({ data: rows.slice(lo, Math.min(hi + 1, rows.length)).slice(0, lim).map((r) => (alias ? { ...r, turn: colOf(r, "actual->>turn") } : { ...r })), error: null });
        },
      });
      return q;
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      rpcs.push({ name, ...args });
      if (name === "match_conductor_focus") {
        const before = Date.parse(String(args.p_before));
        const rows = TURNS.filter((r) => r.embedding_v2 != null && r.writer === args.p_writer && Date.parse(String(r.turn_at)) < before && r.conversation_id !== args.p_exclude_conv && DIST[String(r.source_key)] != null)
          .map((r) => ({ source_key: r.source_key, distance: DIST[String(r.source_key)] })).filter((h) => h.distance <= Number(args.max_distance)).sort((a, b) => a.distance - b.distance).slice(0, Number(args.match_count));
        return { data: rows, error: null };
      }
      if (name === "match_design_thinking_exact") return { data: [{ id: D(2), similarity: 0.9 }, { id: D(3), similarity: 0.85 }, { id: D(1), similarity: 0.8 }, { id: D(5), similarity: 0.75 }, { id: D(4), similarity: 0.7 }], error: null };
      return { data: null, error: { message: `知らない RPC ${name}` } };
    },
  } as unknown as SupabaseClient;
  return { sb, reads, rpcs };
}

const P1: St2Problem = { id: "q1", conv: C(1), at: "2026-12-20T10:00:00Z", sub: "cost:rent", accept: ["返信"], customer: "作ったお客様の言葉", context: [{ s: "staff", t: "募集状況を確認させて頂きます", ago: 90 }, { s: "customer", t: "作ったお客様の言葉", ago: 0 }] };
const P2: St2Problem = { id: "q2", conv: C(9), at: "2026-12-21T10:00:00Z", sub: "ack", accept: ["返信"], customer: "作った言葉", context: [] };
const GOLD: St2Problem[] = [
  P1, P2,
  { id: "q3", conv: C(8), at: "2026-12-18T01:00:00Z", sub: "cost:x", accept: ["2段:check"] },
  { id: "q4", conv: C(8), at: "2026-12-20T01:00:00Z", sub: "cost:x", accept: ["返信"] }, // 同じ日＝数えない
  { id: "q5", conv: C(8), at: "2026-12-17T01:00:00Z", sub: "ack", accept: ["なし"] }, // 別の場面
];

(async () => {
  console.log("頭の読み");
  {
    const f = fakeDb();
    const h = await loadBrainHead(f.sb);
    t("頭: P0 は priority 0 の今の行だけ", h.head.p0.length === 1 && h.head.p0[0].id === D(3));
    t("頭: 考えは表の側で work の絞り（仕事の考えは届かない）", h.head.thoughts.map((x) => x.id).join(",") === "or:a" && f.reads.some((r) => r.table === "takeuchi_thoughts" && r.desc.includes("not.scenes.cs.{work}") && r.desc.includes("is.retired_by")));
    t("頭: AIX-META は今の行", h.head.aix.length === 1 && h.head.aix[0].key === "estimate_sheet");
    t("頭: 考えの決め（uuid）と根拠の記録の id", h.thoughtKbFull.has(D(1)) && h.evidenceIds.join(",") === "11");
    const o = await loadOriginIn(f.sb, h, new Map([["q1", []]]));
    t("元の番の材料: 根拠の問い（oq）と考えの決め（kb_ids）から生まれた問いの問題 id（q7・q8・q9 は外）", [...o.qids].sort().join(",") === "q7,q8", [...o.qids]);
    t("元の番の材料: 問いが指す番（会話と時刻）", o.watchTurns.length === 1 && o.watchTurns[0].conv === C(7));
    t("元の番の材料: 考えの決めの頭8字", o.thoughtKb8.has(D(1).slice(0, 8)) && !o.thoughtKb8.has(D(5).slice(0, 8)));
    const mk = (p: Partial<St2OriginProblem>): St2OriginProblem => ({ id: "qx", conv: C(1), at: "2026-12-20T10:00:00Z", ...p });
    t("元の番: 問題に結んだ考え", originWhyOf(mk({ thoughts: ["or:a"] }), o) === "問題に結んだ考え");
    t("元の番: 考えの元の問いの問題", originWhyOf(mk({ id: "q8" }), o) === "考えの元の問い");
    t("元の番: 問いが指す番（同じ会話・15分以内）", originWhyOf(mk({ conv: C(7), at: "2026-12-15T01:10:00Z" }), o) === "考えの元の問いの番" && originWhyOf(mk({ conv: C(7), at: "2026-12-15T02:00:00Z" }), o) === null);
    t("元の番: 正解の元の決めが考えの決め（問題集の decisions・札の answerKb）", originWhyOf(mk({ decisions: [{ kb: D(1).slice(0, 8) }] }), o) === "正解の元の決めが考えの決め" && originWhyOf(mk({ id: "q20" }), { ...o, answerKb8: new Map([["q20", [D(1).slice(0, 8)]]]) }) === "正解の元の決めが考えの決め");
    t("元の番: どれでもない番は null（それ以外に数える）", originWhyOf(mk({ thoughts: ["pr:zz"], decisions: [{ kb: "ffffffff" }] }), o) === null);
  }

  console.log("後ろの読み（近い番・近い決め・場面の割合）");
  {
    const f = fakeDb();
    const { tails, stat } = await loadBrainTails(f.sb, [P1, P2], GOLD, { likeN: 8, kbN: 6 });
    const a = tails.get("q1")!, b = tails.get("q2")!;
    t("結ぶ: q1 はその番の行（同じ会話・10分以内・埋め込みあり）と結べる・q2 は結べない", a.joined && !b.joined && stat.joined === 1 && stat.noJoin === 1, stat);
    t("結べない番は近い番・近い決めが空（新しく埋め込まない）", b.like.length === 0 && b.decisions.length === 0 && f.rpcs.filter((r) => r.name === "match_conductor_focus").length === 1);
    const rpc = f.rpcs.find((r) => r.name === "match_conductor_focus")!;
    t("近い番の RPC: p_before＝その番の時刻・同じ会話を外す・竹内さんだけ・問いは結んだ行の埋め込み", rpc.p_before === P1.at && rpc.p_exclude_conv === C(1) && rpc.p_writer === "takeuchi" && rpc.query_embedding === "[1,0,0]", rpc);
    t("近い番: 近い順・1会話1つ（同じ会話の遠い番は外す）・送信が番より後の番は外す", a.like.map((l) => l.ref).join(",") === `msg:${U(2)},msg:${U(4)}`, a.like.map((l) => l.ref));
    t("近い番: 答えがその番より後で外した数", stat.likeAfterDropped === 1, stat);
    t("近い番: knownAt＝竹内さんの送信の時刻・at＝お客様のまとまりの時刻", a.like[0].knownAt === SENT[2] && a.like[0].at === "2026-12-10T03:00:00Z");
    t("近い番: 試験の符号（AIX の種類・返信は送った文の約束から）", a.like[0].code === "AIX:estimate_sheet" && a.like[1].code === "返信", a.like.map((l) => l.code));
    t("近い番: その後は番より前に来た次のお客様の反応だけ（会話の行き先は入れない）", (a.like[0].after ?? "").includes("お礼・了承") && a.like[1].after === null && !(a.like[0].after ?? "").includes("行き先"));
    t("近い番: 返信の要旨（compose の main_line）を借りる", a.like[1].did.includes("作った要旨"), a.like[1].did);
    t("近い決め: その番より前に作った決めの行だけ・P0 と決めでない行は外す・近い順", a.decisions.map((d) => d.id).join(",") === `${D(1)},${D(4)}`, a.decisions.map((d) => d.id));
    t("近い決め: その番より後に作った決めを外した数", stat.kbAfterDropped === 1, stat);
    t("場面の割合（問題）: 前の日付・同じ場面の金の正解だけ（同じ日・別の場面・その問題は数えない）", a.dist.exam.n === 1 && a.dist.exam.rows[0].code === "2段:check", a.dist.exam);
    t("場面の割合（近さの表）: 同じ場面・送信がその番より前の竹内さんの番", a.dist.turns.n === 4 && a.dist.turns.rows.map((r) => `${r.code}:${r.n}`).join(",") === "返信:3,AIX:estimate_sheet:1", a.dist.turns);
    t("本線だけ: 追客・ほかのスタッフの後・読めない型の行は数えない（近さの表の番・送信の時刻・その番の行）・数だけ残す", stat.turnRows === 8 && stat.sendTimes === 8 && JSON.stringify(stat.a3) === JSON.stringify({ followup: 1, after_other: 1, unknown: 1 })
      && f.reads.some((r) => r.table === "conductor_turn_vectors" && r.desc.includes("select.turn") && r.desc.includes("range")) && f.reads.some((r) => r.table === "conductor_turn_vectors" && r.desc.includes("is.embedding_v2") && r.desc.includes("is.actual->>turn")), stat);
    t("読み: messages は id の束ごとに limit・大きな表は range で頁", f.reads.filter((r) => r.table === "messages").every((r) => r.desc.includes("limit")) && f.reads.some((r) => r.table === "conductor_turn_vectors" && r.desc.includes("range")) && f.reads.some((r) => r.table === "system_design_thinking" && r.desc.includes("range")));
    t("立っている AIX: その番の時刻で切る（番より前に閉じた・番の20秒の内に作られた物は入れない・番より後に閉じた物は入れる）・新しい順", (a.aix?.items ?? []).map((x) => `${x.type}:${x.sinceMin}`).join(",") === "meeting_place:120,estimate_sheet:180", a.aix);
    t("立っている AIX: 直前のこちらの返信の約束の種類（会話の文から）", JSON.stringify(a.aix?.promise) === JSON.stringify(["2段:check"]));
    t("立っている AIX: 記録のある時期の番で立っていない番は「無し」（null でない）・別の会話の物は入れない", b.aix !== null && b.aix?.items.length === 0 && JSON.stringify(b.aix?.promise) === "[]");
    const aixReads = f.reads.filter((r) => r.table === "aix_action_items");
    t("立っている AIX の読み: 問題の会話だけ（会話の束ごとに range で頁＝1,000行で切れない）・記録の始まりは1行（limit）", aixReads.length === 2 && aixReads[0].desc.includes("in.conversation_id") && aixReads[0].desc.includes("range") && !aixReads[0].desc.includes("limit")
      && aixReads[1].desc.includes("limit") && stat.aixRecordStart === "2026-09-12T06:01:00Z" && stat.aixRows === 4, { reads: aixReads, stat });
    const line = brainLoadLine(stat);
    t("1行: 本線でない行は数だけ（無ければ字は出ない）", line.includes("本線の数に入れない）: 追客 1・ほかの後 1・読めない 1") && !brainLoadLine({ ...stat, a3: { followup: 0, after_other: 0, unknown: 0 } }).includes("追客"), line);
    t("1行: 数だけ（結べた・近い番・近い決め・外した数・立っている AIX の行）", line.includes("結べた 1") && line.includes("結べない 1") && line.includes("外した 1") && line.includes("立っている AIX の行 2問（立っている物あり 1・無し 1）・記録の前で出さない 0"), line);
  }

  console.log(`\nst2-brain-load: ${pass} pass / ${fail} fail`);
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
