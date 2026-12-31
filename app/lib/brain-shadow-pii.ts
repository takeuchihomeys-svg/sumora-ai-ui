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
import { stagedOnGlobal } from "./staged-global";

/** 2026-12-24 作業員W1（統括役の頼み）: 名前のある番の名前の伏せでも日付の日を残すか（SHADOW_MASK_KEEP_DATES・既定 off・段の表と env で上げる） */
export const SHADOW_MASK_KEEP_DATES = "SHADOW_MASK_KEEP_DATES";
export function shadowMaskKeepDatesOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("SHADOW_MASK_KEEP_DATES", env, { kind: "off" });
}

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
 *   opts.keepDates（無ければ SHADOW_MASK_KEEP_DATES）: 名前のある番の名前の伏せ（maskPIIForAlt）でも日付の日を残す（下の byName の注）
 */
export function shadowDsMaskBody<B extends ShadowDsBody>(body: B, names: ReadonlyArray<string | null | undefined> = [], opts: { keepDates?: boolean } = {}): { body: B; stop: string | null; changed: boolean } {
  // 当事者の名前（表示名・呼び名）: brain-core の DeepSeek の伏せ（maskPIIForAlt）と同じ束で、system と messages の両方に当てる（出口の二重の鍵）
  const nm = buildAltNameMask([], names);
  // 2026-12-06 統括役の決め（40会話の当て直しで、ひらがな4字の表示名が漢字の後ろに付いて残った1件）: 当事者の名前は前後の字に関係なく伏せる（裸の置き換え）。
  //   駅名・物件名と完全に同じ名前は呼ぶ側（shadowPartyNames）が外してから渡す。2字に満たない名前は呼ぶ側が会話ごと止める
  const bare = partyNameParts(names);
  // 2026-12-24 作業員W1（統括役の頼み・SHADOW_MASK_KEEP_DATES 既定 off）: 名前のある番だけ、名前の伏せ（maskPIIForAlt→maskPII）が日付の日を月に丸めていた
  //   （「12月14日」→「12月中」）。名前の無い番は system も messages も日付を残す（上の「日付は残す＝内覧・入居の日が比べに要る」）＝名前の有無で影の材料が割れていた。
  //   on: 名前の伏せでも日付の日を残す（名前の無い番と同じ）。名前・電話・メール・申込の値の伏せと網（③）は変えない。off は今まで通り1字も変えない
  const keepDates = opts.keepDates ?? shadowMaskKeepDatesOn();
  const byName = (t: string) => {
    let r = t;
    for (const n of bare) r = r.split(n).join("お客様");
    return nm.names.length || nm.shortNames.length ? (keepDates ? maskPIIForAlt(r, { ...nm, base: [] }, { keepDates: true }) : maskPIIForAlt(r, { ...nm, base: [] })) : r;
  };
  const step1 = { ...body, ...(body.system !== undefined ? { system: mapText(body.system, byName) } : {}), ...(body.messages ? { messages: body.messages.map((m) => ({ ...m, content: mapText(m.content, (t) => maskPII(byName(t), [], { keepDates: true })) })) } : {}) } as B;
  const mk = maskAltBody(step1 as Parameters<typeof maskAltBody>[0]);
  const masked = mk.masked as unknown as B;
  const changed = shadowDsBodyText(masked) !== shadowDsBodyText(body);
  if (mk.remain) return { body: masked, stop: `伏せきれない値（${mk.remain}）`, changed };
  const leftName = bare.find((n) => shadowDsBodyText(masked).includes(n));
  if (leftName) return { body: masked, stop: "当事者の名前が残る", changed };
  const all = shadowDsBodyText(masked);
  const v = piiValueSignal(all) ?? altPiiSignal(all);
  if (v) return { body: masked, stop: `個人の値（${v}）`, changed };
  const msgs = (masked.messages ?? []).map((m) => textOf(m.content)).join("\n");
  const sens = screeningSensitiveSignal(stripScreeningStaticTexts(msgs));
  if (sens) return { body: masked, stop: `審査の事情（${sens.category}）`, changed };
  return { body: masked, stop: null, changed };
}

/** 当事者の名前の裸で伏せる部分（全体・空白で分けた2字以上の部分・空白を詰めた形・長い順） */
export function partyNameParts(names: ReadonlyArray<string | null | undefined>): string[] {
  const out = new Set<string>();
  for (const raw of names) {
    const n = String(raw ?? "").trim().replace(/(?:さん|様|さま)$/, "").trim();
    if (n.length < 2) continue;
    out.add(n); out.add(n.replace(/[\s　]+/g, ""));
    for (const part of n.split(/[\s　]+/)) if (part.length >= 2) out.add(part);
  }
  return [...out].filter((x) => x.length >= 2).sort((a, b) => b.length - a.length);
}
/** 名前の字（かな・カナ・漢字・英字）があるか（絵文字・記号だけの表示名は個人情報でないので伏せない） */
const hasNameChars = (s: string) => /[ぁ-んァ-ヴ一-龯々A-Za-zＡ-Ｚａ-ｚ]/.test(s.normalize("NFKC"));
/**
 * 当事者の名前を、伏せる束と止める理由に分ける（純関数）。
 *   keep（駅名・物件名と完全に同じ）の名前は伏せない（駅名・物件名を壊さない）。名前の字の無い物は外す。
 *   名前の字があって2字に満たない物（「R」「あ」）は前後の字に関係なく伏せると本文を壊す＝伏せきれない→ stop（その会話は回さない）
 */
