// scripts/lib/exam-takeuchi-coverage.ts — 竹内さんの全部の番（7/11〜）を試験の正解に分けたか（台帳 #2225・純関数・LLM 0・DB 0）
//
// 2027-01-01 作業員W2（竹内さん 01/01「試験の部分で…今までの竹内のやつとかもちゃんと把握してるんかな」・統括役 01/01 16時台の答え 問1〜3 ア）:
// 理解の書面（CLAUDE.md 8・台帳 #2225 の 16:24 の行）:
//   ① 形: 月ごとの窓の繰り返し（8月から1晩に1つ）の中に分かれ道1つ＝竹内さんの番か。竹内さんの番だけを本物の外れの表の分け
//      （外れ＝目で読む・訳付きで外す／合っていた＝守りの候補／申込以降などは訳付きで外す）に通す。合流＝spec.json・problems.json・realmiss-table.json の窓
//   ② 前提: 書き手の決め方は writer-labels と同じ（見張りの staff_writer → 無ければ番の後の最初のスタッフの送信の messages.staff_writer の sure）。
//      見張りの札で竹内さんの番 1,057・札の無い番のうち sure で竹内さん 204。例外: テストの会話・申込以降は今の分けの訳で外す
//   ③ 入れ物: 窓ごとに竹内さんの番1つずつの行き先（takeuchi.rows＝見張りの id → 行き先）を残す＝物差しの分母と分子がそこから数えられる
//   ④ 言い直し: 竹内さんが一番送っていた 8〜10月の番も、試験が正解として知っている形にする。全部を問題にすると重いので、分けた訳を全部残して数え、足りない場面から問題にする
// 統括役の答え（01/01 16時台）:
//   問1 ア: 1窓に外れの問題 60＋守り 60 まで。薄い場面を先に。上限の外は「次の晩へ」（held）＝物差しでは分けていない扱い
//   問2 ア: 分子＝問題・守り・訳付きの外し・種（種は (c) ができてから）。守りの上限の外の合っていた番（unpicked）は種ができるまで分けていない扱い
//   問3 ア: こちらから送る一手（記録のうちお客様の番から12時間より後・前の番なし＝48%）は番の物差しの外。別の物差し record_reach を並べて出す（窓は広げない）
import { writerFromSend, type StaffSendIn } from "./exam-writer-labels";

export type WatchWriter = "takeuchi" | "employee" | "unknown";
export type WatchWriterHow = "watch" | "msg" | "msg:unsure" | "msg:none" | "lookup_failed" | "no_turn";

/** 見張りの札（verdict_detail.staff_writer）。takeuchi／employee だけ・それ以外は null（messages で引く） */
export function watchLabelOf(vd: unknown): "takeuchi" | "employee" | null {
  const w = vd && typeof vd === "object" ? (vd as { staff_writer?: unknown }).staff_writer : null;
  return w === "takeuchi" || w === "employee" ? w : null;
}

/** 札の無い番の messages の窓（writer-labels の staffSendWindow と同じ: 番の時刻から48時間・スタッフの最初の送信） */
export const WRITER_SEND_WINDOW_MIN = 48 * 60;
export function writerSendWindowOf(r: { conversation_id: string; customer_turn_at: string; customer_last_at?: string | null }): { conv: string; from: string; to: string } | null {
  const t = Date.parse(String(r.customer_last_at || r.customer_turn_at || ""));
  if (!r.conversation_id || !Number.isFinite(t)) return null;
  return { conv: r.conversation_id, from: new Date(t).toISOString(), to: new Date(t + WRITER_SEND_WINDOW_MIN * 60_000).toISOString() };
}

/** 番の書き手（純）: 見張りの札が先・無ければ messages の sure（writerFromSend と同じ）。sends が undefined＝引いていない（no_turn） */
export function watchWriterOf(vd: unknown, sends?: ReadonlyArray<StaffSendIn> | null): { writer: WatchWriter; how: WatchWriterHow } {
  const w = watchLabelOf(vd);
  if (w) return { writer: w, how: "watch" };
  if (sends === undefined) return { writer: "unknown", how: "no_turn" };
  const m = writerFromSend(sends);
  return { writer: m.writer === "takeuchi" || m.writer === "employee" ? m.writer : "unknown", how: m.how === "msg" || m.how === "msg:unsure" || m.how === "msg:none" || m.how === "lookup_failed" ? m.how : "lookup_failed" };
}

