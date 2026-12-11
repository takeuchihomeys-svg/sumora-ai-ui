// app/lib/commute-mode-brain.ts — 通勤の手段の列（property_customers.commute_mode）を書く値・読む口（純関数・DB/LLM なし）
// 2026-12-11 作業員C（竹内さんの答え Q1「までは基本的に電車 文読めば徒歩か自転車の場合も判断できる」・統括役・竹内さん承認の DDL commute_mode TEXT）:
//   値は train / bike / walk / car / motorbike / bus（null＝書いていない・読めない）。手段の書いていない「Xまで／から N分」は train、
//   同じ文に徒歩・自転車・車・バイク・バスの語があればその手段（area-phrases.sentenceModeAt と同じ読み）。
//   書く・読むとも AREA_MODE_DIST（既定 off・段で読む）の中。off の時は列を書かず、読む側の文も今と1字も変わらない。
import { areaModeDistOn, sentenceModeBases, readAreaPhrases, bikeMinutesOrderMatches, type SentenceMode } from "./area-phrases";
import { stationKeyOf } from "./osaka-geo";

type Env = Record<string, string | undefined>;
export type CommuteMode = "train" | SentenceMode;
export const COMMUTE_MODES: readonly CommuteMode[] = ["train", "bike", "walk", "car", "motorbike", "bus"];
const LABEL: Record<CommuteMode, string> = { train: "電車", bike: "自転車", walk: "徒歩", car: "車", motorbike: "バイク", bus: "バス" };
export const commuteModeLabel = (m: CommuteMode) => LABEL[m];
const nf = (s: unknown) => String(s ?? "").normalize("NFKC");
const keyOf = (s: string | null | undefined) => { const t = nf(s).trim().replace(/駅$/, ""); return t ? (stationKeyOf(t) ?? t) : null; };
const asMode = (v: unknown): CommuteMode | null => (typeof v === "string" && (COMMUTE_MODES as readonly string[]).includes(v) ? (v as CommuteMode) : null);

/**
 * 文から通勤の手段を読む（純関数）。分のある「Xまで／から N分」の句と、手段を書いた句（自転車で N分・徒歩 N分・車で N分）を集め、
 *   通勤の駅（commuteStation）に当たる句があればその手段・無ければ全部の句が同じ手段の時だけその手段（食い違えば null＝決めない）
 */
export function commuteModeOf(text: string | null | undefined, commuteStation?: string | null): CommuteMode | null {
  const raw = nf(text).replace(/[【】⇒→「」『』:：]/g, " ");
  if (!raw.trim()) return null;
  const ents: Array<{ keys: string[]; mode: CommuteMode }> = [];
  const keysOf = (bs: readonly string[]) => bs.map((b) => keyOf(b)).filter((x): x is string => !!x);
  for (const x of sentenceModeBases(raw, true)) ents.push({ keys: keysOf(x.bases), mode: x.mode });
  for (const m of bikeMinutesOrderMatches(raw)) ents.push({ keys: keysOf([m.word]), mode: "bike" });
  for (const h of readAreaPhrases(raw)) {
    if (h.kind === "bike") ents.push({ keys: keysOf(h.base), mode: "bike" });
    else if (h.kind === "car") ents.push({ keys: keysOf(h.base), mode: /バイク/.test(h.why) ? "motorbike" : "car" }); // 2026-12-11 作業員C（AREA_MODE_DIST_MORE のバイクの当たりは kind car・why にバイク）
    else if (h.kind === "near" && /徒歩/.test(h.why)) ents.push({ keys: keysOf(h.base), mode: "walk" });
  }
  for (const m of raw.matchAll(/([^\s、,・/／()（）]{1,12}?)(?:駅)?\s*(?:まで|から|へ)\s*[、,]?\s*(?:徒歩|歩いて|歩き)\s*で?\s*(?:約)?\s*\d{1,2}\s*分/g)) ents.push({ keys: keysOf([m[1]]), mode: "walk" });
  if (!ents.length) return null;
  const k = keyOf(commuteStation ?? null);
  const pick = k ? ents.filter((e) => e.keys.includes(k)) : [];
  const pool = pick.length ? pick : ents;
  const modes = [...new Set(pool.map((e) => e.mode))];
  return modes.length === 1 ? modes[0] : null; // 食い違う手段は決めない（混ざった手段は竹内さんに聞く Q3）
}

/** 書く口（storeDesiredAreaStationsFor）: on で手段を読めた時だけ updates.commute_mode を入れる（updates をその場で書き換える）。入れた値を返す */
export function applyCommuteMode(updates: Record<string, unknown>, env?: Env): CommuteMode | null {
  if (!areaModeDistOn(env) || !updates || "commute_mode" in updates) return null;
  // 希望エリアが駅の並びに置き換わった行（FORM_AREA_NOTE・38ca976f）は元の言い方が desired_area_note にある＝両方を読む
  const text = [updates.desired_area, updates.desired_area_note].filter((x): x is string => typeof x === "string" && !!x.trim()).join("\n");
  const st = typeof updates.commute_station === "string" ? updates.commute_station : null;
  const md = commuteModeOf(text, st);
  if (md) updates.commute_mode = md;
  return md;
}

/** brain-core の select に足す列（on の時だけ・off は今と同じ列） */
export function commuteModeExtraColumns(env?: Env): string { return areaModeDistOn(env) ? ", commute_mode" : ""; }

type PcCommute = { commute_station?: string | null; commute_minutes?: number | null; commute_mode?: string | null } | null | undefined;
/** 電車でない手段（on の時だけ・off や train・不明は null） */
function nonTrainMode(pc: PcCommute, env?: Env): CommuteMode | null {
  if (!areaModeDistOn(env)) return null;
  const m = asMode(pc?.commute_mode);
  return m && m !== "train" ? m : null;
}
/** ブレインの顧客条件の通勤の1行（off は今と同じ文・電車でない手段の時は手段を書き、電車の通勤として読ませない） */
export function commuteCondLine(pc: PcCommute, env?: Env): string | null {
  const m = nonTrainMode(pc, env);
  if (!m) return pc?.commute_station ? `通勤先: ${pc.commute_station}${pc.commute_minutes ? `（${pc.commute_minutes}分以内）` : ""}` : null;
  return pc?.commute_station ? `通勤先: ${pc.commute_station}（${LABEL[m]}で${pc.commute_minutes ? `${pc.commute_minutes}分以内` : ""}・電車の通勤ではない）` : `移動の手段: ${LABEL[m]}（希望エリアの「N分」は${LABEL[m]}の分・電車の分ではない）`;
}
/** ブレインの条件の表の「通勤先: 」の後ろ（off は今と同じ） */
export function commuteBrainField(pc: PcCommute, env?: Env): string {
  const base = pc?.commute_station ? `${pc.commute_station}${pc.commute_minutes ? `（${pc.commute_minutes}分以内）` : ""}` : "未設定";
  const m = nonTrainMode(pc, env);
  return m ? `${base}（手段: ${LABEL[m]}・電車の通勤ではない）` : base;
}
/** 物件検索の通勤の到達（電車の乗り換え無し N 分）に使ってよい列か（on で電車でない手段なら使わない） */
export function commuteColumnIsTrain(pc: PcCommute, env?: Env): boolean { return !nonTrainMode(pc, env); }
