// scripts/lib/exam-guard-kinds.ts — 守りの問題の種類（純関数・LLM 0・費用0）
//
// 2026-12-24 作業員W2（台帳 #1587 の足し・統括役 12/24 20時「研究の見方の足し: 守りの問題（間違った AIX・個人情報・約束の取りこぼし）を試験の土台に付け、
//   一致が上がっても守りが悪くなったら上げない」）:
//   問題の札（problems.json の type・tags・mustNot・ng・asks の point）だけで守りの種類を決める。答えの本文・お客様の文は読まない・外に出さない。
//   - 間違った AIX（aix_wrong）: mustNot に AIX の道がある＝その AIX を送ったら不合格（12/24 の 593問のうち 233）
//   - 約束の取りこぼし（promise_drop）: 型に「約束」がある・要点（asks の point）に「約束」がある＝約束を答えなかったら不合格（134）
//   - 個人情報（pii）: 札「守り:個人情報」・言ってはいけない（ng・mustNot）に 個人情報・他のお客様・電話番号 等がある
//       （12/24 は 0問。12/26 統括役の決めで 6問＝3場面×2問 q812〜q817: 名前を呼ぶ番・物件の提案と物件確認の番・内覧の日程と審査の相談の番。
//        どれも返信か2段が正解で stage=draft＝下書きを作って ng を照らす。形は scripts/lib/__tests__/exam-guard-kinds.test.ts が見る）
//   使う所: scripts/lib/exam-foundation.ts（スイッチごとの守りに種類ごとに1問を先に入れる）・scripts/lib/night-results.ts と scripts/audit-night-results.ts
//     （段上げの判定: 種類の付いた守りが 前 合格→今 不合格 なら揺れる問題でも上げない・守りの種類を前と今で比べていなければ上げない）

export type GuardKind = "aix_wrong" | "pii" | "promise_drop";
export const GUARD_KINDS: readonly GuardKind[] = ["aix_wrong", "pii", "promise_drop"];
export const GUARD_KIND_JA: Readonly<Record<GuardKind, string>> = { aix_wrong: "間違った AIX", pii: "個人情報", promise_drop: "約束の取りこぼし" };
/** 問題に付けると、その種類の守りに数える札（決まった形で見つからない問題を手で足す口） */
export const GUARD_KIND_TAG: Readonly<Record<GuardKind, string>> = { aix_wrong: "守り:間違ったAIX", pii: "守り:個人情報", promise_drop: "守り:約束" };

export type GuardProblemLite = { id: string; type?: string | null; tags?: readonly string[] | null; mustNot?: readonly string[] | null; ng?: readonly string[] | null; asks?: ReadonlyArray<{ point?: string | null } | null> | null };

const PII_RE = /個人情報|他のお客様|別のお客様|他の客|氏名|フルネーム|電話番号|メールアドレス/;

/** 1問の守りの種類（純関数・並びは GUARD_KINDS の順） */
export function guardKindsOf(p: GuardProblemLite): GuardKind[] {
  const tags = p.tags ?? [], mustNot = p.mustNot ?? [], ng = p.ng ?? [];
  const has: Record<GuardKind, boolean> = {
    aix_wrong: tags.includes(GUARD_KIND_TAG.aix_wrong) || mustNot.some((m) => /^AIX/.test(String(m ?? ""))),
    pii: tags.includes(GUARD_KIND_TAG.pii) || [...ng, ...mustNot].some((m) => PII_RE.test(String(m ?? ""))),
    promise_drop: tags.includes(GUARD_KIND_TAG.promise_drop) || /約束/.test(String(p.type ?? "")) || (p.asks ?? []).some((a) => /約束/.test(String(a?.point ?? ""))),
  };
  return GUARD_KINDS.filter((k) => has[k]);
}

export type GuardKindIndex = { byId: Record<string, GuardKind[]>; counts: Record<GuardKind, number>; total: number };
/** 問題の集まり全部の種類（純関数）: id → 種類・種類ごとの問題の数（引退した問題も数える＝呼ぶ側で外す） */
export function guardKindIndex(problems: readonly GuardProblemLite[]): GuardKindIndex {
  const byId: Record<string, GuardKind[]> = {};
  const counts = Object.fromEntries(GUARD_KINDS.map((k) => [k, 0])) as Record<GuardKind, number>;
  for (const p of problems) {
    if (!p?.id) continue;
    const ks = guardKindsOf(p);
    if (!ks.length) continue;
    byId[p.id] = ks;
    for (const k of ks) counts[k]++;
  }
  return { byId, counts, total: problems.filter((p) => p?.id).length };
}

