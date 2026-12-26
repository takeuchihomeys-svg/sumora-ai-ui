// scripts/lib/decision-ledger-row.ts — 竹内さんの決めに台帳の行が付いているかの見張り（台帳 #1767 ②・柱8・LLM なし・DB に書かない）
//
// 2026-12-26 統括役（#1767 ②・竹内さん 12/26 0時「手つけてないこと多い・忘れてる」・KB 5b0ed51c）:
//   12/25 夜の DB で、30日の竹内さんの決め 433本のうち台帳の行が無い物が 306本あった。①（始めの表示に出す）は ~/.claude/hooks/sync-sumora-memory.js に
//   入れたが、表示は読む人がいないと効かない。流れの点検（check-improve-flow・毎朝と3時間ごと）でも同じ数を数え、行の無い決めが残ったら赤にする。
//   数え方は始めの表示の ② と同じ（2つが違う数を出さないように）:
//     決め   ＝ 設計知見 system_design_thinking の現行・段 P0/P1（段の無い行は数えない）・題が【決定】か【絶対・最優先】で始まる・直近 DECISION_WINDOW_DAYS 日
//     行あり ＝ 台帳 work_items（dropped 以外）の kb_ids の頭8字に、決めの id の頭8字がある
//     外す   ＝ 札「決まりだけ」（作る物が無い決まり）
//   見張りだけが足す事: 作って DECISION_GRACE_HOURS 時間以内の決めは「まだ数えない」（その日のうちに行にする間）。それを超えて行の無い決めが1本でもあれば赤。
//   今より1時間より先の作った時は窓に入れない（未来の時刻の行で数を変えない）
// テスト: scripts/lib/__tests__/decision-ledger-row.test.ts
import { fetchAllRowsResult } from "./fetch-all-rows";

/** 窓（日）: 始めの表示と同じ直近3日 */
export const DECISION_WINDOW_DAYS = 3;
/** 作ってからこの時間までは数えない（その日のうちに台帳の行にする間） */
export const DECISION_GRACE_HOURS = 12;
/** 作る物が無い決まりの札 */
export const RULE_ONLY_TAG = "決まりだけ";
/** 決めの題の頭（始めの表示の or と同じ2つ） */
export const DECISION_TITLE_RE = /^【(?:決定|絶対・最優先)】/;
const FUTURE_SLACK_MS = 3_600_000;

export type DecisionRow = { id: string; title: string | null; created_at: string; tags: string[] | null; priority: number | null };
export type DecisionNoTask = { id8: string; title: string; at: string; priority: number | null };
export type DecisionLedgerFact = {
  windowDays: number;
  graceHours: number;
  /** 窓の決め（題・段・時刻で絞った後） */
  decisions: number;
  /** 札「決まりだけ」で外した数 */
  ruleOnly: number;
  /** 台帳の行のある数 */
  linked: number;
  /** 行が無いが、作って graceHours 以内（まだ数えない） */
  fresh: DecisionNoTask[];
  /** 行が無く、graceHours を超えた（赤の元・新しい順） */
  noTask: DecisionNoTask[];
};

const id8Of = (s: unknown): string => String(s ?? "").trim().slice(0, 8).toLowerCase();

