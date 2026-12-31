// scripts/lib/near-opinion-reach.ts — 近い番の意見がブレインに届いたかを、段の組ごとに同じ物差しで数える（純関数・DB/LLM なし）
//
// 2026-12-26 作業員W1（台帳 #1832 ①・#1831・統括役「NEAR_OPINION_WAIT（pct:10・今朝 09:05 から）の本番の届きも、同じ物差しで毎朝出す」）:
//   ① 形: 分かれ道（読みの終わり方: 時計で切れた／空で返した／終わり方の記録なし／読み終えた → 読み終えた番は 意見が届いた／意見なし）。
//      組は段で読むスイッチごとに「今の表の段で on の会話」と「外の会話」の2つ（同じ番を両方の物差しで数える＝並べて比べられる）。
//   ② 前提: 分母は近い番の意見を読んだ番（digest.nop のある番）。空の番の訳は digest.noe（app/lib/near-opinion-end.ts）。
//      段の組は表 rollout_overrides の今の行（stageOn と同じ読み・本番の env に名前が無い前提＝brain_switch_versions で確かめる）。
//      例外: 行を変えた時刻（updated_at）より前の番は、その時の段が分からない＝組に入れず before に数える。段が off・行が無い名は組を作らない。
//   ③ 入れ物: 朝の見張り scripts/audit-near-opinion-daily.ts が1行ずつ出し、--write の時 quality_daily brain:near_opinion_reach（全体）と brain:near_opinion_reach:<名前>:on|off（組）に書く（scope はどれも all＝DB の CHECK・12/26 22:28 の落ちの直し）。
//   ④ 言い直し: 「待つ秒を延ばした組と外の組で、時計で切れた割合と意見が届いた割合を同じ数え方で毎朝並べる」。
// 2026-12-26 作業員W1（#1831・統括役への夜の試験の案 ③）: 組ごとに「材料を組み終えた秒（digest.itm の2つ目）の中央」も並べる。
//   PARALLEL が off のまま WAIT を上げると、時計で切れる番で材料の組み立てが最大3秒延びる（受け取りの所で呼んで待つ・brain-core 4396）＝届きが増えても秒の悪化が見えないと段を誤る。
//   分母は同じ読んだ番（itm の無い番・形の違う番は秒に数えない＝mat_n で見る）。秒は 0〜600 の物だけ（それ以外は悪い入力）
// 2026-12-26 統括役「NEAR_OPINION_TOP2 も同じ届きの物差し（組と外）に。読み終えても意見が出ない（0.8 以上 2/44）のが、もう半分の壁」: TOP2 は名簿に入っている（組と外）。
//   壁が読めるよう、読み終えた番のうち意見なし（no_op）と、読み終えた番で意見が届いた割合を物差しの文と detail に出す（時計の壁＝時計で切れた割合・意見の壁＝読み終えた番の届き）
// テスト: scripts/lib/__tests__/near-opinion-reach.test.ts
import { nearOpinionMovesOfDigest } from "../../app/lib/conductor-near-opinion";
import { nearOpinionEndOfDigest } from "../../app/lib/near-opinion-end";
import { bucketOf, parseStage, stageText, type RolloutOverride, type Stage } from "../../app/lib/rollout";
import { bucketKeyOf } from "../../app/lib/rollout-bundle";
import { isTestConversation } from "../../app/lib/test-conversations";
import type { QualityDailyScope } from "./quality-daily-scope";

/** 近い番の意見の届きに関わる、段で読むスイッチ（待つ秒・上位2つ・材料の先読み） */
export const NEAR_REACH_SWITCHES = ["NEAR_OPINION_WAIT", "NEAR_OPINION_TOP2", "BRAIN_MATERIAL_PARALLEL", "NEAR_MAP_KEY"] as const; // 2026-12-28 作業員W2（#1890・統括役の OK）: NEAR_MAP_KEY を足した
export const NEAR_REACH_METRIC = "brain:near_opinion_reach";

export type Move = "AIX" | "返信";
export type NearReachTurn = { conversationId: string; at: string; nop: string | null | undefined; noe: string | null | undefined; staff: Move; brain: Move | null; itm?: string | null };
/** read＝読んだ番（分母）・clock＝時計で切れた・empty＝空で返した（cut〜err）・noMark＝時間切れで終わり方の記録なし・finished＝読み終えた・
 *  delivered＝意見が届いた（上位2つ T2 を含む）・t2＝そのうち上位2つ・hit＝届いた番で意見の一手（1つ目）がスタッフの最初の一手と同じ・brainHit＝届いた番でブレインがスタッフと同じ・
 *  mat＝読んだ番のうち itm のある番の「材料を組み終えた秒」（中央を出す元・quality_daily には mat_n と mat_p50 だけ書く） */
export type NearReach = { read: number; clock: number; empty: number; noMark: number; finished: number; delivered: number; t2: number; hit: number; brainHit: number; mat: number[] };
export const emptyReach = (): NearReach => ({ read: 0, clock: 0, empty: 0, noMark: 0, finished: 0, delivered: 0, t2: 0, hit: 0, brainHit: 0, mat: [] });

