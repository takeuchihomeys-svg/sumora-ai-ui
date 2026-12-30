// scripts/lib/exam-owner-standard.ts — 夜の判定で「竹内さんの基準の問題」だけを良くなった・悪くなったに数える読み口（純関数・LLM なし・DB なし）
//
// 2026-12-24 作業員W2（台帳 #1640・竹内さんの決め c6366918「止める理由にしない（おすすめ）」・KB 2cea51db・統括役 12/24 21時45分）:
//   第2の竹内で正解を作り直すまで、従業員の番と書き手の分からない番の問題は、夜の判定（audit-night-results・自動の段上げ）で
//   良くなった・悪くなったの数に入れない（参考として並べて出す）。止めるかは竹内さん本人の番の問題と本番の見張り（最初の段・悪ければ半分ずつ戻す・7baf1335）で決める。
//   正解が竹内さんの決め（KB）に合わせて直された問題（例 q777 → ba80c252）は、番の書き手が従業員でも竹内さんの基準に数える。
//   札の無い問題・中身の印が合わない問題は今まで通り数える（札が付くまでの安全側）。
//   読む物: W1 の scripts/brain-exam/writer-labels.json（版 2 の answerFrom＝正解の元: takeuchi_send／owner_decision／employee_send／unknown・W1 が毎晩作る）。
//   札の印（hash）は W1 の scripts/lib/exam-writer-labels.ts の problemHash と同じ式（ここで import しないのは、W1 の枝の合流の前でも動くため・式が割れたら試験が止める）。
import { createHash } from "node:crypto";

/** owner＝竹内さんの基準に数える／ref＝参考（従業員の送信・分からない）／none＝札が無い・印が合わない・正解の元が無い（今まで通り数える） */
export type OwnerStd = "owner" | "ref" | "none";
export const OWNER_STANDARD_KB = "2cea51db";
/** 竹内さんの基準に数える正解の元（W1 の OWNER_STANDARD_FROM と同じ） */
export const OWNER_FROM: ReadonlySet<string> = new Set(["takeuchi_send", "owner_decision"]);
/** 参考に回す正解の元 */
export const REF_FROM: ReadonlySet<string> = new Set(["employee_send", "unknown"]);
export const ANSWER_FROM_JA: Readonly<Record<string, string>> = { takeuchi_send: "竹内さんの送信", owner_decision: "竹内さんの決め", employee_send: "従業員の送信", unknown: "分からない" };

/** W1 の problemHash と同じ式（試験の鎖の中身の印: builtAt のある行は builtAt・staffDelayMin と問題の中身でない欄を外す・sha256 の頭12字） */
export function writerLabelHash(p: unknown): string {
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  if (p && typeof p === "object" && !Array.isArray(p) && "builtAt" in (p as Record<string, unknown>)) {
    const rest = { ...(p as Record<string, unknown>) }; delete rest.builtAt; delete rest.staffDelayMin;
    // 2026-12-26 W2（台帳 #1887）: W1 の problemHash が 12/25 #1708 から外す作戦の欄・12/26 #1835 の考えの欄・#1887 の試す決めの欄をここでも外す。
    //   ここは builtAt と staffDelayMin だけで、試験の見本（欄の無い問題）では同じ値＝割れに気づかなかった。札を付け直した晩から作戦の欄のある問題（今 6問・毎晩の写しの後は 420問）・
    //   考えの欄を写した問題（68問）が「印違い＝数えない」に落ちるところだった（12/26 exam-night の問題集と札の表で読むだけで数えた）。欄の名は scripts/lib/problem-field-reach.ts の MIRROR_FIELDS と THOUGHTS_FIELD（そろいは試験）
    delete rest.decisions; delete rest.strategy; delete rest.station; delete rest.aimStation; delete rest.nextMoves; delete rest.outcome; delete rest.thoughts;
    return sha(JSON.stringify(rest)).slice(0, 12);
  }
  return sha(JSON.stringify(p)).slice(0, 12);
}

type LabelLite = { hash?: unknown; how?: unknown; writer?: unknown; answerFrom?: unknown };
export type OwnerStdIndex = {
  readable: boolean; version: number | null; builtAt: string | null;
  of: (id: string) => OwnerStd;
  counts: { owner: number; ref: number; none: number; noLabel: number; stale: number; noFrom: number; byFrom: Record<string, number> };
};

