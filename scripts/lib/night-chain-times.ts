// scripts/lib/night-chain-times.ts — 晩の費用0の仕事の鎖の「試験を待たせる部分」の分（毎晩1行）と見張りの判定（純・node の読み込みなし＝流れの点検の純な束からも読める）
//   2027-01-02 作業員W2（統括役 01/02 15時台の頼み「晩の試験の1本目が始まった時刻か鎖の合計の分を毎日の数にして、線を越えたら流れの点検で赤」）
//   書くのは係（scripts/exam-conductor.ts の晩の鎖の後・scripts/lib/night-side-lane.ts の appendChainTimes）・読むのは流れの点検の night_chain_minutes。
//
// 線の訳（係の記録 conductor.log の実物・鎖の始まりから終わりまでの分から、後ろの2段〔RAG の効きの数・全部の試験〕を引いた「並べた後に試験を待たせる部分」）:
//   12/28 99分・12/29 120分・12/30 111分・12/31 109分・01/01 123分（鎖の始まりは毎晩 22:08〜22:12・段は 148→167本と毎晩 1〜3本ずつ増えている）。
//   並べる前の鎖の全部は 138→192分（試験の1本目 00:35→01:45）。線 150分＝今の一番長い晩（123分）より約30分の余り＝段が約20本増えるか、
//   DB の区切り待ちが今の倍になると赤（試験の1本目が 00:40 を越える）。赤なら試験の材料を作らない長い段を並べる道へ移すか、段の中を速くする。

export const NIGHT_CHAIN_LINE_MIN = 150;
export const NIGHT_CHAIN_TIMES_FILE = "night-chain-times.jsonl";

/** 1晩の1行。min＝鎖の同期の部分（始まりから、係が試験を流せるようになるまで）の分。side＝並べて流した段の名。mode＝side（並べた）／chain（NIGHT_SIDE_LANE=off＝今まで通り全部を鎖で） */
export type ChainTimesRow = { key: string; startAt: string; endAt: string; min: number; steps: number; side: string[]; mode: "side" | "chain" };

export function chainTimesRowOf(o: { key: string; startMs: number; endMs: number; steps: number; side: readonly string[]; on: boolean }): ChainTimesRow {
  return { key: o.key, startAt: new Date(o.startMs).toISOString(), endAt: new Date(o.endMs).toISOString(), min: Math.max(0, Math.round((o.endMs - o.startMs) / 60_000)), steps: o.steps, side: [...o.side], mode: o.on ? "side" : "chain" };
}

const hhmm = (ms: number) => (Number.isFinite(ms) ? new Date(ms + 9 * 3_600_000).toISOString().slice(11, 16) : "?");

/** 見張り（純）: 一番新しい晩の鎖の同期の部分が線（分）以上なら bad。同じ晩が2行ある時（起動の失敗で流し直した晩）は後の行。推移は直近7晩 */
export function nightChainVerdict(rows: ReadonlyArray<ChainTimesRow | null | undefined>, lineMin: number = NIGHT_CHAIN_LINE_MIN): { state: "ok" | "bad" | "unknown"; why: string } {
  const byKey = new Map<string, ChainTimesRow>();
  for (const r of rows) if (r && typeof r.key === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.key) && Number.isFinite(r.min)) byKey.set(r.key, r);
  const xs = [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key));
  const last = xs[xs.length - 1];
  if (!last) return { state: "unknown", why: "鎖の時間の控えが無い（係が新しい形で晩をまだ流していない・conductor-marks/night-chain-times.jsonl）" };
  const trend = xs.slice(-7).map((r) => `${r.key.slice(5)} ${r.min}分`).join("→");
  const span = `${hhmm(Date.parse(last.startAt))}〜${hhmm(Date.parse(last.endAt))}`;
  const mode = last.mode === "chain" ? "・並べる道は off（NIGHT_SIDE_LANE=off＝後ろの段も鎖の中）" : `・並べた段 ${last.side.length}本`;
  if (last.min >= lineMin) return { state: "bad", why: `${last.key.slice(5)} の晩の鎖（試験を待たせる部分）が ${last.min}分（${span}・線 ${lineMin}分${mode}）＝晩の試験の1本目が遅れる（${trend}）` };
  return { state: "ok", why: `${last.key.slice(5)} の晩の鎖（試験を待たせる部分）は ${last.min}分（${span}・線 ${lineMin}分${mode}）（${trend}）` };
}

/** 流れの点検の名簿の並びを、係が実際に流した順（鎖の段 → 並べた段）にそろえる（純）。sideNames＝その晩の控え side-lane.json の段の名（無ければ今の並びのまま）。
 *  並べた段が名簿の途中に残ると、鎖の後ろの段（費用の記録の見張り）が先に出力を書き、並べた段が「途中の抜け」に見えて止まりの判定から外れる */
export function rosterInRunOrder(names: readonly string[], sideNames: readonly string[]): string[] {
  if (!sideNames.length) return [...names];
  const side = new Set(sideNames);
  return [...names.filter((n) => !side.has(n)), ...names.filter((n) => side.has(n))];
}
