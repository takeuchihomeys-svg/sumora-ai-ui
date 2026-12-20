// scripts/lib/staff-added-phrases.ts — スタッフが毎回足す一言の型（台帳 #815・純関数・LLM なし）
// 2026-11-27 作業員L（統括役の頼み・設計知見 2ac1b4b9 竹内さんの決定 10/20「AI の下書きと実際に送った文を比べ、足した細かい一言を型で数え、省かれている所を直す」・
//   3eb5ed5b「消された言い回しと足された言い回しの両方で見る」）: 実送信にあって下書きに無い一言だけを数える（下書きにも同じ型があれば足したと数えない）。
//   型は edited-turn-miner の語の網（挨拶・締め・確認の約束・誘い）に、受け止め・名前・サポートの一言・ご査収のお礼・期日・共感 を足した物。
export type PhraseKind = "ack" | "name" | "support" | "satisa" | "deadline" | "greeting" | "close" | "empathy" | "check_promise" | "appeal";
export const PHRASE_JA: Record<PhraseKind, string> = {
  ack: "受け止め（かしこまりました・承知しました）", name: "名前の呼びかけ（〇〇さん）", support: "サポートの一言（お力に・お手伝い）",
  satisa: "ご査収のお礼", deadline: "期日の一言（本日中・明日まで 等）", greeting: "挨拶（お世話になっております）",
  close: "締め（よろしくお願い・何卒・お気軽に）", empathy: "共感（残念・嬉しい・ご不安）", check_promise: "確認の約束", appeal: "内覧・申込の誘い",
};
const N = (s: string) => String(s ?? "").normalize("NFKC");
const RE: Record<PhraseKind, RegExp> = {
  ack: /かしこまりました|承知(?:いた|致)?しました|了解(?:いた|致)?しました/,
  name: /^[^。！!\s]{1,14}(?:さん|様)(?:[、,！!]|$)/m,
  support: /サポート|お力に|お手伝い|お任せ(?:下さい|ください)|尽力/,
  satisa: /ご査収/,
  deadline: /(?:本日|明日|明後日|今週|来週|今月|週末|[0-9０-９]{1,2}日|午前|午後|夕方)(?:中|まで|迄|頃|には)/,
  greeting: /お世話になっております|はじめまして/,
  close: /よろしくお願い|何卒|お気軽に|お申し付け/,
  empathy: /残念|嬉しい|嬉しく|楽しみ|ご不安|ご心配|大変でしたね|お疲れ様/,
  check_promise: /確認(?:させて|致し|いたし|して|し(?:ご連絡|次第|て)|出来次第)|お調べ|問い合わせ/,
  appeal: /内覧|ご案内|お申込|お申し込み/,
};
/** 文の中の型（純関数） */
export function phraseKindsOf(text: string): PhraseKind[] {
  const t = N(text);
  return (Object.keys(RE) as PhraseKind[]).filter((k) => RE[k].test(t));
}
/** 足した一言の型（純関数）: 実送信にあって下書きに無い型 */
export function addedPhraseKinds(draft: string, sent: string): PhraseKind[] {
  if (!String(sent ?? "").trim() || !String(draft ?? "").trim()) return [];
  const d = new Set(phraseKindsOf(draft));
  return phraseKindsOf(sent).filter((k) => !d.has(k));
}
export type TurnIn = { scene: string; writer: "takeuchi" | "staff"; draft: string; sent: string };
export type PhraseRow = { scene: string; kind: PhraseKind; who: "竹内さん" | "全員"; added: number; turns: number; share: number };
/** 場面×一言の型×足した割合（純関数）。竹内さん本人の番と全員を分ける。番が minTurns 未満の場面は出さない */
export function phraseTable(turns: readonly TurnIn[], minTurns = 5): PhraseRow[] {
  const out: PhraseRow[] = [];
  const groups: Array<["竹内さん" | "全員", readonly TurnIn[]]> = [["竹内さん", turns.filter((t) => t.writer === "takeuchi")], ["全員", turns]];
  for (const [who, ts] of groups) {
    const byScene = new Map<string, TurnIn[]>();
    for (const t of ts) { const a = byScene.get(t.scene) ?? []; a.push(t); byScene.set(t.scene, a); }
    for (const [scene, xs] of byScene) {
      if (xs.length < minTurns) continue;
      const cnt = new Map<PhraseKind, number>();
      for (const t of xs) for (const k of addedPhraseKinds(t.draft, t.sent)) cnt.set(k, (cnt.get(k) ?? 0) + 1);
      for (const [kind, added] of cnt) out.push({ scene, kind, who, added, turns: xs.length, share: Math.round((added / xs.length) * 1000) / 10 });
    }
  }
  return out.sort((a, b) => b.share - a.share || b.added - a.added);
}

