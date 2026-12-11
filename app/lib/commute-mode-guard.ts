// app/lib/commute-mode-guard.ts — 通勤の欄（commute_station・commute_minutes＝電車の分）に、自転車・徒歩の分を入れない出口の決定論（純関数）
//
// 2026-12-11 作業員C（竹内さん 12/11「〇〇駅まで N分ぐらいで自転車で行ける距離」は自転車の距離・KB P1・統括役の頼み・実物 38ca976f）:
//   受信の要約（LLM）が⑤「大阪駅まで20分ぐらいで自転車で行ける距離」から commute_station=大阪駅・commute_minutes=20 を書き、
//   拡張・area-want がそれを電車の20分として約120駅に広げていた。プロンプトの指示を足すのではなく、書き込みの出口で
//   元の文に「その駅まで自転車・徒歩で N分」がある時は、通勤の欄を電車として残さない（null にする）。範囲は area-phrases の自転車の読みが受け持つ。
//   既定 on（竹内さんの決め）。止める: COMMUTE_MODE_GUARD=off
import { readAreaPhrases, areaBasesOf, areaModeDistOn, sentenceModeBases, type SentenceMode } from "./area-phrases";
import { stationKeyOf } from "./osaka-geo";

type Env = Record<string, string | undefined>;
export const commuteModeGuardOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean => {
  // 2026-12-11 作業員C（stage-coverage の決まり 11/27・統括役）: サーバーでは段の表でも読む（既定 all・夜の見張りが戻せる）。口が無い所は env の =off だけ
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Record<string, string | undefined>, d: { kind: "all" }) => boolean }).__switchStagedOn;
  return g ? g("COMMUTE_MODE_GUARD", env, { kind: "all" }) : (env.COMMUTE_MODE_GUARD ?? "").trim().toLowerCase() !== "off";
};

const nf = (s: string) => String(s ?? "").normalize("NFKC");
const keyOf = (s: string | null | undefined) => { const t = nf(String(s ?? "")).trim().replace(/駅$/, ""); return t ? (stationKeyOf(t) ?? t) : null; };

/** 徒歩の語順（「X駅まで徒歩 N分」「X駅まで N分ぐらい歩いて」「歩いて X駅まで N分」）の起点の語 */
const WALK_RES = [
  /([^\s、,・/／()（）]{1,12}?)(?:駅)?\s*(?:まで|から|へ)\s*[、,]?\s*(?:徒歩|歩いて|歩き)\s*で?\s*(?:約)?\s*\d{1,2}\s*分/g,
  /([^\s、,・/／()（）]{1,12}?)(?:駅)?\s*(?:まで|から|へ)\s*[、,]?\s*(?:約)?\s*\d{1,2}\s*分\s*(?:程度|以内|圏内|くらい|ぐらい|ほど|位)?\s*(?:で|の|は)?\s*(?:徒歩|歩いて|歩き|歩ける)/g,
  /(?:徒歩|歩いて|歩き)\s*で?\s*([^\s、,・/／()（）]{1,12}?)(?:駅)?\s*(?:まで|から|へ)\s*(?:約)?\s*\d{1,2}\s*分/g,
];

/**
 * 文の中で「自転車・徒歩で N分」の起点になっている駅（stationKeyOf の鍵）。電車の分の起点は入れない（純関数）
 */
export function nonTrainBaseStations(text: string | null | undefined, env?: Env): Array<{ key: string; mode: "bike" | "walk" | SentenceMode }> {
  // フォームの見出し（「⑤【ご希望のエリア・駅名】⇒」）や括弧は語の区切りに（起点の語に「⇒」が付くと駅に当たらない）
  const raw = nf(String(text ?? "")).replace(/[【】⇒→「」『』:：]/g, " ");
  const out: Array<{ key: string; mode: "bike" | "walk" | SentenceMode }> = [];
  for (const h of readAreaPhrases(raw)) if (h.kind === "bike") for (const b of h.base) { const k = keyOf(b); if (k) out.push({ key: k, mode: "bike" }); }
  for (const re of WALK_RES) for (const m of raw.matchAll(re)) { const k = keyOf(m[1]); if (k && stationKeyOf(k)) out.push({ key: k, mode: "walk" }); }
  // 2026-12-11 作業員C（AREA_MODE_DIST・既定 off）: 徒歩の分は地名（ミナミ・キタ）も起点に（実物 c40e1625・b253f423「ミナミから徒歩20分」→ 通勤の欄 ミナミ・20）
  if (areaModeDistOn(env)) {
    for (const m of raw.matchAll(WALK_RES[0])) for (const b of areaBasesOf(m[1])) { const k = keyOf(b); if (k) out.push({ key: k, mode: "walk" }); }
    for (const h of readAreaPhrases(raw)) if (h.kind === "near" && /徒歩/.test(h.why)) for (const b of h.base) { const k = keyOf(b); if (k) out.push({ key: k, mode: "walk" }); }
    // 2026-12-11 作業員C（竹内さん Q1）: 手段の書いていない「Xまで／から N分」で、同じ文に徒歩・自転車・車・バイク・バスの語がある句の起点も電車の通勤にしない
    for (const x of sentenceModeBases(raw)) for (const b of x.bases) { const k = keyOf(b); if (k) out.push({ key: k, mode: x.mode }); }
  }
  return out;
}

/**
 * 出口の直し（純関数）: commute_station がその文の自転車・徒歩の起点と同じ駅なら、通勤の欄を電車として残さない。
 *   返り値 dropped=true の時、呼ぶ側は commute_station・commute_minutes を null で書く（前の値も消す＝読み直しで正しくなる）
 */
export function guardCommuteMode(fields: { commute_station?: unknown; commute_minutes?: unknown }, text: string | null | undefined, env?: Env): { dropped: boolean; mode?: "bike" | "walk" | SentenceMode; station?: string } {
  if (!commuteModeGuardOn(env)) return { dropped: false };
  const st = typeof fields.commute_station === "string" ? fields.commute_station : null;
  const k = keyOf(st);
  if (!k) return { dropped: false };
  // AREA_MODE_DIST の時は、通勤の欄の地名（「ミナミ」）も起点の駅（なんば・心斎橋）に直して比べる
  const keys = new Set([k, ...(areaModeDistOn(env) && st ? areaBasesOf(st).map((b) => keyOf(b)).filter((x): x is string => !!x) : [])]);
  const hit = nonTrainBaseStations(text, env).find((x) => keys.has(x.key));
  return hit ? { dropped: true, mode: hit.mode, station: st! } : { dropped: false };
}