/** 札の表と今の問題（problems.json の行）から、問題ごとの数え方を決める。表が読めない時は全部 none（今まで通り） */
export function ownerStandardIndex(file: unknown, problems: ReadonlyArray<{ id: string } & Record<string, unknown>>): OwnerStdIndex {
  const counts = { owner: 0, ref: 0, none: 0, noLabel: 0, stale: 0, noFrom: 0, byFrom: {} as Record<string, number> };
  const f = file && typeof file === "object" ? (file as { labels?: unknown; version?: unknown; builtAt?: unknown }) : null;
  const labels = f && f.labels && typeof f.labels === "object" ? (f.labels as Record<string, LabelLite>) : null;
  const by = new Map<string, OwnerStd>();
  if (!labels) return { readable: false, version: null, builtAt: null, of: () => "none", counts };
  for (const p of problems) {
    if (!p || typeof p.id !== "string") continue;
    const l = labels[p.id];
    let v: OwnerStd = "none";
    if (!l || l.how === "lookup_failed") counts.noLabel++;
    else if (l.hash !== writerLabelHash(p)) counts.stale++;
    else if (typeof l.answerFrom === "string" && OWNER_FROM.has(l.answerFrom)) v = "owner";
    else if (typeof l.answerFrom === "string" && REF_FROM.has(l.answerFrom)) v = "ref";
    else counts.noFrom++;
    if (v !== "none" && typeof l?.answerFrom === "string") counts.byFrom[l.answerFrom] = (counts.byFrom[l.answerFrom] ?? 0) + 1;
    counts[v]++;
    by.set(p.id, v);
  }
  return {
    readable: true, version: typeof f!.version === "number" ? (f!.version as number) : null, builtAt: typeof f!.builtAt === "string" ? (f!.builtAt as string) : null,
    of: (id: string) => by.get(id) ?? "none", counts,
  };
}

/**
 * 2026-12-30 W2（#1649 の子・統括役 12/30 18時台「st2 の作り直しの的は、答えの元が employee_send・unknown の 157問にそろえてください。竹内さんの決めが元の 52問は外します」）:
 *   第2の竹内（scripts/st2-move-predict.ts）で一手を作り直す的は、ここの印の ref（正解の元＝従業員の送信・分からない）だけ。
 *   竹内さんの決めが元の正解（owner・書き手が従業員でも）は竹内さんの基準に数える（c6366918・12/24 21:45）＝予想で上書きしない。
 *   札が無い・印が違う・正解の元が無い（none）も作り直さない（どちらの元か分からない）。
 *   金（書き手 takeuchi）は今まで通り先に分ける（物差しを動かさない・竹内さんの決めが元の 9問も金のまま）。
 *   止める口は持たない: AUTO_STAGE_OWNER_STANDARD は夜の判定の数え方の口。off で的を書き手に戻すと、決めの正解を予想で上書きする
 */
export type RebuildRole = "gold" | "target" | "owner_decision" | "no_from";
export const REBUILD_SKIP_JA: Readonly<Record<"owner_decision" | "no_from", string>> = {
  owner_decision: "正解の元が竹内さんの決め（竹内さんの基準に数える・作り直さない）",
  no_from: "正解の元が分からない（札なし・印が違う・正解の元なし＝作り直さない）",
};
export function rebuildRoleOf(writer: string, std: OwnerStd): RebuildRole {
  if (writer === "takeuchi") return "gold";
  if (std === "ref") return "target";
  return std === "owner" ? "owner_decision" : "no_from";
}

/** AUTO_STAGE_OWNER_STANDARD（既定 on・off で今まで通り全部の問題を数える） */
export function ownerStandardOn(env: Record<string, string | undefined> = process.env): boolean {
  return String(env.AUTO_STAGE_OWNER_STANDARD ?? "").trim().toLowerCase() !== "off";
}

/** 夜の判定の頭の1行（id は KB の頭8字・問題は数だけ） */
export function ownerStandardLine(ix: OwnerStdIndex | null, on: boolean, refGroups: { worse: number; effect: number; guardWorse: number; groups: number }): string {
  const head = `竹内さんの基準（${OWNER_STANDARD_KB}・c6366918「止める理由にしない」・AUTO_STAGE_OWNER_STANDARD=${on ? "on" : "off"}）`;
  if (!on) return `  ${head}: 止めている＝全部の問題を今まで通り数える`;
  if (!ix || !ix.readable) return `  ${head}: 書き手の札 writer-labels.json が無い・読めない＝全部の問題を今まで通り数える（W1 の毎晩の札が出来た晩から効く）`;
  const c = ix.counts;
  const from = Object.entries(c.byFrom).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${ANSWER_FROM_JA[k] ?? k} ${n}`).join("・");
  return `  ${head}: 数える ${c.owner}・参考（従業員・分からない） ${c.ref}・今まで通り ${c.none}（札なし ${c.noLabel}・印が違う ${c.stale}・正解の元なし ${c.noFrom}）｜正解の元 ${from || "—"}｜参考に回した 悪化 ${refGroups.worse}・効き ${refGroups.effect}・守りの悪化 ${refGroups.guardWorse}（${refGroups.groups}組）`
    + `${ix.builtAt ? `｜札 ${ix.builtAt.slice(0, 16)}` : ""}${ix.version != null && ix.version < 2 ? "｜札が版1（正解の元なし）＝今まで通り" : ""}`;
}
