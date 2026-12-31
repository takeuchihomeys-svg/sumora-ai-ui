// scripts/lib/weakness-bridge.ts — 弱い所の表（brain_weaknesses）を台帳の柱の列に結ぶ決まり（純関数・台帳 #1837 ③・KB e237c114・4b0a6d3c）
//
// 2026-12-26 統括役（竹内さん 12/26 16時台「弱い部分とかって見つかったらちゃんと強化されるような仕組み…めっちゃ弱い気する・毎回放置していってる」）:
//   実物: 弱い所の表は開いた物 308件（出た回数 8,110）・最後に fixed にしたのは 11/14。試験と点検が毎晩書き足すのに、台帳（作業員の列）へ
//   結ぶ道が1本も無く（両方に触るのは migrate-schema だけ）、誰の列にも入らなかった＝見つけても放置。
//   ここは「分野ごとに1行の束」を作る中身を決めるだけ: 直近14日に出た物を出た回数の多い順に並べ、古い物（14日出ていない）は数だけ。
//   fixed にはしない（直ったかは持ち主が本番の数で決める・KB f06c2a00）。表は読むだけ。
//
// 2026-12-31 作業員W2（台帳 #1874 の最初の手・統括役 12/31 14時台「(a) で OK です」）: 束の行の next_step を丸ごと置き換えず、
//   頭の【線】と持ち主の行を残して結びの塊（「今（… の数え・scripts/lib/weakness-bridge-run.ts」の行から下）だけ今の数に替える（weakBundlePatch・
//   共通の純関数 scripts/lib/ledger-next-merge.ts）。updated_at は段が todo の行だけ進める（作り中の束の行の止まりを投げ出しの見張りから隠さない）。
//   そのため束の新しさ（weakBundleGaps の「束が古い」）は、updated_at と塊の数えの時刻（weakBlockStampMs）の新しい方で見る。
import { autoTouch, mergeAutoBlock } from "./ledger-next-merge";

export type WeakRow = { key: string; title: string | null; area: string | null; status: string; occurrences: number | null; last_seen: string | null };

/** 分野 → 柱（作業員の列）。読み・判断（brain）は把握の柱、文（writer）と統括（conductor）は連携と反映の柱、試験はバックデータの柱、AIX は AIX の柱、記憶は届ける柱 */
export const WEAK_AREA_PILLAR: Readonly<Record<string, { pillar: number; label: string }>> = {
  brain: { pillar: 1780, label: "ブレインの読みと判断" },
  writer: { pillar: 1778, label: "文の書き手" },
  conductor: { pillar: 1778, label: "統括の判断" },
  exam: { pillar: 1776, label: "試験" },
  aix: { pillar: 1781, label: "AIX" },
  memory: { pillar: 1777, label: "記憶と材料の届き" },
};
/** 表の分野が上に無い時の柱（やり切る仕組み＝統括役が分野を決める） */
export const WEAK_AREA_FALLBACK = { pillar: 1783, label: "分野の決まっていない物" };
export const WEAK_ACTIVE_DAYS = 14;
export const WEAK_TITLE_HEAD = "弱い所の表: ";
const OPEN = new Set(["open", "in_progress"]);

export type WeakBundle = { area: string; pillar: number; label: string; active: WeakRow[]; activeOcc: number; stale: number };

/** 分野ごとの束（開いた物だけ・直近 days 日に出た物は出た回数の多い順・古い物は数だけ）。直近に出た物の無い分野は束にしない */
export function weaknessBundles(rows: ReadonlyArray<WeakRow>, nowMs: number, days = WEAK_ACTIVE_DAYS): WeakBundle[] {
  const since = nowMs - days * 86_400_000;
  const by = new Map<string, WeakBundle>();
  for (const r of rows) {
    if (!OPEN.has(r.status)) continue;
    const area = r.area ?? "?";
    const m = WEAK_AREA_PILLAR[area] ?? WEAK_AREA_FALLBACK;
    const b = by.get(area) ?? { area, pillar: m.pillar, label: m.label, active: [], activeOcc: 0, stale: 0 };
    const t = Date.parse(r.last_seen ?? "");
    if (Number.isFinite(t) && t >= since) { b.active.push(r); b.activeOcc += Math.max(0, r.occurrences ?? 0); } else b.stale++;
    by.set(area, b);
  }
  return [...by.values()]
    .filter((b) => b.active.length)
    .map((b) => ({ ...b, active: [...b.active].sort((x, y) => (y.occurrences ?? 0) - (x.occurrences ?? 0) || x.key.localeCompare(y.key)) }))
    .sort((a, b) => b.activeOcc - a.activeOcc || a.area.localeCompare(b.area));
}

/** 束の題（頭は毎日同じ＝重ねない・数は毎日変わる）。「出た回数」は countOf が数える「回」でなく題の件数で並ぶよう「件」を使う */
export function weakBundleTitle(b: WeakBundle): string {
  return `${WEAK_TITLE_HEAD}${b.label}（${b.area}・直近${WEAK_ACTIVE_DAYS}日に出た ${b.active.length}件・出た回数 ${b.activeOcc}）— 出た回数の多い物から根本を1つ直し、本番の数で減ったら持ち主が表を fixed に`;
}
export const weakBundleHead = (b: Pick<WeakBundle, "label">) => `${WEAK_TITLE_HEAD}${b.label}（`;

