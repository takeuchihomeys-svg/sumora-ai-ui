// app/lib/takeuchi-press-once.ts — 押した AIX の1回＝1行の線（純関数・DB も LLM も env も持たない）
//
// 2026-12-25 作業員W2（台帳 #1682 の決め2・統括役 12/25 2時「取り込みの側の二重（2通目以降の押し）は元でも直す（はい・ただし後で）
//   守ること: 古い行は消さない（読み手の dedupe で落とす）・新しい列は作らない（DDL は竹内さんの OK の後）・今ある欄の中で、1回の押しを1行にする。
//   読み手の関所（takeuchi-press-readers）はそのまま残してください」）:
//   AIX の送信は1回の押しで通が2つ以上になる。取り込み（second-takeuchi-records.sendRecord）は AIX の記録（aix_usage_logs）を1通目にだけ当て、
//   2通目以降は messages 由来の aix_unknown の行になっていた（12/25 本番: messages 由来 2,151 のうち 2,150 が同じ会話の ±10分に種類つきの行を持つ）。
//   この線を、書く側（取り込み second-takeuchi-import-server の msg:build＝2通目以降を同じ押しの行の also_in に msg:<id>）と
//   読む側の関所（scripts/lib/full-record-turns の dedupePressedAix＝前に入った行を落とす）の両方が使う＝線は1つ。
//   線: aix_unknown の行は、同じ会話の ±PRESS_DUP_MS に種類つきの押しがあれば、その押しの続き（一番近い物・同じ近さなら先の物）。
//       無ければ、前の aix_unknown（種類つきの押しの続きにならなかった物）から BUBBLE_GAP_MS 以内に続く物は、その続きの最初の行の続き。
//   種類つきの行（aix_usage_logs 由来）と、押した AIX でない行は、いつも1行として残す。時刻の読めない行は残す（続きにしない）。
// 試験: npx tsx app/lib/__tests__/takeuchi-press-once.test.ts（前の dedupePressedAix の形と、作った並びで残す行が同じか）

export const PRESS_DUP_MS = 10 * 60_000;
export const BUBBLE_GAP_MS = 3 * 60_000;

export type PressRowLite = { kind: string; said_at: string; conversation_id: string | null; source_table?: string | null; scene_raw?: string | null };

/** messages 由来の aix_unknown（AIX の記録に当たらなかった AIX の送信の通）か */
export function isUnknownPress(r: PressRowLite): boolean {
  return r.kind === "pressed_aix" && r.source_table === "messages" && String(r.scene_raw ?? "aix_unknown").startsWith("aix_unknown");
}

/** 行ごとの行き先。into=null はこの行が1回の押しの行（残す）。into=k は k 番目の行（必ず残す行）と同じ押しの続き。why は続きにした訳 */
export type PressGroup = { into: number | null; why: "typed" | "same_run" | null };

/** 入力と同じ並びで行き先を返す（並びは時刻→入力の順で読む） */
export function pressGroupsOf(recs: ReadonlyArray<PressRowLite>): PressGroup[] {
  const out: PressGroup[] = recs.map(() => ({ into: null, why: null }));
  const typedBy = new Map<string, Array<{ t: number; idx: number }>>();
  recs.forEach((r, idx) => {
    if (r.kind !== "pressed_aix" || isUnknownPress(r)) return;
    const c = r.conversation_id ?? "";
    (typedBy.get(c) ?? typedBy.set(c, []).get(c)!).push({ t: Date.parse(r.said_at), idx });
  });
  const order = recs.map((r, idx) => ({ r, idx })).sort((a, b) => a.r.said_at.localeCompare(b.r.said_at) || a.idx - b.idx);
  // 会話ごとの続き: 前の aix_unknown の時刻（続きの判定）と、その続きの最初の行（残した行）
  const run = new Map<string, { lastT: number; leader: number }>();
  for (const { r, idx } of order) {
    if (!isUnknownPress(r)) continue;
    const t = Date.parse(r.said_at), c = r.conversation_id ?? "";
    let near: { d: number; t: number; idx: number } | null = null;
    for (const x of typedBy.get(c) ?? []) {
      const d = Math.abs(x.t - t);
      if (!(d <= PRESS_DUP_MS)) continue;
      if (!near || d < near.d || (d === near.d && (x.t < near.t || (x.t === near.t && x.idx < near.idx)))) near = { d, t: x.t, idx: x.idx };
    }
    if (near) { out[idx] = { into: near.idx, why: "typed" }; continue; }
    const prev = run.get(c);
    if (prev && t - prev.lastT <= BUBBLE_GAP_MS) { out[idx] = { into: prev.leader, why: "same_run" }; prev.lastT = t; continue; }
    run.set(c, { lastT: t, leader: idx });
  }
  return out;
}
