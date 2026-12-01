// scripts/lib/replay-turns.ts — 昨日の本番を今日のコードで解き直す（replay）の番の選び方（純関数・作業員L・2026-12-02・LLM/DB なし）
//   統括役の並び（12/01）の 1 番目。案は scratchpad の replay-yesterday-plan-1201.md。
//   12/02 0時に line_watch_turns を数えた（8日）: 竹内さん本人の番は 1日 約1.4番（8日で 11）・従業員 29・書き手不明 75。
//   案の「1日 20〜40番」は今の数に合わない＝1晩分では n が足りない。→ 既定は直近7日の竹内さん本人の番を毎晩使い直す（窓をずらす）。
//   従業員の番は --writers=takeuchi,employee で足せる（返信か AIX かの道の一致だけを見る物差しとして・書き方の基準は竹内さん）。
//   正解（accept）は line_watch の道（verdict_detail.path）と押した AIX（staff_aix）:
//     道が AIX → AIX:<押した種類>（種類が無い時は AIX だけ）／道が返信 → 返信・2段（約束の返信も返信の道）。道の無い番は入れない（推測しない）
export type WatchTurn = {
  conversation_id: string; customer_turn_at: string;
  verdict_detail: { path?: string | null; staff_writer?: string | null; staff_writer_src?: string | null; staff_aix?: unknown } | null;
};
export type ReplaySpec = { id: string; conv: string; at: string; type: string; accept: string[]; tags: string[]; source: string; writer: string };

export function replayAcceptOf(d: WatchTurn["verdict_detail"]): string[] | null {
  const path = String(d?.path ?? "");
  if (path === "返信") return ["返信", "2段"];
  if (path !== "AIX") return null;
  const a = Array.isArray(d?.staff_aix) ? (d!.staff_aix as unknown[]).map(String).filter((x) => /^[a-z_]+$/.test(x)) : [];
  return a.length ? [...new Set(a)].map((x) => `AIX:${x}`) : ["AIX"];
}

/** 番を選ぶ: 書き手が writers の番・道がある番・テストの会話でない番。同じ会話は一番新しい番だけ（1会話が数を食わない）。新しい順に n まで */
/** 2026-12-02 作業員L（書き手の分からない番の穴）: 見張りの書き手が文の癖（style・style_edit）だけの番は使わない。8日の竹内さんの番 11 は端末の記録では全部従業員だった＝端末（device・group_speaker）で決まった番だけ（styleOk で外せる） */
export const REPLAY_WRITER_SOURCES = ["device", "group_speaker"] as const;
export function replaySpecsOf(rows: readonly WatchTurn[], o: { day: string; writers: readonly string[]; n: number; isTest: (conv: string) => boolean; styleOk?: boolean }): ReplaySpec[] {
  const seen = new Set<string>();
  const out: ReplaySpec[] = [];
  const sorted = [...rows].sort((a, b) => b.customer_turn_at.localeCompare(a.customer_turn_at));
  for (const r of sorted) {
    if (out.length >= o.n) break;
    const w = String(r.verdict_detail?.staff_writer ?? "");
    if (!o.writers.includes(w) || o.isTest(r.conversation_id) || seen.has(r.conversation_id)) continue;
    if (!o.styleOk && !(REPLAY_WRITER_SOURCES as readonly string[]).includes(String(r.verdict_detail?.staff_writer_src ?? ""))) continue;
    const accept = replayAcceptOf(r.verdict_detail);
    if (!accept) continue;
    seen.add(r.conversation_id);
    out.push({ id: `r${o.day.replace(/-/g, "").slice(2)}-${String(out.length + 1).padStart(2, "0")}`, conv: r.conversation_id, at: r.customer_turn_at, type: "本番の解き直し", accept, tags: ["replay", `writer:${w}`], source: `line_watch_turns ${r.customer_turn_at.slice(0, 16)}（${w}）`, writer: w });
  }
  return out;
}

/** 結果の数え（off と on の一致・変わった番）。本文は持たない・会話は id8 だけ */
export function replayCompare(rows: ReadonlyArray<{ id: string; conv: string; off: boolean | null; on: boolean | null }>): { n: number; offMatch: number; onMatch: number; better: string[]; worse: string[]; line: string } {
  const ok = rows.filter((r) => r.off != null && r.on != null);
  const better = ok.filter((r) => !r.off && r.on).map((r) => r.conv.slice(0, 8));
  const worse = ok.filter((r) => r.off && !r.on).map((r) => r.conv.slice(0, 8));
  const offMatch = ok.filter((r) => r.off).length, onMatch = ok.filter((r) => r.on).length;
  return { n: ok.length, offMatch, onMatch, better, worse, line: `本番の解き直し ${ok.length}番: off 一致 ${offMatch}・on 一致 ${onMatch}（良くなった ${better.length}${better.length ? `＝${better.join(",")}` : ""}・悪くなった ${worse.length}${worse.length ? `＝${worse.join(",")}` : ""}）` };
}
