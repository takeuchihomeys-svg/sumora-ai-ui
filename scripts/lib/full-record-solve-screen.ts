// scripts/lib/full-record-solve-screen.ts — 全部の記録の物差しを作る時の審査の事情の外し（台帳 #1835 (i)・純関数・LLM 0・DB 0・本文は返さない）
//
// 2026-12-30 作業員W2（統括役 12/30 01時台「審査の事情の外しは、DeepSeek の回だけでなく OpenAI の回にも当ててください…(ii) が決まるまでは両方で外します。
//   申込以降の会話の外しも両方で…外した数は「作れなかった」の訳つきで出してください。」・(ii) は台帳 #2097 の竹内さんの答え待ち）:
//   詰まり: 解く回（frs-<晩>・frs-oa-<晩>）の rc 1 は試験の守りが呼び出しを止めた物（審査の事情・申込以降）。審査の事情の網に当たる材料は、
//   DeepSeek の回では呼び出しの網（llm-test-harness）で止まり、OpenAI の回でも名札が書き手・ブレインでない呼び出し（aix_desk_consult 等）と
//   返信の下書き（generate-reply の deepseekBlocked → 申込以降と同じ印 → Claude → 止まる）で止まる＝答えが null・「生成に失敗」で比べに使えない。
//   理解の書面（CLAUDE.md 8）:
//   ① 形: 作る手（scripts/full-record-solve-build.ts）の中の分かれ道。作った問題（伏せた後）ごとに
//      [網に当たる材料がある → 作れなかった（訳「審査の事情（どこ・区分）」）] ／ [無い → 次の点検（伏せた後に個人の値が残るか）→ 置き場]。
//      比べの回（--copy-from）は写す元の問題ごとに同じ分かれ道（写す元が外しの前に作った晩でも、外す問題は写さない）。どちらも送り先によらない1か所
//   ② 前提: 前＝brain-exam-add.buildProblem（申込の門・申込以降の番・申込の書類の手前で切る・伏せる）。入口の番の表は申込より前（scope in）だけ＝
//      申込以降の外しは今も作る所で送り先によらず効いている（この関数は審査の事情だけを見る）。後＝problemPiiLeft（DB を1回読む）の前に置く（純関数を先に）。
//      例外: 網が消してから見る言い方（URL・物件の条件の「外国籍可」等）は当たらない／DB の文（勝ちパターン・RAG＝他の会話の事情）で止まる分は
//      作る時には見えない（流した後の止まりの数 solveBlockedOf で見る）／全部外れて 0＝今まで通り書かない
//   ③ 入れ物: 「作れなかった」の訳の一覧（tallyReasons・番の表 run-<晩>.json の skipped）は文字の訳を数える＝外す側を訳で表せる。新しい欄・DB の列は要らない
//   ④ 言い直し（私の言い直し）: 作る所で、ブレインと書き手に渡る材料（場面の文・お客様の今の文・条件の欄・試験が YUMA に写す台帳の行）が審査の事情の網に
//      当たる問題を、DeepSeek の回でも OpenAI の回でも外し、外した数を訳つきで出す。審査の事情の問題をどう解かせるか（#2097）は竹内さんの答えの後
//   網の数えは1つ: 場面の文・条件の欄は scripts/lib/exam-net-gate.materialNetHits（積む前の関所・係の関所と同じ数え）・台帳の行は同じ網の口で数える
//   ledgerNetHits（materialNetHits には入れない＝関所の数えは変えない）。網の口は呼ぶ側が渡す（作る台本は screening-static-texts.screeningSignalOfMaterial）。
//   前の回の止まり（exam-net-stops.json）は使わない＝問題の id は晩ごとに新しく、同じ晩の作り直しで別の番が同じ id になりうる
//
// 2026-12-31 作業員W2（台帳 #2097・竹内さんの答え 2415b490／KB 7149d0c6「回全体が OpenAI の試験では、審査の事情を含む材料も OpenAI に送ってよい」・
//   統括役 12/30 23時台「#2097 は (1) で作ってください」）: (ii) が決まった。回全体が OpenAI の回（--provider=openai・env はブレインも書き手も OpenAI）の作る所は外さない
//   （出口 app/lib/llm-alt-provider.ts の examScreen* が、網の4つの名札と返信の入口が審査の事情だけで付けた blocked の番を本番と同じ OpenAI のモデルへ回す）。
//   DeepSeek の回は今まで通り作る所で外す。写す比べの回（--copy-from）は写す元によらず外す（同じ問題を2つの送り先で並べる＝DeepSeek が解けない問題は並べない・
//   OpenAI の回から写す DeepSeek の比べの回も外れる）。申込以降は今まで通り作る所の門で送り先によらず外れる（統括役 12/30 01:07「申込以降は対象外」）
import { ledgerNetHits, materialNetHits, type NetProblem } from "./exam-net-gate";
import type { ScreeningSensitiveHit } from "../../app/lib/screening-sensitive";

