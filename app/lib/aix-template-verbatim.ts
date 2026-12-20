// app/lib/aix-template-verbatim.ts — AIX の続きの「決まった文」のテンプレートは AI 最適化で書き換えず、テンプレートの文のまま出す（純関数＋スイッチ）
//
// 2026-12-10 作業員D（統括役の最優先・竹内さん 12/10 18:05 KB 1eba4f39「これがAIXの申込への次におくるAIXテンプレート部分なのに毎回この文のニュアンスの部分が選ばれていない
//   AIXテンプレートの質がかなり悪いイメージが高い このような場合の連携できていない部分がある可能性がある」）。
// ■ 調べ（本番・読むだけ・12/10）:
//   ・②申込時フォーマット（続き）の templates の行（696d0402／4b712d16・6/5〜7/2 から同じ文）は、竹内さんの 12/10 の実送信と一字一句同じ。
//   ・竹内さんの実送信（staff_writer=takeuchi・120日）21通: 締め「お部屋お申込し抑えさせて頂きます」15・「お申込み可能です」0・
//     10/20 以降の9通は 8通がマスキングの一文まで入ったテンプレートの文のまま。他のスタッフ 27通は「可能です」10・マスキング 1。
//   ・バナー（②続きを送る）→ テンプレート画面の「AI 最適化」は generate-reply のテンプレート最適化（AIX モード・Sonnet）で文を書き直す。
//     記録の残る 9/1〜10/8 の 20通では、マスキングの一文が消え・締めが「お申込み可能です」に変わり・「お待たせ致しました」「かしこまりました」・名前が足された。
//   ・手本は template_selection_logs の同じテンプレートの実送信（書き手を分けない・60日）＝他のスタッフの「可能です」が入る。しかも記録は 10/08 で止まっていて、
//     竹内さんの 10/20 以降の送り方は手本に1通も入っていない。
// ■ 決め: 竹内さんがテンプレートの文のまま送っている決まった文（VERBATIM_TEMPLATES）は、最適化の LLM を呼ばずにテンプレートの文のまま返す。
//   穴（〇〇・アカウント名・マンション名・[日程]・{{…}}）がある文は対象にしない（埋める所は LLM／画面の決定論のまま）。
//   スイッチ AIX_TEMPLATE_VERBATIM（段階で読む・既定 off）。文の出口を変えるので YUMA に1通送って目読み→段上げ。
//   一覧に足す時は scripts/audit-aix-followup-template-vs-takeuchi.ts で竹内さんの「そのまま」の割合を見てから（線: 竹内さん5通以上・そのまま 70% 以上）。

import { stagedOnGlobal } from "./staged-global";

/** 決まった文として送っているテンプレート（ラベルで当てる・同じ文の写しの行が複数あるため id ではなくラベル＋カテゴリ） */
export const VERBATIM_TEMPLATES: ReadonlyArray<{ category: string; label: RegExp; why: string }> = [
  { category: "申込へ！【AIX】", label: /^②申込時フォーマット（続き）$/, why: "竹内さん 10/20〜12/10 の9通中8通がテンプレートの文のまま（KB 1eba4f39）" },
];

/** テンプレートの穴（埋める所）がある文は対象外 */
export const TEMPLATE_HOLE_RE = /[〇○◯]{2}|アカウント名|マンション名|物件名|\[日程\]|\{\{[^}]*\}\}|○月○日/;

export function aixTemplateVerbatimOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("AIX_TEMPLATE_VERBATIM", env);
}

/** このテンプレートを文のまま返すか（純関数）。返す文（前後の空白だけ整える）か null */
export function verbatimTemplateText(t: { category: string | null | undefined; label: string | null | undefined; text: string | null | undefined }): string | null {
  const text = String(t.text ?? "").trim();
  if (!text || TEMPLATE_HOLE_RE.test(text)) return null;
  const hit = VERBATIM_TEMPLATES.some((v) => v.category === String(t.category ?? "") && v.label.test(String(t.label ?? "").trim()));
  return hit ? text : null;
}