/** 1窓の上限（問1 ア・外れと守りそれぞれ） */
export const TAKEUCHI_WINDOW_CAP = 60;
export const HELD_REASON = "上限で次の晩へ（1窓の上限・#2225 問1 ア）";

/**
 * 上限まで薄い場面から取る（純・決まった順）: 場面を「今の表にある行の数」の少ない順（同じなら名前の順）に並べ、1つずつ回して取る。
 * 場面の中は来た順のまま。上限の外は held（次の晩へ）
 */
export function capByThinScene<T extends { scene: string }>(items: ReadonlyArray<T>, cap: number, existingByScene: Readonly<Record<string, number>> = {}): { kept: T[]; held: T[] } {
  const n = Math.max(0, Math.floor(cap));
  const byScene = new Map<string, T[]>();
  for (const x of items) byScene.set(x.scene, [...(byScene.get(x.scene) ?? []), x]);
  const scenes = [...byScene.keys()].sort((a, b) => (existingByScene[a] ?? 0) - (existingByScene[b] ?? 0) || a.localeCompare(b));
  const kept: T[] = [];
  const idx = new Map(scenes.map((s) => [s, 0]));
  while (kept.length < n) {
    let took = false;
    for (const s of scenes) {
      if (kept.length >= n) break;
      const q = byScene.get(s)!, i = idx.get(s)!;
      if (i < q.length) { kept.push(q[i]); idx.set(s, i + 1); took = true; }
    }
    if (!took) break;
  }
  const keptSet = new Set(kept);
  return { kept, held: items.filter((x) => !keptSet.has(x)) };
}

/** 竹内さんの番1つの行き先: problem＝外れの問題・guard＝守り・skip:<訳>＝訳付きで外した・held＝上限で次の晩へ・unpicked＝合っていた番で守りに選ばなかった */
export type TakeuchiOutcome = "problem" | "guard" | `skip:${string}` | "held" | "unpicked";
/** 分けた（分子に入る）か: 問題・守り・訳付きの外し（問2 ア・種は (c) ができてから足す） */
export const isClassified = (o: string | null | undefined): boolean => o === "problem" || o === "guard" || (typeof o === "string" && o.startsWith("skip:") && o.trim().length > 5);

/**
 * 番1つの行き先（純・順が決まり）: 数えない番（classifyTurn の skip）→ 外れの作りで外した訳 → 守りの作りで外した訳 → 作れない（申込の門・個人の値）→
 * 外れの問題／上限で次の晩へ → 守り → 残り（合っていた番で守りに選ばなかった）
 */
export function takeuchiOutcomeOf(o: { clsSkip?: string | null; missSkip?: string | null; guardSkip?: string | null; buildSkip?: string | null; kind?: "miss" | "guard" | null; held?: boolean }): TakeuchiOutcome {
  const s = (x: string | null | undefined) => (typeof x === "string" && x.trim() ? x.trim() : null);
  if (s(o.clsSkip)) return `skip:${s(o.clsSkip)}`;
  if (s(o.missSkip)) return `skip:${s(o.missSkip)}`;
  if (s(o.guardSkip)) return `skip:${s(o.guardSkip)}`;
  if (s(o.buildSkip)) return `skip:作れない（${s(o.buildSkip)}）`;
  if (o.held) return "held";
  if (o.kind === "miss") return "problem";
  if (o.kind === "guard") return "guard";
  return "unpicked";
}

export type TakeuchiWindowRec = {
  /** 窓の竹内さんの番の数（書き手の決め方の内訳つき） */
  turns: number;
  how: Record<string, number>;
  /** 見張りの id → 行き先 */
  rows: Record<string, TakeuchiOutcome>;
  /** 見張りの id → 場面（scene_key・無ければ「場面なし」） */
  scenes: Record<string, string>;
};

