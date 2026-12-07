// scripts/lib/handoff-drafts.ts — 統括役の「渡し」の記録（handoffs.jsonl の1行）と、弱い所の上位から作業員ごとの渡しの文の下書き（作業員L・2026-12-01・純関数・LLM なし・DB なし）
//   統括役の頼み（12/01）: ①渡した頼みを handoffs.jsonl に1行足す ②朝の自己改善の後に gap-intake.json の弱さ×数の並びの上位から、作業員ごとに1通ずつ下書き
//   （台帳・設計知見・渡し済みの頼みと照らして二重を除く・統括役が読んでから送る＝送らない）。
import type { Gap } from "./gap-types";
import { gapDomainOf, handoffTitlesOf, type HandoffLine } from "./gap-intake";

/** handoffs.jsonl の1行（at は JST の ISO・題は1行・200字まで） */
export function handoffLineOf(o: { to: string; title: string; nowMs?: number }): string {
  const to = o.to.trim(), title = o.title.replace(/\s+/g, " ").trim().slice(0, 200);
  if (!to || !title) throw new Error("--to と --title が要る");
  const at = new Date((o.nowMs ?? Date.now()) + 9 * 3_600_000).toISOString().replace(/\.\d{3}Z$/, "+09:00");
  const line: HandoffLine = { at, to, title };
  return JSON.stringify(line);
}

