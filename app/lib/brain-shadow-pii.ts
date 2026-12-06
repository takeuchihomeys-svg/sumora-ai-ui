// app/lib/brain-shadow-pii.ts — 影の比べを DeepSeek で回す時の伏せ方と止め方（純関数・DB/LLM なし・2026-12-06 作業員A）
//
// 竹内さんの決め（12/06 21時台）「影の比べを DeepSeek で回す・これで進めて良い・ちゃんと仕組として動くようにしていく」:
//   DeepSeek に渡す前に、試験と同じ伏せ方を通す（新しい伏せ方は作らない＝今ある物を同じ順で流用する）。
//   ① 材料（会話の通）: 試験の場面作りと同じく、申込の書類・本人確認書類・収入の書類・個人の値の手前で切る
//      （test-pii-guard.cutBeforeApplicationMaterial）。本番の番は会話の一番新しい所なので、手前で切ると今の番が残らない
//      ＝会話に1通でも当たれば、その会話は影の DeepSeek に回さない（shadowConversationStopWhy）。申込以降・審査の会話は今まで通り回さない
//   ② 本文（出口）: 名前は brain-core が DeepSeek に回る時の伏せ（maskPIIForAlt・当事者の別名＝willRouteAlt が true になる）で済んでいる。
//      ここでは試験の入口と同じ maskPII（電話・メール・郵便番号・申込の欄の値・敬称つきの名前・日付は残す）を messages に当て、
//      申込情報の値の伏せ（alt-pii-gate.maskAltBody）を system と messages に当てる
//   ③ 止める（出口の網）: 伏せた後に、試験の出口の網（test-pii-guard.piiValueSignal）・本番の DeepSeek の網（alt-pii-gate.altPiiSignal）・
//      伏せきれない値（maskAltBody の remain）・審査の事情（screening-sensitive・messages だけ）のどれかが当たれば送らない。
//      Claude には戻さない（影は記録だけ＝その番は「伏せきれず止めた」として数える）
import { maskPII, maskPIIForAlt, buildAltNameMask } from "./pii-mask";
import { maskAltBody, altPiiSignal } from "./alt-pii-gate";
import { piiValueSignal, cutBeforeApplicationMaterial } from "./test-pii-guard";
import { screeningSensitiveSignal } from "./screening-sensitive";
import { stripScreeningStaticTexts } from "./screening-static-texts";

type Block = { type?: string; text?: string;[k: string]: unknown };
export type ShadowDsBody = { system?: string | Block[]; messages?: Array<{ role?: string; content?: string | Block[] }>;[k: string]: unknown };

const mapText = <T extends string | Block[] | undefined>(c: T, f: (s: string) => string): T => {
  if (typeof c === "string") return f(c) as T;
  if (Array.isArray(c)) return c.map((b) => (b && typeof b === "object" && typeof b.text === "string" && (!b.type || b.type === "text") ? { ...b, text: f(b.text) } : b)) as T;
  return c;
};
const textOf = (c: string | Block[] | undefined): string =>
  typeof c === "string" ? c : Array.isArray(c) ? c.map((b) => (b && typeof b === "object" && typeof b.text === "string" ? b.text : "")).join("\n") : "";

/** 本文の全部の字（system＋messages） */
export function shadowDsBodyText(b: ShadowDsBody): string {
  return [textOf(b.system), ...(b.messages ?? []).map((m) => textOf(m.content))].join("\n");
}

/**
 * DeepSeek に送る本文を伏せる（②）。stop が null の時だけ body を送ってよい。
 *   伏せる順: messages に maskPII（日付は残す＝内覧・入居の日が比べに要る）→ system と messages に maskAltBody → 網（③）
 */
export function shadowDsMaskBody<B extends ShadowDsBody>(body: B, names: ReadonlyArray<string | null | undefined> = []): { body: B; stop: string | null; changed: boolean } {
  // 当事者の名前（表示名・呼び名）: brain-core の DeepSeek の伏せ（maskPIIForAlt）と同じ束で、system と messages の両方に当てる（出口の二重の鍵）
  const nm = buildAltNameMask([], names);
  const byName = (t: string) => (nm.names.length || nm.shortNames.length ? maskPIIForAlt(t, { ...nm, base: [] }) : t);
  const step1 = { ...body, ...(body.system !== undefined ? { system: mapText(body.system, byName) } : {}), ...(body.messages ? { messages: body.messages.map((m) => ({ ...m, content: mapText(m.content, (t) => maskPII(byName(t), [], { keepDates: true })) })) } : {}) } as B;
  const mk = maskAltBody(step1 as Parameters<typeof maskAltBody>[0]);
  const masked = mk.masked as unknown as B;
  const changed = shadowDsBodyText(masked) !== shadowDsBodyText(body);
  if (mk.remain) return { body: masked, stop: `伏せきれない値（${mk.remain}）`, changed };
  const all = shadowDsBodyText(masked);
  const v = piiValueSignal(all) ?? altPiiSignal(all);
  if (v) return { body: masked, stop: `個人の値（${v}）`, changed };
  const msgs = (masked.messages ?? []).map((m) => textOf(m.content)).join("\n");
  const sens = screeningSensitiveSignal(stripScreeningStaticTexts(msgs));
  if (sens) return { body: masked, stop: `審査の事情（${sens.category}）`, changed };
  return { body: masked, stop: null, changed };
}

/** ①: この会話を影の DeepSeek に回さない理由（会話の通・古い→新しい）。回してよければ null */
export function shadowConversationStopWhy(messages: ReadonlyArray<{ text?: string | null }>): string | null {
  const cut = cutBeforeApplicationMaterial(messages);
  if (cut.cutAt != null) return `申込の書類・個人の値の通がある（${cut.reason}）`;
  return null;
}
