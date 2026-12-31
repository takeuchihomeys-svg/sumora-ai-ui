// scripts/lib/exam-pick-turns.ts — 新しく足す試験の問題を、竹内さんの全部の番から場面・近さで選ぶ（台帳 #1835 ②・KB 2c377b1d）の純関数（LLM 0・DB 0・本文は持たない）
//
// 2026-12-26 作業員W2（竹内さん 12/26 14時台「問題集を足すのところ、データちゃんと今まで竹内送ってるやつを見たらいいんじゃない？…新しく物足しのやつ」・
//   統括役 16:46「あなたの分は今のまま #1835」）。台本は scripts/exam-pick-turns.ts（読むだけ・spec は書かない）
//   理解の書面（CLAUDE.md 8）:
//   ① 形: 順に行う手＝ 候補（全部の記録の番）→ 門（外す訳を数える）→ 並べ（近さがある時は近い順＋会話の上限／無い時は場面と一手で均す）→ 足す形（ExamSpec の id なし）。
//      分かれ道は門だけ（外した番は訳で数える・黙って捨てない）。足すのは brain-exam-add --add-batch（入れ物が1つ＝決めの門・作戦の門・申込の書類の手前で切る・伏せる が通る）
//   ② 前提: 入口は <exam-cache>/full-record/turns.jsonl（竹内さんの全部の記録・番ごと・本文なし・conv＝会話の頭8字・at＝竹内さんの最初の送信・quietH＝お客様の最後の通からの時間 0.1h 刻み）。
//      問題の at はお客様の最後の通の時刻（台本が送信の前の最後のお客様の通を読んで決める・近さの番は表の turn_at）。
//      正解＝竹内さんの実際の一手（act・今のボタンの印があれば今のボタンで読んだ一手＝#1826 withNowButtonActs）。近さ＝conductor_turn_vectors の embedding_v2 の距離（台本が本番と同じ RPC で引く）。
//      例外: 申込以降・時刻の挨拶（scope）／材料が作り直せない（status）／続けての番（追客・ほかのスタッフの後＝お客様の通への最初の一手でない）／一手が分からない（aix:unknown）／
//      会話の id が決まらない（頭8字が2つ以上）／テストの会話／取っておいた組（fit-loop の hold＝直した後の効き目だけに使う・問題にすると覚え込みが測れない・#1682 と同じ線）／
//      もう試験にある（同じ会話・お客様の時刻が10分以内）
//   ③ 入れ物: ExamSpec（brain-exam-add）の id なしの配列。正解は accept だけ（mustNot は空＝言ってはいけない側は人の決めが要る）・回す所は brain（道の符号だけで採点）
//   ④ 言い直し: 新しく足す問題は手で作らず竹内さんが送った番から選び、正解は竹内さんがした一手（従業員の番は使わない＝全部の記録の表は竹内さんの番だけ）
import type { ExamSpec } from "../brain-exam-add";
import { solveGoldOf, solveKeyOf } from "./full-record-solve";
import { groupOfConv } from "./fit-loop";
import { aixCodeOf, fulfilCodeOf, spread } from "./realmiss-table";
import { checkProblemDecisions, QUOTE_MAX, type DecisionGold, type ProblemDecision } from "./exam-problem-decisions";

export const PICK_TYPE = "竹内さんの一手（表から）";
export const PICK_TAG = "表から";
export const PICK_SOURCE = "竹内さんの全部の番（full-record/turns.jsonl＋conductor_turn_vectors の近さ・scripts/exam-pick-turns.ts）";
export const PICK_ADDED_BY = "作業員W2 exam-pick-turns";
/** 既定の決め（この道具を作った決め）。スイッチ・第2の竹内の考えを試す時は --decision でその決めに替える */
export const PICK_DEFAULT_DECISION = { kb: "2c377b1d", quote: "試験の問題集と物差しは竹内さんが今まで送った全部の記録（7/11〜）から作る・新しく足す物もそこで確かめる" } as const;
export const PICK_N_MAX = 200;
export const EXISTING_WINDOW_MS = 10 * 60_000;

