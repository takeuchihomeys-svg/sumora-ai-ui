// scripts/lib/shadow-exam-intake.ts — 影の比べで「違った番」を試験の問題の候補にする決まり（純関数・DB/LLM なし・2026-12-07 作業員D）
//
// 竹内さんの追加（12/06 夕）: 影で on と off が違った番は、そのまま試験の問題に（作業員D の入口）。統括役の決め（12/06 夜）:
//   ・使う行: error が無い・marked・differs の行だけ（DeepSeek の行の differs は影の中で DeepSeek が作った off と on の組の差。本番の Claude とは比べない）
//   ・本番の brain_decision_logs の判断は問題の材料（problems.json の prodBrain）として使うだけで、違ったかの判定には混ぜない
//   ・正解（accept）は竹内さんが実際に打った一手（line_watch_turns の staff_aix・staff_texts）から作る
//   ・落とす: 竹内さんでない人の番・申込以降（outcome=unknown＝採点で申込以降か一手なし）・人が直した番（AIX の edited）・テストの会話
//   ・迷う物（書き手が分からない・AIX が2種類以上・採点の一手と見張りの一手が食い違う）は足さずに作業員C へ（一覧に出す）
//   ・足した問題の id は、その番の影の行の全部（直しが違っても同じ番なら同じ問題）の shadow_brain_runs.question_id に書き戻す（claudeConfirmPick が読む）
import { staffActionsOf } from "../../app/lib/brain-shadow";
import { isPromiseText } from "../../app/lib/conductor-near-opinion";
import { promiseKindOf } from "../../app/lib/conductor-our-side";
import { parseDecisionArg, type ProblemDecision } from "./exam-problem-decisions";

export type ShadowRunRow = {
  id: number; created_at: string; conversation_id: string; analyzed_msg_ts: string | null; switch_name: string; provider: string | null;
  marked: boolean | null; differs: boolean | null; error: string | null; outcome: string | null; staff_actions: unknown; question_id: string | null;
};
export type WatchRow = {
  conversation_id: string; customer_turn_at: string; customer_last_at: string | null; brain_analyzed_msg_ts: string | null;
  staff_aix: unknown; staff_texts: unknown; verdict_detail: Record<string, unknown> | null;
};
/** decisions＝試す決めの欄（#1622・brain-exam-add の門が要る・2026-12-31 統括役 #1922 で足した） */
export type IntakeSpec = { type: string; tags: string[]; source: string; conv: string; at: string; accept: string[]; why: string; addedBy: string; decisions?: ProblemDecision[] };
export type IntakeResult =
  | { kind: "add"; turnKey: string; spec: IntakeSpec; rowIds: number[] }
  | { kind: "doubt"; turnKey: string; why: string; rowIds: number[]; conv: string; at: string }
  | { kind: "drop"; turnKey: string; why: string; rowIds: number[] };

const ms = (s: string | null | undefined) => (s ? Date.parse(s) : NaN);
/** 番の鍵（会話＋お客様の最後の通の秒）。同じ番の別の直しの行を1問にまとめる */
export const turnKeyOf = (conv: string, at: string | null) => `${conv}|${at ? new Date(ms(at)).toISOString().slice(0, 19) : "?"}`;

