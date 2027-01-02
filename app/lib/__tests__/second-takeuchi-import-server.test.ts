// 実行: npx tsx app/lib/__tests__/second-takeuchi-import-server.test.ts
// 2026-12-24 作業員W1（台帳 #1613）: 第2の竹内の取り込みの読み書きを、手元の作り物の DB（下の FakeDb・本物の DB には繋がない）で通す。
//   dry は書かない／write は書く・2回目は重ねない／手本の表の二重の印／窓の前の行への印／元の決めの退役／問いの予想（人の採点は残す）・スイッチの既定。
//   値はすべて合成（名前は「架空」・物件はサンプルハイツ北堀江 101号室）
import type { SupabaseClient } from "@supabase/supabase-js";
import { importSecondTakeuchi, importQuestionPredictions, recordIdsByOrigin, fullIdsOf, secondTakeuchiImportOn, secondTakeuchiPredictOn, secondTakeuchiPointerKeepOn, st2UnknownWriter } from "../second-takeuchi-import-server";
import { YUMA_CONVERSATION_ID } from "../test-conversations";
import { pressGroupsOf, type PressRowLite } from "../takeuchi-press-once";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }

type Row = Record<string, unknown>;
const getv = (r: Row, c: string): unknown => { if (c.includes("->>")) { const [a, b] = c.split("->>"); return (r[a] as Row | null | undefined)?.[b] ?? null; } return r[c]; };
const cmp = (a: unknown, b: unknown) => String(a ?? "").localeCompare(String(b ?? ""));
type Res = { data: Row[] | null; error: { message: string } | null; count?: number | null };
class Q implements PromiseLike<Res> {
  private filters: Array<(r: Row) => boolean> = []; private op: "select" | "upsert" | "update" = "select"; private cols = "*"; private wantSel = false; private head = false;
  private rng: [number, number] | null = null; private lim: number | null = null; private payload: unknown = null; private opts: { onConflict?: string; ignoreDuplicates?: boolean } = {};
  constructor(private db: FakeDb, private table: string) {}
  select(c = "*", o: { count?: string; head?: boolean } = {}) { if (this.op === "select") { this.cols = c; this.head = !!o.head; } else this.wantSel = true; return this; }
  eq(c: string, v: unknown) { this.filters.push((r) => getv(r, c) === v); return this; }
  neq(c: string, v: unknown) { this.filters.push((r) => getv(r, c) !== v); return this; }
  gte(c: string, v: unknown) { this.filters.push((r) => getv(r, c) != null && cmp(getv(r, c), v) >= 0); return this; }
  lt(c: string, v: unknown) { this.filters.push((r) => getv(r, c) != null && cmp(getv(r, c), v) < 0); return this; }
  lte(c: string, v: unknown) { this.filters.push((r) => getv(r, c) != null && cmp(getv(r, c), v) <= 0); return this; }
  in(c: string, xs: unknown[]) { const s = new Set(xs); this.filters.push((r) => s.has(getv(r, c))); return this; }
  is(c: string, _v: null) { this.filters.push((r) => getv(r, c) == null); return this; }
  contains(c: string, xs: unknown[]) { this.filters.push((r) => xs.every((x) => ((getv(r, c) as unknown[]) ?? []).includes(x))); return this; }
  overlaps(c: string, xs: unknown[]) { this.filters.push((r) => xs.some((x) => ((getv(r, c) as unknown[]) ?? []).includes(x))); return this; }
  not(c: string, op: string, v: string) { if (op !== "in") throw new Error(`not.${op} は作っていない`); const s = new Set(v.replace(/^\(|\)$/g, "").split(",")); this.filters.push((r) => !s.has(String(getv(r, c)))); return this; }
  order() { return this; }
  range(a: number, b: number) { this.rng = [a, b]; return this; }
  limit(n: number) { this.lim = n; return this; }
  upsert(rows: Row[], o: { onConflict?: string; ignoreDuplicates?: boolean } = {}) { this.op = "upsert"; this.payload = rows; this.opts = o; return this; }
  update(v: Row) { this.op = "update"; this.payload = v; return this; }
  then<A = Res, B = never>(ok?: ((v: Res) => A | PromiseLike<A>) | null, ng?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return Promise.resolve(this.run()).then(ok, ng);
  }
  private run(): Res {
    const tb = (this.db.tables[this.table] ??= []);
    if (this.op === "upsert") {
      const keys = String(this.opts.onConflict ?? "id").split(",");
      const key = (r: Row) => keys.map((k) => String(r[k])).join("|");
      const out: Row[] = [];
      for (const r of this.payload as Row[]) {
        const hit = tb.find((x) => key(x) === key(r));
        if (hit) { if (!this.opts.ignoreDuplicates) { Object.assign(hit, r); out.push(hit); } continue; }
        const row = { id: ++this.db.seq, ...r }; tb.push(row); out.push(row);
      }
      this.db.writes.push(this.table);
      return { data: this.wantSel ? out : null, error: null };
    }
    let rows = tb.filter((r) => this.filters.every((f) => f(r)));
    if (this.op === "update") { for (const r of rows) Object.assign(r, this.payload as Row); this.db.writes.push(this.table); return { data: this.wantSel ? rows : null, error: null }; }
    if (this.head) return { data: null, count: rows.length, error: null };
    if (this.rng) rows = rows.slice(this.rng[0], this.rng[1] + 1);
    if (this.lim != null) rows = rows.slice(0, this.lim);
    if (this.cols.includes("staff_writer:verdict_detail->>staff_writer")) rows = rows.map((r) => ({ ...r, staff_writer: getv(r, "verdict_detail->>staff_writer") }));
    return { data: rows.map((r) => ({ ...r })), error: null };
  }
}
class FakeDb { tables: Record<string, Row[]> = {}; seq = 0; writes: string[] = []; from(t: string) { return new Q(this, t); } }
const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const at = (d: string) => new Date(d).toISOString();
const CONV = "c0000000-0000-4000-8000-000000000001";
function seed(): FakeDb {
  const db = new FakeDb();
  db.tables.conversations = [{ id: CONV, customer_name: "架空 花子", call_name: null }];
  db.tables.system_design_thinking = [
    { id: U(1), title: "【決定】確認の結果の後も内覧へ誘う", context: "竹内さん「確認の結果の後も誘って」", tags: ["竹内さんの決定", "場面:内覧"], priority: 1, is_current: true, created_at: at("2026-12-24T06:00:00Z") },
    { id: U(2), title: "【決定】古い決め", context: null, tags: ["竹内さんの決定"], priority: 1, is_current: false, created_at: at("2026-12-01T00:00:00Z"), retired_at: at("2026-12-24T05:00:00Z"), retired_reason: "上書き" },
    { id: U(3), title: "【決定】細かい実装の型", context: null, tags: ["竹内さんの決定"], priority: 2, is_current: true, created_at: at("2026-12-24T06:30:00Z") },
    { id: U(4), title: "診断: 型", context: null, tags: ["汎用"], priority: 2, is_current: true, created_at: at("2026-12-24T06:31:00Z") },
  ];
  db.tables.owner_pointers = [
    { id: 11, said_at: at("2026-12-24T06:01:00Z"), quote: "誘って", areas: [], kb_ids: [], source: "kb", source_ref: U(1), created_at: at("2026-12-24T06:01:00Z") },
    { id: 12, said_at: at("2026-12-24T06:02:00Z"), quote: "物件の当てが弱い", areas: ["AIX"], kb_ids: ["00000000"], source: "meeting", source_ref: null, created_at: at("2026-12-24T06:02:00Z") },
  ];
  db.tables.owner_questions = [
    { id: U(20), topic: "第2の竹内", question: "表を4つに？", recommended: "4つにする", status: "answered", answer: "4つにする（おすすめ）", answered_at: at("2026-12-24T06:45:00Z"), kb_id: null, created_at: at("2026-12-24T06:42:00Z"), ai_verdict: null, owner_verdict: null },
    { id: U(21), topic: "x", question: "y", recommended: "A", status: "obsolete", answer: "B", answered_at: at("2026-12-24T06:45:00Z"), kb_id: null, created_at: at("2026-12-24T06:40:00Z"), ai_verdict: null, owner_verdict: null },
  ];
  const tk = { staff_writer: "takeuchi", staff_writer_confidence: "sure" };
  db.tables.messages = [
    { id: "m1", conversation_id: CONV, sender: "customer", text: "架空です。サンプルハイツ北堀江 101号室は空いてますか？", created_at: at("2026-12-24T03:00:00Z") },
    { id: "m2", conversation_id: CONV, sender: "staff", text: "架空さん、空室でございます。", created_at: at("2026-12-24T03:05:00Z"), is_aix_generated: false, line_message_id: "L2", ...tk },
    { id: "m3", conversation_id: CONV, sender: "staff", text: "【物件確認した】空室でした", created_at: at("2026-12-24T03:06:00Z"), is_aix_generated: true, line_message_id: "L3", ...tk },
    { id: "m4", conversation_id: CONV, sender: "staff", text: "別のスタッフの文", created_at: at("2026-12-24T03:07:00Z"), is_aix_generated: false, line_message_id: "L4", staff_writer: "employee", staff_writer_confidence: "sure" },
  ];
  db.tables.aix_usage_logs = [{ id: U(30), aix_type: "property_check_result", check_pattern: "available", line_message_id: "L3", conversation_id: CONV, created_at: at("2026-12-24T03:06:00Z") }];
  db.tables.line_watch_turns = [
    { id: 501, conversation_id: CONV, customer_turn_at: at("2026-12-24T03:00:00Z"), draft_first: "確認いたします。", staff_texts: [{ at: at("2026-12-24T03:05:00Z"), burst: true, text: "架空さん、空室でございます。" }], staff_first_at: at("2026-12-24T03:05:00Z"), scene_key: "question", verdict_detail: { staff_writer: "takeuchi" } },
  ];
  db.tables.takeuchi_compose_examples = [{ message_id: "m2", sent_at: at("2026-12-24T03:05:00Z"), built_at: at("2026-12-24T03:20:00Z") }];
  db.tables.takeuchi_exemplars = [];
  db.tables.second_takeuchi_examples = [{ id: 7, src: U(30), created_at: at("2026-12-24T03:10:00Z") }];
  return db;
}
const asSb = (db: FakeDb) => db as unknown as SupabaseClient;
const SINCE = "2026-12-23T15:00:00Z";
const UNTIL = "2026-12-31T00:00:00Z";

