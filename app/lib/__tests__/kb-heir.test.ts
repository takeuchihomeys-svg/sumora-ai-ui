// 2027-01-02 作業員W1（台帳 #2235・統括役の頼み 3）: 考えの根拠の決め（kb_ids）を読む時に、退役した行の今の後継ぎへも読み替える（元の id は残す・切れた物だけ数える）
// 実行: npx tsx app/lib/__tests__/kb-heir.test.ts（自己完結・DB なし。全 PASS で exit 0）。値はすべて合成
import type { SupabaseClient } from "@supabase/supabase-js";
import { inheritKbIds, inheritThoughtKbIds, isKbUuid, kbHeirOf, kbLineMapOf, kbLineNext, thoughtKbHeirLine, KB_HEIR_MAX_HOPS, type KbLineRow } from "../kb-heir";
import { loadKbLines, thoughtsWithKbHeir, KB_LINE_CHUNK } from "../kb-heir-server";
import { missThoughtLinkOf, type ThoughtLinkLite } from "../second-takeuchi-records";

let passed = 0, failed = 0; const failures: string[] = [];
function ok(name: string, cond: boolean, detail: unknown = "") { if (cond) passed++; else { failed++; failures.push(`${name} ${typeof detail === "string" ? detail : JSON.stringify(detail)}`); } }

const K = (h: string, n: number) => `${h}-0000-4000-8000-${String(n).padStart(12, "0")}`;
const OLD = K("aaaaaaaa", 1), MID = K("cccccccc", 2), NEW = K("bbbbbbbb", 3), CUR = K("dddddddd", 4), LOOP1 = K("eeeeeeee", 5), LOOP2 = K("ffffffff", 6), DEAD = K("abcdef12", 7), GONE = K("a1b2c3d4", 8);
const row = (id: string, cur: boolean, to: string | null = null): KbLineRow => ({ id, is_current: cur, superseded_by: to });
const LINES = [row(OLD, false, MID), row(MID, false, NEW), row(NEW, true), row(CUR, true), row(LOOP1, false, LOOP2), row(LOOP2, false, LOOP1), row(DEAD, false, null), row(GONE, false, K("99999999", 9))];
const BY = kbLineMapOf(LINES);

// ── 後継ぎのたどり ──
{
  ok("今の行はそのもの（current）", kbHeirOf(CUR, BY).state === "current" && kbHeirOf(CUR, BY).heir === CUR);
  const h = kbHeirOf(OLD, BY);
  ok("退役→退役→今の行は2段たどって今の行（inherited・hops 2）", h.state === "inherited" && h.heir === NEW && h.hops === 2, h);
  ok("大文字の id でも同じ行", kbHeirOf(OLD.toUpperCase(), BY).heir === NEW);
  ok("輪（a→b→a）は切れた（broken）で止まる", kbHeirOf(LOOP1, BY).state === "broken" && kbHeirOf(LOOP1, BY).heir === null);
  ok("後継ぎの無い退役は切れた", kbHeirOf(DEAD, BY).state === "broken");
  ok("後継ぎが表に無い退役も切れた", kbHeirOf(GONE, BY).state === "broken");
  ok("表に無い id は読めない（unknown・切れたにしない）", kbHeirOf(K("12345678", 10), BY).state === "unknown");
  ok("段の上限を超える長い鎖は切れた（上限 KB_HEIR_MAX_HOPS）", (() => {
    const ids = Array.from({ length: KB_HEIR_MAX_HOPS + 2 }, (_, i) => K("0abc0000".slice(0, 8), 100 + i));
    const rows = ids.map((id, i) => row(id, i === ids.length - 1, ids[i + 1] ?? null));
    const m = kbLineMapOf(rows);
    return kbHeirOf(ids[0], m).state === "broken" && kbHeirOf(ids[2], m).state === "inherited";
  })());
  ok("uuid の形: 8字の id8 は読めない id", !isKbUuid("aaaaaaaa") && isKbUuid(OLD) && !isKbUuid(null) && !isKbUuid(""));
  ok("次に読む id: 退役した行の後継ぎのうち表に無い物だけ（uuid だけ）", JSON.stringify(kbLineNext(BY)) === JSON.stringify([K("99999999", 9)]), kbLineNext(BY));
}

