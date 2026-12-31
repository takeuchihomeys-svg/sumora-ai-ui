// scripts/lib/exam-net-gate.ts — 積む前の関所（審査の事情の網）: 場面の会話の文が網に当たる問題を、お金を使う前に数える（LLM なし・DB なし）
//
// 2026-12-24 作業員W2（台帳 #1669 ②・統括役「材料が読めるか、Claude に行く問題がどれだけあるかを、お金を使う前に数えて、足りなければ $0 で止める形に」）:
//   審査の事情の網（app/lib/screening-sensitive.ts）に当たる文は、本番の決め（竹内さん: DeepSeek には網を必ず残す）で Claude に回る。
//   試験の既定（LLM_TEST_MODE=deepseek-all）では Claude に行く呼び出しはテストの歯止めで止まる＝ブレインが null・下書きが「生成に失敗」になり、
//   その回は比べに使えない。12/23 の晩の本物の外れの表は 132問のうち場面の文が網に当たる 15（借金 9・国籍 3・職業 2・他人の名義 1）・全問 595 のうち 68。
//   ここでは場面の会話の文とお客様の今の文（伏せた後＝exam-screening-mask を通した後）だけを見る。決まった文（プロンプトの見出し）や RAG の文が
//   網に当たる分（12/23 は on の null 20 のうち 10）は流す前には数えられない＝流した後の歯止めの数（llm-test-harness）で見る。
//   止める: 測れる問題が 0、または 10問以上で測れる問題が半分に届かない時だけ（最後の Claude の回・EXAM_NET_GATE=off は止めない）。shadow＝数えて書くだけ
//
// 2026-12-25 作業員W2（台帳 #1669 ②・統括役 12/25 4時「網の数えの関数をブレインが受け取る材料の全部の文に」）: materialNetHits＝場面の文＋条件の欄（pc）＋前の回の網の止まり。
//   12/24 の晩 rt-main-1224r（94問・網で止まった 14問）を当てた数: 場面の文だけ当たる 4問のうち止まった 2・条件の欄で当たる 8問（条件だけ 5・場面と条件 3）は 8問とも止まった・
//   材料の欄に当たらないのに止まった 4問は全部 DB の文（勝ちパターン match_winning_patterns 3・関連ナレッジ RAG 1＝他の会話の事情・流す前の欄では見えない）。
//   rt-main-1224 と rt-main-1224r は止まった 14問が全く同じ＝同じ写しの日・同じ問題なら DB の文の止まりは繰り返す → 前の回の止まり（exam-cache/exam-net-stops.json）で数える。
//   止まった時に材料の欄でも当たっていた問題は前の回の止まりで数えない（今の欄で数える＝伏せの表に足せば外れる）。brain-exam の積む前の関所と係の関所（realmiss-table-run --auto-gate）は
//   どちらもこの関数（同じ数え）。控えを書くのは本物の外れの表の比べ（realmiss-table-run compareAndPrint・main と全部 on の口 <label>.out.log から）
import { existsSync, readFileSync } from "node:fs";
import { screeningSensitiveSignal, type ScreeningSensitiveHit } from "../../app/lib/screening-sensitive";

/** pc＝条件の欄（PC_FIELDS の写し・伏せた後）。2026-12-25 W2（#1669 ②）から数える */
export type NetProblem = { id: string; context?: ReadonlyArray<{ t?: string | null } | null> | null; customer?: string | null; pc?: Record<string, unknown> | null };
/** where＝どこで当たったか（scene＝場面の文とお客様の今の文・pc＝条件の欄・history＝前の回の網の止まり）。無い＝前の版（場面だけ） */
export type NetWhere = "scene" | "pc" | "history";
export type NetHit = { id: string; category: string; where?: NetWhere };

/** 場面の会話の文とお客様の今の文が網に当たる問題（id と区分だけ・本文は返さない） */
export function sceneNetHits(ps: readonly NetProblem[], signal: (t: string) => ScreeningSensitiveHit | null = screeningSensitiveSignal): NetHit[] {
  const out: NetHit[] = [];
  for (const p of ps) {
    const texts = [...(p.context ?? []).map((c) => String(c?.t ?? "")), String(p.customer ?? "")];
    for (const t of texts) {
      if (!t.trim()) continue;
      const h = signal(t);
      if (h) { out.push({ id: p.id, category: h.category }); break; }
    }
  }
  return out;
}

