// app/lib/pref-map-write-arbiter.ts — 条件の書き手の取り合いを、こだわりの地図（pref_map）の at・src・quote で決める（作業員E ⑩・2026-12-09・純関数）
//
// 竹内さんの決定 12/09（設計知見 f77f229c）: 地図の正本は property_customers.condition_tiers.pref_map。項目ごとに strength・quote・src・at。
// スイッチ PREF_MAP_WRITE_ARBITER（段階で読む・既定 off）。off の間は何も変えない（condition-write-arbiter.ts の今の決まりだけ）。
//   地図は pref-map.ts の readPrefMap だけで読む（作業員C の約束）。地図が無い時は 2 を飛ばす（今と同じ動き）。
//   配線: condition-write-arbiter-server.ts → pref-map-write-arbiter-server.ts（PREF_MAP_WRITE_ARBITER の中だけ・off は DB も読まない）。
//
// 先に実物を見た（2026-12-09・property_condition_history 30日・3日以内に元の値へ戻った書き込み 7行・お客様5人）:
//   ・6行は scope:temporary（brain）の戻し＝P4／フォームの読みが書いた値を、ブレインの「今回だけ」が37〜64秒後に戻した。
//     お客様の文は広げる問い（「広めのワンルームや1kとかならどうですか？」「八戸ノ里まで広げると…出ますかね」「ほか、西宮市の下辺りで…ありますか」
//     「1LDKを望むと家賃はどれぐらい」）。スタッフは全部「〜も含めて」で足していた（1人は2日後に経路C が同じ駅を足し直した）。
//     → 原因は書き手どうしでなく ④（範囲の読み）と、P4／フォームが「足す」を「入れ替え」で書いた事（1DK希望→ワンルーム・1K／1K以上→1LDK）。
//       scope の戻しは arbiter の比べる相手でない（決まった戻し）＝「新しい方が勝つ」では1件も止まらない。直しは cond-scope-brain.ts（op=add）へ
//   ・1行が自動の書き手どうし: ブレインの橋が「この物件はないですか？」（お客様が送った物件の画面の後の問い）から間取り 1DK〜1LDK→1DK と狭め、
//     12分後に条件ブレインが元に戻した。今の arbiter は「新しい発言の言い直し」で通す。根拠の発言に間取りの言葉が無いのに狭めた＝ここで止める形
// 決まり（上から・最初に決まった物）:
//   1. 自動の書き手でない（人の直し・決まった戻し）→ 書く
//   2. 地図のその項目の at（お客様が言った時刻）が、書き手の根拠の発言より新しい → 止める（古い発言の読み直しで新しいこだわりを消さない）
//      ただし src=columns（登録の列から作った項目・埋め戻し）は数えない。登録の列から作った物はお客様の言葉より強くしない
//      （2026-12-09 統括役の決め・作業員C: 埋め戻しで at＝埋め戻しの時刻になり、30日の自動の書き込み 187行のうち 60行を誤って止める所だった）
//   3. 狭める・外す書き込み（間取りの集合が真に小さくなる・エリアの語が減る）で、根拠の発言にその項目の言葉が無い → 止める（送った物件の値で条件を狭めない）
//      ただし根拠の文が読めない（空・null）時は当てない（言葉が「無い」と「分からない」を分ける・2026-12-09 案C）
//   4. それ以外 → 書く

import type { CondItem } from "./condition-tiers";
import { readPrefMap, prefItemOf, type PrefItem } from "./pref-map";
import { stagedOnGlobal } from "./staged-global";

export const PREF_MAP_ARBITER_AUTO_WRITERS = new Set(["format", "p4", "brain_bridge", "condition_brain", "path_c"]);

/** 登録の条件の列 → 地図の項目 */
export function prefMapItemOfField(field: string): CondItem | null {
  switch (field) {
    case "desired_area": return "area";
    case "floor_plan": return "floor_plan";
    case "rent_max": case "rent_min": return "rent";
    case "floor_area_min": case "floor_area_max": return "floor_area";
    case "walk_minutes": return "walk";
    case "building_age": return "building_age";
    case "move_in_time": return "move_in";
    case "initial_cost_limit": return "initial_cost";
    default: return null;
  }
}

