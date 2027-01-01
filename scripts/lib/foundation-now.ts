// scripts/lib/foundation-now.ts — 今強化している土台の一覧: 直近7日に作った・出した台帳の行と、その一言・スイッチの本番の段・KB（台帳 #2248 ②・純関数・LLM 0・DB 0）
//
// 2027-01-01 作業員W1（統括役の頼み #2248 ②・竹内さん 01/01 22時台「今のやってる土台とかはちゃんと強化していってる部分が何であるんかとかって
//   分からんようになる可能性ある…最新のやつをちょっと引っ張ってくるなり、重要つけるなり」・KB 76e13454）:
//   理解の書面（CLAUDE.md 8）:
//   ① 形: 繰り返し（直近7日に作った・出した行ごと）と並べ。並べは重要の印の順（竹内さんの頼み → P0/P1 の決めにつながる行 → 段0 → ほか）、同じ印の中は新しい順。
//   ② 前提: 「作った・出した」は台帳の移り（work_item_events の to_stage＝built_off・on・passed）の時刻で決める。updated_at は一括の書き換え
//      （root_keys の埋め等）で7日に built_off 207本が入る＝使わない（progress_at も commits・exam_labels の一括の書き換えで同じく 207本）。
//      移りの無い行がある: 最初から built_off・on で作った行（01/01 23時の本番: 7日に作った 55本のうち 34本は移りが無い）＝作った時刻を移りの代わりにする。
//      01/01 23時の本番: 移り 56本＋作った時から 34本。SQL で段を直に変えた行は移りが無い＝見えない（段は work-items.ts で変える）。
//      移りの種類（kind）は stage だけ（assign＝持ち主の付け替え・note＝出来事の記録は作った・出したではない）。同じ段への stage（built_off→built_off＝
//      作った行にコミットを足した等）は「同じ段で足した」と分けて出す（7日に 79本・25行・01/01 23時）。
//      今 dropped の行は外す（もう強化していない）。スイッチの段は段の表（rollout_overrides）の行 → 無ければコードの既定（STAGED_SWITCHES）
//      → どちらにも無ければ「env だけ（本番の段は見えない）」。KB は行の kb_ids の頭8字と段（P0〜P3・分からなければ ?）。
//   ③ 入れ物: 出口は行の並び（FoundationNowRow）と朝の1枚・始めの表示の行（foundationNowLines）。DB を読むのは foundation-now-server.ts。
//      始めの表示（~/.claude/hooks/sync-sumora-memory.js）は repo の外の JS＝この決まりの写しを持つ（変える時は両方・must-do-pillars と同じ形）。
//   ④ 言い直し: 今強化している土台（直近7日に作った・出した行）を、竹内さんの頼みと今の決めにつながる物を先に、一言・スイッチの本番の段・KB つきで、
//      始める前と朝に最新で出す。覚えで「今やっている物」を言わない。

export const FOUNDATION_NOW_DAYS = 7;
export const FOUNDATION_NOW_STAGES: readonly string[] = ["built_off", "on", "passed"];
// built_off の正本は scripts/work-items.ts（台帳の段。ここは段が built_off に動いた行の札で、言い方の違いだけ）
export const FOUNDATION_MOVE_JA: Readonly<Record<string, string>> = { built_off: "作った（off）", on: "出した（on）", passed: "試験を通った" };
export type FoundationMark = "owner_request" | "decision" | "p0" | "other";
export const FOUNDATION_MARKS: readonly FoundationMark[] = ["owner_request", "decision", "p0", "other"];
export const FOUNDATION_MARK_JA: Readonly<Record<FoundationMark, string>> = { owner_request: "頼み", decision: "決め", p0: "段0", other: "ほか" };

export type FnEvent = { item_id: number; at: string; to_stage: string; from_stage?: string | null; kind?: string | null };
export type FnItem = {
  id: number; title: string; stage: string; origin: string | null; priority: number | null; owner: string | null;
  switch_name: string | null; kb_ids: readonly string[] | null; created_at?: string | null;
};
export type FoundationHow = "event" | "again" | "created";
export const FOUNDATION_HOW_JA: Readonly<Record<FoundationHow, string>> = { event: "", again: "（同じ段で足した）", created: "（作った時から）" };
export type FnSwitchStage = { stage: string; src: "override" | "code_default" | "none" };
export type FoundationNowRow = {
  id: number; mark: FoundationMark; moved: string; movedAt: string; /** event＝台帳の移り・again＝同じ段で足した・created＝最初からその段で作った */ how: FoundationHow; stage: string; owner: string | null; head: string;
  switch: { name: string; stage: string; src: FnSwitchStage["src"] } | null;
  kb: Array<{ id8: string; p: number | null }>;
};

/** 題の一言（「（」の前か、長ければ 60字で切る） */
export function headOfTitle(title: string, max = 60): string {
  const t = String(title ?? "").replace(/\s+/g, " ").trim();
  const cut = t.indexOf("（");
  const h = cut >= 8 ? t.slice(0, cut) : t;
  return h.length > max ? `${h.slice(0, max - 1)}…` : h;
}

/** 重要の印: 竹内さんの頼み → P0/P1 の決めにつながる → 段0 → ほか */
export function foundationMarkOf(it: Pick<FnItem, "origin" | "priority" | "kb_ids">, kbP: ReadonlyMap<string, number | null>): FoundationMark {
  if (it.origin === "owner_request") return "owner_request";
  if ((it.kb_ids ?? []).some((k) => { const p = kbP.get(String(k).slice(0, 8)); return p != null && p <= 1; })) return "decision";
  if (it.priority === 0) return "p0";
  return "other";
}