/** 分野 → 受け持ちの作業員（仮・統括役が直す）。土台の id が分かる穴は土台の表の持ち主を先に使う */
//   2026-12-01 統括役の決め: 作業員は4人（A・L・C＝試験の問題係・D＝関係の地図のつなぎ）。関係の地図の穴は土台の持ち主より先に D
export const DOMAIN_OWNER_PROVISIONAL: Readonly<Record<string, string>> = {
  条件の読み取りの地図: "作業員D", // 2026-12-02 作業員D（物件出しの条件の段・統括役の頼み）
  返信: "作業員L", AIX: "作業員A", 統括: "作業員A", 連鎖: "作業員L", 書き手: "作業員A", 関係の地図: "作業員D", 費用: "作業員A",
  // 2026-12-01: 輪の表の7分野（統括役の頼み）
  見積: "作業員A", 内覧: "作業員A", 物件出し: "作業員A", 学び: "作業員L", 本番の健康: "作業員L", 設計知見: "作業員L", 竹内さんへの質問: "作業員D", 申込までの地図: "作業員A", 道具の地図: "作業員L", 自動返信の地図: "作業員A" /* 2026-12-02 統括役の決め（作ったのは A） */, AIXの連携の地図: "作業員A",
  // 2026-12-02 作業員L 2代目（統括役の頼み・4つの LINE の地図を輪の表に）
  返信の組み立ての地図: "作業員A", 頼み事の地図: "作業員D", 物件の地図: "作業員C", 時間の地図: "作業員L", 条件の連携の地図: "作業員L" /* 2026-12-02 見張りは L2・段の中身は D・A・Cursor */,
};
/** 土台の表の持ち主より先に決める分野（受け持ちの係がいる分野） */
export const DOMAIN_OWNER_FIRST: ReadonlySet<string> = new Set(["関係の地図"]);
/** 試験の問題の無い穴（実物の番はある＝試験の問題の候補）を問題にする係 */
export const EXAM_PROBLEM_OWNER = "作業員C";
export function ownerOfGap(g: Pick<Gap, "source" | "foundation" | "what" | "scene" | "station" | "cause">, foundationOwner: ReadonlyMap<string, string>): string | null {
  const d = gapDomainOf(g);
  if (d && DOMAIN_OWNER_FIRST.has(d)) return DOMAIN_OWNER_PROVISIONAL[d] ?? null;
  if (g.foundation && foundationOwner.has(g.foundation)) return foundationOwner.get(g.foundation)!;
  return d ? DOMAIN_OWNER_PROVISIONAL[d] ?? null : null;
}
const norm = (s: string) => s.replace(/[\s　・、。（）()「」:：]/g, "").toLowerCase();
/** 二重か（台帳の開いた行の題・設計知見の題・渡し済みの頼みの題に、穴の名前が入っている） */
export function duplicateOf(g: Pick<Gap, "what" | "ledgerId">, o: { ledgerTitles: readonly string[]; kbTitles: readonly string[]; handoffTitles: readonly string[] }): string | null {
  if (g.ledgerId) return `台帳 #${g.ledgerId}`;
  const w = norm(g.what);
  if (w.length < 6) return null;
  const hit = (xs: readonly string[]) => xs.find((x) => norm(x).includes(w));
  const l = hit(o.ledgerTitles); if (l) return `台帳「${l.slice(0, 40)}」`;
  const h = hit(o.handoffTitles); if (h) return `渡し済み「${h.slice(0, 40)}」`;
  const k = hit(o.kbTitles); if (k) return `設計知見「${k.slice(0, 40)}」`;
  return null;
}
export type HandoffDraft = { to: string; key: string; domain: string | null; title: string; text: string };
/** 弱さ×数の並び（gap-intake.json の gaps の順）の上から、作業員ごとに1通（二重を除く）。細分化の案の有無は subdivided の鍵 */
export function handoffDraftsOf(gaps: readonly Gap[], o: { foundationOwner: ReadonlyMap<string, string>; ledgerTitles: readonly string[]; kbTitles: readonly string[]; handoffTitles: readonly string[]; subdivided?: ReadonlySet<string>; weakOf?: (domain: string | null) => number; maxPerOwner?: number }): { drafts: HandoffDraft[]; skipped: Array<{ key: string; why: string }> } {
  const per = o.maxPerOwner ?? 1;
  const count = new Map<string, number>();
  const drafts: HandoffDraft[] = [], skipped: Array<{ key: string; why: string }> = [];
  for (const g of gaps) {
    const to = ownerOfGap(g, o.foundationOwner);
    if (!to) { skipped.push({ key: g.key, why: "受け持ちが決まらない（分野も土台も分からない）" }); continue; }
    if ((count.get(to) ?? 0) >= per) continue;
    const dup = duplicateOf(g, o);
    if (dup) { skipped.push({ key: g.key, why: `二重: ${dup}` }); continue; }
    const domain = gapDomainOf(g);
    const convs = [...new Set([...(g.convs ?? []), ...(g.samples ?? []).map((s) => s.conv)])].map((c) => c.slice(0, 8)).slice(0, 5);
    const weak = o.weakOf ? Math.round(o.weakOf(domain) * 100) / 100 : null;
    const title = `${domain ?? "分野なし"}の穴: ${g.what}`.slice(0, 120);
    const text = [
      `統括役より（下書き・弱さ×数の上位から・${to}へ）: ${title}`,
      `- 何が: ${g.what}（${g.count}・見つけ口 ${g.source}・原因の型 ${g.cause}${g.scene ? `・場面 ${g.scene}` : ""}${g.station ? `・駅 ${g.station}` : ""}${g.foundation ? `・土台 ${g.foundation}` : ""}）`,
      `- なぜ今: ${domain ?? "分野なし"}の分野が目標から一番遠い側${weak != null ? `（差 ${weak}）` : ""}・細分化の案 ${o.subdivided?.has(g.key) ? "あり（A の晩の置き場）" : "なし"}`,
      `- 実物: ${convs.length ? `会話 ${convs.join(",")}` : "（実物の番は無い）"}${g.examIds.length ? `・試験の問題 ${g.examIds.slice(0, 5).join(",")}` : ""}`,
      `- 頼み: ①実物を1通持ってきて出所を追う ②足りない葉まで細分化（7割で決まる組か） ③直しは既定 off・材料の印つき ④効く問題と守りの問題を選んで、夜の試験の組の案まで`,
      `- 重ねない確かめ: 台帳・設計知見・渡し済みの頼みに同じ名前は無かった（穴の鍵 ${g.key.slice(0, 60)}）`,
      `- 送ったら: npx tsx scripts/handoff-log.ts --to=${to} --title="${title}"`,
    ].join("\n");
    drafts.push({ to, key: g.key, domain, title, text });
    count.set(to, (count.get(to) ?? 0) + 1);
  }
  // 2026-12-01 統括役の決め: 試験の問題が無い穴（実物の番はある）の上から、作業員C（試験の問題係）に1通（受け持ちの作業員への下書きとは別）
  for (const g of gaps) {
    if ((count.get(EXAM_PROBLEM_OWNER) ?? 0) >= per) break;
    if (g.examIds.length) continue;
    const convs = [...new Set([...(g.samples ?? []).map((s) => s.conv), ...(g.convs ?? [])])].map((c) => c.slice(0, 8)).slice(0, 5);
    if (!convs.length) continue;
    const dup = duplicateOf({ what: `試験の問題 ${g.what}`, ledgerId: null }, o) ?? duplicateOf({ what: g.what, ledgerId: null }, { ledgerTitles: [], kbTitles: [], handoffTitles: o.handoffTitles.filter((h) => h.includes(EXAM_PROBLEM_OWNER)) });
    if (dup) { skipped.push({ key: g.key, why: `二重（試験の問題）: ${dup}` }); continue; }
    const domain = gapDomainOf(g);
    const title = `試験の問題を作る: ${g.what}`.slice(0, 120);
    const text = [
      `統括役より（下書き・弱さ×数の上位で試験の問題が無い穴・${EXAM_PROBLEM_OWNER}へ）: ${title}`,
      `- 穴: ${g.what}（${g.count}・${domain ?? "分野なし"}・見つけ口 ${g.source}${g.scene ? `・場面 ${g.scene}` : ""}）`,
      `- 実物の番（会話の頭8字）: ${convs.join(",")}（gap-intake の試験の問題の候補）`,
      `- 頼み: ①申込の書類の手前で切って伏せた問題にする（brain-exam-add）②効く問題と、同じ場面の守りの問題を選ぶ ③辞書（build-exam-dictionary）に載ったかを確かめる`,
      `- 送ったら: npx tsx scripts/handoff-log.ts --to=${EXAM_PROBLEM_OWNER} --title="${title}"`,
    ].join("\n");
    drafts.push({ to: EXAM_PROBLEM_OWNER, key: g.key, domain, title, text });
    count.set(EXAM_PROBLEM_OWNER, (count.get(EXAM_PROBLEM_OWNER) ?? 0) + 1);
  }
  return { drafts, skipped };
}
export { handoffTitlesOf };