const LAYOUTS = ["1R", "1K", "1DK", "1LDK", "2K", "2DK", "2LDK", "3K", "3DK", "3LDK", "4K", "4DK", "4LDK"] as const;
const nfk = (s: unknown) => String(s ?? "").normalize("NFKC").toUpperCase().replace(/ワンルーム/g, "1R").replace(/\s+/g, "");

/** 間取りの値 → 含む間取りの集合（「1DK〜1LDK」「1K以上」「1LDK〜」「ワンルーム・1K」）。読めなければ null */
export function layoutSetOf(value: unknown): Set<string> | null {
  const s = nfk(value);
  if (!s) return null;
  const idx = (t: string) => LAYOUTS.indexOf(t as (typeof LAYOUTS)[number]);
  const tok = /(\d(?:LDK|DK|K|R))/g;
  const out = new Set<string>();
  // 範囲「A〜B」「A~B」「A-B」
  for (const m of s.matchAll(/(\d(?:LDK|DK|K|R))[〜~\-ー～](\d(?:LDK|DK|K|R))/g)) {
    const a = idx(m[1]), b = idx(m[2]);
    if (a >= 0 && b >= a) for (let i = a; i <= b; i++) out.add(LAYOUTS[i]);
  }
  // 「A以上」「A〜」（後ろに間取りが続かない）
  for (const m of s.matchAll(/(\d(?:LDK|DK|K|R))(?:以上|[〜~～](?!\d))/g)) {
    const a = idx(m[1]);
    if (a >= 0) for (let i = a; i < LAYOUTS.length; i++) out.add(LAYOUTS[i]);
  }
  for (const m of s.matchAll(tok)) if (idx(m[1]) >= 0) out.add(m[1]);
  return out.size ? out : null;
}

// 2026-12-09 作業員C（統括役の決め・案A/B）: 「または」でも区切り、括弧の書き添え「(…)」は語から外す（378aa376「天王寺区またはその周辺」を1語と見て
// 書き足しを狭めと誤った）。語の末尾の「沿線」「線沿い」も取って比べる（4ff6fc21 の根拠「御堂筋線」と「御堂筋線沿線」が合わなかった）
// 2026-12-12 作業員S（AREA_RANGE_FROM_TO 既定 off・実物 b375bb14）: 範囲「梅田〜堀江エリア」も「〜」「から」「まで」で区切る（旧は1語と見て
//   根拠の文「梅田から堀江ぐらいまで」に当たらず、正しい範囲の書き込みを「言葉が無いのに狭める」で止めた）
const areaParts = (v: unknown) => String(v ?? "").normalize("NFKC").replace(/\([^()]*\)/g, "").split(stagedOnGlobal("AREA_RANGE_FROM_TO") ? /[・、,，/／\s〜~～]+|または|から|まで/ : /[・、,，/／\s]+|または/).map((x) => x.trim()).filter(Boolean);
const areaCore = (x: string) => x.replace(/(駅|周辺|あたり|辺り|付近|エリア|沿線|線沿い)+$/g, "");

/** 書き込みが今の値を狭める・外すか（間取りは集合・エリアは語。他の列は数字の向きを見ない＝null） */
export function narrowsOrRemoves(field: string, current: unknown, proposed: unknown): { narrows: boolean; lost: string[] } | null {
  if (field === "floor_plan") {
    const a = layoutSetOf(current), b = layoutSetOf(proposed);
    if (!a || !b) return null;
    const lost = [...a].filter((x) => !b.has(x));
    const gained = [...b].filter((x) => !a.has(x));
    return { narrows: lost.length > 0 && gained.length === 0, lost };
  }
  if (field === "desired_area") {
    // 2026-12-12 作業員S（AREA_RANGE_FROM_TO）: 今の値の語のうち別の欄の語（「入居時期」「急ぎ」＝b375bb14 で誤ってエリアに入った物）は守らない
    const a = areaParts(current).filter((x) => !(stagedOnGlobal("AREA_RANGE_FROM_TO") && /入居|家賃|賃料|間取り|初期費用|時期|急ぎ|至急|最短/.test(x))), b = areaParts(proposed);
    if (!a.length) return null;
    const core = areaCore;
    const lost = a.filter((x) => !b.some((y) => core(y) === core(x) || y.includes(core(x))));
    return { narrows: lost.length > 0, lost };
  }
  return null;
}

