// 2027-01-02 統括役（台帳 #2304）: 決めをまとめ直す（古い行を退役して新しい行へ）度に札が切れない＝読む時に後継ぎへ引き継ぐ
// 実行: npx tsx app/lib/__tests__/kb-sit-inherit.test.ts（自己完結・DB なし。全 PASS で exit 0）
import { inheritSituations, normalizeKbSituation, turnSituationOf, matchKbSituations, type KbLineage, type KbSituation } from "../brain-kb-situation";
import { pullPriorityKb, SIT_MATCH } from "../brain-priority-server";
import sitsJson from "../kb-situations.json";

let passed = 0, failed = 0; const failures: string[] = [];
function ok(name: string, cond: boolean, detail: unknown = "") { if (cond) passed++; else { failed++; failures.push(`${name} ${typeof detail === "string" ? detail : JSON.stringify(detail)}`); } }
const sit = (id: string, p: Partial<KbSituation> = {}): KbSituation => ({ ...normalizeKbSituation(id, { triggers: ["interest"], action: "reply", about: "handling" })!, ...p });
const row = (id: string, cur: boolean, to: string | null = null, at = "2026-12-01"): KbLineage => ({ id, is_current: cur, superseded_by: to, created_at: at });
const M = (...s: KbSituation[]) => new Map(s.map((x) => [x.id, x]));

// ── 単体 ──
{
  const a = inheritSituations(M(sit("old")), [row("old", false, "new"), row("new", true)]);
  ok("1段: 札の無い後継ぎが札を引き継ぐ（id は後継ぎの id）", a.size === 1 && a.get("new")?.id === "new" && a.get("new")?.triggers.join() === "interest", [...a]);
  const b = inheritSituations(M(sit("old")), [row("old", false, "mid"), row("mid", false, "new"), row("new", true)]);
  ok("2段: 後継ぎの後継ぎまでたどる", b.size === 1 && b.has("new"), [...b.keys()]);
  const own = sit("new", { triggers: ["considering"] as never });
  ok("自分の札がある後継ぎは変えない", inheritSituations(M(sit("old"), own), [row("old", false, "new"), row("new", true)]).size === 0);
  ok("輪（a→b→a）でも止まり、何も引き継がない", inheritSituations(M(sit("a")), [row("a", false, "b"), row("b", false, "a")]).size === 0);
  ok("後継ぎが読めていない・書かれていない時は何もしない", inheritSituations(M(sit("old"), sit("x")), [row("old", false, "none"), row("x", false, null)]).size === 0);
  ok("今の行（退役していない）の札は動かさない", inheritSituations(M(sit("old")), [row("old", true, "new"), row("new", true)]).size === 0);
  const g = inheritSituations(M(sit("g", { general: true }), sit("c", { about: "content" }), sit("h", { action: "aix" })), [row("g", false, "new", "2026-12-09"), row("c", false, "new", "2026-12-08"), row("h", false, "new", "2026-12-01"), row("new", true)]);
  ok("3つが1つにまとまった時は 扱いの札を先に（全般・中身より）", g.get("new")?.action === "aix" && g.get("new")?.general === false, [...g]);
  const t = inheritSituations(M(sit("o1", { action: "reply" }), sit("o2", { action: "promise" })), [row("o1", false, "new", "2026-12-01"), row("o2", false, "new", "2026-12-20"), row("new", true)]);
  ok("同じ強さなら新しい行の札", t.get("new")?.action === "promise", [...t]);
}

// ── 引きの道（偽の DB・本物の表の札）──
const items = ((sitsJson as { items?: KbSituation[] }).items ?? []);
const OLD = items.find((s) => s.id.startsWith("442426b2"))!; // 入居の時期の言い切り → 探す
const NEW = "11111111-0000-4000-8000-000000000001", MID = "11111111-0000-4000-8000-000000000002";
const facts = { propertiesSent: 3, status: "proposing", nowMs: Date.parse("2026-12-20T00:00:00Z") }, TEXT = "1月からで入居しようと思います。";
type DbRow = { id: string; title: string; insight: string; tags: string[]; is_current: boolean; created_at: string; priority: number; superseded_by: string | null };
const db = (id: string, cur: boolean, to: string | null, title: string): DbRow => ({ id, title, insight: "本文", tags: ["竹内さんの決定"], is_current: cur, created_at: "2026-12-31T00:00:00Z", priority: 1, superseded_by: to });
/** 行を id で返す偽の DB（reads＝.in で読んだ id の数・1回ごと） */
function fakeDb(rows: DbRow[]) {
  const reads: number[] = [], P0: DbRow = { ...db("p0000000-0000-4000-8000-000000000001", true, null, "P0 の決まり"), priority: 0, tags: ["AIX"] };
  const sb = { from: () => {
    let ids: string[] | null = null; const q: Record<string, unknown> = {};
    for (const k of ["select", "eq", "order", "limit"]) q[k] = () => q;
    q.in = (_c: string, v: string[]) => { ids = v; reads.push(v.length); return q; };
    (q as { then: unknown }).then = (res: (v: unknown) => unknown) => res({ data: ids ? rows.filter((r) => ids!.includes(r.id)) : [P0], error: null });
    return q;
  } } as never;
  return { sb, reads };
}
(async () => {
  ok("試験の前提: 表に 442426b2 の札があり、この番で引かれる", !!OLD && matchKbSituations([normalizeKbSituation(OLD.id, OLD)!], turnSituationOf({ text: TEXT, ...facts }), 3, SIT_MATCH).length === 1);
  const keep = { ...process.env };
  const live = [db(OLD.id, false, MID, "古い決め"), db(MID, false, NEW, "間の決め"), db(NEW, true, null, "まとめ直した決め")];
  delete process.env.BRAIN_PRIORITY_KB_SITUATION;
  const off = fakeDb(live), a = await pullPriorityKb(off.sb, null, TEXT, facts);
  ok("off: 札の行を読まない・P0 だけ（今までと同じ）", off.reads.length === 0 && !a.err && a.rows.every((r) => r.priority === 0), { reads: off.reads, rows: a.rows.length, err: a.err });
  process.env.BRAIN_PRIORITY_KB_SITUATION = "on"; delete process.env.BRAIN_PRIORITY_KB_P1;
  const on = fakeDb(live), b = await pullPriorityKb(on.sb, null, TEXT, facts);
  ok("on: 退役した行の札で、まとめ直した決めが引かれる（2段たどる）", !b.err && b.rows.some((r) => r.id === NEW && r.title.includes("まとめ直した決め")), { err: b.err, rows: b.rows.map((r) => r.id.slice(0, 8)) });
  ok("on: 退役した行は出ない", !b.rows.some((r) => r.id === OLD.id || r.id === MID), b.rows.map((r) => r.id.slice(0, 8)));
  ok("on: 読むのは 表の id（100ずつ）＋後継ぎの2段だけ（全行は読まない）", on.reads.reduce((x, y) => x + y, 0) === items.length + 2 && Math.max(...on.reads) <= 100, on.reads);
  process.env = keep;
  console.log(`kb-sit-inherit: ${passed} passed, ${failed} failed`);
  if (failed) { for (const f of failures) console.log("  FAIL " + f); process.exit(1); }
})();