// ── kb_ids の読み替え ──
{
  const a = inheritKbIds([CUR, OLD, "aaaaaaaa", DEAD], BY);
  ok("元の id は元の並び・そのままの字で前に残す（8字・切れた物も消さない）", JSON.stringify(a.ids.slice(0, 4)) === JSON.stringify([CUR, OLD, "aaaaaaaa", DEAD]), a.ids);
  ok("退役の今の後継ぎを後ろに1回だけ足す", a.ids.length === 5 && a.ids[4] === NEW && JSON.stringify(a.added) === JSON.stringify([NEW]), a);
  ok("切れた id を数える・8字は数えない・退役は2（OLD と DEAD）", JSON.stringify(a.broken) === JSON.stringify([DEAD]) && a.retired === 2 && a.unknown.length === 0, a);
  const b = inheritKbIds([OLD, NEW], BY);
  ok("後継ぎがもうある時は足さない（重ねない）", JSON.stringify(b.ids) === JSON.stringify([OLD, NEW]) && b.added.length === 0 && b.retired === 1, b);
  const c = inheritKbIds(null, BY);
  ok("kb_ids が空・null でも落ちない", c.ids.length === 0 && c.retired === 0);
}

// ── 考えの列 ──
{
  const src = [
    { id: "pr:alpha", kind: "principle", kb_ids: [OLD], status: "hypothesis" },
    { id: "ax:beta", kind: "axis", kb_ids: [CUR, DEAD], status: "confirmed" },
    { id: "or:gamma", kind: "order", kb_ids: [DEAD], status: "retired" },
    { id: "st:delta", kind: "style", kb_ids: [K("12345678", 10)], status: "hypothesis", retired_by: null },
  ];
  const keep = JSON.stringify(src);
  const r = inheritThoughtKbIds(src, BY);
  ok("読み替えた写しを返し、元の行は変えない", JSON.stringify(src) === keep && r.rows[0] !== src[0] && JSON.stringify(r.rows[0].kb_ids) === JSON.stringify([OLD, NEW]), r.rows[0]);
  ok("足す物が無い行はそのままの行", r.rows[1] === src[1] && r.rows[3] === src[3]);
  ok("退いた考えも読み替えるが数えない", r.stat.thoughts === 3 && !r.stat.broken.some((b) => b.thought === "or:gamma"), r.stat);
  ok("数: 参照 4・退役 2・読み替え 1・切れた 1（考えと id8）・表に無い 1", r.stat.refs === 4 && r.stat.retired === 2 && r.stat.inherited === 1 && JSON.stringify(r.stat.broken) === JSON.stringify([{ thought: "ax:beta", kb8: "abcdef12" }]) && r.stat.unknown === 1, r.stat);
  const line = thoughtKbHeirLine(r.stat);
  ok("1行: 切れた物を考えと id8 で出す・直し方の字つき", line.includes("参照 4") && line.includes("退役 2") && line.includes("読み替え 1") && line.includes("切れた 1（ax:beta→abcdef12") && line.includes("kb-retire") && line.includes("表に無い 1"), line);
  const zero = thoughtKbHeirLine({ thoughts: 46, refs: 143, retired: 3, inherited: 3, broken: [], unknown: 0 });
  ok("1行: 切れた 0 の日も出す（直し方の字は出さない）", zero.includes("切れた 0）") && !zero.includes("kb-retire") && !zero.includes("表に無い"), zero);
  ok("1行: 読めなかった時は元の id で結んだと書く", thoughtKbHeirLine(null, "接続が切れた").includes("読めなかった（接続が切れた）＝読み替えずに元の id で結んだ"));
}

