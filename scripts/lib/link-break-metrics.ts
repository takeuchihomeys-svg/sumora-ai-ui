// scripts/lib/link-break-metrics.ts — 切れ目の物差し（つなぎ別）: ブレインの判断が次の部品へ渡る所で、消えた・竹内さんと違った番を同じ形の数で並べる（毎朝の self-improve・読むだけ・費用0）
//
// 2026-12-25 作業員W1（台帳 #1719・統括役 12/25 08:15「朝の出力では「ブレインの手が文で消える」「AIX のボタン・ピッカーが竹内さんと違う」をつなぎ別の数で並べ、
//   切れ目の最初の物差しにしてください」・竹内さん 12/25 8時「連携とか連鎖の部分の強化」）:
//   つなぎ（判断を渡す所）ごとに「切れた数 / 見た数」を同じ形（%・前の晩との差・内訳）で並べる。お手本は竹内さん本人の番（KB 76c249e0）・スタッフ全体は〔 〕で並べる。
//   ① ブレイン→文: ブレインの方向（手）がある送った例のうち、手が文で消えた例（quality_daily brain_dir_loss:all・n＝見た例・detail.turns＝消えた例・detail.gen_turns＝うち生成で）
//   ② ブレイン→AIX: AIX のボタンかピッカーが竹内さんと違う番（quality_daily aix_match:all・n＝番・n − detail.hit・内訳 detail.button_miss／picker_miss）
//   数えは晩の費用0の仕事（scripts/lib/exam-night-jobs.ts qualityChainNightSteps）。昨夜の数えが無い時は「⚠ 昨夜の数えが無い」・形が古い／行が無い時は数を作らない（作り話の数を出さない）。
//   つなぎを足す時は LINKS に1行（同じ形の数・metric・読み方）。
//   ③ 統括→ブレイン（2026-12-25 W1・台帳 #1722 ②・統括役「quality_daily root_chain:* と LINKS へ足してよい（記録だけ）」）: 返信の一致の外れ（竹内さんの番・直近28日）のうち、
//     最初に統括の重点で切れた番（重点 digest.fc が竹内さんの解剖の重点と違う・quality_daily root_chain:focus:28d・n＝外れの番・value＝最初に重点で切れた番・
//     detail.any＝どこかで重点が切れた番・doubt＝うち判定の迷い）。書くのは scripts/reply-miss-chain.ts --write（今の物差し now・全部の記録の時だけ）＝今は W1 の晩の鎖。
//     毎晩の費用0の仕事（qualityChainNightSteps）には入っていない（差の層の写し root-cause-diff と aix-miss-layers の json が要る）＝回らない晩は「⚠ 昨夜の数えが無い」
import { fetchAllRowsResult } from "./fetch-all-rows";
import { nightKeyOf } from "./quality-chain-health";

export type LbRow = { day: string; metric: string; scope: string; value: number | null; n: number | null; detail: Record<string, unknown> | null };
export type LinkCount = { broken: number; seen: number; parts: Array<[string, number]> };
/** partsSum＝内訳を足すと切れた数になる（合わなければ ⚠ を付ける） */
export type LinkDef = { id: string; label: string; metric: string; unit: string; partsSum: boolean; of: (r: LbRow) => LinkCount | null;
  /** 2026-12-30 W1（#598 (1)）: 物差しの版 v2 の行に並ぶ古い数え方 v1 の数（無い行・v2 でない行は null） */ v1?: (r: LbRow) => LinkCount | null };

const D_MS = 86_400_000, H_MS = 3_600_000;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const addDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * D_MS).toISOString().slice(0, 10);

