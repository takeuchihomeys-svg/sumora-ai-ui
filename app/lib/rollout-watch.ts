// app/lib/rollout-watch.ts — 段階で広げたスイッチの夜の見張り（悪化なら1段戻す）・判断の純関数（2026-11-03 作業員1・作業員2の設計 §5）
//
// 見る物: 見張り line_watch_turns の一致（same・same_meaning）と外れ（partial・different）。na・未判定は数えない。テスト用の会話は数えない。
//   pct:N のスイッチ … 直近7日で、そのスイッチが on の会話の組（bucket < N）と off の組の一致率を比べる（同じ週・同じ本番＝他の変化が混ざりにくい）
//   all（7日以内に all に上がった）… 上がった後の7日と、その前の7日を比べる（他の変化が混ざる＝参考の重み・線を厳しく）
//   yuma・off … 見ない（お客様に出ていない）
// 戻す線: 一致率が 5pt 以上下がり、両方の組に20番以上ある時（all の前後比べは 8pt）。戻す先は stepDown（all→pct:50→pct:10→yuma）。
//   数が足りない時は戻さず「足りない」と残す。戻した事は理由つきで rollout_overrides と知らせ（ops_anomalies の kind=rollout_down）に出す
import { stepDown, stageText, stageOf, parseStage, type Stage, type RolloutOverride } from "./rollout";

export type GroupRate = { n: number; match: number };
export type WatchInput = { name: string; stage: Stage; on: GroupRate; off: GroupRate; mode: "pct" | "all_change" };
export type WatchDecision = { name: string; action: "down" | "keep" | "thin"; from: string; to?: string; why: string; dropPt: number | null };

export const ROLLOUT_MIN_N = 20;
export const ROLLOUT_DROP_PT = 5;
export const ROLLOUT_DROP_PT_ALL = 8;
const rate = (g: GroupRate) => (g.n ? (100 * g.match) / g.n : 0);

export function decideRollout(w: WatchInput): WatchDecision {
  const from = stageText(w.stage);
  if (w.on.n < ROLLOUT_MIN_N || w.off.n < ROLLOUT_MIN_N) return { name: w.name, action: "thin", from, why: `数が足りない（on ${w.on.n}番・off ${w.off.n}番・各 ${ROLLOUT_MIN_N} 番から）`, dropPt: null };
  const drop = Math.round((rate(w.off) - rate(w.on)) * 10) / 10;
  const line = w.mode === "all_change" ? ROLLOUT_DROP_PT_ALL : ROLLOUT_DROP_PT;
  const desc = `一致 on ${rate(w.on).toFixed(1)}%（${w.on.match}/${w.on.n}）・${w.mode === "pct" ? "off の組" : "上げる前の7日"} ${rate(w.off).toFixed(1)}%（${w.off.match}/${w.off.n}）`;
  if (drop >= line) { const to = stepDown(w.stage); return { name: w.name, action: "down", from, to: stageText(to), why: `${desc}・${drop}pt 下がった（線 ${line}pt）`, dropPt: drop }; }
  return { name: w.name, action: "keep", from, why: `${desc}・差 ${drop}pt（線 ${line}pt）`, dropPt: drop };
}

/** 見張る名前: env の <NAME>_STAGE が pct:N か all の物＋段階で読む名簿（switch-stage.STAGED_SWITCHES）のうち今 pct か all の物（=on・コードの既定 all も含む）。
 *  2026-11-27 作業員A（竹内さんの決め 11/27「段階で読む形に移して、悪化したら自動で戻す」）: 名簿が空なら前と同じ答え
 *  2026-12-23 統括役（竹内さんの決め 4704e294「YUMA で見てから on の物は pct:10 で入れ見張りで確かめる」）: 段の表（rollout_overrides）で
 *    pct にした物が1本も見張られていなかった（名簿の段を表なし [] で読んでいた＝表の pct:10・pct:50 の物は env も既定も off なので外れる）。
 *    表の行も見る: pct の物は全部・all の物は表で7日以内に all にした物だけ（古い all の行は前後比べをしないので並べない）。表を渡さない時は前と同じ答え */