// 2026-12-16 作業員W1（台帳 #815・統括役の頼み「物差しが一度も数字を出していない型が無いか先に点検」）:
//   上の表は「足した番 ÷ 全部の番」で、①スタッフが下書きを捨てて書き直した番（型が全部『足した』に数えられる）②下書きにもう有って消した番 ③申込以降の場面
//   を分けていなかった。本番 90日（1,150番）で数え直すと、書き直しを除いた番で「下書きに無い時に足した」が過半数の型は 0（最大 44%・n9）・
//   同じ型を消す割合も同じ程度の場面が多く、竹内さん本人は名前の呼びかけを1回も足していない。→ 書き手に「足す」とは渡さない（必須は過半数の形だけ・おかしな文の手順 3）。
//   ここは物差しを正しくする（書き直しを除く・消した割合と並べる・竹内さん本人の割合）と、毎朝の1行（STAFF_ADDED_PHRASES_MORNING・既定 off）だけ。
/** 下書きと実送信の近さ（2字の組の重なり ÷ 下書きの2字の組・空白を除く・0〜1・純関数） */
export function draftKeptRatio(draft: string, sent: string): number {
  const bg = (s: string) => { const x = N(s).replace(/\s/g, ""); const o = new Set<string>(); for (let i = 0; i < x.length - 1; i++) o.add(x.slice(i, i + 2)); return o; };
  const A = bg(draft), B = bg(sent);
  if (!A.size) return 0;
  let c = 0;
  for (const g of A) if (B.has(g)) c++;
  return c / A.size;
}
export type EditedRateRow = {
  scene: string; kind: PhraseKind; turns: number;
  /** 下書きに無かった番・そのうち足した番 */ lack: number; added: number; addPct: number;
  /** 下書きに有った番・そのうち消した番 */ had: number; removed: number; removePct: number | null;
  /** 竹内さん本人: 下書きに無かった番・足した番 */ tkLack: number; tkAdded: number;
};
/** 書き直しを除いた番（下書きの2字の組が minKept 以上残る）で、場面×型の「足した割合」と「消した割合」（純関数）。申込以降の場面（対象外:）は数えない */
export function editedPhraseRates(turns: readonly TurnIn[], opt: { minKept?: number; minLack?: number } = {}): EditedRateRow[] {
  const minKept = opt.minKept ?? 0.5, minLack = opt.minLack ?? 8;
  const m = new Map<string, EditedRateRow>();
  for (const t of turns) {
    if (t.scene.startsWith("対象外")) continue;
    if (!String(t.sent ?? "").trim() || !String(t.draft ?? "").trim()) continue;
    if (draftKeptRatio(t.draft, t.sent) < minKept) continue;
    const d = new Set(phraseKindsOf(t.draft)), s = new Set(phraseKindsOf(t.sent));
    for (const kind of Object.keys(RE) as PhraseKind[]) {
      const key = `${t.scene}|${kind}`;
      const r = m.get(key) ?? { scene: t.scene, kind, turns: 0, lack: 0, added: 0, addPct: 0, had: 0, removed: 0, removePct: null, tkLack: 0, tkAdded: 0 };
      r.turns++;
      if (d.has(kind)) { r.had++; if (!s.has(kind)) r.removed++; }
      else { r.lack++; if (s.has(kind)) r.added++; if (t.writer === "takeuchi") { r.tkLack++; if (s.has(kind)) r.tkAdded++; } }
      m.set(key, r);
    }
  }
  const pct = (a: number, b: number) => Math.round((a / b) * 1000) / 10;
  return [...m.values()].filter((r) => r.lack >= minLack && r.added > 0)
    .map((r) => ({ ...r, addPct: pct(r.added, r.lack), removePct: r.had ? pct(r.removed, r.had) : null }))
    .sort((a, b) => b.addPct - a.addPct || b.added - a.added);
}
/** 毎朝の1行（純関数）: 書き直しを除いた番の数・足した割合の上位3・過半数の型の数（過半数＝書き手に渡してよい候補・それ以外は渡さない） */
export function staffAddedMorningLine(rows: readonly EditedRateRow[], keptTurns: number, days: number): string {
  if (!keptTurns) return `- スタッフが足した一言（${days}日）: 書き直しを除いた番が0（line_watch_turns の下書きと実送信が揃わない・物差しが数字を出していない）`;
  const major = rows.filter((r) => r.addPct > 50);
  const top = rows.slice(0, 3).map((r) => `${r.scene}｜${PHRASE_JA[r.kind].split("（")[0]} ${r.addPct}%（${r.added}/${r.lack}・消した ${r.removePct ?? "-"}%・竹内さん ${r.tkAdded}/${r.tkLack}）`);
  return `- スタッフが足した一言（${days}日・書き直しを除いた番 ${keptTurns}）: 過半数の型 ${major.length}${major.length ? "（書き手に渡す候補）" : "（書き手に渡さない）"}｜上位: ${top.join("／") || "なし"}`;
}