/** digest.itm（入口を始めた秒|材料を組み終えた秒|入口の答えが間に合ったか・app/lib/brain-layers.ts）の2つ目。形が違う・0〜600 の外は null */
export function matEndSecOfItm(itm: unknown): number | null {
  if (typeof itm !== "string") return null;
  const p = itm.split("|");
  if (p.length !== 3 || p[1].trim() === "") return null;
  const m = Number(p[1]);
  return Number.isFinite(m) && m >= 0 && m <= 600 ? m : null;
}
/** 中央（偶数の時は真ん中2つの平均・0.1秒に丸める）。空は null */
export function medianOf(xs: ReadonlyArray<number>): number | null {
  const a = xs.filter((x) => Number.isFinite(x)).slice().sort((x, y) => x - y);
  if (!a.length) return null;
  const h = Math.floor(a.length / 2);
  const m = a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2;
  return Math.round(m * 10) / 10;
}

/** 1番を足す（読んでいない番＝nop が空は数えない） */
export function addReach(r: NearReach, t: Pick<NearReachTurn, "nop" | "noe" | "staff" | "brain" | "itm">): void {
  const nop = String(t.nop ?? "").trim();
  if (!nop) return;
  r.read++;
  const sec = matEndSecOfItm(t.itm);
  if (sec !== null) r.mat.push(sec); // 時計で切れた番も数える（待ちの代わりが出るのはその番）
  if (nop === "timeout") {
    const e = nearOpinionEndOfDigest(t.noe);
    if (e === "clock") r.clock++;
    else if (e === null || e === "unk") r.noMark++;
    else r.empty++;
    return;
  }
  r.finished++;
  const mv = nearOpinionMovesOfDigest(nop);
  if (!mv.length) return;
  r.delivered++;
  if (nop.startsWith("T2/")) r.t2++;
  if (mv[0].move === t.staff) r.hit++;
  if (t.brain === t.staff) r.brainHit++;
}
export function reachOf(turns: ReadonlyArray<Pick<NearReachTurn, "nop" | "noe" | "staff" | "brain" | "itm">>): NearReach {
  const r = emptyReach();
  for (const t of turns) addReach(r, t);
  return r;
}

export type NearReachGroup = { name: string; stage: string; since: string | null; on: NearReach; off: NearReach; before: number };
/** 段の組ごと（表の行が off でない名だけ）。行を変えた時刻より前の番は before（読んだ番の数）に入れて組に入れない */
export function nearReachByStage(turns: ReadonlyArray<NearReachTurn>, overrides: ReadonlyArray<RolloutOverride>, names: ReadonlyArray<string> = NEAR_REACH_SWITCHES): NearReachGroup[] {
  const out: NearReachGroup[] = [];
  for (const name of names) {
    const row = overrides.find((o) => o.switch_name === name);
    const st = row ? parseStage(row.stage) : null;
    if (!row || !st || st.kind === "off") continue;
    const sinceMs = Date.parse(String(row.updated_at ?? ""));
    const g: NearReachGroup = { name, stage: stageText(st), since: Number.isFinite(sinceMs) ? new Date(sinceMs).toISOString() : null, on: emptyReach(), off: emptyReach(), before: 0 };
    for (const t of turns) {
      if (!String(t.nop ?? "").trim()) continue;
      const at = Date.parse(t.at);
      if (!Number.isFinite(sinceMs) || !Number.isFinite(at) || at < sinceMs) { g.before++; continue; }
      addReach(inStageGroup(name, st, t.conversationId, row.bucket_key) ? g.on : g.off, t);
    }
    out.push(g);
  }
  return out;
}
/** その会話が段の組（on）に入るか。rollout.stageOn と同じ読み（all＝全部・yuma＝試験の会話だけ・pct:N＝指紋の剰余が N 未満）を、
 *  env（EXAM_STAGE_TABLE_DROP・<名前>_STAGE）に左右されない形で（晩の鎖の env で表の行を外さない）。試験で stageOn と食い違わないことを見る */
export function inStageGroup(name: string, st: Stage, conversationId: string, bucketKey?: string | null): boolean {
  if (st.kind === "off") return false;
  if (st.kind === "all") return true;
  if (isTestConversation(conversationId)) return true;
  // 2026-12-26 作業員W2（#1640 ③）: 表の行の振り分けの名（bucket_key）で分ける＝本番の stageOn（bucketNameOf）と同じ組。null・形の違う値は名前のまま
  return st.kind === "pct" && !!conversationId && bucketOf(conversationId, bucketKeyOf(name, bucketKey)) < st.pct;
}