export function watchedSwitches(env: Record<string, string | undefined>, roster: ReadonlyArray<{ name: string; defaultStage: Stage }> = [], overrides: ReadonlyArray<RolloutOverride> = [], nowMs = Date.now()): string[] {
  const fromEnv = Object.keys(env).filter((k) => k.endsWith("_STAGE") && /^(pct:\d+|all)$/i.test(String(env[k] ?? "").trim())).map((k) => k.slice(0, -"_STAGE".length));
  const fromRoster = roster.filter((r) => { const s = stageOf(r.name, env, [], r.defaultStage); return s.kind === "pct" || s.kind === "all"; }).map((r) => r.name);
  const fromTable = overrides.filter((o) => {
    const s = parseStage(String(o.stage ?? ""));
    if (!s) return false;
    if (s.kind === "pct") return true;
    if (s.kind !== "all") return false;
    const since = overrideSinceMs(o.switch_name, overrides);
    return since !== null && nowMs - since <= WATCH_DAYS * DAY_MS;
  }).map((o) => o.switch_name);
  return [...new Set([...fromEnv, ...fromRoster, ...fromTable])].sort();
}
const DAY_MS = 86_400_000;
export const WATCH_DAYS = 7;
/** 段の表でその名前の行を最後に変えた時刻（ms）。行が無い・時刻が読めない時は null */
export function overrideSinceMs(name: string, overrides: ReadonlyArray<RolloutOverride>): number | null {
  const row = overrides.find((o) => o.switch_name === name);
  const ms = row?.updated_at ? Date.parse(row.updated_at) : NaN;
  return Number.isFinite(ms) ? ms : null;
}
/** pct の比べの始まり（ms）: 直近 days 日の頭と、表で今の段にした時刻の遅い方。
 *  2026-12-23 統括役: 今日 pct:10 にした物の on の組に「段を変える前（off の時）」の番が混ざらないように（混ざると on/off の差が薄まり悪化が見えない）。
 *  表の行が無い物（env・コードの既定の pct）は前と同じ直近 days 日 */
export function pctWindowStartMs(name: string, overrides: ReadonlyArray<RolloutOverride>, nowMs: number, days = WATCH_DAYS): number {
  const base = nowMs - days * DAY_MS;
  const since = overrideSinceMs(name, overrides);
  return since !== null && since > base ? since : base;
}
/** 表で all にした時刻（ms）。表の行が all でない時は null（env・版の記録の道 allSinceMs を使う） */
export function tableAllSinceMs(name: string, overrides: ReadonlyArray<RolloutOverride>): number | null {
  const row = overrides.find((o) => o.switch_name === name);
  return row && parseStage(String(row.stage ?? ""))?.kind === "all" ? overrideSinceMs(name, overrides) : null;
}
/** all に上がった時刻（ms）: 版の記録（brain_switch_versions）で「all を含まない最後の版」の次の版が初めて見えた時。
 *  版に1度も出ない物（コードの既定を on にした物）は codeDefaultOnDay（その既定が入った commit の日・JST）を使う。どちらも無ければ null。
 *  2026-11-27 作業員A: cron の中に書いてあった計算を純関数に（env の道は前と同じ答え） */