(async () => {
  console.log("スイッチ（記録だけ・既定 all・=off で止まる）");
  t("取り込みは既定 on・=off で止まる", secondTakeuchiImportOn({}) && !secondTakeuchiImportOn({ SECOND_TAKEUCHI_IMPORT: "off" }));
  t("帳面の写しを残すのは既定 on・=off で今まで通り（12/24 夜 W1 #1635 (b)）", secondTakeuchiPointerKeepOn({}) && !secondTakeuchiPointerKeepOn({ SECOND_TAKEUCHI_POINTER_KEEP: "off" }));
  t("予想は既定 on・=off で止まる", secondTakeuchiPredictOn({}) && !secondTakeuchiPredictOn({ SECOND_TAKEUCHI_PREDICT: "off" }));

  console.log("dry（数えるだけ）");
  {
    const db = seed();
    const r = await importSecondTakeuchi(asSb(db), { sinceIso: SINCE, untilIso: UNTIL, write: false, peek: 1 });
    t("書かない", db.writes.length === 0 && r.dry && r.written === 0, JSON.stringify(db.writes));
    t("種類ごとの数（決め1・打ち合わせ1・答え1・文1・AIX1・直した下書き1）", r.built.decision === 1 && r.built.meeting === 1 && r.built.answer === 1 && r.built.sent_line === 1 && r.built.pressed_aix === 1 && r.built.edited_draft === 1, JSON.stringify(r.built));
    t("入れない物は理由ごと（P2 の決め・決めでない行。ほかのスタッフの送信は読みで外す＝数に出ない）", r.skipped["kb:not_p01"] === 1 && r.skipped["kb:not_owner"] === 1 && !Object.keys(r.skipped).some((k) => k.startsWith("msg:")), JSON.stringify(r.skipped));
    t("二重の印（帳面の kb・手本の tc・st2）を当てた", r.merges.built === 3 && r.merges.applied === 3 && r.merges.unresolved === 0, JSON.stringify(r.merges));
    t("目読みの文は伏せてある（お客様の名前が無い）", !!r.peeks?.length && r.peeks.every((p) => !p.quote.includes("架空") && !(p.context ?? "").includes("架空")), JSON.stringify(r.peeks));
    t("文は数の報告に入らない（peek を頼まない時）", (await importSecondTakeuchi(asSb(seed()), { sinceIso: SINCE, untilIso: UNTIL, write: false })).peeks === undefined);
  }

  console.log("write（書く）・2回目は重ねない");
  {
    const db = seed();
    const r1 = await importSecondTakeuchi(asSb(db), { sinceIso: SINCE, untilIso: UNTIL, write: true });
    const recs = db.tables.takeuchi_records ?? [];
    t("記録を書いた", r1.ok && r1.written === recs.length && recs.length === 6, JSON.stringify({ w: r1.written, n: recs.length, e: r1.errors }));
    const byRef = new Map(recs.map((x) => [String(x.origin_ref), x]));
    t("帳面の kb は決めの行の also_in", JSON.stringify(byRef.get(`kb:${U(1)}`)?.also_in) === JSON.stringify(["op:11"]));
    t("手本の tc は送信の行・st2 は AIX の行の also_in（AIX の行は msg:m3 も持つ）", JSON.stringify(byRef.get("msg:m2")?.also_in) === JSON.stringify(["tc:m2"]) && JSON.stringify(byRef.get(`aix:${U(30)}`)?.also_in) === JSON.stringify(["msg:m3", "st2:7"]));
    t("直した下書きは送信の msg: を also_in に（時刻で引いた）", JSON.stringify(byRef.get("turn:501")?.also_in) === JSON.stringify(["msg:m2"]));
    t("退役した決めの行に retired_at（窓の中で退役）", r1.retiredMarked === 0 && !byRef.has(`kb:${U(2)}`), "窓の前に入った決めは窓の取り込みでは作らない");
    const r2 = await importSecondTakeuchi(asSb(db), { sinceIso: SINCE, untilIso: UNTIL, write: true });
    t("2回目は重ねない（written 0・already 6）", r2.written === 0 && r2.already === 6 && (db.tables.takeuchi_records ?? []).length === 6, JSON.stringify({ w: r2.written, a: r2.already }));
    // 窓の前に入った決めが窓の中で退役した時: 表の行に retired_at を書き足す
    db.tables.takeuchi_records.push({ id: ++db.seq, origin_ref: `kb:${U(2)}`, kind: "decision", retired_at: null, also_in: [] });
    const r3 = await importSecondTakeuchi(asSb(db), { sinceIso: SINCE, untilIso: UNTIL, write: true, sources: ["kb"] });
    const old = (db.tables.takeuchi_records ?? []).find((x) => x.origin_ref === `kb:${U(2)}`);
    t("窓の前の決めの退役を書き足す（消さない）", r3.retiredMarked === 1 && old?.retired_at === at("2026-12-24T05:00:00Z") && old?.retired_reason === "上書き");
    // 窓の中で作られた手本が、窓の前に入った送信の写しだった時: 表の行の also_in に足す
    db.tables.takeuchi_exemplars.push({ id: "tx9", source_turn: "m2", updated_at: at("2026-12-24T08:00:00Z") });
    const r4 = await importSecondTakeuchi(asSb(db), { sinceIso: "2026-12-24T07:00:00Z", untilIso: UNTIL, write: true, sources: ["ex"] });
    t("窓の前の行への二重の印（表の行に足す）", r4.merges.unresolved === 1 && r4.merges.existingUpdated === 1 && JSON.stringify((db.tables.takeuchi_records ?? []).find((x) => x.origin_ref === "msg:m2")?.also_in) === JSON.stringify(["tc:m2", "tx:tx9"]));
    t("直した下書きの行（also_in に msg:m2）には付けない", JSON.stringify((db.tables.takeuchi_records ?? []).find((x) => x.origin_ref === "turn:501")?.also_in) === JSON.stringify(["msg:m2"]));
    // 送信の行が表に無い AIX の写し: also_in に msg: を持つ AIX の行を探す（直した下書きの行は見ない）
    db.tables.takeuchi_exemplars.push({ id: "tx10", source_turn: "m3", updated_at: at("2026-12-24T08:01:00Z") });
    const r5 = await importSecondTakeuchi(asSb(db), { sinceIso: "2026-12-24T08:00:30Z", untilIso: UNTIL, write: true, sources: ["ex"] });
    t("AIX の送信の写しは AIX の行へ", r5.merges.existingUpdated === 1 && r5.merges.missing === 0 && JSON.stringify((db.tables.takeuchi_records ?? []).find((x) => x.origin_ref === `aix:${U(30)}`)?.also_in) === JSON.stringify(["msg:m3", "st2:7", "tx:tx10"]));
    const ids = await recordIdsByOrigin(asSb(db), [`kb:${U(1)}`, "msg:none"]);
    t("origin_ref → 表の id", ids.size === 1 && typeof ids.get(`kb:${U(1)}`) === "number");
    const full = await fullIdsOf(asSb(db), "system_design_thinking", ["00000000"]);
    t("8字 → uuid（2つに当たる物は入れない）", full.size === 0, "合成の id は全部 00000000 で始まる＝2つ以上に当たる");
  }

  console.log("#1635 既に表にある行への印・種類ごとの元の数＝入った数・書き手の分からない送信");
  {
    // ① 窓の中で当てた印が、既に表にある行（ignoreDuplicates で書き換えない）にも入る（毎日の窓は3日重なる＝同じ行を作り直す）
    const db = seed();
    db.tables.takeuchi_compose_examples = [];
    const w1 = await importSecondTakeuchi(asSb(db), { sinceIso: SINCE, untilIso: UNTIL, write: true });
    t("手本が来る前に書いた送信の行は印なし", w1.ok && JSON.stringify((db.tables.takeuchi_records ?? []).find((x) => x.origin_ref === "msg:m2")?.also_in) === "[]");
    db.tables.takeuchi_compose_examples.push({ message_id: "m2", sent_at: at("2026-12-24T03:05:00Z"), built_at: at("2026-12-24T09:00:00Z") });
    const w2 = await importSecondTakeuchi(asSb(db), { sinceIso: SINCE, untilIso: UNTIL, write: true });
    t("同じ窓で作り直した送信の行（表にある）に手本の印を足す", w2.ok && w2.written === 0 && w2.merges.marksAdded === 1 && JSON.stringify(db.tables.takeuchi_records.find((x) => x.origin_ref === "msg:m2")?.also_in) === JSON.stringify(["tc:m2"]), JSON.stringify(w2.merges));
    const w3 = await importSecondTakeuchi(asSb(db), { sinceIso: SINCE, untilIso: UNTIL, write: true });
    t("3回目は足さない（重ねない）", w3.merges.marksAdded === 0 && JSON.stringify(db.tables.takeuchi_records.find((x) => x.origin_ref === "msg:m2")?.also_in) === JSON.stringify(["tc:m2"]));
    // ② 手本は作った時刻（built_at）で窓に入る（送信が窓の前でも読む）
    const late = await importSecondTakeuchi(asSb(db), { sinceIso: "2026-12-24T08:00:00Z", untilIso: UNTIL, write: false, sources: ["ex"] });
    t("送信が窓の前でも、作った時刻が窓の中の手本は読む", late.read.ex === 1 && late.merges.unresolved === 1, JSON.stringify({ read: late.read, m: late.merges }));
    // ③ 書いた後の数え: 作った行は全部表にある・印も入った・元ごとの和が合う
    const c1 = await importSecondTakeuchi(asSb(db), { sinceIso: SINCE, untilIso: UNTIL, write: false, coverage: true });
    const k = c1.coverage!.kinds;
    t("数え: 作った行は全部表にある", c1.ok && k.decision.inTable === 1 && k.meeting.inTable === 1 && k.answer.inTable === 1 && k.sent_line.inTable === 1 && k.pressed_aix.inTable === 1 && k.edited_draft.inTable === 1 && Object.values(k).every((v) => v.missing === 0 && v.built === v.inTable), JSON.stringify(k));
    t("数え: 作る口の無い種類（pointer・exemplar）は0", k.pointer.built === 0 && k.exemplar.built === 0);
    t("数え: 印も全部入った（op・tc・st2）", c1.coverage!.marks.op.inTable === 1 && c1.coverage!.marks.tc.inTable === 1 && c1.coverage!.marks.st2.inTable === 1 && Object.values(c1.coverage!.marks).every((v) => v.missing === 0 && v.noTarget === 0), JSON.stringify(c1.coverage!.marks));
    const id = c1.identity ?? {};
    t("数え: 元ごとの読んだ数＝行き先の和（kb 3＝1＋0＋2・op 2＝1＋1・msg 2・ex 2 は印）", Object.values(id).every((v) => v.gap === 0) && id.kb?.read === 3 && id.kb?.skipped === 2 && id.op?.merged === 1 && id.msg?.built === 2 && id.ex?.merged === 2 && !("mem" in id), JSON.stringify(id));
    // ④ 表から行を1つ消すと抜け・行き先の行から印を1つ消すと印の抜け
    db.tables.takeuchi_records = db.tables.takeuchi_records.filter((x) => x.origin_ref !== "turn:501");
    const aixRow = db.tables.takeuchi_records.find((x) => x.origin_ref === `aix:${U(30)}`)!;
    aixRow.also_in = (aixRow.also_in as string[]).filter((a) => a !== "st2:7");
    const wBefore = db.writes.length;
    const c2 = await importSecondTakeuchi(asSb(db), { sinceIso: SINCE, untilIso: UNTIL, write: false, coverage: true });
    t("数え: 表に無い行は抜け（8字の id）", c2.coverage!.kinds.edited_draft.missing === 1 && c2.coverage!.kinds.edited_draft.missing8[0] === "turn:501", JSON.stringify(c2.coverage!.kinds.edited_draft));
    t("数え: 行き先の行に無い印は抜け", c2.coverage!.marks.st2.missing === 1 && c2.coverage!.marks.st2.missing8[0] === "st2:7", JSON.stringify(c2.coverage!.marks.st2));
    t("dry の数えは書かない", db.writes.length === wBefore && db.tables.takeuchi_records.length === 5);
    // ⑤ 行き先なし: 入れなかった送信（空の文）の写しの手本は、理由つきで「行き先なし」（抜けに数えない）・手本の行き先の無い行は ex:no_ref
    const db5 = seed();
    db5.tables.messages.push({ id: "m5", conversation_id: CONV, sender: "staff", text: "  ", created_at: at("2026-12-24T03:08:00Z"), is_aix_generated: false, line_message_id: "L5", staff_writer: "takeuchi", staff_writer_confidence: "sure" });
    db5.tables.takeuchi_compose_examples.push({ message_id: "m5", sent_at: at("2026-12-24T03:08:00Z"), built_at: at("2026-12-24T03:20:00Z") });
    db5.tables.takeuchi_exemplars.push({ id: "tx1", source_turn: null, updated_at: at("2026-12-24T03:30:00Z") });
    await importSecondTakeuchi(asSb(db5), { sinceIso: SINCE, untilIso: UNTIL, write: true });
    const c5 = await importSecondTakeuchi(asSb(db5), { sinceIso: SINCE, untilIso: UNTIL, write: false, coverage: true });
    t("行き先なしは理由つき・抜けに数えない", c5.coverage!.marks.tc.noTarget === 1 && c5.coverage!.marks.tc.noTargetWhy["msg:empty"] === 1 && c5.coverage!.marks.tc.missing === 0 && c5.coverage!.marks.tc.inTable === 1, JSON.stringify(c5.coverage!.marks.tc));
    t("手本の行き先の無い行は ex:no_ref・入れなかった送信は msg:empty・元ごとの和は合う", c5.skipped["ex:no_ref"] === 1 && c5.skipped["msg:empty"] === 1 && c5.identity?.ex?.gap === 0 && c5.identity?.msg?.gap === 0 && c5.identity?.msg?.read === 3, JSON.stringify(c5.identity));
    // ⑥ 書き手の分からない送信（テストの会話は数えない）
    const db6 = seed();
    db6.tables.messages.push(
      { id: "m6", conversation_id: CONV, sender: "staff", text: "書き手の無い送信", created_at: at("2026-12-24T03:09:00Z"), is_aix_generated: true, staff_writer: null, staff_writer_confidence: null },
      { id: "m7", conversation_id: YUMA_CONVERSATION_ID, sender: "staff", text: "テストの送信", created_at: at("2026-12-24T03:09:00Z"), is_aix_generated: false, staff_writer: null, staff_writer_confidence: null },
    );
    const uw = await st2UnknownWriter(asSb(db6), Date.parse("2026-12-25T00:00:00Z"));
    t("書き手の分からない送信: スタッフ 4・竹内さん 2・従業員 1・分からない 1（AIX 1）・テストの会話は数えない", uw.staffSends === 4 && uw.takeuchiSure === 2 && uw.employeeSure === 1 && uw.unknown === 1 && uw.unknownAix === 1 && uw.days === 30, JSON.stringify(uw));
  }

  // 2026-12-25 作業員W2（台帳 #1682 の決め2）: 押した AIX の1回＝1行（2通目以降は同じ押しの行の also_in に msg:<id>・古い行は消さない・新しい列なし）
  console.log("#1682 決め2: 押した AIX の1回＝1行（2通目以降は同じ押しの行の also_in・=off で通ごとに1行）");
  {
    const tk2 = { staff_writer: "takeuchi", staff_writer_confidence: "sure" };
    const withPresses = (db: FakeDb) => {
      db.tables.messages.push(
        // m3 の押しの続きの2通（AIX の記録に当たらない＝前は aix_unknown の行が2つ増えた）
        { id: "m3b", conversation_id: CONV, sender: "staff", text: "【物件確認した】続きの通", created_at: at("2026-12-24T03:06:05Z"), is_aix_generated: true, line_message_id: "L3b", ...tk2 },
        { id: "m3c", conversation_id: CONV, sender: "staff", text: "【物件確認した】もう1通", created_at: at("2026-12-24T03:06:09Z"), is_aix_generated: true, line_message_id: null, ...tk2 },
        // AIX の記録の無い押し（2通・40秒の内）＝1通目の aix_unknown の行に2通目
        { id: "m8", conversation_id: CONV, sender: "staff", text: "【見積書】1通目", created_at: at("2026-12-24T05:00:00Z"), is_aix_generated: true, line_message_id: "L8", ...tk2 },
        { id: "m9", conversation_id: CONV, sender: "staff", text: "【見積書】2通目", created_at: at("2026-12-24T05:00:40Z"), is_aix_generated: true, line_message_id: "L9", ...tk2 },
      );
      return db;
    };
    const d1 = await importSecondTakeuchi(asSb(withPresses(seed())), { sinceIso: SINCE, untilIso: UNTIL, write: false, coverage: true });
    t("押しは2回＝押した AIX の行は2つ（種類つき1・記録の無い押し1）・続きの3通は印", d1.ok && d1.built.pressed_aix === 2 && d1.merges.pressOnce === 3 && d1.merges.applied === 6 && d1.merges.unresolved === 0, JSON.stringify({ b: d1.built, m: d1.merges }));
    t("元の数＝入った数（送信 6＝作った 3＋印 3）", d1.identity?.msg?.read === 6 && d1.identity?.msg?.built === 3 && d1.identity?.msg?.merged === 3 && d1.identity?.msg?.gap === 0, JSON.stringify(d1.identity?.msg));
    const db = withPresses(seed());
    const w1 = await importSecondTakeuchi(asSb(db), { sinceIso: SINCE, untilIso: UNTIL, write: true });
    const recs = db.tables.takeuchi_records ?? [];
    const byRef = new Map(recs.map((x) => [String(x.origin_ref), x]));
    t("書いた行: 前の6行＋記録の無い押しの1行（続きの通の行は作らない）", w1.ok && recs.length === 7 && !byRef.has("msg:m3b") && !byRef.has("msg:m3c") && !byRef.has("msg:m9"), JSON.stringify([...byRef.keys()]));
    t("続きの通は同じ押しの行の also_in（種類つきの行・記録の無い押しの行）", JSON.stringify(byRef.get(`aix:${U(30)}`)?.also_in) === JSON.stringify(["msg:m3", "msg:m3b", "msg:m3c", "st2:7"]) && JSON.stringify(byRef.get("msg:m8")?.also_in) === JSON.stringify(["msg:m9"]), JSON.stringify([byRef.get(`aix:${U(30)}`)?.also_in, byRef.get("msg:m8")?.also_in]));
    const rows = recs.filter((x) => x.kind === "pressed_aix").map((x) => x as unknown as PressRowLite);
    t("書いた行に読み手の関所と同じ線を当てても続きは0（落ちる行なし）", rows.length === 2 && pressGroupsOf(rows).every((g) => g.into == null), JSON.stringify(pressGroupsOf(rows)));
    const w2 = await importSecondTakeuchi(asSb(db), { sinceIso: SINCE, untilIso: UNTIL, write: true });
    t("2回目は重ねない（written 0・already 7）", w2.ok && w2.written === 0 && w2.already === 7 && (db.tables.takeuchi_records ?? []).length === 7, JSON.stringify({ w: w2.written, a: w2.already }));
    // 止める口: =off で今まで通り（通ごとに1行）
    process.env.SECOND_TAKEUCHI_PRESS_ONCE = "off";
    try {
      const off = await importSecondTakeuchi(asSb(withPresses(seed())), { sinceIso: SINCE, untilIso: UNTIL, write: false });
      t("=off で通ごとに1行（押した AIX の行 5・続きの印なし）", off.ok && off.built.pressed_aix === 5 && off.merges.pressOnce === undefined, JSON.stringify({ b: off.built, m: off.merges }));
    } finally { delete process.env.SECOND_TAKEUCHI_PRESS_ONCE; }
  }

  console.log("③問いの予想");
  {
    const db = seed();
    db.tables.takeuchi_thoughts = [{ id: "ax:certainty", status: "hypothesis" }];
    const p1 = await importQuestionPredictions(asSb(db), { sinceIso: SINCE, write: true });
    const preds = db.tables.takeuchi_predictions ?? [];
    t("obsolete の問いは入れない・おすすめで始まる答えは当たり（rule）", p1.ok && p1.built === 1 && preds.length === 1 && preds[0].verdict === "当たり" && preds[0].verdict_by === "rule:answer_starts_with_recommended", JSON.stringify(p1));
    preds[0].verdict = "外れ"; preds[0].verdict_by = "統括役"; preds[0].miss_layer = "axis"; preds[0].note = "人の採点";
    const p2 = await importQuestionPredictions(asSb(db), { sinceIso: SINCE, write: true });
    t("人が付けた当たり外れは書き換えない", p2.keptHumanVerdict === 1 && db.tables.takeuchi_predictions[0].verdict === "外れ" && db.tables.takeuchi_predictions[0].note === "人の採点" && db.tables.takeuchi_predictions.length === 1);
    const dry = await importQuestionPredictions(asSb(seed()), { sinceIso: SINCE, write: false });
    t("dry は書かない", dry.written === 0 && dry.built === 1);
  }

  // 2027-01-02 作業員W1（#2235・統括役の頼み 3）: 考えの根拠の決めが退役していても、読む時に今の後継ぎへ読み替えて外れを考えに結ぶ（元の id は残す・表には書かない）
  console.log("③問いの予想: 退役した決めの後継ぎ");
  {
    const OLD = "aaaaaaaa-0000-4000-8000-000000000001", NEW = "bbbbbbbb-0000-4000-8000-000000000002";
    const mk = (lines: Row[], cite = "bbbbbbbb") => {
      const db = seed();
      db.tables.system_design_thinking.push(...lines);
      db.tables.takeuchi_thoughts = [{ id: "pr:heir_test", kind: "principle", name: "後継ぎの試しの考え", kb_ids: [OLD], status: "hypothesis" }];
      db.tables.owner_questions = [{ id: U(40), topic: "x", question: "y", recommended: "A", status: "answered", answer: "B にする", answered_at: at("2026-12-24T07:00:00Z"), kb_id: null, created_at: at("2026-12-24T06:50:00Z"),
        ai_verdict: `予想: A｜軸: 近さの軸｜原則: 決め ${cite} の線｜自信: 中`, owner_verdict: "外れ:原則" }];
      return db;
    };
    const lines = [{ id: OLD, title: "【決定】古い決め（まとめ直し前）", is_current: false, superseded_by: NEW, tags: ["竹内さんの決定"], priority: 1, created_at: at("2026-12-01T00:00:00Z") }, { id: NEW, title: "【決定】まとめ直した決め", is_current: true, superseded_by: null, tags: ["竹内さんの決定"], priority: 1, created_at: at("2026-12-20T00:00:00Z") }];
    const d0 = mk([]);
    const p0 = await importQuestionPredictions(asSb(d0), { sinceIso: SINCE, write: true });
    t("前と同じ: 決めの系譜が表に無ければ、新しい決めの id8 から考えへ渡れない（数は表に無い 1）", p0.ok && (d0.tables.takeuchi_predictions ?? [])[0]?.miss_thought_id == null && p0.kbHeir?.unknown === 1 && p0.kbHeir?.retired === 0, JSON.stringify({ k: p0.kbHeir, p: (d0.tables.takeuchi_predictions ?? [])[0]?.miss_thought_id }));
    const d1 = mk(lines);
    const p1 = await importQuestionPredictions(asSb(d1), { sinceIso: SINCE, write: true });
    const r1 = (d1.tables.takeuchi_predictions ?? [])[0] as Row | undefined;
    t("退役した決めの今の後継ぎへ読み替えて、外れを考えに結ぶ（how kb）", p1.ok && r1?.miss_thought_id === "pr:heir_test" && ((r1?.elements as Row | null)?.miss_link as Row | undefined)?.how === "kb", JSON.stringify({ r: r1?.miss_thought_id, e: r1?.elements }));
    t("数: 参照 1・退役 1・読み替え 1・切れた 0", p1.kbHeir?.refs === 1 && p1.kbHeir?.retired === 1 && p1.kbHeir?.inherited === 1 && p1.kbHeir?.broken.length === 0 && !p1.kbHeirError, JSON.stringify(p1.kbHeir));
    t("考えの表の kb_ids は書き換えない（元の id だけ・表へ書いたのは予想の行だけ）", JSON.stringify(d1.tables.takeuchi_thoughts[0].kb_ids) === JSON.stringify([OLD]) && !d1.writes.includes("takeuchi_thoughts"), JSON.stringify({ kb: d1.tables.takeuchi_thoughts[0].kb_ids, w: d1.writes }));
    const d2 = mk(lines, "aaaaaaaa");
    await importQuestionPredictions(asSb(d2), { sinceIso: SINCE, write: true });
    t("元の id も残る: 古い決めの id8 の外れも同じ考えに結ぶ", (d2.tables.takeuchi_predictions ?? [])[0]?.miss_thought_id === "pr:heir_test");
    const d3 = mk([{ ...lines[0], superseded_by: null }]);
    const p3 = await importQuestionPredictions(asSb(d3), { sinceIso: SINCE, write: true });
    t("後継ぎの無い退役は切れたに数える（考えと決めの id8）・結べない外れは考え null のまま", JSON.stringify(p3.kbHeir?.broken) === JSON.stringify([{ thought: "pr:heir_test", kb8: "aaaaaaaa" }]) && (d3.tables.takeuchi_predictions ?? [])[0]?.miss_thought_id == null, JSON.stringify(p3.kbHeir));
  }

  console.log(`\n${pass} pass / ${fail} fail`);
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