export function foundationNowOf(i: {
  events: readonly FnEvent[]; items: readonly FnItem[]; kbP: ReadonlyMap<string, number | null>;
  switchStageOf: (name: string) => FnSwitchStage; nowMs: number; days?: number;
}): FoundationNowRow[] {
  const since = i.nowMs - (i.days ?? FOUNDATION_NOW_DAYS) * 86_400_000;
  const last = new Map<number, FnEvent>();
  for (const e of i.events) {
    if (!FOUNDATION_NOW_STAGES.includes(e.to_stage)) continue;
    if (e.kind && e.kind !== "stage") continue; // 持ち主の付け替え・出来事の記録は入れない
    const ms = Date.parse(e.at);
    if (!Number.isFinite(ms) || ms < since || ms > i.nowMs + 60_000) continue;
    const p = last.get(e.item_id);
    if (!p || Date.parse(p.at) < ms) last.set(e.item_id, e);
  }
  const byId = new Map(i.items.map((x) => [x.id, x]));
  const how = new Map<number, FoundationHow>([...last].map(([k, e]) => [k, e.from_stage != null && e.from_stage === e.to_stage ? "again" : "event"]));
  for (const it of i.items) {
    if (last.has(it.id) || !FOUNDATION_NOW_STAGES.includes(it.stage) || !it.created_at) continue;
    const ms = Date.parse(it.created_at);
    if (Number.isFinite(ms) && ms >= since && ms <= i.nowMs + 60_000) { last.set(it.id, { item_id: it.id, at: it.created_at, to_stage: it.stage }); how.set(it.id, "created"); }
  }
  const rows: FoundationNowRow[] = [];
  for (const [id, e] of last) {
    const it = byId.get(id);
    if (!it || it.stage === "dropped") continue;
    const sw = it.switch_name ? { name: it.switch_name, ...i.switchStageOf(it.switch_name) } : null;
    rows.push({
      id, mark: foundationMarkOf(it, i.kbP), moved: e.to_stage, movedAt: e.at, how: how.get(id) ?? "event", stage: it.stage, owner: it.owner, head: headOfTitle(it.title),
      switch: sw, kb: (it.kb_ids ?? []).map((k) => { const id8 = String(k).slice(0, 8); return { id8, p: i.kbP.get(id8) ?? null }; }),
    });
  }
  return rows.sort((a, b) => FOUNDATION_MARKS.indexOf(a.mark) - FOUNDATION_MARKS.indexOf(b.mark) || Date.parse(b.movedAt) - Date.parse(a.movedAt) || b.id - a.id);
}

const jst = (iso: string): string => {
  const d = new Date(Date.parse(iso) + 9 * 3600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCMonth() + 1)}/${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
};
export const SWITCH_SRC_JA: Readonly<Record<FnSwitchStage["src"], string>> = { override: "段の表", code_default: "コードの既定", none: "env だけ・本番の段は見えない" };

/** 1行: #id [印] 作った（off）MM/DD HH:MM・今 <段>・持ち主｜一言｜スイッチ＝段（出どころ）｜KB id8 Pn */
export function foundationRowLine(r: FoundationNowRow): string {
  const now = r.stage !== r.moved ? `・今 ${r.stage}` : "";
  const sw = r.switch ? `｜${r.switch.name}＝${r.switch.stage}（${SWITCH_SRC_JA[r.switch.src]}）` : "";
  const kb = r.kb.length ? `｜KB ${r.kb.slice(0, 3).map((k) => `${k.id8} P${k.p ?? "?"}`).join("・")}` : "";
  return `- #${r.id} [${FOUNDATION_MARK_JA[r.mark]}] ${FOUNDATION_MOVE_JA[r.moved] ?? r.moved}${FOUNDATION_HOW_JA[r.how]} ${jst(r.movedAt)}${now}${r.owner ? `・${r.owner}` : ""}｜${r.head}${sw}${kb}`;
}

/** 朝の1枚と始めの表示の行（頭の1行＋上から max 行） */
export function foundationNowLines(rows: readonly FoundationNowRow[], o: { max?: number; days?: number; heading?: string } = {}): string[] {
  const max = o.max ?? 12;
  const n = (m: FoundationMark) => rows.filter((r) => r.mark === m).length;
  const moves = FOUNDATION_NOW_STAGES.map((s) => `${FOUNDATION_MOVE_JA[s]} ${rows.filter((r) => r.moved === s).length}`).join("・");
  const head = `${o.heading ?? "### 今強化している土台"}（直近${o.days ?? FOUNDATION_NOW_DAYS}日に作った・出した ${rows.length}本＝${moves}・頼み ${n("owner_request")}・決め ${n("decision")}・段0 ${n("p0")}）`
    + `（出どころ: 台帳の移り work_item_events の to_stage ${rows.filter((r) => r.how === "event").length}・同じ段で足した ${rows.filter((r) => r.how === "again").length}・最初からその段で作った行 ${rows.filter((r) => r.how === "created").length}・updated_at は使わない・台帳 #2248）`;
  if (!rows.length) return [head, "- 直近7日に作った・出した行なし（移りが書かれていないなら、台帳の段を SQL で直に変えていないか見る）"];
  return [head, ...rows.slice(0, max).map(foundationRowLine), ...(rows.length > max ? [`  …ほか ${rows.length - max}本（scripts/foundation-now.ts で全部）`] : [])];
}