/** 窓の記録を作る（純・id の順） */
export function takeuchiWindowRecOf(items: ReadonlyArray<{ id: number; scene: string | null; outcome: TakeuchiOutcome; how: string }>): TakeuchiWindowRec {
  const rows: Record<string, TakeuchiOutcome> = {}, scenes: Record<string, string> = {}, how: Record<string, number> = {};
  for (const x of [...items].sort((a, b) => a.id - b.id)) {
    rows[String(x.id)] = x.outcome; scenes[String(x.id)] = x.scene || "場面なし";
    how[x.how] = (how[x.how] ?? 0) + 1;
  }
  return { turns: items.length, how, rows, scenes };
}

/** 表の窓の形（realmiss-table.json の windows の値のうち、ここで読む所だけ） */
export type TableWindowLite = { until?: unknown; rows?: ReadonlyArray<{ watch?: unknown; kind?: unknown; scene?: unknown; writer?: unknown }> | null; takeuchi?: TakeuchiWindowRec | null };

/** 窓1つの竹内さんの番の行き先（takeuchi の記録＋表の行のうち書き手が竹内さんの物＝前からの窓も数える） */
function windowOutcomes(w: TableWindowLite | null | undefined): Array<{ id: string; outcome: string; scene: string | null }> {
  const out: Array<{ id: string; outcome: string; scene: string | null }> = [];
  for (const [id, oc] of Object.entries(w?.takeuchi?.rows ?? {})) out.push({ id, outcome: oc, scene: w?.takeuchi?.scenes?.[id] ?? null });
  for (const r of w?.rows ?? []) {
    if (r?.writer !== "takeuchi" || typeof r.watch !== "number") continue;
    out.push({ id: String(r.watch), outcome: r.kind === "miss" ? "problem" : r.kind === "guard" ? "guard" : "", scene: typeof r.scene === "string" ? r.scene : null });
  }
  return out;
}

export type CoverageCell = { turns: number; classified: number; pct: number | null; held: number; unpicked: number; unseen: number };
const cell = (): CoverageCell => ({ turns: 0, classified: 0, pct: null, held: 0, unpicked: 0, unseen: 0 });

/**
 * 物差し exam_takeuchi:coverage（純）: 竹内さんの番（分母）のうち、どれかの窓で分けた番の割合・場面ごと。
 *   分母＝見張りの札で竹内さんの番（DB・テストの会話は呼ぶ側で除く）＋窓が messages で竹内さんと決めた番（takeuchi.rows）。同じ番が2つの窓にあれば分けた方を採る
 *   held＝上限で次の晩へ・unpicked＝守りに選ばなかった合っていた番（種ができるまで分けていない扱い・問2 ア）・unseen＝どの窓にも入っていない番
 */
export function takeuchiCoverageOf(o: { labeled: ReadonlyArray<{ id: number; scene: string | null }>; windows: ReadonlyArray<TableWindowLite | null | undefined> }): { all: CoverageCell; byScene: Record<string, CoverageCell> } {
  const outcome = new Map<string, string>(), sceneOf = new Map<string, string>();
  for (const w of o.windows) for (const x of windowOutcomes(w)) {
    const cur = outcome.get(x.id);
    if (cur === undefined || (!isClassified(cur) && (isClassified(x.outcome) || (cur !== "held" && x.outcome === "held")))) outcome.set(x.id, x.outcome);
    if (!sceneOf.has(x.id) && x.scene) sceneOf.set(x.id, x.scene);
  }
  for (const r of o.labeled) { const id = String(r.id); if (r.scene) sceneOf.set(id, r.scene); if (!outcome.has(id)) outcome.set(id, ""); }
  const all = cell(), byScene: Record<string, CoverageCell> = {};
  for (const [id, oc] of outcome) {
    const s = sceneOf.get(id) || "場面なし";
    for (const c of [all, (byScene[s] ??= cell())]) {
      c.turns++;
      if (isClassified(oc)) c.classified++;
      else if (oc === "held") c.held++;
      else if (oc === "unpicked") c.unpicked++;
      else c.unseen++;
    }
  }
  for (const c of [all, ...Object.values(byScene)]) c.pct = c.turns ? Math.round((c.classified / c.turns) * 1000) / 10 : null;
  return { all, byScene };
}

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
/**
 * 物差し exam_takeuchi:fresh_days（純・統括役 01/01「fresh_days は --roll の窓の終わりから」・【線】≦ 1）: 毎朝の --roll の窓の一番新しい終わり（判定がそろった日）から見て、
 * 竹内さんの番を問題か守りにした番の一番新しい日（お客様の番の JST の日・turnDayOf は呼ぶ側が見張りの表から渡す＝表のファイルに日付を入れない）まで何日か。
 *   今日から数えないのは、判定がそろうまでの日（ROLL_SETTLE_DAYS）で誰がやっても 0 にならないから。--roll の窓か、問題にした番が無ければ null
 */