export function allSinceMs(name: string, versions: ReadonlyArray<{ switches: string; first_seen_at: string }>, codeDefaultOnDay?: string | null): number | null {
  const has = (s: string) => new RegExp(`^${name}_STAGE=all$|^${name}=on$`, "m").test(s);
  let lastWithout = -1; versions.forEach((v, i) => { if (!has(v.switches)) lastWithout = i; });
  if (lastWithout >= 0 && versions[lastWithout + 1]) return Date.parse(versions[lastWithout + 1].first_seen_at);
  if (!versions.some((v) => has(v.switches)) && codeDefaultOnDay && /^\d{4}-\d{2}-\d{2}$/.test(codeDefaultOnDay)) return Date.parse(`${codeDefaultOnDay}T00:00:00+09:00`);
  return null;
}
export const isMatchVerdict = (v: string | null | undefined) => v === "same" || v === "same_meaning";
export const isJudgedVerdict = (v: string | null | undefined) => v === "same" || v === "same_meaning" || v === "partial" || v === "different";
export function rolloutWatchMode(env: Record<string, string | undefined> = process.env): "off" | "dry" | "on" { const v = String(env.ROLLOUT_WATCH ?? "").trim().toLowerCase(); return v === "on" ? "on" : v === "dry" ? "dry" : "off"; }
/** 2027-01-01 統括役（台帳 #2236・KB ea6e70ef＝竹内さん 11/27 の選択「移して自動で戻す」: 本番で悪化したら自動で1段戻す・env は書き換えない）:
 *  12/24〜01/01 の8晩、env ROLLOUT_WATCH が dry のまま（「12/26 朝に統括役が on を決める」が抜けた）で、戻しが一度も本番に書かれなかった
 *  （quality_daily watch:rollout の mode が毎晩 dry・ops_anomalies rollout_down 0・12/24 は古い線で down 3 が書かれないまま）。
 *  戻しの門を段の表で読む（スイッチ ROLLOUT_WATCH_APPLY・既定 all）。env の on はそのまま on・env の off は止める（非常口）・
 *  それ以外（dry・空）は表の段が on なら on、off なら env のまま（dry は見るだけ・空は off）。表の行 ROLLOUT_WATCH_APPLY=off で 12/24〜01/01 の形に戻る */
export function rolloutWatchEffectiveMode(env: Record<string, string | undefined>, applyOn: boolean): "off" | "dry" | "on" {
  const v = String(env.ROLLOUT_WATCH ?? "").trim().toLowerCase();
  if (v === "off") return "off";
  if (v === "on" || applyOn) return "on";
  return v === "dry" ? "dry" : "off";
}
/** 2027-01-01 統括役（#2236・KB ea6e70ef「竹内さんに知らせて台帳に積む」の後ろ半分が無かった）: 戻した時、そのスイッチの開いた台帳の行の next_step に足す1行。
 *  頭が【線】の行は1行目（線）の次に入れる（線を押し下げない）。それ以外は頭に入れる */
export function rollbackLedgerLine(d: Pick<WatchDecision, "name" | "from" | "to" | "why">, atJst: string): string {
  return `[${atJst} rollout-watch] 本番の見張りが ${d.name} を ${d.from} → ${d.to ?? "?"} に1段戻した（${d.why}）。持ち主は悪化の番を外れの根で分けて直し、試験で測り直してから上げ直す`;
}
export function withLedgerLine(nextStep: string | null | undefined, line: string): string {
  const cur = String(nextStep ?? "");
  if (cur.startsWith("【線】")) { const i = cur.indexOf("\n"); return i < 0 ? `${cur}\n${line}` : `${cur.slice(0, i + 1)}${line}\n${cur.slice(i + 1)}`; }
  return cur ? `${line}\n${cur}` : line;
}