// ─── 試す決めの欄（2026-12-31 統括役・台帳 #1922）───
// なぜ: 12/24 から brain-exam-add の足す入口に「試す決めの欄の門」（#1622・欄の無い・正解と食い違う問題は足さない）がある。影の取り込み（12/07）は
//   欄を渡さず、12/24 から足す番は全部門で断られていた（12/31 夕の --apply は「足した 0・飛ばした 1」）。見る回は門を見ずに「足す 1」と出し、
//   足す回は失敗の印なしで終わる＝流れの点検（shadow_split_to_exam）は「足した」と読む＝静かに壊れていた。
// 置き方（realmiss-add-watch と同じ形）: 番の短い鍵 turnShortKeyOf（見る回の「足す:」の行が出す）で --decision=<鍵>=<決めの頭8字>|<一手>|allow|forbid|<決めの言葉>
//   を名指す（会話に足す番が1つだけなら会話の頭8字でもよい）。台本は札「決め:<頭8字>」の導き（deriveDecisions）も足し、見る回も足す回も同じ門
//   （decisionGateRefusal）を先に当てて、断られる番を「門で止まる」に分けて数える（回の記録の gate）。
/** 番の短い鍵（会話の頭8字＋@＋時刻の頭16字＝UTC の分まで）。見る回が出し、--decision=<鍵>=… で名指す */
export const turnShortKeyOf = (conv: string, at: string) => `${String(conv ?? "").slice(0, 8)}@${String(at ?? "").slice(0, 16)}`;
/** --decision=<番の鍵>=<決めの値> を番ごとに読む（純関数）。形が違う・鍵がどの足す番にも当たらない・2つ以上に当たる時は投げる（黙って捨てない） */
export function decisionArgsOf(args: ReadonlyArray<string>, adds: ReadonlyArray<{ conv: string; at: string }>): Map<string, ProblemDecision[]> {
  const out = new Map<string, ProblemDecision[]>();
  const keys = adds.map((a) => turnShortKeyOf(a.conv, a.at));
  for (const a of args) {
    if (!String(a).startsWith("--decision=")) continue;
    const v = String(a).slice("--decision=".length), i = v.indexOf("=");
    if (i < 0) throw new Error(`--decision は <番の鍵>=<決めの頭8字>|<一手>|allow|forbid|<決めの言葉>（${v.slice(0, 40)}）`);
    const k0 = v.slice(0, i).trim(), r = parseDecisionArg(v.slice(i + 1));
    if (typeof r === "string") throw new Error(`--decision の形が違う（${k0}）: ${r}`);
    const hit = keys.includes(k0) ? [k0] : keys.filter((k) => k.startsWith(`${k0}@`));
    if (hit.length !== 1) throw new Error(hit.length ? `--decision の鍵 ${k0} が足す番の2つ以上に当たる（会話の頭8字@時刻で名指す）` : `--decision の鍵 ${k0} がどの足す番にも当たらない（見る回の「足す:」の鍵を写す）`);
    const cur = out.get(hit[0]) ?? [];
    if (!cur.some((x) => x.kb === r.kb && x.move === r.move && x.polarity === r.polarity)) cur.push(r);
    out.set(hit[0], cur);
  }
  return out;
}

/** 入口に使ってよい行か（error なし・marked・differs・まだ問題が付いていない） */
export function usableRow(r: ShadowRunRow): boolean {
  return !r.error && r.marked === true && r.differs === true && !r.question_id && !!r.analyzed_msg_ts;
}

/** 影の行の番に当たる見張りの番（ブレインが読んだ通の時刻が同じ・無ければ お客様の通の幅の中） */
export function matchWatch(r: Pick<ShadowRunRow, "conversation_id" | "analyzed_msg_ts">, ws: ReadonlyArray<WatchRow>): WatchRow | null {
  const t = ms(r.analyzed_msg_ts);
  if (!Number.isFinite(t)) return null;
  const mine = ws.filter((w) => w.conversation_id === r.conversation_id);
  const exact = mine.find((w) => Math.abs(ms(w.brain_analyzed_msg_ts) - t) < 1000);
  if (exact) return exact;
  return mine.find((w) => ms(w.customer_turn_at) - 1000 <= t && t <= (Number.isFinite(ms(w.customer_last_at)) ? ms(w.customer_last_at) : ms(w.customer_turn_at)) + 1000) ?? null;
}

/** 竹内さんの一手 → 試験の正解の符号（scripts/lib/brain-exam-score.ts の符号）。AIX を押していれば AIX だけ・手打ちだけなら 返信／約束（2段） */
export function acceptOfStaff(staffAix: unknown, staffTexts: unknown): { accept: string[]; doubt: string | null } {
  const codes = staffActionsOf(staffAix, staffTexts);
  const aix = codes.filter((c) => c.startsWith("AIX:"));
  if (aix.length) {
    const kinds = new Set(aix.map((c) => c.split("/")[0]));
    if (kinds.size > 1) return { accept: aix, doubt: `AIX が2種類以上（${[...kinds].join("・")}）＝どれが番の一手か決まらない` };
    return { accept: aix, doubt: null };
  }
  if (!codes.includes("返信")) return { accept: [], doubt: null };
  const text = (Array.isArray(staffTexts) ? staffTexts : []).map((x) => String((x as { text?: unknown })?.text ?? "")).join("\n");
  if (!isPromiseText(text)) return { accept: ["返信"], doubt: null };
  const k = promiseKindOf(text);
  return { accept: [k === "見積" ? "2段:estimate" : k === "確認" ? "2段:check" : k === "探す" ? "2段:pickup" : "2段"], doubt: null };
}