/** 根拠の発言に、その項目の言葉があるか（間取りは書く値の間取り・エリアは書く値の語の頭2字以上） */
export function evidenceMentionsItem(field: string, proposed: unknown, evidenceText: string | null | undefined): boolean {
  const ev = nfk(evidenceText);
  if (!ev) return false;
  if (field === "floor_plan") {
    const b = layoutSetOf(proposed);
    if (!b) return false;
    return [...b].some((x) => ev.includes(x)) || /間取り|部屋数|広め|狭/.test(ev);
  }
  if (field === "desired_area") {
    return areaParts(proposed).some((x) => { const c = areaCore(x); return c.length >= 2 && ev.includes(nfk(c)); });
  }
  return true;
}

export type PrefMapWriteVerdict = { field: string; action: "write" | "skip"; reason: string };

/**
 * 地図の項目をお客様が言った時刻（ISO）にする。src=message は src_at（MM-DD HH:mm・JST・年なし）を at の年で読む
 * （src_at が at より後の日付になる時は前の年）。form・columns・読めない時は at（決めた時刻）
 */
export function prefItemSaidAt(it: Pick<PrefItem, "src" | "src_at" | "at"> | null | undefined): number {
  if (!it) return NaN;
  const at = Date.parse(it.at);
  const m = it.src === "message" ? String(it.src_at ?? "").match(/^(\d{1,2})-(\d{1,2})\s+(\d{1,2}):(\d{2})$/) : null;
  if (!m || !Number.isFinite(at)) return at;
  const y = new Date(at + 9 * 3600_000).getUTCFullYear();
  const mk = (yy: number) => Date.UTC(yy, Number(m[1]) - 1, Number(m[2]), Number(m[3]) - 9, Number(m[4]));
  const t = mk(y);
  return t > at + 60_000 ? mk(y - 1) : t;
}

/** 1つの欄の書き込みを、地図の at と根拠の発言で決める（上の 1〜4） */
export function prefMapWriteVerdict(args: {
  field: string; writer: string; current: unknown; proposed: unknown;
  /** 書き手の根拠の発言の時刻と本文（分からなければ null） */
  messageAt: string | null | undefined; evidenceText: string | null | undefined;
  /** お客様の行（condition_tiers を持つ）。地図は readPrefMap で読む */
  customer: { condition_tiers?: unknown } | null | undefined;
}): PrefMapWriteVerdict {
  const { field } = args;
  if (!PREF_MAP_ARBITER_AUTO_WRITERS.has(String(args.writer).split(":")[0])) return { field, action: "write", reason: "自動の書き手でない" };
  const item = prefMapItemOfField(field);
  if (!item) return { field, action: "write", reason: "地図の項目でない" };
  const e = prefItemOf(readPrefMap(args.customer), item);
  const mapAt = prefItemSaidAt(e);
  const msgAt = args.messageAt ? Date.parse(args.messageAt) : NaN;
  if (e?.src !== "columns" && Number.isFinite(mapAt) && Number.isFinite(msgAt) && mapAt > msgAt) {
    return { field, action: "skip", reason: `地図の${item}は根拠の発言より新しい（${e?.src_at ?? String(e?.at).slice(0, 16)}・${e?.quote ?? ""}）` };
  }
  const nr = narrowsOrRemoves(field, args.current, args.proposed);
  // 案C（2026-12-09 統括役の決め）: 根拠の文が読めない（空・null）時は決まり3を当てない。「言葉が無い」と「分からない」を分ける
  // （c5622599・0ab610f5: 根拠の発言が messages に無く、会話ではスタッフと決めた範囲に列を合わせた正しい書き込みだった）
  const evidenceKnown = String(args.evidenceText ?? "").trim() !== "";
  if (evidenceKnown && nr?.narrows && !evidenceMentionsItem(field, args.proposed, args.evidenceText)) {
    return { field, action: "skip", reason: `根拠の発言に${item}の言葉が無いのに狭める（消える: ${nr.lost.slice(0, 4).join("・")}）` };
  }
  return { field, action: "write", reason: "書く" };
}