// ── 影の判定（記録だけ・段は書かない）2026-12-24 作業員W1（統括役の頼み・段上げの判断表で見つけた形）────────────────
//   今の線（5pt・各組20番）は、本番の番の数では差の揺れより小さい。12/24 の手元の当て: pct:50 の9本は同じ期間で差が −14〜+11pt に散り、
//   on 約64番・off 約62番の差の標準誤差は約 8.7pt＝線 5pt はその 0.6倍（効きの無い物でも3割ほど down になる）。
//   CHECK_PARTIAL_ACK_CLOSE は on の24番のうち部品が当たったのは2番だけ＝全部の番の差は部品のせいにできない。
//   そこで影の判定を2つ足し、今の判定（decideRollout）と並べて watch:rollout の行に残す。今の判定と段の書き込みは変えない。
//   (a) 印のある物（SWITCH_TARGET_MARK）: on の組＝on の会話で、その番の判断の印（brain_decision_logs.digest.mtk）に印がある番だけ。
//       off の組＝off の会話で、on の印の付いた番と同じ場面（line_watch_turns.scene_key）の番（off では印が書かれないので場面で揃える）。
//       pct の比べだけ（all の前後比べは前の週に印が無いので全部の番のまま）。印の無い物は今まで通り全部の番
//   (b) 下げる線＝max(今の線, 2×差の標準誤差)（標準誤差は2つの組を合わせた一致率で）。番が少なすぎる時は thin（全部の番は各20・印の番は各10）
export const SHADOW_SE_K = 2;
export const SHADOW_MARKED_MIN_N = 10;
export type ShadowTurn = { conversationId: string; verdict: string | null; sceneKey: string | null; decisionId: string | null };
export type ShadowEntry = { name: string; stage: Stage; mode: "pct" | "all_change"; onRows: ReadonlyArray<ShadowTurn>; offRows: ReadonlyArray<ShadowTurn>; now: WatchDecision };
export type ShadowJudge = { action: "down" | "keep" | "thin"; dropPt: number | null; linePt: number | null; sePt: number | null; on: GroupRate; off: GroupRate };
export type ShadowRow = {
  name: string; from: string;
  /** 今の判定（decideRollout の答え・段に書くのはこれだけ） */
  now: { action: WatchDecision["action"]; dropPt: number | null };
  /** (b) 全部の番で、番の数に応じた線 */
  all: ShadowJudge;
  /** (a) 印の付いた番だけ（印の名・on の組で印のあった番・揃えた場面の数）。印の無い物・all の前後比べは null */
  marked: (ShadowJudge & { mark: string; markedTurns: number; scenes: number }) | null;
  /** 影の答え（印のある物は印の番の判定・無い物は全部の番の判定）と、今の判定と違うか */
  shadow: ShadowJudge["action"]; differs: boolean;
};
const tallyOf = (rows: ReadonlyArray<ShadowTurn>): GroupRate => ({ n: rows.length, match: rows.filter((r) => isMatchVerdict(r.verdict)).length });
/** 2つの組の一致率の差の標準誤差（pt・合わせた一致率で）。どちらかが0番なら null */
export function diffSePt(on: GroupRate, off: GroupRate): number | null {
  if (!on.n || !off.n) return null;
  const p = (on.match + off.match) / (on.n + off.n);
  return 100 * Math.sqrt(p * (1 - p) * (1 / on.n + 1 / off.n));
}
/** 影の判定1つ（線＝max(今の線, k×標準誤差)・各組 minN 番から）。k の既定は 12/24 の影（2）・新しい線は SE_LINE_K（2.5） */
export function judgeShadow(on: GroupRate, off: GroupRate, mode: "pct" | "all_change", minN: number, k: number = SHADOW_SE_K): ShadowJudge {
  const se = diffSePt(on, off);
  const sePt = se === null ? null : Math.round(se * 10) / 10;
  if (on.n < minN || off.n < minN) return { action: "thin", dropPt: null, linePt: null, sePt, on, off };
  const base = mode === "all_change" ? ROLLOUT_DROP_PT_ALL : ROLLOUT_DROP_PT;
  const linePt = Math.round(Math.max(base, k * (se ?? 0)) * 10) / 10;
  const dropPt = Math.round((rate(off) - rate(on)) * 10) / 10;
  return { action: dropPt >= linePt ? "down" : "keep", dropPt, linePt, sePt, on, off };
}
/** 番の判断の印の集まり（digest.mtk は「名,名,…」。「名:数」の形は後ろの数だけ外す）。
 *  2026-12-24 W1（台帳 #1591）: 前は「:」から後ろを全部捨てていた＝印の名に「:」がある5本（SWITCH_TARGET_MARK 168本のうち company_fact:viewing_area ほか
 *  COMPANY_FACT_* の5本）が「company_fact」になり、影の (a) で一度も当たらなかった（12/24 は5本とも all で影に出ておらず、記録の誤りはまだ無い）。
 *  本番の digest.mtk は 12/03〜12/24 の印 16,112個のうち「:」入りが 202個（28種・company_fact:credit_card など）・「名:数」の形は0（12/24 の数え） */