export const PICK_SKIP = {
  scope: "申込以降・時刻の挨拶（scope）",
  status: "材料が作り直せない（status）",
  joined: "続けての番（追客・ほかのスタッフの後）",
  act: "竹内さんの一手が分からない",
  conv: "会話の id が決まらない（頭8字が無い・2つ以上）",
  test: "テストの会話",
  hold: "取っておいた組（hold・効き目の見張りだけに使う）",
  scene: "場面の外",
  routeType: "道の型の外",
  existing: "もう試験にある（同じ会話・10分以内）",
  far: "近さの線の外・表に無い",
} as const;
export type PickSkip = (typeof PICK_SKIP)[keyof typeof PICK_SKIP];

/** 全部の記録の表の番（選びに要る欄だけ） */
export type PickTurn = {
  conv: string; at: string; quietH?: number | null; scope?: string | null; status?: string | null; scene?: string | null; act?: string | null;
  handInvite?: string | null; joined?: string | null; routeType?: string | null; station?: string | null; actOrig?: string | null;
};
const strOrNull = (v: unknown): string | null => (typeof v === "string" ? v : null);
/** turns.jsonl の行 → 番（会話か時刻の無い行・崩れた行は数える） */
export function parsePickTurnLines(text: string): { turns: PickTurn[]; bad: number } {
  const turns: PickTurn[] = []; let bad = 0;
  for (const line of String(text ?? "").split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const o = JSON.parse(line) as Record<string, unknown>;
      if (typeof o.conv !== "string" || typeof o.at !== "string" || !Number.isFinite(Date.parse(o.at))) { bad++; continue; }
      turns.push({
        conv: o.conv, at: o.at, quietH: typeof o.quietH === "number" ? o.quietH : null, scope: strOrNull(o.scope), status: strOrNull(o.status), scene: strOrNull(o.scene),
        act: strOrNull(o.act), handInvite: strOrNull(o.handInvite), joined: strOrNull(o.joined), routeType: strOrNull(o.routeType), station: strOrNull(o.station),
      });
    } catch { bad++; }
  }
  return { turns, bad };
}

/** お客様の最後の通の時刻の見込み（at − quietH・0.1h 刻みで最大3分ずれる＝門の「もう試験にある」だけに使う。問題の at は台本が読んで決める） */
export const custAtApproxMs = (t: Pick<PickTurn, "at" | "quietH">): number => Date.parse(t.at) - (Number(t.quietH) || 0) * 3_600_000;

/** 竹内さんの一手 → 正解の符号。AIX は族の符号＋その AIX が果たす約束（realmiss の staffCodesOf と同じ組）・返信は 約束＝2段／ほか＝返信。分からない一手は null */
export function acceptOfAct(act: string | null | undefined): string[] | null {
  const g = solveGoldOf({ act: act ?? null });
  if (!g || (g.route === "aix" && !g.kind)) return null;
  if (g.route === "reply") return [...g.accept];
  const code = aixCodeOf(g.kind);
  if (!code) return null;
  const ful = fulfilCodeOf(code);
  return ful ? [code, ful] : [code];
}