const stringsOf = (v: unknown, out: string[], depth = 0): string[] => {
  if (depth > 6) return out;
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) for (const x of v) stringsOf(x, out, depth + 1);
  else if (v && typeof v === "object") for (const x of Object.values(v as Record<string, unknown>)) stringsOf(x, out, depth + 1);
  return out;
};
/** 条件の欄（伏せた後）の文が網に当たる問題（id と区分だけ・本文は返さない） */
export function pcNetHits(ps: readonly NetProblem[], signal: (t: string) => ScreeningSensitiveHit | null = screeningSensitiveSignal): NetHit[] {
  const out: NetHit[] = [];
  for (const p of ps) {
    for (const t of stringsOf(p.pc ?? null, [])) {
      if (!t.trim()) continue;
      const h = signal(t);
      if (h) { out.push({ id: p.id, category: h.category, where: "pc" }); break; }
    }
  }
  return out;
}

/**
 * 2026-12-30 作業員W2（台帳 #1835 (i)・統括役 12/30 01時台）: 試験が YUMA に写す台帳の行（ledger・伏せた後の row の文）が網に当たる問題（id と区分だけ・本文は返さない）。
 *   台帳の行（送った事実・送った物件・確認の頼み 等）はブレインが読む＝呼び出しの網で止まる。materialNetHits には入れない（積む前の関所・係の関所の数えは変えない）。
 *   使うのは全部の記録の物差しを作る時の外し（scripts/lib/full-record-solve-screen.ts）だけ。where は付けない（NetWhere を増やさない＝読み手の分け方を変えない）
 */
export function ledgerNetHits(ps: readonly { id: string; ledger?: Record<string, ReadonlyArray<{ row?: Record<string, unknown> | null } | null> | null> | null }[], signal: (t: string) => ScreeningSensitiveHit | null = screeningSensitiveSignal): NetHit[] {
  const out: NetHit[] = [];
  for (const p of ps) {
    let hit: ScreeningSensitiveHit | null = null;
    for (const rows of Object.values(p.ledger ?? {})) {
      for (const r of rows ?? []) {
        for (const t of stringsOf(r?.row ?? null, [])) {
          if (!t.trim()) continue;
          hit = signal(t);
          if (hit) break;
        }
        if (hit) break;
      }
      if (hit) break;
    }
    if (hit) out.push({ id: p.id, category: hit.category });
  }
  return out;
}

/** 前の回の網の止まりの控え（exam-cache/<この名前>）。1問1行・新しい回で上書き */
export const NET_STOPS_FILE = "exam-net-stops.json";
/** 前の回の止まりを使う長さ（日）。写しの日が変わると DB の文（RAG・勝ちパターン）も変わる */
export const NET_STOPS_MAX_AGE_DAYS = 3;
/** 控えに残す長さ（日）。これより古い行は書く時に落とす */
export const NET_STOPS_KEEP_DAYS = 30;
/** field＝止まった時に材料の欄（場面の文・条件の欄・伏せた後）でも当たっていた（＝今の欄で数える・前の回の止まりでは数えない） */
export type NetStopRec = { at: string; labels: string[]; reps: number; nulls: number; net: number; cats: string[]; field: boolean };
export type NetStopsFile = { updatedAt: string; byProblem: Record<string, NetStopRec> };
/** 前の回に網で止まり、材料の欄には当たらなかった問題（DB の文で止まった問題）＝今夜も止まる見込み（純関数） */
export function historyNetHits(ps: readonly { id: string }[], hist: NetStopsFile | null | undefined, o: { nowMs: number; maxAgeDays?: number }): NetHit[] {
  if (!hist?.byProblem) return [];
  const maxAge = (o.maxAgeDays ?? NET_STOPS_MAX_AGE_DAYS) * 86_400_000;
  const out: NetHit[] = [];
  for (const p of ps) {
    const r = hist.byProblem[p.id];
    if (!r || !(r.net > 0) || r.field) continue;
    const at = Date.parse(r.at);
    if (!Number.isFinite(at) || o.nowMs - at > maxAge || at - o.nowMs > 86_400_000) continue;
    out.push({ id: p.id, category: r.cats[0] ?? "前の回の網", where: "history" });
  }
  return out;
}
/** 前の回に材料の欄で当たっていたのに止まらなかった問題（流れた回があり網の止まり 0・欄の印あり・NET_STOPS_MAX_AGE_DAYS 以内）＝欄の当たりでは数えない（純関数） */
export function historyClearedIds(ps: readonly { id: string }[], hist: NetStopsFile | null | undefined, o: { nowMs: number; maxAgeDays?: number }): Set<string> {
  const out = new Set<string>();
  if (!hist?.byProblem) return out;
  const maxAge = (o.maxAgeDays ?? NET_STOPS_MAX_AGE_DAYS) * 86_400_000;
  for (const p of ps) {
    const r = hist.byProblem[p.id];
    if (!r || !(r.reps > 0) || r.net > 0 || !r.field) continue;
    const at = Date.parse(r.at);
    if (Number.isFinite(at) && o.nowMs - at <= maxAge && at - o.nowMs <= 86_400_000) out.add(p.id);
  }
  return out;
}
/**
 * ブレインが受け取る材料の全部の文で数える網（純関数・1問1つ・場面 → 条件の欄 → 前の回の止まりの順で最初に当たった物）。
 *   brain-exam の積む前の関所と係の関所（realmiss-table-run --auto-gate）が使う（同じ数え）。
 *   前の回に欄で当たっていても止まらなかった問題（12/24 の q666・q675＝場面の文で当たるのに rt-main-1224 と rt-main-1224r の2回とも止まらなかった）は欄の当たりで数えない（historyClearedIds）
 */
