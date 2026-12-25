// scripts/lib/override-recount.ts — 決め打ちの上書き（H6）を竹内さん本人の番で数え直す（台帳 #1732・P1・LLM 0・DB 0・純関数）
//
// 2026-12-25 作業員W2（台帳 #1732「AIX の外れ D（H6 決め打ちの上書き）: 下げる前に、竹内さんの全部の記録（7/11〜）で同じ決まりの番を数え直す
//   — date_wish・meeting_too_early・answerable_direct・brought_estimate など（外れの多くは従業員の番）」・終わりの形「決まりごとに、竹内さん本人の番で
//   『決まりが合っていた／LLM の一手が合っていた』の数が出て、下げるか残すかを決め（従業員の動きで竹内さんの決めを外さない）、下げる物は BRAIN_DEMOTE_* の形で材料＋ログにする」）:
//   ①形: 数え（1回の読み）。決まりが当たった番は「決まりの一手」と「LLM の一手」の分かれ道。決まりごとに表へ集め、下げる／残す／数が少ないを出す（流れは変えない）
//   ②前提: 番＝全部の記録の表の竹内さん本人の番（申込より前・joined=first＝お客様の通に竹内さんが最初に応えた番）。従業員の番は数えない。
//      決まりの記録があるのは 09/05〜（brain_decision_logs）・LLM の一手（digest.la）は 2026-10-09 02:46 UTC〜（DB で確かめた: その前に la の鍵のある行 0・後に無い行 0）
//      ＝決まりと LLM を比べられるのは 10/09〜。7/11〜10/08 の番は決まりの当たりも LLM の一手も記録に無い（決まりの検出を本文に当て直すのは別の段・重い）。
//      入口: line_watch_turns（会話・お客様の番の時刻・decision_id）→ brain_decision_logs（decision_source・suggested_action・digest.la・digest.dm）
//      → 竹内さんの番（rag-vector-compare の matchRowsToTurns と同じ当て方: 番の時刻 ≥ お客様の番−1秒・7日以内・最初の番・同じ番に2行なら近い方）。
//      例外: ブレインの記録の無い番・LLM の一手の記録の無い番（10/09 より前）・決まりの答えが LLM と同じ番（上書きの効き無し＝別の欄）・
//      下げた上書き（dm>0＝決まりの答えは digest に無い＝数えない・欄だけ）・竹内さんの一手が aix:unknown の番（ボタンの粒で比べられない＝別の欄）
//   ③入れ物: 決まり（decision_source の頭の家族＋括弧の中）ごとの表: 当たった番・LLM と同じ・上書きした番（決まり＝竹内さん／LLM＝竹内さん／どちらも違う）・
//      LLM の一手（AIX）が竹内さんの72時間の内の後の一手に出た番（順番）・月ごと・上書きの向き（返信にした／AIX にした）。
//      一手の比べは物件オススメ＋ピックアップを1つの束（two-message-plan の aixFamilyKey＝W1 の sameAixLoose と同じ2つ・新しく作らない）。
//      文で誘った番（reply:invite_viewing 等）は返信のまま（返信か AIX かの判断を数える）。下げる家族と戻すスイッチ（BRAIN_DEMOTE_*）は W1 の overrideFamilyOf
//      （app/lib/aix-miss-layer・合流待ち）に結ぶ＝ここでは決まりの名だけ（家族の読み替えを2つ作らない）
//   ④言い直し: 決め打ちを下げるか残すかは、竹内さん本人の番で、決まりの一手と LLM の一手のどちらが竹内さんの実際の一手に合っていたかで決める
//      （従業員の番の外れで竹内さんの決めを外さない）。数が少ない決まりは決めない
import { nearActsOf, type OutcomeTurn } from "./turn-outcomes";
import { matchRowsToTurns, turnKeyMs } from "./rag-vector-compare";
import { aixFamilyKey } from "../../app/lib/two-message-plan";

/** brain_decision_logs.digest.la（LLM の最初の AIX）が入り始めた時刻（12/25 の DB: これより前に la の鍵のある行 0・後に無い行 0） */
export const LA_FROM_MS = Date.parse("2026-10-09T02:46:51Z");
export const OVERRIDE_MIN_N = 5;

/** 1回のブレインの判断（会話の頭8字・お客様の番の時刻・判断の時刻・出どころ・最終の AIX（null＝返信）・LLM の AIX（null＝返信）・下げた上書きの数） */
export type DecisionIn = { conv: string; turnAtMs: number; createdAtMs: number; ds: string | null; fin: string | null; la: string | null; dm: number };
export type RecountTurn = OutcomeTurn & { joined?: string | null; scope?: string | null };

/** 決まりの名（decision_source の no_aix: を外し、+ でつないだ物は最初の1つ・家族は括弧の前・細かい型は括弧の中）。LLM そのもの・空は null。
 *  llm+X（LLM の答えの後の直し X・例 llm+estimate_to_reply）は「llm+X」を名にする（LLM そのものと混ぜない） */