export type PickGate = {
  /** 頭8字 → 会話の id（2つ以上なら null・無ければ undefined） */
  fullConvOf: (conv8: string) => string | null | undefined;
  isTest: (fullConv: string) => boolean;
  scenes?: ReadonlySet<string> | null;
  routeTypes?: ReadonlySet<string> | null;
  /** もう試験にある番（会話の id・お客様の時刻） */
  existing: ReadonlyArray<{ conv: string; at: string }>;
  /** 近さで選ぶ時: 番の鍵（solveKeyOf）→ 距離。渡した時は表に無い番・線の外は外す */
  distanceOf?: ReadonlyMap<string, number> | null;
};
/** 門（外す訳・通れば null）。順は決まっている＝同じ番は同じ訳 */
export function pickSkipOf(t: PickTurn, g: PickGate): PickSkip | null {
  if (t.scope !== "in") return PICK_SKIP.scope;
  if (!/^作り直せる/.test(String(t.status ?? ""))) return PICK_SKIP.status;
  if ((t.joined ?? "first") !== "first") return PICK_SKIP.joined;
  if (!acceptOfAct(t.act)) return PICK_SKIP.act;
  const full = g.fullConvOf(String(t.conv).slice(0, 8).toLowerCase());
  if (!full) return PICK_SKIP.conv;
  if (g.isTest(full)) return PICK_SKIP.test;
  if (groupOfConv(t.conv) === "hold") return PICK_SKIP.hold;
  if (g.scenes?.size && !g.scenes.has(String(t.scene ?? "なし"))) return PICK_SKIP.scene;
  if (g.routeTypes?.size && !g.routeTypes.has(String(t.routeType ?? "なし"))) return PICK_SKIP.routeType;
  const c = custAtApproxMs(t);
  if (g.existing.some((s) => s.conv === full && Math.abs(Date.parse(s.at) - c) < EXISTING_WINDOW_MS)) return PICK_SKIP.existing;
  if (g.distanceOf && !g.distanceOf.has(solveKeyOf(t))) return PICK_SKIP.far;
  return null;
}