const pct = (a: number, b: number) => (b ? `${Math.round((1000 * a) / b) / 10}%` : "-");
/** 1つの組の短い文（同じ物差し・順も同じ） */
export function reachText(r: NearReach): string {
  return `${r.read}番 時計で切れた ${r.clock}（${pct(r.clock, r.read)}）・空で返した ${r.empty}${r.noMark ? `・終わり方の記録なし ${r.noMark}` : ""}・読み終えた ${r.finished}（うち意見なし ${r.finished - r.delivered}）・意見が届いた ${r.delivered}（${pct(r.delivered, r.read)}・読み終えた番の ${pct(r.delivered, r.finished)}${r.t2 ? `・うち上位2つ ${r.t2}` : ""}）・届いた番で一手がスタッフと同じ ${r.hit}/${r.delivered}・ブレインがスタッフと同じ ${r.brainHit}/${r.delivered}${r.mat.length ? `・材料を組み終えた秒の中央 ${medianOf(r.mat)}（${r.mat.length}番）` : ""}`;
}
const jst = (iso: string | null) => (iso ? new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(5, 16).replace("-", "/").replace("T", " ") : "?");
/** 朝の行（全体1行＋段の組ごとに1行） */
export function nearReachLines(all: NearReach, groups: ReadonlyArray<NearReachGroup>): string[] {
  const lines = [`  届きの物差し（全体）: ${reachText(all)}`];
  for (const g of groups) lines.push(`  段の組 ${g.name} ${g.stage}（${jst(g.since)} から・それより前の番 ${g.before} は数えない）: 組 ${reachText(g.on)} ｜ 外 ${reachText(g.off)}`);
  return lines;
}
export const jstDayOfMs = (ms: number): string => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
/** --write の窓。--day があればその JST の1日（その日だけ書く）。無ければ前の日の 0時から今まで（前の日＝1日分・今日＝ここまでを書く。
 *  晩の鎖は 22時台に回る＝朝に読む時は今日の行が 22時まで入っている。今日の行は次の晩に「前の日」として1日分で書き直す＝抜けも重なりも無い） */
export function reachWriteWindow(nowMs: number, day?: string | null): { since: string; until: string; days: string[] } {
  if (day) { const s = Date.parse(`${day}T00:00:00+09:00`); return { since: new Date(s).toISOString(), until: new Date(s + 86_400_000).toISOString(), days: [day] }; }
  const yest = jstDayOfMs(nowMs - 86_400_000);
  return { since: new Date(Date.parse(`${yest}T00:00:00+09:00`)).toISOString(), until: new Date(nowMs + 60_000).toISOString(), days: [yest, jstDayOfMs(nowMs)] };
}
/** 日ごとの quality_daily の行（番はお客様の通の時刻の JST の日で分ける・時刻の読めない番は書かない） */
export function nearReachRowsByDay(turns: ReadonlyArray<NearReachTurn>, overrides: ReadonlyArray<RolloutOverride>, days: ReadonlyArray<string>): Array<ReturnType<typeof nearReachRows>[number] & { day: string }> {
  return days.flatMap((d) => {
    const ts = turns.filter((t) => { const at = Date.parse(t.at); return Number.isFinite(at) && jstDayOfMs(at) === d; });
    return nearReachRows(reachOf(ts), nearReachByStage(ts, overrides)).map((r) => ({ day: d, ...r }));
  });
}
/** 段の組の行の metric（2026-12-26 W1: 前は scope に「<名前>=on」を入れ、quality_daily_scope_chk（takeuchi・all・draft・employee だけ）に弾かれて
 *  晩の鎖で毎回落ち、全体の行も書かれなかった（12/26 22:28 終わりの番号 1）。組は metric の名に入れ、scope はいつも all） */
export function nearReachGroupMetric(name: string, side: "on" | "off"): string { return `${NEAR_REACH_METRIC}:${name}:${side}`; }
/** quality_daily の行（metric＝全体は brain:near_opinion_reach・組は brain:near_opinion_reach:<名前>:on|off・scope はどれも all・
 *  value＝意見が届いた割合・n＝読んだ番・読んだ番が0の組は書かない） */
export function nearReachRows(all: NearReach, groups: ReadonlyArray<NearReachGroup>): Array<{ metric: string; scope: QualityDailyScope; value: number; n: number; detail: Record<string, unknown> }> {
  const row = (metric: string, r: NearReach, extra: Record<string, unknown> = {}) => {
    const { mat, ...counts } = r; // 秒の並びは書かない（中央と数だけ）
    return { metric, scope: "all" as const, value: r.read ? r.delivered / r.read : 0, n: r.read, detail: { ...counts, no_op: r.finished - r.delivered, mat_n: mat.length, mat_p50: medianOf(mat), ...extra } };
  };
  const out = all.read ? [row(NEAR_REACH_METRIC, all)] : [];
  for (const g of groups) {
    if (g.on.read) out.push(row(nearReachGroupMetric(g.name, "on"), g.on, { stage: g.stage, since: g.since }));
    if (g.off.read) out.push(row(nearReachGroupMetric(g.name, "off"), g.off, { stage: g.stage, since: g.since }));
  }
  return out;
}