export function ruleKeyOf(ds: string | null | undefined): { rule: string; fam: string; sub: string | null } | null {
  const s = String(ds ?? "").trim().replace(/^no_aix:/, "");
  if (!s || s === "llm") return null;
  const parts = s.split("+");
  const first = parts[0] === "llm" && parts.length > 1 ? `llm+${parts[1]}` : parts[0];
  const m = /^([^(]+)(?:\(([^)]*)\)?)?/.exec(first);
  const fam = (m?.[1] ?? first).trim();
  const sub = m?.[2] ? m[2].trim() || null : null;
  return { rule: sub ? `${fam}(${sub})` : fam, fam, sub };
}
/** 判断の一手（AIX の種類・null＝返信）を比べの形に */
export const decActOf = (x: string | null | undefined): string => (x && String(x).trim() ? `aix:${String(x).trim()}` : "reply");
/** 竹内さんの一手を比べの形に（reply:* は返信・aix:unknown は分からない＝null） */
export function takeuchiActOf(act: string | null | undefined): string | null {
  const a = String(act ?? "").trim();
  if (!a) return null;
  if (a.startsWith("reply")) return "reply";
  if (a === "aix:unknown") return null;
  return a.startsWith("aix:") ? a : null;
}

/** 比べの鍵（物件オススメ＋ピックアップは1つの束＝two-message-plan の aixFamilyKey・W1 の aix-miss-layer.sameAixLoose と同じ2つ）。返信・null はそのまま */
export const actKeyOf = (a: string | null | undefined): string | null => (a && a.startsWith("aix:") ? `aix:${aixFamilyKey(a.slice(4))}` : a ?? null);

export type RecountRow = {
  rule: string; fam: string; sub: string | null; month: string; conv: string;
  /** 決まりの答えが LLM と違った（上書きの効きがあった）・LLM の一手の記録がある */
  overridden: boolean; hasLa: boolean; demoted: number;
  /** 竹内さんの一手（比べの形・null＝分からない） */
  t: string | null; fin: string; la: string | null;
  ruleHit: boolean | null; llmHit: boolean | null;
  /** LLM の AIX が竹内さんの後の一手（72時間の内）に出た（順番の外れ＝行き先は合う） */
  llmLater: boolean;
};
export type RecountStats = { decisions: number; matched: number; noConv: number; outside: number; notFirst: number; outScope: number; noRule: number; rows: number };

const monthOf = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 7);

/** 判断を竹内さん本人の番に結び、決まりの当たった番を1行ずつにする */
export function recountRows(turns: ReadonlyArray<RecountTurn>, decisions: ReadonlyArray<DecisionIn>, o: { windowH?: number } = {}): { rows: RecountRow[]; stats: RecountStats } {
  const windowH = o.windowH ?? 72;
  const m = matchRowsToTurns(decisions.map((d) => ({ conv: d.conv, atMs: d.turnAtMs })), turns);
  const byKey = new Map(turns.map((t) => [turnKeyMs(t.conv, Date.parse(t.at)), t] as const));
  const byConv = new Map<string, RecountTurn[]>();
  for (const t of turns) { if (!byConv.has(t.conv)) byConv.set(t.conv, []); byConv.get(t.conv)!.push(t); }
  const rows: RecountRow[] = [];
  let notFirst = 0, outScope = 0, noRule = 0;
  for (const [k, ri] of m.byTurn) {
    const t = byKey.get(k);
    const d = decisions[ri];
    if (!t || !d) continue;
    if (t.scope && t.scope !== "in") { outScope++; continue; }
    if ((t.joined ?? "first") !== "first") { notFirst++; continue; }
    const rk = ruleKeyOf(d.ds);
    if (!rk) { noRule++; continue; }
    const hasLa = d.createdAtMs >= LA_FROM_MS;
    const fin = decActOf(d.fin);
    const la = hasLa ? decActOf(d.la) : null;
    const tAct = takeuchiActOf(t.act);
    const finK = actKeyOf(fin), laK = actKeyOf(la), tK = actKeyOf(tAct);
    const overridden = hasLa && laK !== finK;
    const next = nearActsOf(t, byConv.get(t.conv) ?? [], windowH).next.map((x) => actKeyOf(takeuchiActOf(x.act)));
    rows.push({
      rule: rk.rule, fam: rk.fam, sub: rk.sub, month: monthOf(Date.parse(t.at)), conv: t.conv, overridden, hasLa, demoted: d.dm || 0,
      t: tAct, fin, la, ruleHit: tK ? tK === finK : null, llmHit: tK && laK ? tK === laK : null,
      llmLater: !!(laK && laK !== "reply" && tK !== laK && next.includes(laK)),
    });
  }
  return { rows, stats: { decisions: decisions.length, matched: m.byTurn.size, noConv: m.noConv, outside: m.outside, notFirst, outScope, noRule, rows: rows.length } };
}