export function materialNetHits(ps: readonly NetProblem[], o: { history?: NetStopsFile | null; nowMs?: number; signal?: (t: string) => ScreeningSensitiveHit | null } = {}): NetHit[] {
  const sig = o.signal ?? screeningSensitiveSignal;
  const nowMs = o.nowMs ?? Date.now();
  const cleared = historyClearedIds(ps, o.history, { nowMs });
  const seen = new Set<string>();
  const out: NetHit[] = [];
  const push = (hs: readonly NetHit[]) => { for (const h of hs) if (!seen.has(h.id) && !(h.where !== "history" && cleared.has(h.id))) { seen.add(h.id); out.push(h); } };
  push(sceneNetHits(ps, sig).map((h) => ({ ...h, where: "scene" as const })));
  push(pcNetHits(ps, sig));
  push(historyNetHits(ps, o.history, { nowMs }));
  return out;
}
/** 控えを読む（無い・読めない・形が違う＝null） */
export function readNetStops(file: string): NetStopsFile | null {
  try {
    if (!existsSync(file)) return null;
    const j = JSON.parse(readFileSync(file, "utf8")) as Partial<NetStopsFile>;
    return j && typeof j === "object" && j.byProblem && typeof j.byProblem === "object" ? { updatedAt: String(j.updatedAt ?? ""), byProblem: j.byProblem as Record<string, NetStopRec> } : null;
  } catch { return null; }
}
/** 口の行（exam-null-watch.parseNullRows の形）→ 問題ごとの止まり（純関数）。fieldIds＝今の材料の欄（伏せた後）で当たる問題 */
export function netStopRecsOf(groups: ReadonlyArray<{ label: string; rows: ReadonlyArray<{ id: string; brainNull: boolean; screenStop: boolean; cats?: readonly string[] }> }>, fieldIds: ReadonlySet<string>, atIso: string): Record<string, NetStopRec> {
  const out: Record<string, NetStopRec> = {};
  for (const g of groups) for (const r of g.rows) {
    const x = (out[r.id] ??= { at: atIso, labels: [], reps: 0, nulls: 0, net: 0, cats: [], field: fieldIds.has(r.id) });
    x.reps++;
    if (r.brainNull) x.nulls++;
    if (r.screenStop) { x.net++; for (const c of r.cats ?? []) if (c && !x.cats.includes(c) && x.cats.length < 3) x.cats.push(c); }
    if (!x.labels.includes(g.label)) x.labels.push(g.label);
  }
  return out;
}
/** 控えに今の回を重ねる（純関数・今の回の問題は上書き・ほかの問題は残す・NET_STOPS_KEEP_DAYS より古い行は落とす） */
export function mergeNetStops(prev: NetStopsFile | null, recs: Record<string, NetStopRec>, nowIso: string): NetStopsFile {
  const now = Date.parse(nowIso);
  const keep = NET_STOPS_KEEP_DAYS * 86_400_000;
  const byProblem: Record<string, NetStopRec> = {};
  for (const [id, r] of Object.entries(prev?.byProblem ?? {})) { const at = Date.parse(r?.at ?? ""); if (Number.isFinite(at) && (!Number.isFinite(now) || now - at <= keep)) byProblem[id] = r; }
  for (const [id, r] of Object.entries(recs)) byProblem[id] = r;
  return { updatedAt: nowIso, byProblem };
}

export const NET_GATE_MIN_TOTAL = 10;
export const NET_GATE_MIN_RATIO = 0.5;
export type NetGate = { hold: boolean; measurable: number; line: string };