/** 番1つ（同じ番の影の行のまとまり）を、足す／迷う（C へ）／落とす に分ける */
export function intakeOf(rows: ReadonlyArray<ShadowRunRow>, watch: WatchRow | null, o: { isTest: (conv: string) => boolean }): IntakeResult {
  const r0 = rows[0];
  const turnKey = turnKeyOf(r0.conversation_id, r0.analyzed_msg_ts), rowIds = rows.map((r) => r.id);
  const conv = r0.conversation_id, at = String(r0.analyzed_msg_ts ?? "");
  if (o.isTest(conv)) return { kind: "drop", turnKey, why: "テスト・社内の会話", rowIds };
  if (rows.every((r) => r.outcome === "unknown")) return { kind: "drop", turnKey, why: "採点で unknown（申込以降か一手なし）", rowIds };
  if (!watch) return { kind: "doubt", turnKey, why: "見張りの番が見つからない", rowIds, conv, at };
  const writer = String(watch.verdict_detail?.staff_writer ?? "");
  if (!writer) return { kind: "doubt", turnKey, why: "書き手が分からない", rowIds, conv, at };
  if (writer !== "takeuchi") return { kind: "drop", turnKey, why: `竹内さんでない人の番（${writer}）`, rowIds };
  const aixList = (Array.isArray(watch.staff_aix) ? watch.staff_aix : []) as Array<{ edited?: unknown }>;
  if (aixList.some((a) => a?.edited === true)) return { kind: "drop", turnKey, why: "人が直した番（AIX の edited）", rowIds };
  const { accept, doubt } = acceptOfStaff(watch.staff_aix, watch.staff_texts);
  if (!accept.length) return { kind: "drop", turnKey, why: "竹内さんの一手が無い", rowIds };
  if (doubt) return { kind: "doubt", turnKey, why: doubt, rowIds, conv, at };
  // 採点（A の cron）が並べた一手と見張りから作り直した一手が食い違えば、どちらかの読みが古い＝迷う
  const scored = rows.map((r) => r.staff_actions).find((s) => Array.isArray(s) && s.length) as string[] | undefined;
  if (scored) {
    const now = staffActionsOf(watch.staff_aix, watch.staff_texts);
    if (scored.slice().sort().join(",") !== now.slice().sort().join(",")) return { kind: "doubt", turnKey, why: `採点の一手（${scored.join("・")}）と見張りの一手（${now.join("・")}）が食い違う`, rowIds, conv, at };
  }
  const sws = [...new Set(rows.map((r) => `${r.switch_name}${String(r.provider ?? "").toLowerCase() === "deepseek" ? "(DeepSeek)" : ""}`))];
  const outs = [...new Set(rows.map((r) => r.outcome ?? "未採点"))];
  const spec: IntakeSpec = {
    type: "影の比べ", tags: ["影の比べ", ...new Set(rows.map((r) => r.switch_name))], conv, at, accept,
    source: `影の比べ・竹内さんの番（shadow_brain_runs ${rowIds.join(",")}）`,
    why: `影の比べで off と on が違った番（${sws.join("・")}・採点 ${outs.join("・")}）。正解は竹内さんが実際に打った一手（${accept.join("・")}）`,
    addedBy: "shadow-exam-intake",
  };
  return { kind: "add", turnKey, spec, rowIds };
}

/** 影の行を番ごとにまとめる（usableRow の行だけ） */
export function groupByTurn(rows: ReadonlyArray<ShadowRunRow>): ShadowRunRow[][] {
  const by = new Map<string, ShadowRunRow[]>();
  for (const r of rows) { if (!usableRow(r)) continue; const k = turnKeyOf(r.conversation_id, r.analyzed_msg_ts); const a = by.get(k) ?? []; a.push(r); by.set(k, a); }
  return [...by.values()];
}

/** spec.json の中で同じ番の問題（会話が同じで at が60秒の内）。あれば新しく足さずにその id を書き戻す */
export function existingQuestionOf(spec: ReadonlyArray<{ id: string; conv: string; at: string }>, conv: string, at: string): string | null {
  const t = ms(at);
  return spec.find((s) => s.conv === conv && Math.abs(ms(s.at) - t) < 60_000)?.id ?? null;
}