export type RuleVerdict = "下げる候補" | "残す" | "数が少ない" | "決まらない";
export type RuleStats = {
  rule: string; fam: string; n: number; noLa: number; same: number; over: number;
  /** 上書きした番のうち: 決まり＝竹内さん・LLM＝竹内さん・どちらも違う・竹内さんの一手が分からない・LLM の AIX が後に出た */
  ruleHit: number; llmHit: number; neither: number; unknown: number; llmLater: number;
  /** LLM と同じ答えの番の当たり（決まりの効きは無いが、決まりが当たる場面の竹内さんの一手の合い方） */
  sameHit: number; demotedTurns: number;
  /** LLM の一手の記録が無い番（10/09 より前）で、決まりの答えが竹内さんの一手に合った数／竹内さんの一手が分かる数（決まりが効いたかは分からない＝合い方だけ） */
  noLaHit: number; noLaKnown: number;
  months: Record<string, { over: number; ruleHit: number; llmHit: number }>;
  /** 上書きの向き（決まりが返信にした／AIX にした）ごとの 上書きした番・決まり＝竹内さん・LLM＝竹内さん（向きで合い方が割れる決まりを見分ける） */
  dir: Record<"toReply" | "toAix", { over: number; ruleHit: number; llmHit: number }>;
  verdict: RuleVerdict; why: string;
};
/** 下げるか残すか: 上書きした番（LLM の一手の記録あり・竹内さんの一手が分かる）が OVERRIDE_MIN_N 未満は決めない。
 *  LLM が合う数が決まりの2倍以上（決まりが0なら2以上）＝下げる候補・決まりが LLM 以上＝残す・ほかは決まらない */
export function verdictOf(ruleHit: number, llmHit: number, neither: number, minN = OVERRIDE_MIN_N): { verdict: RuleVerdict; why: string } {
  const n = ruleHit + llmHit + neither;
  if (n < minN) return { verdict: "数が少ない", why: `上書きした番 ${n}（線 ${minN}）` };
  if (llmHit >= Math.max(2, 2 * ruleHit)) return { verdict: "下げる候補", why: `LLM が合う ${llmHit}・決まりが合う ${ruleHit}（2倍以上）` };
  if (ruleHit >= llmHit) return { verdict: "残す", why: `決まりが合う ${ruleHit}・LLM が合う ${llmHit}` };
  return { verdict: "決まらない", why: `LLM が合う ${llmHit}・決まりが合う ${ruleHit}（2倍に届かない）` };
}
export function ruleStatsOf(rows: ReadonlyArray<RecountRow>, minN = OVERRIDE_MIN_N): RuleStats[] {
  const g = new Map<string, RecountRow[]>();
  for (const r of rows) { if (!g.has(r.rule)) g.set(r.rule, []); g.get(r.rule)!.push(r); }
  const out: RuleStats[] = [];
  for (const [rule, xs] of g) {
    const withLa = xs.filter((r) => r.hasLa);
    const noLaKnown = xs.filter((r) => !r.hasLa && r.t !== null);
    const over = withLa.filter((r) => r.overridden), same = withLa.filter((r) => !r.overridden);
    const known = over.filter((r) => r.t !== null);
    const ruleHit = known.filter((r) => r.ruleHit).length, llmHit = known.filter((r) => r.llmHit).length;
    const neither = known.length - ruleHit - llmHit;
    const months: RuleStats["months"] = {};
    for (const r of known) { const mo = (months[r.month] ??= { over: 0, ruleHit: 0, llmHit: 0 }); mo.over++; if (r.ruleHit) mo.ruleHit++; if (r.llmHit) mo.llmHit++; }
    const dir: RuleStats["dir"] = { toReply: { over: 0, ruleHit: 0, llmHit: 0 }, toAix: { over: 0, ruleHit: 0, llmHit: 0 } };
    for (const r of known) { const d = dir[r.fin === "reply" ? "toReply" : "toAix"]; d.over++; if (r.ruleHit) d.ruleHit++; if (r.llmHit) d.llmHit++; }
    const v = verdictOf(ruleHit, llmHit, neither, minN);
    out.push({
      rule, fam: xs[0].fam, n: xs.length, noLa: xs.length - withLa.length, same: same.length, over: over.length,
      ruleHit, llmHit, neither, unknown: over.length - known.length, llmLater: known.filter((r) => r.llmLater).length,
      sameHit: same.filter((r) => r.t !== null && r.ruleHit).length, demotedTurns: xs.filter((r) => r.demoted > 0).length,
      noLaHit: noLaKnown.filter((r) => r.ruleHit).length, noLaKnown: noLaKnown.length,
      months, dir, verdict: v.verdict, why: v.why,
    });
  }
  return out.sort((a, b) => b.over - a.over || b.n - a.n || a.rule.localeCompare(b.rule));
}
/** 台帳 #1732 が名を挙げた決まり（表の上に別に出す） */
export const LEDGER_RULES: ReadonlyArray<{ key: string; re: RegExp }> = [
  { key: "date_wish", re: /date_wish/ },
  { key: "meeting_too_early", re: /meeting_too_early/ },
  { key: "answerable_direct", re: /answerable_direct/ },
  { key: "brought_estimate", re: /brought_estimate/ },
];
