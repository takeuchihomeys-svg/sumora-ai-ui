// scripts/lib/st2-send-gate.ts — 第2の竹内の台本が LLM に送る前の、送り先ごとの関所（台帳 #1639・純関数・LLM 0・DB 0・本文は返さない）
//
// 2027-01-01 作業員W2（統括役 01/01 02:4x の答え「送り先ごとの関所は OK です。ただし DeepSeek に送る第2の竹内の回は、関所が入るまで1回も回さないでください
//   （flash の1晩目も含みます）。1. 関所は ③ の中だけでなく、第2の竹内の台本が LLM を呼ぶ共通の1か所に置いてください。送り先が DeepSeek の時は、
//   審査の事情の番と、伏せた後に残る個人の値を外します。どの台本からも、関所を通らずに DeepSeek へ行けない形にしてください。
//   2. 試験を書いてください。審査の事情の言葉を入れた番が DeepSeek 行きの材料から消える事と、OpenAI 行きでは決まりどおりの扱いになる事を見ます。
//   壊す試しで、関所を外したら試験が落ちる事も確かめてください。」）
//
//   詰まり（私の読み）: scripts/st2-move-predict.ts は callDeepSeekRead を直に呼んでいた。審査の事情の網は llm-alt の包み（Claude の呼び出しを別の雲に回す口）にだけあり、
//     callDeepSeek／callDeepSeekRead には無い。申込の書類の印（piiReason）と maskPII だけでは、審査の事情の打ち明け（夜の仕事・借金・外国籍 等）の番も手本も DeepSeek に出る形だった。
//
//   理解の書面（CLAUDE.md 8）:
//   ① 形: 送る手の前の分かれ道（共通の口 scripts/lib/st2-llm.ts の中で呼ぶ）。
//      - 番ごと: [出せない訳がある → 外す（この番＝呼ばない／手本＝その手本だけ抜く）] ／ [無い → 次へ]
//      - 最後に送る文そのもの（system と user）をもう一度見る: [当たる → 呼ばない] ／ [当たらない → 送る]
//   ② 前提: 前＝問題は buildProblem が伏せて申込の書類の手前で切った物。台本の mask（maskPII）を同じ物で使う。後＝送り先の道（DeepSeek＝callDeepSeekRead・OpenAI＝③）。
//      例外: 送り先の分からないモデル＝止める（黙って送らない）／手本が全部外れた＝呼ばない／答え（accept・staffText）は送らないので見ない
//   ③ 入れ物: 外した数は訳つきで返す（台本が1行で出す）。新しい欄・DB の列・スイッチは要らない（試験の台本の中だけ・本番の道は変えない）
//   ④ 言い直し（私の言い直し）: DeepSeek に行く時は、審査の事情の網に当たる番（場面・条件の欄・台帳）と、伏せた後に個人の値が残る番を、この番からも手本からも外す。
//      OpenAI に行く時は、竹内さんの答え 2415b490（KB 7149d0c6「回全体が OpenAI の試験では、審査の事情を含む材料も OpenAI に送ってよい」）どおり審査の事情は外さない。
//      個人の値が残る番と申込の書類の番は、送り先によらず外す（memory/test_protocol_brain.md の「伏せる」・作る所の problemPiiLeft と同じ）
//
//   網は作る所と同じ口を使う:
//     - 審査の事情: full-record-solve-screen.solveScreeningSkipOf ＋ screening-static-texts.screeningSignalOfMaterial（こちらの決まった文を外した後の網）
//     - 個人の値と申込の書類: test-pii-guard.applicationMaterialReason（1通ずつ・台本の mask を通した後の文。中の値の網 piiValueSignal は
//       realmiss-table.problemPiiLeft と同じ物。名前の照らし合わせは、問題に名前が無いのでしない＝名前は作る所の problemPiiLeft が見る）
//     - 送る文の全体: piiValueSignal と screeningSignalOfMaterial
//   網の口は差し替えさせない（呼ぶ側が網を空にできないように、ここで直に読む）
import { solveScreeningSkipOf, type SolveScreenIn } from "./full-record-solve-screen";
import { screeningSignalOfMaterial } from "../../app/lib/screening-static-texts";
import { applicationMaterialReason, piiValueSignal } from "../../app/lib/test-pii-guard";