/** 束の next_step の今の中身（上位 top 件・古い物の数） */
export function weakBundleNext(b: WeakBundle, stamp: string, top = 10): string {
  const xs = b.active.slice(0, top).map((r) => `・${r.key}（${r.occurrences ?? 0}回・最後 ${String(r.last_seen ?? "").slice(5, 10)}）${(r.title ?? "").replace(/\s+/g, " ").slice(0, 60)}`);
  return [
    `今（${stamp} の数え・scripts/lib/weakness-bridge-run.ts・#1837 ③）: 直近${WEAK_ACTIVE_DAYS}日に出た ${b.active.length}件のうち上位 ${xs.length}件`,
    ...xs,
    b.stale ? `古い物（${WEAK_ACTIVE_DAYS}日出ていない・開いたまま）${b.stale}件＝直ったか測っていない。直ったと数で言える物だけ持ち主が fixed に` : "",
  ].filter(Boolean).join("\n");
}

/** 結びの塊の始まりの行（weakBundleNext の頭の行）。ledger-next-merge の isStart に渡す・時刻（MM/DD HH:MM＝JST）も読む */
export const WEAK_BLOCK_START_RE = /^今（(\d\d)\/(\d\d) (\d\d):(\d\d) の数え・scripts\/lib\/weakness-bridge-run\.ts/;
export const isWeakBlockStart = (line: string): boolean => WEAK_BLOCK_START_RE.test(line);

/** 束の行に書く物（純関数）: 今ある行（prev）には題・next_step（頭の【線】と持ち主の行は残し、結びの塊だけ今の数に）・updated_at（todo の行だけ）。
 *  新しく作る行（prev が null）は塊だけの next_step と updated_at */
export function weakBundlePatch(b: WeakBundle, stamp: string, prev: { stage?: string | null; next_step?: string | null } | null, nowIso: string): { title: string; next_step: string; updated_at?: string } {
  const block = weakBundleNext(b, stamp);
  if (!prev) return { title: weakBundleTitle(b), next_step: block, updated_at: nowIso };
  return { title: weakBundleTitle(b), next_step: mergeAutoBlock(prev.next_step, block, isWeakBlockStart), ...autoTouch(prev.stage, nowIso) };
}

/** 結びの塊の数えの時刻（next_step の始まりの行の MM/DD HH:MM＝JST。年は今の JST の年・今より1日を超えて先なら前の年）。無い・読めない時は null */
export function weakBlockStampMs(nextStep: string | null | undefined, nowMs: number): number | null {
  const line = String(nextStep ?? "").split("\n").find(isWeakBlockStart);
  const m = line ? WEAK_BLOCK_START_RE.exec(line) : null;
  if (!m) return null;
  const [mo, d, h, mi] = [m[1], m[2], m[3], m[4]].map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const at = (y: number) => Date.UTC(y, mo - 1, d, h, mi) - 9 * 3_600_000;
  const y0 = new Date(nowMs + 9 * 3_600_000).getUTCFullYear();
  const t = at(y0) > nowMs + 86_400_000 ? at(y0 - 1) : at(y0);
  const j = new Date(t + 9 * 3_600_000);
  return j.getUTCMonth() === mo - 1 && j.getUTCDate() === d ? t : null; // 02/30 のような無い日は読まない
}

/** 流れの点検の判定の材料: 直近に出た物のある分野のうち、開いた束が無い・36時間より前から更新されていない分野。
 *  2026-12-31 作業員W2（#1874）: 新しさは updated_at と塊の数えの時刻の新しい方（todo でない束の行は結びが updated_at を進めない）。next_step を渡さない時は前と同じ */
export function weakBundleGaps(bundles: ReadonlyArray<Pick<WeakBundle, "area" | "label" | "active">>, ledger: ReadonlyArray<{ title: string; updated_at: string | null; next_step?: string | null }>, nowMs: number, freshHours = 36): Array<{ area: string; why: "束が無い" | "束が古い" }> {
  const out: Array<{ area: string; why: "束が無い" | "束が古い" }> = [];
  for (const b of bundles) {
    if (!b.active.length) continue;
    const head = weakBundleHead(b as WeakBundle);
    const rows = ledger.filter((r) => r.title.startsWith(head));
    if (!rows.length) { out.push({ area: b.area, why: "束が無い" }); continue; }
    const last = Math.max(...rows.flatMap((r) => [Date.parse(r.updated_at ?? ""), weakBlockStampMs(r.next_step, nowMs) ?? NaN]).filter(Number.isFinite));
    if (!Number.isFinite(last) || nowMs - last > freshHours * 3_600_000) out.push({ area: b.area, why: "束が古い" });
  }
  return out;
}
