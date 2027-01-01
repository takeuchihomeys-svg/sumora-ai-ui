// scripts/lib/pillar-intake.ts — 柱の外の開いた行を柱の列へ入れる時の決まり（純関数・台帳 #1837・KB e237c114）
//
// 2026-12-26 統括役（竹内さん 12/26 16時台「弱い部分とかって見つかったらちゃんと強化されるような仕組み…めっちゃ弱い気する・毎回放置」）:
//   作業員は柱の「次」からしか取らない（8a553342）のに、見つける道具が作る行は柱の子にならず、開いた行の 726 本が柱の外に溜まった。
//   ここは「どの柱か」「同じ型の束か」「列の順」を決めるだけ（DB は読まない・書かない）。
//   ・どの柱か: 柱の中の行（済みも含む）と柱の題への近さの上位 K の和で決める（近い行の多い柱）。自信が低い行は「迷う」で残す（推測で入れない）
//   ・同じ型の束: 題の頭（「：」「:」「（」の前）が同じ物が3本以上 → 1行の束にまとめ、件数で直す（竹内さんの頼みは束ねない＝1本ずつ見える所に）
//     作ったまま off（built_off の段）は「試験→on か理由つきで閉じる」で同じ手なので、柱ごとに1束
//   ・列の順: 題の中の件数（106番・31件 など）の多い順 → 竹内さんの頼み → 古い順（件数の多い型から直す・12/21 竹内さん）
//     第2の竹内の重みで並べ直すのは次の段（#1837 ④）

export type IntakeRow = { id: number; title: string; origin: string | null; stage: string; created_at: string; switch_name?: string | null };