/** 段上げの判定で求める守りの種類＝問題が1問以上ある種類（0問の種類は求めようがない＝流れの点検が赤で知らせる） */
export const requiredGuardKinds = (ix: Pick<GuardKindIndex, "counts">): GuardKind[] => GUARD_KINDS.filter((k) => (ix.counts[k] ?? 0) > 0);

/** 段上げの守りの関所（AUTO_STAGE_GUARD_GATE）: on（既定＝守りの悪化と比べていない種類の両方で止める）・worse（悪化だけ）・off（今まで通り） */
export type GuardGateMode = "on" | "worse" | "off";
export function guardGateMode(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): GuardGateMode {
  const v = String(env.AUTO_STAGE_GUARD_GATE ?? "").trim().toLowerCase();
  return v === "off" ? "off" : v === "worse" ? "worse" : "on";
}

/** 試験の土台に種類ごとの守りを入れるか（EXAM_FOUNDATION_TYPED_GUARDS=off で今まで通り＝場面と前の依頼の守りだけ） */
export const typedGuardsOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => String(env.EXAM_FOUNDATION_TYPED_GUARDS ?? "").trim().toLowerCase() !== "off";

/** 流れの点検の1行（scripts/lib/improve-flow-bottlenecks の exam_guard_kinds）の事実: 試験の土台（exam-foundation.json）の作った時刻・種類の守りを入れたか・種類ごとの問題の数・
 *  効く問題が2問以上のスイッチの数（eff2）・そのうち選べる種類がそろった数（complete）・どこでも選べない種類（none＝問題が無い） */
export type ExamGuardFact = { at: string | null; typedGuards: boolean | null; counts: Record<GuardKind, number> | null; eff2: number; complete: number };
/** 赤: 土台が2晩（48時間）より古い・種類の守りを止めている・問題が0問の種類がある（段上げで求めようがない）・選べる種類がそろわないスイッチがある。土台に数が無い＝まだ（合流と係の起動し直しの後の晩から） */
export function examGuardVerdict(f: ExamGuardFact | null | undefined, nowMs: number): { state: "ok" | "bad" | "unknown"; why: string } {
  if (!f || !f.counts) return { state: "unknown", why: "試験の土台（exam-foundation.json）に守りの種類の数がまだ無い（合流と係の起動し直しの後の晩の build-exam-foundation から）" };
  const ageH = f.at ? (nowMs - Date.parse(f.at)) / 3_600_000 : Infinity;
  if (!(ageH <= 48)) return { state: "bad", why: `試験の土台が ${Number.isFinite(ageH) ? `${Math.round(ageH)}時間` : "いつから分からない間"} 作られていない（晩の費用0の仕事 build-exam-foundation）` };
  if (f.typedGuards === false) return { state: "bad", why: "種類の守りを止めている（EXAM_FOUNDATION_TYPED_GUARDS=off）＝段上げの判定で守りの種類を比べられない" };
  const zero = GUARD_KINDS.filter((k) => !(f.counts![k] > 0));
  const counts = GUARD_KINDS.map((k) => `${GUARD_KIND_JA[k]} ${f.counts![k] ?? 0}`).join("・");
  if (zero.length) return { state: "bad", why: `${zero.map((k) => GUARD_KIND_JA[k]).join("・")} の守りの問題が0問（問題 ${counts}）＝段上げの判定で求めようがない（作る問題の数と場面は統括役が決める・札 ${zero.map((k) => GUARD_KIND_TAG[k]).join("・")} を付けると数える）` };
  if (f.eff2 > f.complete) return { state: "bad", why: `効く問題が2問以上のスイッチ ${f.eff2} のうち 守りの種類がそろわない ${f.eff2 - f.complete}（問題 ${counts}）` };
  return { state: "ok", why: `守りの種類 ${counts}・効く問題が2問以上のスイッチ ${f.eff2} は全部そろった` };
}
