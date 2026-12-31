// scripts/lib/map-pillar-watch.ts — 柱4（地図の土台）の子と地図の案の見張り（台帳 #2006 の ⑤⑥・統括役 12/30・純関数・LLM 0・DB 0）
//
// 竹内さん 12/28 12時台（KB 44dcf315）: 地図関連で他にも強化できる案が出たり分かったら、その日に柱4 の子の行にし、
//   外れの件数の多い順に並べ、同じ型は束ね、浮いた案と止まった子を流れの点検で赤にしてやり切る。
// #2006 の【線】: #2006 に浮いた案 0（束ねの行より新しい案の行が無い）・流れの点検に ⑤ の2つの見張り（地図の案が台帳に無い／柱4 の子が7日動かない）があり赤 0・
//   ⑥ 柱4 の子の済みの数と7日動かない数が毎朝 quality_daily に出る（3朝続けて）。
//
// 理解の書面（決まり8）
//   ① 形＝繰り返し（見つける→行にする→並べる→直す→測る）のうち「見張る」と「測る」の段。分かれ道ではない。
//   ② 前提＝入口は #2006 の next_step（作業員が書いた地図の案の行と、統括役の束ねの行）と、台帳の柱4 の子（parent_id＝1779）。
//      出口は流れの点検の赤（#2006 に結ぶ）と、quality_daily の毎日の2行（済みの数・7日動かない数）。
//      例外: 統括役の注の行（束ねの行・見張りの話）は案に数えない／【線】と「今:」の行は案に数えない／
//        竹内さん待ち（waiting_owner）の子は手の止まりでないので赤にしない（数だけ別に出す）／
//        柱4 へ後から移した古い行（作った時刻が古く progress_at の無い行）は「7日動かない」に入る（手が付いていないのは本当）。
//      新しい行は【線】のすぐ下に入る（台帳の書き方・CTE）ので、並びの上ほど新しい＝一番上の束ねの行より上の案が浮いた案。
//      progress_at は段・sha・試験・本番の数が変わった時だけ DB のトリガーが付ける（注記では動かない）＝書き足しだけでは「動いた」にならない。
//   ③ 入れ物＝流れの点検の2行（事実→判定・台帳 #2006 に結ぶ・#2006 は流れの点検の題の行でないので緑でも閉じない）と quality_daily（DDL なし）。
//   ④ 言い直し＝「地図の案が出たらその日に柱4 の子の行にし、止まった子も見逃さず、毎朝数で見る」を記憶に頼らず赤と数にする。

/** 柱4（地図の土台・地図のブレイン）の根の行 */
export const MAP_PILLAR_ROOT = 1779;
/** 地図の案の入口の行（竹内さん 12/28・#2006） */
export const MAP_IDEAS_ITEM = 2006;
/** 子が動かないとみなす日数 */
export const MAP_CHILD_STALE_DAYS = 7;
/** quality_daily の名（毎日1行ずつ・scope all） */
export const MAP_PILLAR_METRIC_DONE = "map_pillar:children_done";
export const MAP_PILLAR_METRIC_STALE = "map_pillar:children_stale7";

/** 閉じた段（絶対リストの「済み」と同じ＋取り下げ） */
const CLOSED = new Set(["done", "on", "dropped", "withdrawn"]);
/** 竹内さん待ち（手の止まりでない） */
const WAITING = new Set(["waiting_owner"]);
const DAY_MS = 86_400_000;

export type MapIdeaFloat = { floating: string[]; ideas: number; bundles: number };

/** 行の書き手の部分: 頭の [..] があればその中・無ければ頭の30字（「12/30 16:45 統括役の訂正」の形） */
function authorOf(line: string): string {
  if (line.startsWith("[")) {
    const end = line.indexOf("]");
    if (end > 0) return line.slice(1, end);
  }
  return line.slice(0, 30);
}
const isMine = (line: string) => authorOf(line).includes("統括役");
const isBundle = (line: string) => isMine(line) && line.includes("束ね");
const isIdea = (line: string) => line.includes("地図の案") && !isMine(line) && !line.startsWith("今:") && !line.startsWith("【");

/** #2006 の next_step → 一番上（新しい）束ねの行より上にある、作業員の地図の案の行（浮いた案） */
export function floatingMapIdeasOf(nextStep: string | null | undefined): MapIdeaFloat {
  const lines = String(nextStep ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const body = lines[0]?.startsWith("【線】") ? lines.slice(1) : lines;
  const firstBundle = body.findIndex(isBundle);
  const above = firstBundle < 0 ? body : body.slice(0, firstBundle);
  return { floating: above.filter(isIdea), ideas: body.filter(isIdea).length, bundles: body.filter(isBundle).length };
}

export type MapChildRow = { id: number; parent_id?: number | null; stage?: string | null; owner?: string | null; created_at?: string | null; progress_at?: string | null };
export type MapStaleChild = { id: number; owner: string | null; stage: string; days: number | null };
export type MapChildren = { all: number; closed: number; done: number; open: number; waitingOwner: number; stale: MapStaleChild[] };

/** 柱の子（直の子だけ・絶対リストと同じ）の済み・開いた・7日動かない（最後の動き＝progress_at・無ければ作った時刻） */
export function mapChildrenOf(rows: readonly MapChildRow[], nowMs: number, o: { root?: number; days?: number } = {}): MapChildren {
  const root = o.root ?? MAP_PILLAR_ROOT, days = o.days ?? MAP_CHILD_STALE_DAYS;
  const kids = rows.filter((r) => r.parent_id != null && Number(r.parent_id) === root);
  const stageOf = (r: MapChildRow) => String(r.stage ?? "");
  const open = kids.filter((r) => !CLOSED.has(stageOf(r)));
  const stale: MapStaleChild[] = [];
  for (const r of open) {
    if (WAITING.has(stageOf(r))) continue;
    const last = Date.parse(r.progress_at ?? r.created_at ?? "");
    if (Number.isFinite(last) && nowMs - last <= days * DAY_MS) continue;
    stale.push({ id: r.id, owner: r.owner ?? null, stage: stageOf(r), days: Number.isFinite(last) ? Math.floor((nowMs - last) / DAY_MS) : null });
  }
  stale.sort((a, b) => (b.days ?? Infinity) - (a.days ?? Infinity) || a.id - b.id);
  return {
    all: kids.length,
    closed: kids.length - open.length,
    done: kids.filter((r) => stageOf(r) === "done" || stageOf(r) === "on").length,
    open: open.length,
    waitingOwner: open.filter((r) => WAITING.has(stageOf(r))).length,
    stale,
  };
}

/** quality_daily の2行（済みの数＝絶対リストの「済み」・7日動かない数）。detail は id だけ（題・本文は入れない） */
export function mapPillarDailyRows(c: MapChildren, day: string): Array<{ day: string; metric: string; scope: "all"; value: number; n: number; source: string; detail: Record<string, unknown> }> {
  const source = "check-improve-flow:map-pillar";
  return [
    { day, metric: MAP_PILLAR_METRIC_DONE, scope: "all", value: c.closed, n: c.all, source, detail: { done: c.done, dropped_or_withdrawn: c.closed - c.done, open: c.open, root: MAP_PILLAR_ROOT } },
    { day, metric: MAP_PILLAR_METRIC_STALE, scope: "all", value: c.stale.length, n: c.open, source, detail: { days: MAP_CHILD_STALE_DAYS, waiting_owner: c.waitingOwner, ids: c.stale.map((s) => s.id), root: MAP_PILLAR_ROOT } },
  ];
}