/** 題の頭（束の鍵の候補）。2〜24字の時だけ返す（長い頭は1本ずつの大きな話＝束ねない） */
export function headOf(title: string): string | null {
  const t = (title ?? "").replace(/\s+/g, " ").trim();
  const m = t.match(/^(.+?)[：:（(]/);
  if (!m) return null;
  const h = m[1].trim();
  if (h.length < 2 || h.length > 24) return null;
  if (/^[A-Z0-9_]+$/.test(h)) return null; // スイッチの名前だけの頭（REPLY_X: …）は1本ずつ違う物
  return h;
}

/** 題の中の件数（番・件・本・通・問）の一番大きい数。#1234・日付・% は数えない */
export function countOf(title: string): number {
  let best = 0;
  const re = /(^|[^#\d.,/])(\d{1,3}(?:,\d{3})+|\d+)\s*(番|件|本|通|問)/g;
  for (const m of (title ?? "").matchAll(re)) {
    const n = Number(m[2].replace(/,/g, ""));
    if (Number.isFinite(n) && n > best) best = n;
  }
  return best;
}

/** 束の鍵: 作ったまま off は "built_off"・竹内さんの頼みは束ねない・頭が rows の中で minCount 本以上ある物だけ */
export function bundleKeys(rows: IntakeRow[], minCount = 3): Map<number, string> {
  const heads = new Map<number, string>();
  const count = new Map<string, number>();
  for (const r of rows) {
    if (r.origin === "owner_request") continue;
    if (r.stage === "built_off" && r.origin === "built_off") { heads.set(r.id, "built_off"); continue; }
    const h = headOf(r.title);
    if (!h) continue;
    heads.set(r.id, h);
    count.set(h, (count.get(h) ?? 0) + 1);
  }
  const out = new Map<number, string>();
  for (const [id, h] of heads) if (h === "built_off" || (count.get(h) ?? 0) >= minCount) out.set(id, h);
  return out;
}

/** 列の順（小さいほど先）: 件数の多い順 → 竹内さんの頼み → 古い順 */
export function rankRows<T extends IntakeRow>(rows: T[]): T[] {
  return [...rows].sort((a, b) =>
    countOf(b.title) - countOf(a.title)
    || Number(b.origin === "owner_request") - Number(a.origin === "owner_request")
    || Date.parse(a.created_at) - Date.parse(b.created_at)
    || a.id - b.id);
}

export type Neighbor = { pillar: number; sim: number };
export type PillarPick = { pillar: number | null; conf: number; topSim: number; second: number | null; top?: number | null };

/** 近い行の上位 K の近さを柱ごとに足し、一番の柱を選ぶ。自信（一番の和 ÷ 上位 K の和）が minConf 未満か、一番近い行が minSim 未満なら「迷う」（pillar=null） */
export function pickPillar(neighbors: Neighbor[], k = 7, minConf = 0.45, minSim = 0.3): PillarPick {
  const top = [...neighbors].sort((a, b) => b.sim - a.sim).slice(0, k);
  if (!top.length) return { pillar: null, conf: 0, topSim: 0, second: null };
  const sum = new Map<number, number>();
  for (const n of top) sum.set(n.pillar, (sum.get(n.pillar) ?? 0) + Math.max(0, n.sim));
  const ranked = [...sum.entries()].sort((a, b) => b[1] - a[1]);
  const total = ranked.reduce((s, [, v]) => s + v, 0);
  const conf = total > 0 ? ranked[0][1] / total : 0;
  const topSim = top[0].sim;
  const ok = conf >= minConf && topSim >= minSim;
  return { pillar: ok ? ranked[0][0] : null, conf: Math.round(conf * 100) / 100, topSim: Math.round(topSim * 1000) / 1000, second: ranked[1]?.[0] ?? null };
}

/** 柱の大きさで偏らない選び方（12/26 の1回目は上位 K の和で選び、子の多い柱3 に 215本が寄った）:
 *  柱ごとに、その柱の中の行（と柱の題）への近さの上位 m 本の平均を点にし、一番の柱と二番の柱の差が minMargin 未満か、一番の点が minSim 未満なら迷う */
export function pickPillarBalanced(neighbors: Neighbor[], m = 3, minMargin = 0.012, minSim = 0.36): PillarPick {
  const by = new Map<number, number[]>();
  for (const n of neighbors) by.set(n.pillar, [...(by.get(n.pillar) ?? []), n.sim]);
  const score = [...by.entries()].map(([pillar, sims]) => { const top = sims.sort((a, b) => b - a).slice(0, m); return { pillar, v: top.reduce((s, x) => s + x, 0) / top.length }; }).sort((a, b) => b.v - a.v);
  if (!score.length) return { pillar: null, conf: 0, topSim: 0, second: null };
  const margin = score.length > 1 ? score[0].v - score[1].v : score[0].v;
  const ok = score[0].v >= minSim && margin >= minMargin;
  return { pillar: ok ? score[0].pillar : null, conf: Math.round(margin * 1000) / 1000, topSim: Math.round(score[0].v * 1000) / 1000, second: score[1]?.pillar ?? null, top: score[0].pillar };
}

// ── 毎朝の点検の数え（check-improve-flow の pillarLedgerFacts が使う・#1837 ②・#1838 ①）──
export type PillarLedgerRow = {
  id: number; parent_id: number | null; stage: string; origin: string | null; title: string | null; owner: string | null; created_at: string;
  done_at?: string | null; progress_at?: string | null; updated_at?: string | null; measured_at?: string | null; measured_after?: number | string | null; next_step?: string | null;
  /** 2026-12-30 統括役（#2079 の線④）: 係か人が付けた試験の名札（流れの点検の exam_review_types_tried が読む・柱の読みでは使わない） */
  exam_labels?: string[] | null;
};
export const isPillarTitle = (t: string | null | undefined) => (t ?? "").startsWith("【絶対・柱");
const CLOSED_STAGES = new Set(["on", "done", "dropped"]);

/** 柱の木の中の行 → その柱の id（柱の行そのものは入れない・親をたどって柱に着く物だけ） */
export function pillarMembership(rows: ReadonlyArray<Pick<PillarLedgerRow, "id" | "parent_id" | "title" | "stage">>): Map<number, number> {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const pillars = new Set(rows.filter((r) => isPillarTitle(r.title) && r.stage !== "dropped").map((r) => r.id));
  const out = new Map<number, number>();
  for (const r of rows) {
    if (pillars.has(r.id)) continue;
    let cur = r.parent_id != null ? byId.get(r.parent_id) : undefined; const seen = new Set<number>([r.id]);
    while (cur && !seen.has(cur.id)) {
      if (pillars.has(cur.id)) { out.set(r.id, cur.id); break; }
      seen.add(cur.id);
      cur = cur.parent_id != null ? byId.get(cur.parent_id) : undefined;
    }
  }
  return out;
}

/** 柱の外の開いた行（on・done・dropped 以外で、柱の木に入っていない・柱の行は除く）。竹内さんの頼みの数と一番古い日数も。
 *  graceHours: 作って graceHours 時間以内の行は fresh に数え open に入れない（自動の入口が3時間ごとに柱へ入れる・#1837 ①。6時間を過ぎても外なら入口が止まっている） */
export function outsidePillars(rows: ReadonlyArray<PillarLedgerRow>, nowMs: number, graceHours = 0): { open: number; fresh: number; req: number; oldestDays: number | null; ids: number[] } {
  const inside = pillarMembership(rows);
  const all = rows.filter((r) => !CLOSED_STAGES.has(r.stage) && !isPillarTitle(r.title) && !inside.has(r.id));
  const isFresh = (r: PillarLedgerRow) => { const t = Date.parse(r.created_at); return graceHours > 0 && Number.isFinite(t) && nowMs - t < graceHours * 3_600_000; };
  const xs = all.filter((r) => !isFresh(r));
  const oldest = xs.reduce<number | null>((m, r) => { const t = Date.parse(r.created_at); return Number.isFinite(t) && (m == null || t < m) ? t : m; }, null);
  return { open: xs.length, fresh: all.length - xs.length, req: xs.filter((r) => r.origin === "owner_request").length, oldestDays: oldest == null ? null : Math.floor((nowMs - oldest) / 86_400_000), ids: xs.map((r) => r.id).sort((a, b) => a - b) };
}

/** 本番の数があるか: 数の欄（measured_at・measured_after）・流れの点検が緑に戻って閉じた・next_step に「本番の数／本番で」の後の数（本・件・回・番・行・%・a/b・=n）か「持つ・届く・使う・反映」のすぐ後の数
 *  2026-12-26 統括役（竹内さん 12/26 19時台「またボトルネックも深く見つけ出すように」・KB ec2da13e・#1888）: 前は「本番の数」の後 60字に数字が1つあれば数ありにしていて、
 *    「本番の数はまだ: 3日の…」（#1790）・「本番の数（…T2 の行…）を2日で見て」（#1765）・「「届く」も…W1 の案」（#1789）まで数ありになり、数の無い閉じが緑に見えた（間違った緑）。
 *    否定（まだ・無い・なし・未）は数でない・数字は数の形（単位つき・a/b・=n・「: 0」）だけ・日付（12/27 に見る）や期間（2日で）や名前（T2・W1）は数でない */
const PROD_NEG_RE = /^\s*(?:は|が|も)?\s*(?:まだ|無|なし|ない|未|出ていない|分から|わから)/;
const PROD_COUNT_RE = /\d[\d,.]*\s*(?:本|件|回|番|行|人|個|通|%|％)|\d+\s*\/\s*\d+(?!\d)(?!\s*(?:に見る|に|の朝|の晩|朝|晩|から|まで))|[=＝]\s*\d|^[\s:：]+\d+(?![\d/日時月週])/;
const FOUR_COUNT_RE = /(持つ|届く|使う|反映)[①-⑨]?\s*[:：]?\s*\d/;
export function hasProductionMeasure(r: Pick<PillarLedgerRow, "measured_at" | "measured_after" | "next_step">): boolean {
  if (r.measured_at || (r.measured_after != null && r.measured_after !== "")) return true;
  const s = r.next_step ?? "";
  // 2027-01-02 統括役（流れの点検 closed_without_measure・01/02 00:38 の赤 11本のうち3本 #723・#722・#720）: 点検の自動の閉じは3つの形
  //   （緑に戻った・線が届いた・線の下に戻った＝朝の自己改善の地図の穴「今朝の地図で外れ 1/6（穴の線 3 の下）」）。4点の門 pattern-book の AUTO_GAP_CLOSE_RE と同じ3つ
  if (/点検で(?:緑に戻った|線が届いた（|線の下に戻った（)/.test(s)) return true;
  for (const line of s.split("\n")) {
    for (const m of line.matchAll(/本番の数|本番で/g)) {
      const rest = line.slice((m.index ?? 0) + m[0].length);
      if (PROD_NEG_RE.test(rest)) continue;
      if (PROD_COUNT_RE.test(rest.slice(0, 60))) return true;
    }
    if (FOUR_COUNT_RE.test(line)) return true;
  }
  return false;
}

/** 済みの線の始まり（竹内さん 12/26 16時台「やらなあかんことをちゃんとやりきることと連携もちゃんとできるまでやる」・KB f06c2a00）。
 *  これより前の数の無い閉じは「前から」で数だけ出し、見直しの行（#1838 の子）で1本ずつ見る（線を後から当てて赤を積まない・7日で消えるのを待って放置もしない） */
export const DONE_LINE_SINCE = Date.parse("2026-12-26T07:00:00Z");
/** 数待ちの期限の上限（閉じてから）。28日の窓など長い数は「数待ち」でなく段を passed のまま置く */
export const MEASURE_WAIT_MAX_DAYS = 7;

// 2027-01-02 統括役（01/02 00:38 の赤 11本のうち7本）: 竹内さんの答えの問いの id（8桁）を書いて閉じた形も読む＝「竹内さんの OK で閉じた（…問い 67a6caad）」（#2009）・
//   「竹内さん 01/01 20時台「おすすめですすめていって」（問 9daea444＝イ）で閉じた」（#686 ほか5本）。どちらも owner_questions で answered を確かめた。
//   問いの id の無い「OK」「任せた」は読まない（答えを後から確かめられない）
const OWNER_OK_RE = /竹内さんの答え「[^」\n]{0,40}(済み|閉じ|よい|いい|はい)[^」\n]{0,40}」|竹内さんの OK で閉じた（[^\n]{0,100}?問い? [0-9a-f]{8}|竹内さん[^\n（]{0,60}（問い? [0-9a-f]{8}[^）\n]{0,12}）で閉じた/;
const WAIT_RE = /数待ち[:：]\s*([^\n（]{2,80})（(?:(\d{4})[-/])?(\d{1,2})\/(\d{1,2}) に見る）/g;

/** 数待ちの印（next_step の最後の「数待ち: 何を（MM/DD に見る）」）。年が無い時は閉じた日に一番近い年 */
export function measureWait(nextStep: string | null | undefined, baseMs: number): { what: string; dueMs: number } | null {
  let last: RegExpMatchArray | null = null;
  for (const m of (nextStep ?? "").matchAll(WAIT_RE)) last = m;
  if (!last) return null;
  const base = new Date(baseMs + 9 * 3_600_000);
  const mo = Number(last[3]), d = Number(last[4]);
  if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return null;
  const at = (y: number) => Date.UTC(y, mo - 1, d, 23, 59, 59) - 9 * 3_600_000; // その日の終わり（JST）
  let y = last[2] ? Number(last[2]) : base.getUTCFullYear();
  if (!last[2]) { const c = [y - 1, y, y + 1].sort((a, b) => Math.abs(at(a) - baseMs) - Math.abs(at(b) - baseMs)); y = c[0]; }
  return { what: last[1].trim(), dueMs: at(y) };
}

export type CloseBasis = "measure" | "owner_ok" | "wait" | "wait_overdue" | "wait_far" | null;

/** 閉じの根拠: 本番の数 → 竹内さんが閉じてよいと答えた → 数待ち（期限の中・閉じてから 7日まで）→ 無し */
export function closeBasis(r: Pick<PillarLedgerRow, "measured_at" | "measured_after" | "next_step">, closedMs: number, nowMs: number): CloseBasis {
  if (hasProductionMeasure(r)) return "measure";
  if (OWNER_OK_RE.test(r.next_step ?? "")) return "owner_ok";
  const w = measureWait(r.next_step, closedMs);
  if (!w) return null;
  if (w.dueMs - closedMs > MEASURE_WAIT_MAX_DAYS * 86_400_000) return "wait_far";
  return w.dueMs >= nowMs ? "wait" : "wait_overdue";
}

export const closedAtOf = (r: Pick<PillarLedgerRow, "done_at" | "progress_at" | "updated_at">) => Date.parse(r.done_at ?? r.progress_at ?? r.updated_at ?? ""); // 2026-12-28 統括役（#1601 ②）: 型の帳面の4点の門も同じ時刻で数える

export type ClosedNoMeasure = { id: number; title: string; owner: string | null; origin: string | null; why?: "数なし" | "数待ちの期限切れ" | "数待ちの期限が遠い" | "数待ちの書き方が違う" };

/** days 日以内（かつ済みの線の後）に on／done にした行のうち、閉じの根拠の無い物（柱の行は除く・閉じた時刻は done_at → progress_at → updated_at）。
 *  数待ち（期限の中）は赤にしない（closedWaiting で数える）・済みの線の前の閉じは closedBeforeLine で数える */
export function closedWithoutMeasure(rows: ReadonlyArray<PillarLedgerRow>, nowMs: number, days = 7, sinceMs: number = DONE_LINE_SINCE): ClosedNoMeasure[] {
  const since = Math.max(nowMs - days * 86_400_000, sinceMs);
  // 2026-12-26 統括役（#1888・KB ec2da13e）: 「数待ち」と書いてあるのに決まりの形（数待ち: 何を（MM/DD に見る））でない物は「数なし」でなく「書き方が違う」と出す（12/26 の #1837・#1881 は日付が前にあって赤だった＝直し方が見えなかった）
  const why = (b: CloseBasis, next: string | null | undefined): ClosedNoMeasure["why"] => (b === "wait_overdue" ? "数待ちの期限切れ" : b === "wait_far" ? "数待ちの期限が遠い" : /数待ち[:：]/.test(next ?? "") ? "数待ちの書き方が違う" : "数なし");
  return rows
    .filter((r) => (r.stage === "on" || r.stage === "done") && !isPillarTitle(r.title))
    .flatMap((r) => {
      const t = closedAtOf(r);
      if (!Number.isFinite(t) || t < since) return [];
      const b = closeBasis(r, t, nowMs);
      return b === "measure" || b === "owner_ok" || b === "wait" ? [] : [{ id: r.id, title: r.title ?? "", owner: r.owner, origin: r.origin, why: why(b, r.next_step) }];
    })
    .sort((a, b) => b.id - a.id);
}

/** 数待ち（期限の中）の閉じ: 期限が来たら持ち主が数を書く（来なければ closedWithoutMeasure が赤にする） */
export function closedWaiting(rows: ReadonlyArray<PillarLedgerRow>, nowMs: number, days = 7, sinceMs: number = DONE_LINE_SINCE): Array<{ id: number; owner: string | null; what: string; dueMs: number }> {
  const since = Math.max(nowMs - days * 86_400_000, sinceMs);
  return rows
    .filter((r) => (r.stage === "on" || r.stage === "done") && !isPillarTitle(r.title))
    .flatMap((r) => {
      const t = closedAtOf(r);
      if (!Number.isFinite(t) || t < since || closeBasis(r, t, nowMs) !== "wait") return [];
      const w = measureWait(r.next_step, t)!;
      return [{ id: r.id, owner: r.owner, what: w.what, dueMs: w.dueMs }];
    })
    .sort((a, b) => a.dueMs - b.dueMs || a.id - b.id);
}

/** 済みの線の前（days 日以内）に根拠なしで閉じた行の id（見直しの行で1本ずつ見る・#1838） */
export function closedBeforeLine(rows: ReadonlyArray<PillarLedgerRow>, nowMs: number, days = 7, sinceMs: number = DONE_LINE_SINCE): number[] {
  const from = nowMs - days * 86_400_000;
  return rows
    .filter((r) => (r.stage === "on" || r.stage === "done") && !isPillarTitle(r.title))
    .filter((r) => { const t = closedAtOf(r); return Number.isFinite(t) && t >= from && t < sinceMs && closeBasis(r, t, nowMs) !== "measure" && closeBasis(r, t, nowMs) !== "owner_ok"; })
    .map((r) => r.id)
    .sort((a, b) => a - b);
}

// ── 自動の入口（#1837 ①・KB e237c114・4b0a6d3c）──
// 2026-12-26 統括役（竹内さん 12/26 16時台「これでおねがい！！ちゃんと仕組整えて必ず完了までできるように」）:
//   見つける道具が作る行は柱の外に生まれる（共通の書き手 addFoundGaps も、台帳に直に書く点検の台本 11本も parent_id を付けない）。
//   台本を1本ずつ直すと次に足した道具で漏れるので、1か所でまとめて入れる: 3時間ごとの流れの点検（check-improve-flow --ledger）と
//   朝の自己改善（self-improve --write）の後に、柱の外の開いた行を柱の列へ（書くのは scripts/lib/pillar-intake-run.ts）。
//   ここは置き場を決めるだけ: ①同じ型の開いた束があれば束の子 ②無ければ近さで選んだ柱の子（迷っても一番の柱・二番を書く＝外に残すと誰も取らない）
//   ③埋め込みが無く束でも決まらない行は置かない（推測で入れない）＝柱の外のまま、6時間を過ぎると点検（work_outside_pillars）が赤

const BUNDLE_HEAD_RE = /^束: 「(.+?)」\d+ 本（/;
const BUNDLE_OFF_RE = /^束: 作ったまま off \d+ 本（/;

/** 束の行の鍵（scripts/pillar-intake.ts が作る題の形で見分ける）: 「束: 「頭」N 本（…」→ 頭・「束: 作ったまま off N 本（…」→ "built_off"・束でない行は null */
export function bundleKeyOfTitle(title: string | null | undefined): string | null {
  const t = title ?? "";
  if (BUNDLE_OFF_RE.test(t)) return "built_off";
  const m = t.match(BUNDLE_HEAD_RE);
  return m ? m[1] : null;
}

export type BundleRef = { id: number; pillar: number; key: string };

/** 開いた束（柱の木の中にあり on・done・dropped でない）。柱は題の「柱 #N の分」でなく木の中の場所で決める（束を動かしたら場所が正） */
export function openBundles(rows: ReadonlyArray<Pick<PillarLedgerRow, "id" | "title" | "stage">>, inside: ReadonlyMap<number, number>): BundleRef[] {
  return rows.flatMap((r) => {
    if (CLOSED_STAGES.has(r.stage)) return [];
    const key = bundleKeyOfTitle(r.title);
    const pillar = inside.get(r.id);
    return key && pillar != null ? [{ id: r.id, pillar, key }] : [];
  });
}

/** 行の束の鍵（自動の入口）: 作ったまま off は "built_off"・竹内さんの頼みは束ねない（null・1本ずつ見える所に）・それ以外は題の頭 */
export function rowBundleKey(r: Pick<IntakeRow, "title" | "origin" | "stage">): string | null {
  if (r.origin === "owner_request") return null;
  if (r.stage === "built_off" && r.origin === "built_off") return "built_off";
  return headOf(r.title);
}

/** 柱ごとの次の並び（直下の子の pillar_order の最大 + 1・100 から＝柱の今と手で決めた次の後ろ。並べ直しは #1837 ④） */
export function nextOrders(rows: ReadonlyArray<{ parent_id: number | null; pillar_order?: number | null }>, pillarIds: Iterable<number>): Map<number, number> {
  const ids = new Set(pillarIds);
  const out = new Map<number, number>();
  for (const id of ids) out.set(id, 100);
  for (const r of rows) if (r.parent_id != null && ids.has(r.parent_id) && r.pillar_order != null) out.set(r.parent_id, Math.max(out.get(r.parent_id) ?? 100, r.pillar_order + 1));
  return out;
}

export type AutoPlace = { id: number; parent: number; pillar: number; order: number | null; via: "bundle" | "pillar"; unsure: boolean; second: number | null };

/** 自動の入口の置き場（純関数）。picks は行ごとの近さの選び（pickPillarBalanced・埋め込みが無い行は入っていない）
 *  ①同じ鍵の開いた束: 近さの柱（迷う時は一番の柱）にその束があればそれ・無くても同じ鍵の束が1つだけならそれ（同じ型は同じ直し）
 *  ②柱の子: 近さの柱（迷う時は一番の柱・unsure=true で二番を書く）。並びはその柱の子の最後（nextOrder を進める）
 *  ③どちらも決まらない行は置かない */
export function placeFloating(
  floating: ReadonlyArray<Pick<IntakeRow, "id" | "title" | "origin" | "stage">>,
  picks: ReadonlyMap<number, PillarPick>,
  bundles: ReadonlyArray<BundleRef>,
  nextOrder: Map<number, number>,
): AutoPlace[] {
  const out: AutoPlace[] = [];
  for (const r of floating) {
    const p = picks.get(r.id);
    const pillar = p ? (p.pillar ?? p.top ?? null) : null;
    const key = rowBundleKey(r);
    const same = key ? bundles.filter((b) => b.key === key) : [];
    const b = same.find((x) => x.pillar === pillar) ?? (same.length === 1 ? same[0] : undefined);
    if (b) { out.push({ id: r.id, parent: b.id, pillar: b.pillar, order: null, via: "bundle", unsure: false, second: null }); continue; }
    if (pillar == null) continue;
    const order = Math.max(100, nextOrder.get(pillar) ?? 100);
    nextOrder.set(pillar, order + 1);
    out.push({ id: r.id, parent: pillar, pillar, order, via: "pillar", unsure: p?.pillar == null, second: p?.second ?? null });
  }
  return out;
}

/** 柱の外の行のうち、自動の入口が動かす物: 親が無い行と、親をたどっても開いた行に着かない行（親が閉じた・消えた）。
 *  親の木に開いた行がある行は、その親が柱に入れば一緒に入る（ここで親を付け替えると親子が切れる） */
export function rootsToPlace<T extends { id: number; parent_id: number | null; stage: string }>(floating: ReadonlyArray<T>, all: ReadonlyArray<{ id: number; parent_id: number | null; stage: string }>): T[] {
  const byId = new Map(all.map((r) => [r.id, r]));
  return floating.filter((r) => {
    let cur = r.parent_id != null ? byId.get(r.parent_id) : undefined;
    const seen = new Set<number>([r.id]);
    while (cur && !seen.has(cur.id)) {
      if (!CLOSED_STAGES.has(cur.stage)) return false;
      seen.add(cur.id);
      cur = cur.parent_id != null ? byId.get(cur.parent_id) : undefined;
    }
    return true;
  });
}

export type IntakeRun = { floating: number; placed: number; toBundle: number; toPillar: number; unsure: number; left: number; tokens: number; ids: number[]; error?: string; dry?: boolean;
  /** 2027-01-01 作業員W1（#2235 問3）: 済んだ行と同じ題の出し直しを入口で止めた数（理由つき dropped）と、うち済んだ行のスイッチが本番で on でない＝開いた扱いにした数 */
  redetectStopped?: number; redetectReopened?: number };

/** 自動の入口の1行（流れの点検・朝の自己改善の記録に出す） */
export function intakeLine(r: IntakeRun): string {
  if (r.error && !r.placed) return `- 柱の自動の入口: 動かなかった（${r.error}）＝柱の外 ${r.floating}本は 6時間を過ぎると点検が赤`;
  if (!r.floating) return "- 柱の自動の入口: 柱の外の開いた行 0（埋め込みなし）";
  return `- 柱の自動の入口: 柱の外 ${r.floating}本 → 柱の列へ ${r.placed}本（束へ ${r.toBundle}・柱へ ${r.toPillar}・うち迷い ${r.unsure}）`
    + (r.left ? `・置けなかった ${r.left}本（6時間を過ぎると点検が赤）` : "")
    + (r.redetectStopped ? `・済んだ行と同じ題の出し直しを止めた ${r.redetectStopped}本${r.redetectReopened ? `（うちスイッチが本番で on でない＝済んだ行を開いた扱い ${r.redetectReopened}）` : ""}` : "")
    + (r.error ? `・${r.error}` : "")
    + (r.dry ? "（試し・書いていない）" : "")
    + (r.tokens ? `｜埋め込み ${r.tokens} 語` : "");
}