export function marksOfMtk(mtk: unknown): Set<string> {
  return new Set(String(mtk ?? "").split(/[,\s]+/).map((s) => s.trim().replace(/:\d+$/, "")).filter(Boolean));
}
/** 影の判定の行（純）。markOf はスイッチ → 印（無ければ null）・marksOfDecision は判断の id → 印の集まり */
export function rolloutShadowRows(entries: ReadonlyArray<ShadowEntry>, markOf: (name: string) => string | null | undefined, marksOfDecision: ReadonlyMap<string, ReadonlySet<string>>): ShadowRow[] {
  return entries.map((e) => {
    const all = judgeShadow(tallyOf(e.onRows), tallyOf(e.offRows), e.mode, ROLLOUT_MIN_N);
    const mark = e.mode === "pct" ? markOf(e.name) ?? null : null;
    let marked: ShadowRow["marked"] = null;
    if (mark) {
      const hit = e.onRows.filter((r) => !!r.decisionId && !!marksOfDecision.get(r.decisionId)?.has(mark));
      const scenes = new Set(hit.map((r) => r.sceneKey).filter((s): s is string => !!s));
      const offSame = e.offRows.filter((r) => !!r.sceneKey && scenes.has(r.sceneKey));
      marked = { ...judgeShadow(tallyOf(hit), tallyOf(offSame), "pct", SHADOW_MARKED_MIN_N), mark, markedTurns: hit.length, scenes: scenes.size };
    }
    const shadow = (marked ?? all).action;
    return { name: e.name, from: e.now.from, now: { action: e.now.action, dropPt: e.now.dropPt }, all, marked, shadow, differs: shadow !== e.now.action };
  });
}