export const LINKS: ReadonlyArray<LinkDef> = [
  {
    id: "brain_text", label: "① ブレイン→文（ブレインの手が文で消えた）", metric: "brain_dir_loss:all", unit: "例", partsSum: false,
    of: (r) => {
      const seen = num(r.n), turns = num(r.detail?.turns);
      if (seen == null || turns == null || turns > seen) return null;
      const g = num(r.detail?.gen_turns);
      return { broken: turns, seen, parts: g != null ? [["うち生成で", g]] : [] };
    },
  },
  {
    id: "brain_aix", label: "② ブレイン→AIX（ボタン・ピッカーが竹内さんと違う）", metric: "aix_match:all", unit: "番", partsSum: true,
    of: (r) => {
      const seen = num(r.n), hit = num(r.detail?.hit);
      if (seen == null || hit == null || hit > seen) return null;
      const b = num(r.detail?.button_miss), p = num(r.detail?.picker_miss);
      return { broken: seen - hit, seen, parts: b != null && p != null ? [["ボタン", b], ["ピッカー", p]] : [] };
    },
    // 2026-12-30 W1（台帳 #598 (1)・統括役「物差しを見張りに揃えた（中身の改善ではない）と v1・v2 の両方」）: 晩の台本が detail.def＝"v2" と detail.v1（古い数え方）を並べる間
    v1: (r) => {
      const o = r.detail?.def === "v2" ? (r.detail?.v1 as Record<string, unknown> | undefined) : undefined;
      const seen = num(o?.n), hit = num(o?.hit);
      if (!o || seen == null || hit == null || hit > seen) return null;
      const b = num(o.button_miss), p = num(o.picker_miss);
      return { broken: seen - hit, seen, parts: b != null && p != null ? [["ボタン", b], ["ピッカー", p]] : [] };
    },
  },
  {
    id: "conductor_brain", label: "③ 統括→ブレイン（返信の外れのうち、最初に統括の重点で切れた番）", metric: "root_chain:focus:28d", unit: "番", partsSum: false,
    of: (r) => {
      const seen = num(r.n), broken = num(r.value);
      if (seen == null || broken == null || broken > seen || r.detail?.v !== 1) return null; // 形の版（reply-miss-chain の CHAIN_QUALITY_VERSION）が違う行は数にしない
      const any = num(r.detail?.any), d = num(r.detail?.doubt);
      return { broken, seen, parts: [...(any != null ? [["どこかで重点が切れた", any] as [string, number]] : []), ...(d != null ? [["うち判定の迷い", d] as [string, number]] : [])] };
    },
  },
];

export type LinkBreak = { id: string; label: string; unit: string; day: string | null; fresh: boolean; cur: LinkCount | null; prev: { day: string; c: LinkCount } | null; all: LinkCount | null; lastDay: string | null; partsOk: boolean;
  /** 2026-12-30 W1（#598 (1)）: 今の晩の行の古い数え方 v1（v2 の行で並ぶ時だけ）・全体の v1・前の晩の行が v2 か（前の晩が無い時は null）・今の晩の行が v2 か */ curV1?: LinkCount | null; allV1?: LinkCount | null; prevV2?: boolean | null; curV2?: boolean };

/** 切れた割合（%・小数1桁）。見た数が0なら null */
export const linkPct = (c: LinkCount): number | null => (c.seen ? Math.round((c.broken / c.seen) * 1000) / 10 : null);

/** 純関数: 行 → つなぎごとの数（scope の番・最新の読める晩・その前の読める晩・同じ晩のスタッフ全体） */
export function linkBreaks(rows: ReadonlyArray<LbRow>, nowMs: number, links: ReadonlyArray<LinkDef> = LINKS, scope = "takeuchi"): LinkBreak[] {
  const night = nightKeyOf(nowMs - 12 * H_MS);
  const okDays = new Set([night, addDay(night, 1)]);
  return links.map((l) => {
    const ofMetric = rows.filter((r) => r.metric === l.metric);
    const lastDay = [...ofMetric.map((r) => r.day)].sort().reverse()[0] ?? null;
    const byDay = new Map<string, LbRow>();
    for (const r of ofMetric.filter((x) => x.scope === scope)) byDay.set(r.day, r);
    const usable = [...byDay.values()].sort((a, b) => b.day.localeCompare(a.day)).map((r) => ({ r, c: l.of(r) })).filter((x): x is { r: LbRow; c: LinkCount } => !!x.c);
    const head = usable[0] ?? null;
    const prev = head ? usable.find((x) => x.r.day < head.r.day) ?? null : null;
    const allRow = head ? ofMetric.find((r) => r.scope === "all" && r.day === head.r.day) ?? null : null;
    const partsOk = !head || !l.partsSum || !head.c.parts.length || head.c.parts.reduce((a, [, n]) => a + n, 0) === head.c.broken;
    return { id: l.id, label: l.label, unit: l.unit, day: head?.r.day ?? null, fresh: !!head && okDays.has(head.r.day), cur: head?.c ?? null, prev: prev ? { day: prev.r.day, c: prev.c } : null, all: allRow ? l.of(allRow) : null, lastDay, partsOk,
      curV1: head && l.v1 ? l.v1(head.r) : null, allV1: allRow && l.v1 ? l.v1(allRow) : null, prevV2: prev ? prev.r.detail?.def === "v2" : null, curV2: !!head && head.r.detail?.def === "v2" };
  });
}