/**
 * 止めるか（純）。finalClaude＝最後の Claude の回（網に当たっても Claude で答える＝止めない）。
 *   2026-12-25 作業員W2（#1680・KB 061d883d）: spareProblems＝OpenAI の余りの道（EXAM_OPENAI_SPARE）で測れる見込みの網に当たる問題の数（関所 exam-openai-spare の回数から）。
 *   その分は測れる問題に数える（無ければ今まで通り）
 *   2026-12-25 作業員W2（#1707・統括役「流す前に測れない問題（材料の欠け #1698・審査の事情）を費用0で数えて線より下なら積まない」）: materialGap＝材料が欠ける見込みの問題の id
 *   （写しの日に一度も流れておらず、下ごしらえ（EXAM_NEAR_PREP）もしない＝鍵が要る読みの控えが無い＝比べに使えない）。網の問題と重ねて1問1回で数える（両方に当たる問題は1つ）。
 *   線は同じ（測れる問題が 0、または 10問以上で半分に届かない）。OpenAI の余りが救うのは網の問題だけ。brain-exam は今まで通り渡さない（材料の関所は係が流す直前に見る）
 */
export function decideNetGate(i: { total: number; hits: readonly NetHit[]; finalClaude: boolean; env?: Record<string, string | undefined>; force?: boolean; spareProblems?: number; materialGap?: readonly string[] }): NetGate {
  const env = i.env ?? {};
  const sw = (env.EXAM_NET_GATE ?? "").trim().toLowerCase();
  const netIds = new Set(i.hits.map((h) => h.id));
  const n = netIds.size;
  const gap = [...new Set(i.materialGap ?? [])];
  const gapOnly = gap.filter((id) => !netIds.has(id)).length;
  const covered = Math.min(n, Math.max(0, Math.floor(i.spareProblems ?? 0)));
  const measurable = Math.max(0, i.total - n - gapOnly + covered);
  if (sw === "off" || i.total <= 0) return { hold: false, measurable, line: "" };
  const cat: Record<string, number> = {};
  for (const h of i.hits) cat[h.category] = (cat[h.category] ?? 0) + 1;
  const ids = [...new Set(i.hits.map((h) => h.id))];
  // 2026-12-25 W2（#1669 ②）: どこで当たったか（materialNetHits の where）がある時は 場面・条件の欄・前の回の止まり の数も書く（1問1つ＝最初に当たった物）
  const firstOf = new Map<string, NetHit>(); for (const h of i.hits) if (!firstOf.has(h.id)) firstOf.set(h.id, h);
  const wh = { scene: 0, pc: 0, history: 0 }; let anyWhere = false;
  for (const h of firstOf.values()) if (h.where) { anyWhere = true; wh[h.where]++; }
  const whereTxt = anyWhere ? `場面 ${wh.scene}・条件の欄 ${wh.pc}・前の回の止まり ${wh.history}・` : "";
  const head = `審査の事情の網（${anyWhere ? "場面の文・条件の欄・前の回の止まり／伏せた後" : "場面の文・伏せた後"}）: ${i.total}問のうち当たる ${n}${n ? `（${whereTxt}${Object.entries(cat).map(([k, v]) => `${k} ${v}`).join("・")}・${ids.slice(0, 20).join(",")}${ids.length > 20 ? ` ほか ${ids.length - 20}` : ""}）` : ""}${gap.length ? `・材料が欠ける見込み ${gap.length}（写しの日に流れておらず下ごしらえもしない・${gap.slice(0, 10).join(",")}${gap.length > 10 ? ` ほか ${gap.length - 10}` : ""}）` : ""}・測れる ${measurable}${covered ? `（うち OpenAI の余りで測る見込み ${covered}）` : ""}`;
  if (i.finalClaude) return { hold: false, measurable, line: `${head}（最後の Claude の回＝網に当たっても Claude で答える）` };
  if (!n && !gap.length) return { hold: false, measurable, line: head };
  const ratio = Number(env.EXAM_NET_GATE_RATIO ?? "");
  const r = ratio > 0 && ratio <= 1 ? ratio : NET_GATE_MIN_RATIO;
  const few = measurable === 0 || (i.total >= NET_GATE_MIN_TOTAL && measurable / i.total < r);
  const tail = "（当たる問題は deepseek-all だとブレインが止まる＝比べに使えない・Claude に回すのは LLM_TEST_FINAL_CLAUDE=1 の回）";
  if (!few) return { hold: false, measurable, line: `${head}${tail}` };
  if (sw === "shadow") return { hold: false, measurable, line: `${head}＝本当なら止める（EXAM_NET_GATE=shadow・流す）` };
  if (i.force) return { hold: false, measurable, line: `${head}＝止める所だが EXAM_NET_GATE_FORCE=1 で流す` };
  return { hold: true, measurable, line: `${head}＝流さない（$0・測れる問題が足りない${tail}）` };
}