// ── 回の記録（2026-12-31 統括役・台帳 #1922）──────────────────────────────
// 影で割れた番を試験の問題にする入口は 12/10 の手の .sh だけで、12/11〜12/26 の割れた番 113 の question_id が 0 だった（誰も回していないのが見えなかった）。
// 形（決まり8 ①）: 順に行う手＝晩の鎖が見るだけで回し（見る＝DB にも spec.json にも書かない）→ 朝の段上げの手順5が --apply で足す（正解は人が決める・
//   exam-night の作業ツリーを晩に汚さない）。どちらの回も1行の記録を残し、流れの点検の行 shadow_split_to_exam がその記録を読む（記録が無い・古い・
//   失敗・足す番が残ったまま、で赤）。記録は数だけ（会話の id も本文も入れない）
/** 取り込みの1回の記録（<exam-cache>/shadow-intake/runs.jsonl に1行） */
//   2026-12-31 統括役（#1922）: gate＝試す決めの欄の門で断られる足す番（見る回も足す回も先に当てる・add はその門を通る番だけ）・
//   skip＝足す回で門を通ったのに問題にならなかった番（brain-exam-add の別の門・書き戻せない）。どちらも「まだ足す番」に数える（足した事にしない）。
//   この欄の無い古い足す回は skip＝足す−書き戻した（12/31 夕の「足した 0・書き戻し 0」を足した事にしない・もう問題がある番は数えない）
export type IntakeRun = { at: string; mode: "see" | "apply"; days: number; groups: number; add: number; have: number; doubt: number; drop: number; wrote: number | null; error: string | null; gate?: number; skip?: number };
export const INTAKE_RUNS_FILE = "shadow-intake/runs.jsonl";
const num0 = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
/** 記録の文を読む（壊れた行・形の違う行は飛ばす・時刻の古い順） */
export function parseIntakeRuns(text: string): IntakeRun[] {
  const out: IntakeRun[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const j = JSON.parse(line) as Partial<IntakeRun>;
      if (typeof j.at !== "string" || !Number.isFinite(Date.parse(j.at)) || (j.mode !== "see" && j.mode !== "apply")) continue;
      out.push({ at: j.at, mode: j.mode, days: num0(j.days), groups: num0(j.groups), add: num0(j.add), have: num0(j.have), doubt: num0(j.doubt), drop: num0(j.drop),
        wrote: typeof j.wrote === "number" ? j.wrote : null, error: typeof j.error === "string" && j.error ? j.error : null,
        ...(typeof j.gate === "number" ? { gate: num0(j.gate) } : {}), ...(typeof j.skip === "number" ? { skip: num0(j.skip) } : {}) });
    } catch { /* 壊れた行は飛ばす */ }
  }
  return out.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
/** 流れの点検の事実: 回の数・最後の回・最後に足した（--apply が通った）時刻・足す番が残り始めた時刻（最後の --apply の後で、足す番が続いている最初の回）・最後の回の失敗 */
/** pendingGate＝最後の回で試す決めの欄の門に止まる足す番（--decision を付ける番・pendingAdd の内数） */
export type IntakeFact = { runs: number; last: IntakeRun | null; lastApplyAt: string | null; pendingSince: string | null; pendingAdd: number; pendingGate?: number };
/** 足す回で足せなかった番（skip の欄・無い古い回は 足す−書き戻した） */
export const intakeSkipOf = (r: IntakeRun): number => (typeof r.skip === "number" ? r.skip : r.mode === "apply" && typeof r.wrote === "number" ? Math.max(0, r.add - r.wrote) : 0);
/** その回の後に残る足す番: 見る回＝足す＋門で止まる・足す回＝門で止まる＋足せなかった（足せた番は残らない） */
export const intakePendingOf = (r: IntakeRun): number => (r.gate ?? 0) + (r.mode === "apply" ? intakeSkipOf(r) : r.add);
export function intakeFactOf(runs: ReadonlyArray<IntakeRun>): IntakeFact {
  const rs = [...runs].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const last = rs.length ? rs[rs.length - 1] : null;
  let lastApplyAt: string | null = null;
  // 足した回＝失敗なしで、門で止まる番も足せなかった番も無い回（2026-12-31 #1922: 「足した 0」の足す回を足した事にしない）
  for (const r of rs) if (r.mode === "apply" && !r.error && intakePendingOf(r) === 0) lastApplyAt = r.at;
  // 足す番が残り始めた時刻: 最後から遡り、残る足す番が 0 でない回が続く所の一番前（最後に足した回より後だけ）
  let pendingSince: string | null = null;
  for (let i = rs.length - 1; i >= 0; i--) {
    const r = rs[i];
    if (lastApplyAt && Date.parse(r.at) <= Date.parse(lastApplyAt)) break;
    if (r.error || intakePendingOf(r) <= 0) break;
    pendingSince = r.at;
  }
  const ok = !!last && !last.error;
  return { runs: rs.length, last, lastApplyAt, pendingSince, pendingAdd: ok && last ? intakePendingOf(last) : 0, pendingGate: ok && last ? (last.gate ?? 0) : 0 };
}