export const ST2_GATE_VERSION = "st2-send-gate@1";
export type St2Provider = "deepseek" | "openai";
/** 送り先の名前（画面の1行に出す） */
export const ST2_PROVIDER_JA: Readonly<Record<St2Provider, string>> = { deepseek: "DeepSeek", openai: "OpenAI" };
/** 送り先の全部（見込みを送り先ごとに並べる時の順） */
export const ST2_PROVIDERS: readonly St2Provider[] = ["deepseek", "openai"];

/** モデルの名前から送り先を決める（分からない名前＝null＝送らない） */
export function st2ProviderOf(model: string | null | undefined): St2Provider | null {
  const m = String(model ?? "").trim().toLowerCase();
  if (/^deepseek-[a-z0-9][a-z0-9.-]*$/.test(m)) return "deepseek";
  if (/^gpt-[a-z0-9][a-z0-9.-]*$/.test(m)) return "openai";
  return null;
}

/** 関所が見る番の形（試験の問題・取っておいた番。St2Problem はこの形に入る） */
export type St2GateTurn = SolveScreenIn & { at?: string | null };
export type St2GateMask = (s: string) => string;

/** 外した訳の頭（数える時はこの頭で束ねる） */
export const ST2_GATE_WHY = {
  app: "申込の書類",
  pii: "個人の値",
  screen: "審査の事情",
  textPii: "送る文に個人の値",
  textScreen: "送る文に審査の事情",
  noEx: "手本が全部外れた",
} as const;

/** 伏せの印（maskExamText のメールの置き換え）は個人の値ではない */
const MASK_EMAIL = "yuma@example.com";
const unmaskToken = (s: string) => s.split(MASK_EMAIL).join("（メール）");

/**
 * この番を送り先に出せない訳（出せる＝null）。
 * 見るのは送る欄だけ: 場面の会話・お客様の今の文・条件の欄・台帳。答え（accept・mustNot・staffText）は送らないので見ない。
 *   ① 伏せた後に残る個人の値と申込の書類（場面の通とお客様の今の文を1通ずつ・台本の mask を通した後・送り先によらない）
 *      値（携帯の番号・生年月日・メール・記入済みの申込フォーム）＝「個人の値」・書類（本人確認書類・申込フォームの欄・年収の値 等）＝「申込の書類」
 *   ② 審査の事情（DeepSeek の時だけ。OpenAI は竹内さんの答え 2415b490 で送ってよい）
 */
export function st2TurnBlockReason(p: St2GateTurn, to: St2Provider, mask: St2GateMask): string | null {
  const texts = [...(p.context ?? []).map((m) => String(m?.t ?? "")), String(p.customer ?? "")];
  for (const raw of texts) {
    if (!raw.trim()) continue;
    const t = unmaskToken(mask(raw));
    const r = applicationMaterialReason(t);
    if (r) return r === piiValueSignal(t) ? `${ST2_GATE_WHY.pii}（${r}）` : `${ST2_GATE_WHY.app}（${r}）`;
  }
  if (to === "deepseek") {
    const s = solveScreeningSkipOf(p, screeningSignalOfMaterial);
    if (s) return s;
  }
  return null;
}

/** 送る文そのもの（system・user のどちらか1つ）を送り先に出せない訳（出せる＝null）。番の関所の後ろの、最後の見張り */
export function st2TextBlockReason(text: string, to: St2Provider): string | null {
  const t = unmaskToken(String(text ?? ""));
  const pv = piiValueSignal(t);
  if (pv) return `${ST2_GATE_WHY.textPii}（${pv}）`;
  if (to === "deepseek") {
    const s = screeningSignalOfMaterial(t);
    if (s) return `${ST2_GATE_WHY.textScreen}（${s.category}）`;
  }
  return null;
}

export type St2GateDrop = { id: string; role: "この番" | "手本"; why: string };
export type St2GateJobOut<P> =
  | { send: true; p: P; ex: P[]; dropped: St2GateDrop[] }
  | { send: false; why: string; dropped: St2GateDrop[] };

