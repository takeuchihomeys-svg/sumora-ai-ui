// 実行: npx tsx app/lib/__tests__/takeuchi-press-once.test.ts
// 2026-12-25 作業員W2（台帳 #1682 の決め2）: 押した AIX の1回＝1行の線（取り込みと読み手の関所が同じ線）。値はすべて作った物（会話 id・時刻だけ・文なし）
import assert from "node:assert/strict";
import { pressGroupsOf, isUnknownPress, PRESS_DUP_MS, BUBBLE_GAP_MS, type PressRowLite } from "../takeuchi-press-once";
import { dedupePressedAix } from "../../../scripts/lib/full-record-turns";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const T0 = Date.parse("2026-12-20T03:00:00Z");
const iso = (sec: number) => new Date(T0 + sec * 1000).toISOString();
const typed = (sec: number, conv = "c1"): PressRowLite => ({ kind: "pressed_aix", said_at: iso(sec), conversation_id: conv, source_table: "aix_usage_logs", scene_raw: "property_send" });
const unk = (sec: number, conv = "c1"): PressRowLite => ({ kind: "pressed_aix", said_at: iso(sec), conversation_id: conv, source_table: "messages", scene_raw: "aix_unknown" });
const line = (sec: number, conv = "c1"): PressRowLite => ({ kind: "sent_line", said_at: iso(sec), conversation_id: conv, source_table: "messages", scene_raw: null });

/** 前の読み手の関所（scripts/lib/full-record-turns.dedupePressedAix の 12/25 1時の形をそのまま写した物）＝線を1つにした後も残す行が同じかの物差し */
function oldDedupe(recs: ReadonlyArray<PressRowLite>): { kept: number[]; dupTyped: number; sameRun: number } {
  const typedBy = new Map<string, number[]>();
  for (const r of recs) if (r.kind === "pressed_aix" && !isUnknownPress(r)) { const c = r.conversation_id ?? ""; (typedBy.get(c) ?? typedBy.set(c, []).get(c)!).push(Date.parse(r.said_at)); }
  const order = recs.map((r, idx) => ({ r, idx })).sort((a, b) => a.r.said_at.localeCompare(b.r.said_at) || a.idx - b.idx);
  const keep = new Set<number>(); const lastUnknown = new Map<string, number>();
  let dupTyped = 0, sameRun = 0;
  for (const { r, idx } of order) {
    if (!isUnknownPress(r)) { keep.add(idx); continue; }
    const tt = Date.parse(r.said_at), c = r.conversation_id ?? "";
    if ((typedBy.get(c) ?? []).some((x) => Math.abs(x - tt) <= PRESS_DUP_MS)) { dupTyped++; continue; }
    const last = lastUnknown.get(c); lastUnknown.set(c, tt);
    if (last != null && tt - last <= BUBBLE_GAP_MS) { sameRun++; continue; }
    keep.add(idx);
  }
  return { kept: [...keep].sort((a, b) => a - b), dupTyped, sameRun };
}
const keptOf = (recs: ReadonlyArray<PressRowLite>) => pressGroupsOf(recs).map((g, i) => (g.into == null ? i : -1)).filter((i) => i >= 0);

t("1回の押しの通（種類つき＋続きの2通）は種類つきの行の続き・押した AIX でない行は触らない", () => {
  const recs = [typed(0), unk(4), unk(9), line(60)];
  const g = pressGroupsOf(recs);
  assert.deepEqual(g.map((x) => x.into), [null, 0, 0, null]);
  assert.deepEqual(g.map((x) => x.why), [null, "typed", "typed", null]);
});

t("10分の内に押しが2回: 続きの通は一番近い押しの行へ（同じ近さなら先の押し）", () => {
  const recs = [typed(0), unk(5), typed(300), unk(305), unk(150)];
  assert.deepEqual(pressGroupsOf(recs).map((x) => x.into), [null, 0, null, 2, 0], "150秒は 0秒の押しに 150・300秒の押しに 150＝同じ近さは先の押し");
});

t("種類つきの行が無い押し: 3分の内に続く aix_unknown は続きの最初の行へ（鎖で続く・3分を超えたら新しい押し）", () => {
  const recs = [unk(0), unk(100), unk(250), unk(250 + BUBBLE_GAP_MS / 1000 + 1), unk(1000 + 10_000)];
  const g = pressGroupsOf(recs);
  assert.deepEqual(g.map((x) => x.into), [null, 0, 0, null, null]);
  assert.deepEqual(g.map((x) => x.why), [null, "same_run", "same_run", null, null]);
});

t("会話をまたがない・種類つきの行は続きにならない・時刻の読めない行は残す", () => {
  const recs = [typed(0, "c1"), unk(5, "c2"), typed(10, "c1"), { ...unk(0), said_at: "bad" }];
  assert.deepEqual(pressGroupsOf(recs).map((x) => x.into), [null, null, null, null]);
});

t("前の読み手の関所と残す行・落とす数が同じ（作った並び 400組・時刻の重なり・会話3つ・読めない時刻を含む）", () => {
  let seed = 12345, sumTyped = 0, sumRun = 0, sumNaN = 0;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let k = 0; k < 400; k++) {
    const recs: PressRowLite[] = [];
    const m = Math.floor(rnd() * 14);
    for (let i = 0; i < m; i++) {
      const conv = `c${1 + Math.floor(rnd() * 3)}`;
      const sec = Math.floor(rnd() * 3) === 0 ? Math.floor(rnd() * 40) : Math.floor(rnd() * 3600);
      const kind = rnd();
      const r = kind < 0.35 ? typed(sec, conv) : kind < 0.85 ? unk(sec, conv) : line(sec, conv);
      recs.push(rnd() < 0.03 ? { ...r, said_at: "bad" } : r);
    }
    const a = oldDedupe(recs), b = dedupePressedAix(recs);
    sumTyped += a.dupTyped; sumRun += a.sameRun; sumNaN += recs.filter((r) => r.said_at === "bad").length;
    assert.deepEqual(keptOf(recs), a.kept, `組 ${k}`);
    assert.deepEqual([b.kept.length, b.dupTyped, b.sameRun], [a.kept.length, a.dupTyped, a.sameRun], `組 ${k} の数`);
  }
  assert.ok(sumTyped > 50 && sumRun > 20 && sumNaN > 5, `作った並びが両方の道と読めない時刻を通っていない（種類つきの続き ${sumTyped}・3分の続き ${sumRun}・読めない ${sumNaN}）`);
});

t("続きの行き先はいつも残す行・残した行にもう一度当てても続きは0（取り込みの後の行に読み手の関所を当てても落ちない）", () => {
  let seed = 777;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let k = 0; k < 200; k++) {
    const recs: PressRowLite[] = [];
    for (let i = 0; i < 12; i++) recs.push(rnd() < 0.4 ? typed(Math.floor(rnd() * 1800), `c${1 + Math.floor(rnd() * 2)}`) : unk(Math.floor(rnd() * 1800), `c${1 + Math.floor(rnd() * 2)}`));
    const g = pressGroupsOf(recs);
    for (const x of g) if (x.into != null) assert.equal(g[x.into].into, null, `組 ${k}: 続きの行き先が続き`);
    const kept = recs.filter((_, i) => g[i].into == null);
    assert.ok(pressGroupsOf(kept).every((x) => x.into == null), `組 ${k}: 2回目に続きが出た`);
  }
});

console.log(`\n${n} ok`);
