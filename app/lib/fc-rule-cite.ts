// app/lib/fc-rule-cite.ts — 最終の点検の RULE_VIOLATION が「どの学習ルールに当たったか」を決定論で突き止めて記録する（記録だけ・文は変えない）
//
// 2026-12-12 作業員C2（竹内さん 12/12 の答え③「RULE_VIOLATION の当たった学習ルール（id・本文の頭）を DB の final_check に残す」）:
//   #22321 54f412ce 12/10 で、最終の点検の書き直しが RULE_VIOLATION で「お申込みでお部屋を抑えさせて頂きます」を消した
//   （竹内さん 12/02 の決め KB ffd6a7c2「お申込みいただければ押さえられます」と食い違い・実送信は「お申込みし審査かけさせて頂きます」）。
//   ところが DB には code（RULE_VIOLATION:warning）しか残らず、中身は Vercel のログ（final-check:rule-violation-first）だけ＝古い学習ルールを名指しして退かせられなかった。
//   ここで、指摘の文（message）と点検に渡した [RULES] の各ルールを照らし、一番近いルールの rule_key と本文の頭を残す。
//   rule_key は prompt-rules の取得の時に noteRuleKeys で控えた「本文 → rule_key」の表から引く（同じ処理の中だけ・無ければ null）。
//   残し場所: line_watch_turns.final_check.confidence.rule_cites（列を足さない・既存の JSONB のキー。confidence は丸ごと写される）。
//   スイッチ: FC_RULE_CITE_RECORD（既定 on・=off で止まる）。照らしの近さ s も残す（低い物は当て推量＝監査で目で読む）。
import { stagedOnGlobal } from "./staged-global"; // 2026-12-16 W1（stage-coverage）
type Env = Record<string, string | undefined>;
export function fcRuleCiteRecordOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("FC_RULE_CITE_RECORD", env, { kind: "all" }); // 2026-12-16 W1: 段で読む（既定 all＝今まで通り on・=off で止まる・stage-coverage）
}

const norm = (s: string) => String(s ?? "").normalize("NFKC").replace(/^【線引き】/, "").replace(/[\s　]+/g, "");
const KEY_HEAD = 40;
const keyMap = new Map<string, string>();
/** prompt-rules の取得の時に「本文の頭 → rule_key」を控える（上限 5000 行・古い物から捨てる） */
export function noteRuleKeys(rows: ReadonlyArray<{ rule_key?: string | null; rule_text?: string | null }>): void {
  try {
    for (const r of rows) {
      if (!r?.rule_key || !r.rule_text) continue;
      const k = norm(r.rule_text).slice(0, KEY_HEAD);
      keyMap.delete(k); keyMap.set(k, r.rule_key);
      if (keyMap.size > 5000) keyMap.delete(keyMap.keys().next().value as string);
    }
  } catch { /* 記録だけ */ }
}
export function ruleKeyOfText(text: string): string | null {
  return keyMap.get(norm(text).slice(0, KEY_HEAD)) ?? null;
}
/** テスト用 */
export function clearRuleKeys(): void { keyMap.clear(); }

/** 点検に渡したルールの文字列（「・」で始まる行）を1本ずつに分ける（final-check-rules と同じ区切り） */
export function splitRulesText(text: string | null | undefined): string[] {
  return ("\n" + String(text ?? "")).split("\n・").slice(1).map((t) => t.replace(/\n\n【[^】\n]*】[\s\S]*$/, "").trim()).filter(Boolean);
}

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); m.set(k, (m.get(k) ?? 0) + 1); }
  return m;
}
/** a の 2字の並びのうち b にもある割合（指摘の文がルールの言葉をどれだけ引いているか） */
function coverage(a: string, b: string): number {
  const A = bigrams(a), B = bigrams(b); let inter = 0, na = 0;
  for (const [k, v] of A) { na += v; inter += Math.min(v, B.get(k) ?? 0); }
  return na ? inter / na : 0;
}

/** この近さ未満は「当たったルール無し」（rule=null・s は残す） */
export const RULE_CITE_MIN = 0.3;

export type RuleCite = { sev: string; msg: string; ev: string; rule: string | null; key: string | null; s: number };

/** 指摘の文の「」の中（ルールの引用）を優先し、無ければ指摘の文全体で一番近いルールを選ぶ */
export function citeRule(message: string, rules: readonly string[]): { rule: string | null; s: number } {
  const msg = norm(message);
  const quotes = [...msg.matchAll(/「([^」]{4,})」/g)].map((m) => m[1]);
  let best: string | null = null, bs = 0;
  for (const r of rules) {
    const rn = norm(r);
    let s = 0;
    for (const q of quotes) if (rn.includes(q)) s = Math.max(s, 1);
    if (s < 1) s = Math.max(s, ...[msg, ...quotes].map((x) => coverage(x, rn)));
    if (s > bs) { bs = s; best = r; }
  }
  const s = Math.round(bs * 100) / 100;
  return bs >= RULE_CITE_MIN ? { rule: best, s } : { rule: null, s };
}

/** RULE_VIOLATION の指摘ごとに当たったルール（最大5件） */
export function ruleCitesOf(
  issues: ReadonlyArray<{ code?: string | null; severity?: string | null; message?: string | null; evidence?: string | null }>,
  rulesText: string | null | undefined,
  env?: Env,
): RuleCite[] {
  if (!fcRuleCiteRecordOn(env)) return [];
  const rv = (issues ?? []).filter((i) => i?.code === "RULE_VIOLATION").slice(0, 5);
  if (!rv.length) return [];
  const rules = splitRulesText(rulesText);
  return rv.map((i) => {
    const c = citeRule(String(i.message ?? ""), rules);
    return { sev: String(i.severity ?? ""), msg: String(i.message ?? "").slice(0, 80), ev: String(i.evidence ?? "").slice(0, 60), rule: c.rule ? c.rule.slice(0, 60) : null, key: c.rule ? ruleKeyOfText(c.rule) : null, s: c.s };
  });
}