export function shadowPartyNames(names: ReadonlyArray<string | null | undefined>, keep: (name: string) => boolean): { mask: string[]; stop: string | null } {
  const mask: string[] = [];
  for (const raw of names) {
    const n = String(raw ?? "").trim().replace(/(?:さん|様|さま)$/, "").trim();
    if (!n || !hasNameChars(n) || keep(n)) continue;
    if (n.replace(/[\s　]+/g, "").length < 2) return { mask: [], stop: "当事者の名前が2字に満たず伏せきれない" };
    mask.push(n);
  }
  return { mask: [...new Set(mask)], stop: null };
}

/** ①: この会話を影の DeepSeek に回さない理由（会話の通・古い→新しい）。回してよければ null */
export function shadowConversationStopWhy(messages: ReadonlyArray<{ text?: string | null }>): string | null {
  const cut = cutBeforeApplicationMaterial(messages);
  if (cut.cutAt != null) return `申込の書類・個人の値の通がある（${cut.reason}）`;
  return null;
}

// ─── 2026-12-24 作業員W1（統括役の頼み・SHADOW_MASK_APPLY_DOCS 既定 off）: 申込の書類の門を竹内さんの決め 414dc9d4 に揃える ───────────
//   414dc9d4「申込中の所の情報は伏せてから DeepSeek に渡す — 網に当たったら Claude に戻すのではなく、まず値を伏せて渡し、伏せきれない時だけ Claude」。
//   off（今まで）: 会話に申込の書類・個人の値の通が1通でもあれば（shadowConversationStopWhy）その会話は影で回さない（14日 309番・16会話）。
//   on: 会話の門では止めず、出口（llm-alt-provider の影の道＝shadowDsMaskBody）で伏せてから渡す。伏せ方は新しく作らない＝
//     本番の DeepSeek の道（414dc9d4 の REAPPLY_MASK_INSTEAD）と同じ maskAltBody（申込フォームの束・欄の値・生年月日・年収・勤務先・書類の読み取り・携帯・メール）に、
//     影が前から当てている maskPII・当事者の名前の伏せと網（伏せきれない値・名前の残り・個人の値・審査の事情）を重ねる。
//     伏せきれない番は影では回さない（Claude にも回さない＝費用を増やさない）。どちらの番にも印を付ける:
//       回した番: on_marks に SHADOW_APPLY_DOCS_MASKED_MARK ／ 伏せきれず止めた番: error を SHADOW_MASK_STOP_PREFIX＋止めた理由（pii_stop を言い直す）
//   名前が2字に満たない番（shadowPartyNames の stop）は今まで通り回さない（伏せると本文を壊す＝伏せきれない）
export const SHADOW_APPLY_DOCS_MASKED_MARK = "gate:apply_docs_masked";
export const SHADOW_MASK_STOP_PREFIX = "ds_mask_stop: ";
/** 申込の書類の門: why（shadowConversationStopWhy の理由）と SHADOW_MASK_APPLY_DOCS から、回さない理由（skip）か、伏せて回すか（masked）を決める */
export function shadowApplyDocsGate(why: string | null, maskOn: boolean): { skip: string | null; masked: boolean } {
  if (!why) return { skip: null, masked: false };
  return maskOn ? { skip: null, masked: true } : { skip: why, masked: false };
}
/** 伏せて回した番の行の印（error と on_marks）。masked でない番・行は1字も変えない */
export function shadowApplyDocsRowMark<R extends { error?: unknown; on_marks?: unknown }>(row: R, masked: boolean): R {
  if (!masked) return row;
  const err = typeof row.error === "string" ? row.error : null;
  if (err) {
    const m = err.match(/pii_stop:\s*(.*)$/);
    return m ? { ...row, error: `${SHADOW_MASK_STOP_PREFIX}${m[1]}`.slice(0, 200) } : row;
  }
  const marks = Array.isArray(row.on_marks) ? (row.on_marks as unknown[]).map(String) : [];
  return marks.includes(SHADOW_APPLY_DOCS_MASKED_MARK) ? row : { ...row, on_marks: [...marks, SHADOW_APPLY_DOCS_MASKED_MARK] };
}