// ── 外れを考えに結ぶ道（missThoughtLinkOf の kb）──
{
  const th: ThoughtLinkLite[] = [{ id: "pr:alpha", kind: "principle", name: "試しの考え", kb_ids: [OLD], status: "hypothesis" }];
  const part = "決め bbbbbbbb の線を外した";
  ok("前（読み替えなし）: 新しい決めの id8 からは考えに渡れない", missThoughtLinkOf(part, "pr", th).id === null);
  const heir = inheritThoughtKbIds(th, BY).rows;
  const l = missThoughtLinkOf(part, "pr", heir);
  ok("後（読み替えあり）: 新しい決めの id8 から古い決めを根拠に持つ考えへ渡れる（how kb）", l.id === "pr:alpha" && l.how === "kb", l);
  ok("元の id も残る: 古い決めの id8 からも渡れる", missThoughtLinkOf("決め aaaaaaaa の線", "pr", heir).id === "pr:alpha");
  ok("間の退役（cccccccc）は足さない＝今の後継ぎだけ", missThoughtLinkOf("決め cccccccc の線", "pr", heir).id === null);
}

// ── 読む所（偽の DB）──
type Res = { data: KbLineRow[] | null; error: { message: string } | null };
function fakeDb(rows: KbLineRow[], failAt: number | null = null) {
  const reads: number[][] = [];
  const sb = {
    from: (t: string) => {
      let ids: string[] = [];
      const q = {
        select: () => q,
        in: (_c: string, v: string[]) => { ids = v; return q; },
        then: (res: (v: Res) => unknown) => {
          if (t !== "system_design_thinking") return res({ data: null, error: { message: `知らない表 ${t}` } });
          reads.push(ids);
          if (failAt != null && reads.length === failAt) return res({ data: null, error: { message: "接続が切れた" } });
          return res({ data: rows.filter((r) => ids.includes(r.id)).map((r) => ({ ...r })), error: null });
        },
      };
      return q;
    },
  } as unknown as SupabaseClient;
  return { sb, reads };
}
(async () => {
  {
    const f = fakeDb(LINES);
    const by = await loadKbLines(f.sb, [OLD, OLD.toUpperCase(), "aaaaaaaa", CUR, DEAD]);
    ok("読むのは uuid の形の id だけ（重ねない・8字は読まない）・後継ぎは段ごと（OLD→MID→NEW で3回）", f.reads.length === 3 && f.reads[0].length === 3 && f.reads[1][0] === MID && f.reads[2][0] === NEW, f.reads);
    ok("読んだ表で2段たどれる", kbHeirOf(OLD, by).heir === NEW, [...by.keys()]);
    const many = Array.from({ length: 250 }, (_, i) => K("7777aaaa", 1000 + i));
    const g = fakeDb(many.map((id) => row(id, true)));
    await loadKbLines(g.sb, many);
    ok(`1回に読むのは ${KB_LINE_CHUNK} 本まで（250本で3回・全行は読まない）`, g.reads.length === 3 && Math.max(...g.reads.map((x) => x.length)) <= KB_LINE_CHUNK, g.reads.map((x) => x.length));
    const e = fakeDb(LINES);
    await loadKbLines(e.sb, []);
    ok("読む id が無い時は表を読まない", e.reads.length === 0);
    const gone = fakeDb(LINES);
    const gb = await loadKbLines(gone.sb, [GONE]);
    ok("後継ぎの行が表に無い時はそれ以上たどらず、切れたになる", gone.reads.length === 2 && kbHeirOf(GONE, gb).state === "broken", gone.reads);
  }
  {
    const th = [{ id: "pr:alpha", kind: "principle", kb_ids: [OLD], status: "hypothesis" }];
    const w = await thoughtsWithKbHeir(fakeDb(LINES).sb, th);
    ok("考えの列を読み替える（数つき・書かない）", !w.error && JSON.stringify(w.rows[0].kb_ids) === JSON.stringify([OLD, NEW]) && w.stat?.inherited === 1 && JSON.stringify(th[0].kb_ids) === JSON.stringify([OLD]), w);
    const bad = await thoughtsWithKbHeir(fakeDb(LINES, 1).sb, th);
    ok("読めない時は元の kb_ids のまま・数は null・訳を返す（落ちない）", bad.stat === null && bad.error?.includes("接続が切れた") === true && JSON.stringify(bad.rows[0].kb_ids) === JSON.stringify([OLD]), bad);
  }
  console.log(`kb-heir: ${passed} passed, ${failed} failed`);
  if (failed) { for (const f of failures) console.log("  FAIL " + f); process.exit(1); }
})();