/** code＝正解の1つ目の符号（返信・2段・AIX:<種類>）＝並べの列 */
export type PickCand = { t: PickTurn; key: string; conv: string; at: string; scene: string; code: string; distance: number | null };
const bySize = <T,>(m: Map<string, T[]>): Array<[string, T[]]> => [...m.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
const groupBy = <T,>(xs: ReadonlyArray<T>, f: (x: T) => string): Map<string, T[]> => { const m = new Map<string, T[]>(); for (const x of xs) m.set(f(x), [...(m.get(f(x)) ?? []), x]); return m; };
/** 列（並べた順）から、同じ会話は cap まで取り、足りなければ cap を1つずつ緩める（緩めた分は後ろ） */
function takeWithConvCap(queues: PickCand[][], want: number, perConv: number): PickCand[] {
  const qs = queues.map((q) => q.slice());
  const picked: PickCand[] = [], convN = new Map<string, number>();
  for (let cap = Math.max(1, perConv); picked.length < want && qs.some((q) => q.length); ) {
    let any = false;
    for (const q of qs) {
      const i = q.findIndex((x) => (convN.get(x.conv) ?? 0) < cap);
      if (i < 0) continue;
      const [x] = q.splice(i, 1);
      picked.push(x); convN.set(x.conv, (convN.get(x.conv) ?? 0) + 1); any = true;
      if (picked.length >= want) break;
    }
    if (!any) cap++;
  }
  return picked;
}
/**
 * 並べ（決まった順・同じ入力なら同じ答え）。
 *   近さがある時: 近い順（同じ距離は鍵の順）の1列から、同じ会話は perConv まで（足りなければ緩める）
 *   近さが無い時: 場面を多い順に回し、場面の中は符号の列を多い順に回す（列の中は時刻を均す＝realmiss の spread）。
 *     少なく取っても多い列から1つずつ入る（realmiss の pickGuards は名前の順で回すので、数の少ない取り方では 返信 の列が後ろに残る＝12/26 の試しで5問が全部 AIX）
 */
export function pickOrder(cands: ReadonlyArray<PickCand>, n: number, perConv = 1): PickCand[] {
  const want = Math.max(0, Math.min(PICK_N_MAX, Math.floor(n)));
  if (!cands.length || !want) return [];
  if (cands.some((c) => c.distance != null)) {
    const xs = cands.filter((c) => c.distance != null).slice().sort((a, b) => (a.distance as number) - (b.distance as number) || a.key.localeCompare(b.key));
    return takeWithConvCap([xs], want, perConv);
  }
  const queues = bySize(groupBy(cands, (c) => c.scene)).map(([, xs]) => {
    const lanes = bySize(groupBy(xs, (c) => c.code)).map(([, l]) => spread(l.slice().sort((a, b) => a.at.localeCompare(b.at) || a.key.localeCompare(b.key))));
    const out: PickCand[] = [];
    for (let i = 0; out.length < xs.length; i++) for (const l of lanes) if (i < l.length) out.push(l[i]);
    return out;
  });
  return takeWithConvCap(queues, want, perConv);
}

/** --decision="<頭8字>|<決めの言葉>" の読み（無ければ既定）。形が違えば訳 */
export function decisionArgOf(raw: string | null | undefined): { kb: string; quote: string } | { why: string } {
  if (!raw || !raw.trim()) return { ...PICK_DEFAULT_DECISION };
  const i = raw.indexOf("|");
  const kb = (i < 0 ? raw : raw.slice(0, i)).trim().toLowerCase(), quote = i < 0 ? "" : raw.slice(i + 1).trim();
  if (!/^[0-9a-f]{8}$/.test(kb)) return { why: "決めは頭8字（16進）" };
  if (!quote) return { why: "決めの言葉が無い（--decision=\"<頭8字>|<決めの言葉>\"）" };
  if (quote.length > QUOTE_MAX) return { why: `決めの言葉が ${QUOTE_MAX}字を超える` };
  return { kb, quote };
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
/** 足す形（ExamSpec の id なし）。決めの欄は正解の1つ目を許す一手として付ける（brain-exam-add の決めの門が DB で現行かを確かめる） */
export function specOfPick(c: PickCand, o: { fullConv: string; custAt: string; tag: string; decision: { kb: string; quote: string }; seed?: string | null }): Omit<ExamSpec, "id"> {
  const accept = acceptOfAct(c.t.act) ?? [];
  const decisions: ProblemDecision[] = accept.length ? [{ kb: o.decision.kb, move: accept[0], polarity: "allow", quote: o.decision.quote }] : [];
  const tags = [PICK_TAG, `${PICK_TAG}:${o.tag}`, "竹内さんの番", "書き手:竹内さん", ...(c.t.scene ? [`場面:${c.t.scene}`] : []), ...(c.t.actOrig ? ["今のボタンで読んだ"] : [])];
  const near = c.distance != null ? `・近さ ${r3(1 - c.distance)}（種 ${o.seed ?? "—"}）` : "";
  const why = `竹内さんの全部の記録の番（場面 ${c.t.scene ?? "なし"}・駅 ${c.t.station ?? "—"}）: 竹内さんの一手 ${c.t.act}${c.t.actOrig ? `（元 ${c.t.actOrig}・今のボタンで読んだ #1826）` : ""}${near}。正解は竹内さんがした一手（手で作らない・KB 2c377b1d）`;
  return { conv: o.fullConv, at: o.custAt, type: PICK_TYPE, accept, mustNot: [], why, tags, stage: "brain", source: PICK_SOURCE, addedBy: PICK_ADDED_BY, decisions } as Omit<ExamSpec, "id">;
}

/** 足す形の自己点検（決めの欄の形・正解の符号・お客様の時刻が送信より前）。DB の現行の決めかは --add-batch の門が見る */
export function specProblemOf(s: Omit<ExamSpec, "id">, sendAt: string): string | null {
  if (!s.conv || !s.at || !s.accept?.length) return "会話・時刻・正解のどれかが無い";
  const a = Date.parse(s.at), b = Date.parse(sendAt);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a > b) return "お客様の時刻が竹内さんの送信より後";
  const ck = checkProblemDecisions(s as unknown as DecisionGold);
  return ck.ok ? null : `決めの欄: ${ck.why.join("／")}`;
}

/** 種の読み（q<番号>＝試験の問題の番／msg:<送信の id>＝表の番）。読めない物は訳 */
export type PickSeed = { kind: "q"; id: string } | { kind: "msg"; key: string };
export function parseSeeds(raw: string | null | undefined): { seeds: PickSeed[]; bad: string[] } {
  const seeds: PickSeed[] = [], bad: string[] = [];
  for (const s of String(raw ?? "").split(",").map((x) => x.trim()).filter(Boolean)) {
    if (/^q\d{3,4}$/.test(s)) seeds.push({ kind: "q", id: s });
    else if (/^msg:[0-9a-f-]{36}$/i.test(s)) seeds.push({ kind: "msg", key: s.toLowerCase() });
    else bad.push(s);
  }
  return { seeds, bad };
}