export function takeuchiFreshDaysOf(windows: Readonly<Record<string, TableWindowLite | null | undefined>> | null | undefined, turnDayOf: (watchId: string) => string | null | undefined): { value: number | null; rollEnd: string | null } {
  const ends = Object.values(rollWindowsOnly(windows)).map((w) => w?.until).filter((d): d is string => typeof d === "string" && YMD_RE.test(d)).sort();
  const days = Object.values(windows ?? {}).flatMap((w) => windowOutcomes(w)).filter((x) => x.outcome === "problem" || x.outcome === "guard").map((x) => turnDayOf(x.id)).filter((d): d is string => typeof d === "string" && YMD_RE.test(d)).sort();
  const rollEnd = ends.length ? ends[ends.length - 1] : null;
  if (!rollEnd || !days.length) return { value: null, rollEnd };
  return { value: Math.max(0, Math.round((Date.parse(`${rollEnd}T00:00:00Z`) - Date.parse(`${days[days.length - 1]}T00:00:00Z`)) / 86_400_000)), rollEnd };
}

/** 竹内さんの窓の名の末尾（毎朝の --roll の窓と分ける・rollWindowOf に渡さない） */
export const TAKEUCHI_WINDOW_SUFFIX = "@takeuchi";
export const isTakeuchiWindowKey = (k: string): boolean => k.endsWith(TAKEUCHI_WINDOW_SUFFIX);
/** --roll が見る窓（竹内さんの窓は過去の月を埋める物＝次の窓の始まりを動かさない） */
export function rollWindowsOnly<W>(windows: Readonly<Record<string, W>> | null | undefined): Record<string, W> {
  return Object.fromEntries(Object.entries(windows ?? {}).filter(([k]) => !isTakeuchiWindowKey(k)));
}

/** 表の今の行の場面ごとの数（薄い場面を先にする物差し・種類ごと・作り直す窓は除く） */
export function tableSceneCountsOf(windows: Readonly<Record<string, TableWindowLite | null | undefined>> | null | undefined, kind: "miss" | "guard", exceptKey?: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, w] of Object.entries(windows ?? {})) {
    if (k === exceptKey) continue;
    for (const r of w?.rows ?? []) if (r?.kind === kind && typeof r.scene === "string") out[r.scene] = (out[r.scene] ?? 0) + 1;
  }
  return out;
}

/**
 * 1晩の外れの回の見込み（純・realmiss-plan と同じ単価と組の分け方を呼ぶ側が渡す）: 先に流す外れ（直した印・まだ流れていない新しい外れ）は減らさない（planNight・#2225）ので、
 *   その外れだけで main の組の上限を越えるかを見る（回す外れは残りの額で回る）。
 *   draft＝下書きまで流す問題（stageWhyOf）の数
 */
export function missNightLoadOf(o: { misses: number; draft: number; unit: { brain: number; draft: number }; mainCapUsd: number }): { usd: number; over: boolean; roomUsd: number } {
  const d = Math.max(0, Math.min(o.draft, o.misses)), b = Math.max(0, o.misses - d);
  const usd = Math.round((b * o.unit.brain + d * o.unit.draft) * 1e4) / 1e4;
  return { usd, over: usd > o.mainCapUsd + 1e-9, roomUsd: Math.round((o.mainCapUsd - usd) * 1e4) / 1e4 };
}