// ─── 比べ（監査の台本と試験が使う）────────────────────────────
/** 比べる形: 空白・記号・絵文字・数字・号室を落とす */
export function normTemplateText(s: string): string {
  return String(s ?? "").normalize("NFKC")
    .replace(/[0-9０-９]+\s*号室/g, "").replace(/[0-9]+/g, "")
    .replace(/[\s\p{Extended_Pictographic}\u{FE0F}\u{200D}！!？?。、,.・「」『』（）()【】※〜~ー-]/gu, "");
}
/** 挨拶・受けの決まり文句（書き出しに使わない＝どの文にも出る） */
const GENERIC_SENTENCE_RE = /^(?:アカウント名さん)?(?:お世話になっております|かしこまりました|承知(?:致し|いたし)ました|ありがとうございます|有難うございます|お待たせ(?:致し|いたし)ました|おはようございます|こんにちは|こんばんは|失礼(?:致し|いたし)ます)/;
/** 書き出し（挨拶・受けを飛ばした最初の一文の頭20字・比べる形） */
export function templateHead(s: string): string {
  const first = String(s ?? "").split(/[。！!\n]/).map((x) => x.trim()).find((x) => normTemplateText(x).length >= 12 && !GENERIC_SENTENCE_RE.test(normTemplateText(x))) ?? "";
  return normTemplateText(first).slice(0, 20);
}
/** テンプレートの文と送った文の近さ（2文字の組の Dice・比べる形で） */
export function verbatimSim(a: string, b: string): number {
  const bg = (s: string) => { const t = normTemplateText(s); const m = new Map<string, number>(); for (let i = 0; i < t.length - 1; i++) { const k = t.slice(i, i + 2); m.set(k, (m.get(k) ?? 0) + 1); } return m; };
  const A = bg(a), B = bg(b);
  let inter = 0, na = 0, nb = 0;
  for (const v of A.values()) na += v;
  for (const v of B.values()) nb += v;
  for (const [k, v] of A) inter += Math.min(v, B.get(k) ?? 0);
  return na + nb ? (2 * inter) / (na + nb) : 0;
}

// ─── ✨の生成（/api/aix-template-generate）の側 ─────────────────────
// 2026-12-10 作業員D 追い調べ: 10/01 から【AIX】カテゴリの例のテンプレートは折りたたみ（✨の生成が主）。②続きを送るのバナーから開いても、
//   画面の主は「✨この会話に合った文を生成」＝ aix-template-generate の application_push（「申込へのクロージング文」）で、②のテンプレートの文を見ずに一から書く。
//   aix_generate_log（source=aix-template-generate・application_push・10/15〜12/10）27通のうち マスキングの一文 2・書き出し「こちらお申込に必要なご情報」1。
//   → 申込フォーマットを送った直後の ✨ は、②のテンプレートの文のまま返す（同じスイッチ AIX_TEMPLATE_VERBATIM）。
export const APPLY_FORMAT_MARK = "【お申込者様記入欄】";
export const APPLY_CATEGORY = "申込へ！【AIX】";
export const APPLY_STEP2_LABEL = "②申込時フォーマット（続き）";

/** ✨の生成で②のテンプレートの文のまま返す場面か（純関数）: 申込へ のカテゴリ・スタッフの最後の文が申込フォーマット */
export function isApplyStep2Moment(i: { category: string | null | undefined; sentMessage?: string | null; recent?: ReadonlyArray<{ sender?: string | null; text?: string | null }> | null }): boolean {
  if (String(i.category ?? "") !== APPLY_CATEGORY) return false;
  const staff = (i.recent ?? []).filter((m) => m && m.sender !== "customer" && String(m.text ?? "").trim());
  const lastStaff = staff.length ? String(staff[staff.length - 1].text ?? "") : "";
  if (lastStaff) return lastStaff.includes(APPLY_FORMAT_MARK);
  return String(i.sentMessage ?? "").includes(APPLY_FORMAT_MARK);
}