/** 訳の頭（作れなかったの一覧で数える時の目印） */
export const SOLVE_SCREEN_REASON_HEAD = "審査の事情";
/** どこで当たったか（訳に入れる名前） */
export const SOLVE_SCREEN_WHERE = { scene: "場面", pc: "条件の欄", ledger: "台帳" } as const;
export type SolveScreenWhere = keyof typeof SOLVE_SCREEN_WHERE;
export type SolveScreenIn = NetProblem & { ledger?: Record<string, ReadonlyArray<{ row?: Record<string, unknown> | null } | null> | null> | null };
type Signal = (t: string) => ScreeningSensitiveHit | null;

/** 訳（審査の事情（場面・借金・滞納・信用） 等） */
export const solveScreenReasonOf = (where: SolveScreenWhere, category: string) => `${SOLVE_SCREEN_REASON_HEAD}（${SOLVE_SCREEN_WHERE[where]}・${category}）`;

/** 作った問題（伏せた後）が審査の事情の網に当たる時の「作れなかった」の訳（当たらない＝null）。場面 → 条件の欄 → 台帳の順で最初に当たった所 */
export function solveScreeningSkipOf(p: SolveScreenIn, signal: Signal): string | null {
  const m = materialNetHits([p], { history: null, signal })[0];
  if (m) return solveScreenReasonOf(m.where === "pc" ? "pc" : "scene", m.category);
  const l = ledgerNetHits([p], signal)[0];
  return l ? solveScreenReasonOf("ledger", l.category) : null;
}

/** 比べの回（--copy-from）: 写す問題と番の表の行を同じ id で揃えて外す（problems と items の順は保つ） */
export function solveScreenFilterOf<P extends SolveScreenIn, I extends { id: string }>(problems: readonly P[], items: readonly I[], signal: Signal): { problems: P[]; items: I[]; skipped: string[] } {
  const out = new Set<string>();
  const skipped: string[] = [];
  for (const p of problems) {
    const why = solveScreeningSkipOf(p, signal);
    if (why) { out.add(p.id); skipped.push(why); }
  }
  return { problems: problems.filter((p) => !out.has(p.id)), items: items.filter((x) => !out.has(x.id)), skipped };
}

/**
 * 外した数の1行（どこごと・区分ごと・0 の時も出す＝黙って外さない）。
 * 2026-12-31 作業員W2（#2097・竹内さんの答え 2415b490）: 回全体が OpenAI の回（--provider=openai）は作る所では外さない＝その回の数は写す比べの回で外した分だけ。
 *   DeepSeek の回は今まで通り作る所でも写す比べの回でも外す
 */
export function solveScreenLineOf(skipped: ReadonlyArray<string>, provider: "deepseek" | "openai" = "deepseek"): string {
  const mine = skipped.filter((s) => s.startsWith(`${SOLVE_SCREEN_REASON_HEAD}（`));
  const byWhere = (Object.keys(SOLVE_SCREEN_WHERE) as SolveScreenWhere[]).map((w) => [SOLVE_SCREEN_WHERE[w], mine.filter((s) => s.startsWith(`${SOLVE_SCREEN_REASON_HEAD}（${SOLVE_SCREEN_WHERE[w]}・`)).length] as const).filter(([, n]) => n > 0);
  const how = provider === "openai"
    ? "回全体が OpenAI の回は作る所では外さない（竹内さんの答え 2415b490・台帳 #2097・写す比べの回は写す元によらず外す）"
    : "DeepSeek の回は作る所でも写す比べの回でも外す（回全体が OpenAI の回は作る所では外さない・台帳 #2097）";
  return `審査の事情で外した ${mine.length}${byWhere.length ? `（${byWhere.map(([w, n]) => `${w} ${n}`).join("・")}）` : ""}＝${how}・申込以降は作る所の門（申込の門・申込以降の番）で送り先によらず外れる`;
}