/** 決めの行と台帳の kb_ids から数える（純関数） */
export function decisionLedgerFactOf(
  dec: ReadonlyArray<DecisionRow>,
  kbIdLists: ReadonlyArray<ReadonlyArray<string> | null | undefined>,
  nowMs: number,
  o: { windowDays?: number; graceHours?: number } = {},
): DecisionLedgerFact {
  const windowDays = o.windowDays ?? DECISION_WINDOW_DAYS, graceHours = o.graceHours ?? DECISION_GRACE_HOURS;
  const linkedIds = new Set<string>();
  for (const ks of kbIdLists) for (const k of ks ?? []) { const v = id8Of(k); if (v.length === 8) linkedIds.add(v); }
  const since = nowMs - windowDays * 86_400_000;
  const inWin = dec.filter((d) => {
    const at = Date.parse(d.created_at);
    return DECISION_TITLE_RE.test(String(d.title ?? "").trim()) && typeof d.priority === "number" && d.priority <= 1 && Number.isFinite(at) && at >= since && at <= nowMs + FUTURE_SLACK_MS;
  });
  let ruleOnly = 0, linked = 0;
  const fresh: DecisionNoTask[] = [], noTask: DecisionNoTask[] = [];
  for (const d of inWin) {
    if ((d.tags ?? []).some((t) => String(t).trim() === RULE_ONLY_TAG)) { ruleOnly++; continue; }
    if (linkedIds.has(id8Of(d.id))) { linked++; continue; }
    const row: DecisionNoTask = { id8: String(d.id).slice(0, 8), title: String(d.title ?? "").trim(), at: d.created_at, priority: d.priority };
    if (nowMs - Date.parse(d.created_at) <= graceHours * 3_600_000) fresh.push(row); else noTask.push(row);
  }
  const byNew = (a: DecisionNoTask, b: DecisionNoTask) => Date.parse(b.at) - Date.parse(a.at);
  return { windowDays, graceHours, decisions: inWin.length, ruleOnly, linked, fresh: fresh.sort(byNew), noTask: noTask.sort(byNew) };
}

/** 流れの点検の判定（純関数）: 行の無い決めが graceHours を超えて1本でもあれば赤 */
export function decisionLedgerVerdict(f: DecisionLedgerFact | null | undefined): { state: "ok" | "bad" | "unknown"; why: string } {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null) return { state: "unknown", why: "設計知見（system_design_thinking）と台帳（work_items の kb_ids）を読めなかった" };
  const tail = `直近${f.windowDays}日の決め ${f.decisions}本（行あり ${f.linked}・札「${RULE_ONLY_TAG}」${f.ruleOnly}・作って${f.graceHours}時間以内でまだ行の無い ${f.fresh.length}）`;
  if (f.noTask.length) {
    const ex = f.noTask.slice(0, 3).map((d) => `${d.id8} ${d.title.slice(0, 40)}`).join("／");
    return { state: "bad", why: `台帳の行が無い竹内さんの決め ${f.noTask.length}本（作って${f.graceHours}時間を超えた・${ex}${f.noTask.length > 3 ? ` ほか${f.noTask.length - 3}` : ""}）／${tail}` };
  }
  if (!f.decisions) return { state: "ok", why: `直近${f.windowDays}日に決め（題の頭【決定】【絶対・最優先】・P0/P1）が無い＝行の無い決めも無い（決めの書き方が変わっていないかは kb-insert の口で見る）` };
  return { state: "ok", why: `行の無い決めは無い／${tail}` };
}

type Sb = { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any
/** DB の読み2回（直近3日の決め・台帳の kb_ids） */
export async function decisionLedgerFacts(sb: Sb, nowMs: number): Promise<DecisionLedgerFact> {
  const since = new Date(nowMs - DECISION_WINDOW_DAYS * 86_400_000).toISOString();
  const dec = await fetchAllRowsResult<DecisionRow>((a, b) => sb.from("system_design_thinking").select("id, title, created_at, tags, priority")
    .eq("is_current", true).lte("priority", 1).gte("created_at", since).or("title.like.【決定】*,title.like.【絶対・最優先】*")
    .order("created_at", { ascending: false }).range(a, b), { max: 5000, label: "check-improve-flow 竹内さんの決め（直近3日）" });
  if (dec.error) throw new Error(`system_design_thinking: ${dec.error.message}`);
  const links = await fetchAllRowsResult<{ kb_ids: string[] | null }>((a, b) => sb.from("work_items").select("kb_ids")
    .neq("stage", "dropped").not("kb_ids", "is", null).order("id").range(a, b), { max: 20000, label: "check-improve-flow 台帳の kb_ids" });
  if (links.error) throw new Error(`work_items: ${links.error.message}`);
  return decisionLedgerFactOf(dec.data ?? [], (links.data ?? []).map((r) => r.kb_ids), nowMs);
}