/** 1つの呼び出し（この番と手本）を関所に通す。この番が出せない＝呼ばない・手本は出せない物だけ抜く・手本が全部抜けた＝呼ばない */
export function gateSt2Job<P extends St2GateTurn>(job: { p: P; ex: ReadonlyArray<P> }, to: St2Provider, mask: St2GateMask): St2GateJobOut<P> {
  const w = st2TurnBlockReason(job.p, to, mask);
  if (w) return { send: false, why: w, dropped: [{ id: job.p.id, role: "この番", why: w }] };
  const dropped: St2GateDrop[] = [];
  const ex: P[] = [];
  for (const e of job.ex) {
    const r = st2TurnBlockReason(e, to, mask);
    if (r) dropped.push({ id: e.id, role: "手本", why: r });
    else ex.push(e);
  }
  if (job.ex.length > 0 && ex.length === 0) return { send: false, why: ST2_GATE_WHY.noEx, dropped };
  return { send: true, p: job.p, ex, dropped };
}

/** 手本の候補を送り先で先に絞る（手本の数を保つため。送る時の関所はもう一度見る） */
export function st2PoolFor<P extends St2GateTurn>(pool: ReadonlyArray<P>, to: St2Provider, mask: St2GateMask): { pool: P[]; dropped: St2GateDrop[] } {
  const out: P[] = [];
  const dropped: St2GateDrop[] = [];
  for (const p of pool) {
    const r = st2TurnBlockReason(p, to, mask);
    if (r) dropped.push({ id: p.id, role: "手本", why: r });
    else out.push(p);
  }
  return { pool: out, dropped };
}

/** 関所の結果1つ（st2-llm の St2Plan・St2SendOut のどちらも入る形） */
export type St2GateRec = { status: string; why?: string; dropped: ReadonlyArray<St2GateDrop> };
/** 関所の結果を数える（送った／この番を外した訳／手本から抜いた訳／手本の候補から先に抜いた訳）。null＝呼ばなかった（途中で止めた）は数えない */
export function st2GateTally(recs: ReadonlyArray<St2GateRec | null | undefined>, poolDropped: ReadonlyArray<St2GateDrop> = []): { send: number; blocked: string[]; exDropped: string[]; poolDropped: string[] } {
  const live = recs.filter((r): r is St2GateRec => !!r);
  return {
    send: live.filter((r) => r.status !== "blocked").length,
    blocked: live.flatMap((r) => (r.status === "blocked" ? [String(r.why ?? "")] : [])),
    exDropped: live.flatMap((r) => r.dropped.filter((d) => d.role === "手本").map((d) => d.why)),
    poolDropped: poolDropped.map((d) => d.why),
  };
}

/** 訳の頭（括弧の前）で束ねた数（出た順） */
export function st2WhyHeadCounts(whys: ReadonlyArray<string>): Array<[string, number]> {
  const m = new Map<string, number>();
  for (const w of whys) {
    const i = w.indexOf("（");
    const head = i > 0 ? w.slice(0, i) : w;
    m.set(head, (m.get(head) ?? 0) + 1);
  }
  return [...m];
}

/** 関所の1行（0 の時も出す＝黙って外さない） */
export function st2GateLine(to: St2Provider, o: { send: number; blocked: ReadonlyArray<string>; exDropped: ReadonlyArray<string>; poolDropped?: ReadonlyArray<string> }): string {
  const part = (xs: ReadonlyArray<string>) => {
    const c = st2WhyHeadCounts(xs);
    return `${xs.length}${c.length ? `（${c.map(([k, n]) => `${k} ${n}`).join("・")}）` : ""}`;
  };
  const rule = to === "deepseek"
    ? "審査の事情と個人の値の番を外す"
    : "審査の事情は外さない（竹内さんの答え 2415b490）・個人の値の番は外す";
  const pool = o.poolDropped ? `｜手本の候補から先に抜いた ${part(o.poolDropped)}` : "";
  return `関所（${ST2_PROVIDER_JA[to]} 行き・${ST2_GATE_VERSION}・${rule}）: 送る ${o.send}｜この番を外す ${part(o.blocked)}｜手本から抜いた ${part(o.exDropped)}${pool}`;
}