const fmtDelta = (d: number) => (Math.abs(d) < 0.05 ? "±0" : `${d > 0 ? "+" : "−"}${Math.abs(Math.round(d * 10) / 10)}点`);

/** 朝の行（純関数） */
export function linkBreakLines(rows: ReadonlyArray<LbRow>, nowMs: number, links: ReadonlyArray<LinkDef> = LINKS): string[] {
  const night = nightKeyOf(nowMs - 12 * H_MS);
  const xs = linkBreaks(rows, nowMs, links);
  const out = [`- 切れ目の物差し（つなぎ別・竹内さん本人の番の 切れた/見た・直近30日・${night} の晩）: 昨夜の数えあり ${xs.filter((x) => x.fresh).length}/${xs.length} つなぎ`];
  for (const x of xs) {
    if (!x.cur) { out.push(`  - ${x.label}: 数えが無い（${x.lastDay ? `最後の行 ${x.lastDay}・竹内さん本人の番の数えの形が無い` : "30日に行なし"}）`); continue; }
    const p = linkPct(x.cur);
    const parts = x.cur.parts.length ? `・${x.cur.parts.map(([k, n]) => `${k} ${n}`).join("・")}${x.partsOk ? "" : "（⚠ 内訳の和が合わない）"}` : "";
    const q = x.prev ? linkPct(x.prev.c) : null;
    // 2026-12-30 W1（#598 (1)）: 今の晩が v2（v1 が並ぶ）で前の晩が v1 なら、差は v1 どうし（物差しの直しの分を中身の改善に見せない）
    const p1 = x.curV1 ? linkPct(x.curV1) : null;
    const sameRuler = !!x.curV1 && x.prevV2 === false && p1 != null;
    const cross = !!x.curV2 && x.prevV2 === false && !sameRuler; // v2 の晩に v1 が並ばず前の晩が v1＝差は出さない（物差しをまたいで比べない）
    const d = x.prev ? (cross ? `・前の晩（${x.prev.day}）は古い数え方 v1（差は出さない）` : q != null && p != null ? `・前の晩（${x.prev.day}）${q}% から ${fmtDelta((sameRuler ? p1! : p) - q)}${sameRuler ? "（v1 どうし）" : ""}` : "") : "・前の晩の数えなし";
    const a = x.all ? linkPct(x.all) : null;
    const all = x.all && a != null ? `〔スタッフ全体 ${a}%（${x.all.broken}/${x.all.seen}${x.unit}）〕` : "";
    const a1 = x.allV1 ? linkPct(x.allV1) : null;
    const ruler = x.curV1 ? `〔物差しを見張りに揃えた v2（中身の改善ではない）・古い数え方 v1 では ${p1 ?? "—"}%（${x.curV1.broken}/${x.curV1.seen}${x.unit}）${x.allV1 && a1 != null ? `・スタッフ全体 v1 ${a1}%（${x.allV1.broken}/${x.allV1.seen}${x.unit}）` : ""}〕` : "";
    out.push(`  - ${x.label}: ${p ?? "—"}%（${x.cur.broken}/${x.cur.seen}${x.unit}${parts}${d}）${all}${ruler}${x.fresh ? "" : `（⚠ 昨夜の数えが無い・最後 ${x.day}）`}`);
  }
  return out;
}

type Sb = { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any
/** self-improve から呼ぶ（直近30日・つなぎの metric の竹内さん本人の番とスタッフ全体の行だけ＝軽い読み） */
export async function linkBreakBlock(sb: Sb, nowMs = Date.now()): Promise<string[]> {
  const since = new Date(nowMs - 30 * D_MS).toISOString().slice(0, 10);
  const metrics = [...new Set(LINKS.map((l) => l.metric))];
  const r = await fetchAllRowsResult<LbRow>((a, b) => sb.from("quality_daily").select("day,metric,scope,value,n,detail").in("metric", metrics).in("scope", ["takeuchi", "all"]).gte("day", since).order("day").order("metric").order("scope").range(a, b), { label: "link-break", enabled: true });
  if (r.error) return [`- 切れ目の物差し（つなぎ別）: 読めない（${r.error.message.slice(0, 60)}）`];
  return linkBreakLines(r.data ?? [], nowMs);
}