/** messages・見張りの全部の行を読むのは 22時〜翌9時だけ（JST） */
//   2027-01-01 作業員W2（#2225・朝の鎖 EXAM_TAKEUCHI_MORNING_STEP）: 翌8時→翌9時まで（朝の鎖の窓 JST 4:00〜8:59 と同じ・営業時間 9〜22時の全部の行の読みはしないまま）。
//   8時のままだと、列が空くのが8時台の朝は朝の鎖の一番後のこの段が「夜だけ」で書かずに終わり、その晩の数が抜けた
export function nightOkJst(nowMs = Date.now()): boolean { const h = new Date(nowMs + 9 * 3600e3).getUTCHours(); return h >= 22 || h < 9; }

/** 記録の番の窓（問3 ア: お客様の番から12時間以内を「その番の一手」とみなす・広げない） */
export const RECORD_TURN_WINDOW_MS = 12 * 3600_000;

/**
 * 物差し exam_takeuchi:record_reach（純・問3 ア）: 竹内さんの記録（送った文・押した AIX）のうち、同じ会話の直前の見張りの番（12時間以内）が竹内さんの番だった割合。
 *   直前の番が12時間より前・前の番が無い記録＝こちらから送る一手（番の物差しの外・outbound）。直前の番が竹内さんでない番＝結べない（otherTurn）
 */
export function recordReachOf(records: ReadonlyArray<{ conv: string; at: string }>, turns: ReadonlyArray<{ conv: string; at: string; takeuchi: boolean }>): { records: number; reached: number; pct: number | null; outbound: number; otherTurn: number } {
  const byConv = new Map<string, Array<{ t: number; takeuchi: boolean }>>();
  for (const x of turns) { const t = Date.parse(x.at); if (!x.conv || !Number.isFinite(t)) continue; (byConv.get(x.conv) ?? byConv.set(x.conv, []).get(x.conv)!).push({ t, takeuchi: x.takeuchi }); }
  for (const xs of byConv.values()) xs.sort((a, b) => a.t - b.t);
  let reached = 0, outbound = 0, otherTurn = 0, n = 0;
  for (const r of records) {
    const t = Date.parse(r.at);
    if (!r.conv || !Number.isFinite(t)) continue;
    n++;
    let prev: { t: number; takeuchi: boolean } | null = null;
    for (const x of byConv.get(r.conv) ?? []) { if (x.t <= t) prev = x; else break; }
    if (!prev || t - prev.t >= RECORD_TURN_WINDOW_MS) outbound++;
    else if (prev.takeuchi) reached++;
    else otherTurn++;
  }
  return { records: n, reached, pct: n ? Math.round((reached / n) * 1000) / 10 : null, outbound, otherTurn };
}

/** quality_daily の行（書く所は scripts/audit-exam-takeuchi.ts・場面は scope に） */
export function takeuchiQualityRows(o: { coverage: ReturnType<typeof takeuchiCoverageOf>; fresh: ReturnType<typeof takeuchiFreshDaysOf>; reach: ReturnType<typeof recordReachOf>; reachLabelOnly?: number | null }): Array<{ metric: string; scope: string; value: number; n: number; detail: Record<string, unknown> }> {
  const rows: Array<{ metric: string; scope: string; value: number; n: number; detail: Record<string, unknown> }> = [];
  const cv = (scope: string, c: CoverageCell) => { if (c.pct != null) rows.push({ metric: "exam_takeuchi:coverage", scope, value: c.pct, n: c.turns, detail: { classified: c.classified, held: c.held, unpicked: c.unpicked, unseen: c.unseen } }); };
  cv("all", o.coverage.all);
  for (const [s, c] of Object.entries(o.coverage.byScene).sort(([a], [b]) => a.localeCompare(b))) cv(s, c);
  if (o.fresh.value != null) rows.push({ metric: "exam_takeuchi:fresh_days", scope: "all", value: o.fresh.value, n: 1, detail: { from: "roll_window_end", roll_end: o.fresh.rollEnd } });
  if (o.reach.pct != null) rows.push({ metric: "exam_takeuchi:record_reach", scope: "all", value: o.reach.pct, n: o.reach.records, detail: { reached: o.reach.reached, outbound: o.reach.outbound, other_turn: o.reach.otherTurn, window_h: RECORD_TURN_WINDOW_MS / 3600_000, ...(o.reachLabelOnly != null ? { label_only_pct: o.reachLabelOnly } : {}) } });
  return rows;
}