// ── 新しい線（2026-12-24 統括役の決め「W1 の案のまま」・台帳 #1591・スイッチ ROLLOUT_WATCH_SE_LINE・既定 all・C 確かめ）──────────────
//   当て直し（12/24・12/17〜24 の126番・34会話を会話ごとに偽のスイッチ1,000本で分け直した A/A・費用0）: 今の線（5pt・各組20番）は効きの無い物でも
//   1晩で 32.9%・7晩で1回でも 60.3% が down。2×SE でも1晩 6.2%（同じ会話の番は似る＝本当の揺れ 11.1pt＞二項の SE 8.9pt）。
//   決め: ① 下げる＝max(今の線, 2.5×SE) を2晩続けて超えた時だけ（各組20番から）＝効きの無い物を誤って戻すのは7晩で 3.0%
//         ② 印の番は段を変えた時から積む（7日で切らない）・各10番そろうまで判定しない（thin は下げない）
//         ③ all の前後比べは後ろが3日・40番そろうまで判定しない
//   引き換え: 7日の pct:50 で80%の確かさで見つけられるのは約30pt の悪化だけ（小さな悪化は試験と印の番の比べで見る）。
//   「2晩続けて」は前の晩の記録（quality_daily watch:rollout の detail.shadow の over）で見る。前の晩の記録が無い・前の線の形の時は続けてにならない（下げない）。
//   同じ段（from）の晩どうしだけ続けてに数える（段を変えると印の番の積みも比べ方も変わる＝pct:50 の晩の超えと all の前後比べの超えは続けてにしない）
export const SE_LINE_K = 2.5;
export const SE_LINE_MARKED_MIN_N = 10;
export const SE_LINE_ALL_MIN_DAYS = 3;
export const SE_LINE_ALL_MIN_AFTER_N = 40;
/** 印の番を積む窓（段を変えた時から・読む窓は最大28日） */
export const SE_LINE_LONG_DAYS = 28;
export type SeLineEntry = ShadowEntry & {
  /** 印の番を積む組（段を変えた時から・読んだ窓まで）。無い時は onRows／offRows */
  longOnRows?: ReadonlyArray<ShadowTurn>; longOffRows?: ReadonlyArray<ShadowTurn>;
  /** all の前後比べ: all に上がってからの日数 */
  afterDays?: number;
};
/** 新しい線の行（12/24 の影の行と同じ形＋線・比べた組・今夜線を超えたか・前の晩） */
export type SeLineRow = ShadowRow & { line: "se"; basis: "marked" | "all"; over: boolean; prevOver: boolean | null };
/** 前の晩の「超えたか」の鍵（名前と段）。同じ段の晩どうしだけ続けてに数える */
export const seLineKey = (name: string, from: string) => `${name}@${from}`;
/** 新しい線の行（純）。prevOver は前の晩の記録（seLineKey(名前, 段) → その晩に新しい線を超えたか）。前の晩が新しい線の記録でなければ空の Map */
export function rolloutSeLineRows(entries: ReadonlyArray<SeLineEntry>, markOf: (name: string) => string | null | undefined, marksOfDecision: ReadonlyMap<string, ReadonlySet<string>>, prevOver: ReadonlyMap<string, boolean>): SeLineRow[] {
  return entries.map((e): SeLineRow => {
    let all = judgeShadow(tallyOf(e.onRows), tallyOf(e.offRows), e.mode, ROLLOUT_MIN_N, SE_LINE_K);
    if (e.mode === "all_change" && all.action !== "thin" && ((e.afterDays ?? 0) < SE_LINE_ALL_MIN_DAYS || all.on.n < SE_LINE_ALL_MIN_AFTER_N)) all = { ...all, action: "thin" };
    const mark = e.mode === "pct" ? markOf(e.name) ?? null : null;
    let marked: ShadowRow["marked"] = null;
    if (mark) {
      const onLong = e.longOnRows ?? e.onRows, offLong = e.longOffRows ?? e.offRows;
      const hit = onLong.filter((r) => !!r.decisionId && !!marksOfDecision.get(r.decisionId)?.has(mark));
      const scenes = new Set(hit.map((r) => r.sceneKey).filter((s): s is string => !!s));
      const offSame = offLong.filter((r) => !!r.sceneKey && scenes.has(r.sceneKey));
      marked = { ...judgeShadow(tallyOf(hit), tallyOf(offSame), "pct", SE_LINE_MARKED_MIN_N, SE_LINE_K), mark, markedTurns: hit.length, scenes: scenes.size };
    }
    const b = marked ?? all;
    const over = b.action === "down";
    const key = seLineKey(e.name, e.now.from);
    const prev = prevOver.has(key) ? prevOver.get(key) === true : null;
    const shadow: ShadowJudge["action"] = b.action === "thin" ? "thin" : over && prev === true ? "down" : "keep";
    return { name: e.name, from: e.now.from, now: { action: e.now.action, dropPt: e.now.dropPt }, all, marked, shadow, differs: shadow !== e.now.action, line: "se", basis: marked ? "marked" : "all", over, prevOver: prev };
  });
}
/** 前の晩の記録（watch:rollout の detail.shadow）から「新しい線を超えたか」を読む（純・鍵は seLineKey(名前, 段)）。新しい線の行（line=se）だけ・形の違う行は読まない */
export function prevOverOf(shadow: unknown): Map<string, boolean> {
  const m = new Map<string, boolean>();
  if (!Array.isArray(shadow)) return m;
  for (const r of shadow) {
    const o = (r ?? {}) as { name?: unknown; from?: unknown; line?: unknown; over?: unknown };
    if (o.line === "se" && typeof o.name === "string" && typeof o.from === "string" && typeof o.over === "boolean") m.set(seLineKey(o.name, o.from), o.over);
  }
  return m;
}
/** 新しい線の行を段の判断にする（純）。down は1段下へ（書くのは ROLLOUT_WATCH=on の時だけ＝呼ぶ側） */
export function seLineDecision(r: SeLineRow, stage: Stage): WatchDecision {
  const b = r.marked ?? r.all;
  const desc = `新しい線（${r.basis === "marked" ? `印 ${r.marked?.mark} の番` : "全部の番"}）: 差 ${b.dropPt ?? "—"}pt・線 ${b.linePt ?? "—"}pt（max(今の線, ${SE_LINE_K}×SE ${b.sePt ?? "—"})）・on ${b.on.n}番・off ${b.off.n}番・前の晩 ${r.prevOver === null ? "記録なし" : r.prevOver ? "超えた" : "超えない"}`;
  if (r.shadow === "thin") return { name: r.name, action: "thin", from: r.from, why: `数が足りない（${desc}）`, dropPt: null };
  if (r.shadow === "down") { const to = stepDown(stage); return { name: r.name, action: "down", from: r.from, to: stageText(to), why: `${desc}・2晩続けて線を超えた`, dropPt: b.dropPt }; }
  return { name: r.name, action: "keep", from: r.from, why: desc, dropPt: b.dropPt };
}
