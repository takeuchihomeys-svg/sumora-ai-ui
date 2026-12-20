// app/lib/ng-mention-asked.ts — 最終チェックの「提案禁止物件」（NG_PROPERTY_MENTION）の名簿から、お客様が今の番で聞いている物件を外す（純関数・LLM なし）
//
// 2026-12-10 作業員C（竹内さん 12/10 01:45・ギガ 54f412ce 12/9 の入居時期の下書き）:
//   ng_properties（brain-core の property_search_params.ng_properties）は「送った物件ぜんぶ」（再提案しない名簿）で、この会話では 25件。
//   お客様が引用で「特にスプランディッド大阪EAST 902号室が…」を指して「こちら 最短の入居はいつが可能でしょうか？」と聞いた番に、
//   聞かれた当の物件の名前が NG_PROPERTY_MENTION:block で削られ、残った文が一般の目安＋作り話（「ご入居日はご希望に合わせて調整できます」）になった。
//   30日の監視（line_watch_turns 450番）で pre に NG_PROPERTY_MENTION が出た番は 40。聞かれた物件の名前を消して崩れた実物:
//     7d5c6008 12/05「何号室ですか❓」→ 下書き「ラ・フェスタ真田山はとなります！！」（人「ラ・フェスタ真田山は402号室となります！！」）
//     043502cc 11/13「ソルレヴェンテ北堀江Qの、1LDKの部屋に空きってないでしょうか」→「お送りしました1LDKのお部屋」（人は物件名）
//   線: お客様の今の文・引用先の文・ブレインの current_property・本質（turn_contract）の asks[].property に名前が出る建物は、名簿から外す。
//     ・号室つきの行: その建物の名前が出ていて、聞いている文に別の号室だけが出ている時は残す（同じ建物の別の部屋を断られた時の守り）
//     ・号室なしの行（建物ごと）: 建物の名前が出ていれば外す
//   出口の点検を狭める側（本文は書き換えない）。既定 off: FC_NG_EXCLUDE_ASKED=on（段は switch-stage・stagedOn）

import { stagedOn, STAGE_OFF } from "./switch-stage";
import { noteWriterMark } from "./writer-mark";

export const ngExcludeAskedStagedOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) =>
  stagedOn("FC_NG_EXCLUDE_ASKED", env, STAGE_OFF);

/** 名前の比べ用（全角半角・空白・ローマ数字・中黒の揺れをそろえる） */
export function normBuildingName(s: string | null | undefined): string {
  return String(s ?? "")
    .normalize("NFKC")
    .replace(/Ⅰ/g, "I").replace(/Ⅱ/g, "II").replace(/Ⅲ/g, "III").replace(/Ⅳ/g, "IV").replace(/Ⅴ/g, "V")
    .replace(/Ⅵ/g, "VI").replace(/Ⅶ/g, "VII").replace(/Ⅷ/g, "VIII").replace(/Ⅸ/g, "IX").replace(/Ⅹ/g, "X")
    .replace(/[\s　・･\-－ー‐(（)）「」『』]/g, "")
    .toLowerCase();
}

/** 名簿の1行（"物件名 号室" か "物件名"）を建物と号室に分ける */
export function splitNgEntry(entry: string): { name: string; room: string | null } {
  const core = String(entry ?? "").replace(/\s*\[.*?\]\s*$/, "").trim();
  const m = core.match(/^(.*\S)\s+([0-9０-９]{2,5})(?:号室)?$/);
  return m ? { name: m[1], room: m[2].normalize("NFKC") } : { name: core, room: null };
}

export type NgAskedInput = {
  /** final-check に渡す名簿（"物件名 号室" 形式） */
  ng: ReadonlyArray<string>;
  /** お客様の今の番の文（連投をつないだ物でよい） */
  customerText?: string | null;
  /** 引用先の文（引用リプライの時） */
  quotedText?: string | null;
  /** ブレインの current_property（実在ゲート通過値） */
  currentProperty?: string | null;
  /** 本質（turn_contract）の asks[].property */
  askedProperties?: ReadonlyArray<string | null | undefined> | null;
};

/** 名簿から、今の番で聞かれている物件の行を外す。外した行も返す（ログ用） */
export function ngExcludeAsked(i: NgAskedInput): { ng: string[]; removed: string[] } {
  const sources = [i.customerText, i.quotedText, i.currentProperty, ...(i.askedProperties ?? [])]
    .map((s) => String(s ?? "")).filter((s) => s.trim().length > 0);
  if (!sources.length) return { ng: [...i.ng], removed: [] };
  const hay = normBuildingName(sources.join("\n"));
  const rawHay = sources.join("\n").normalize("NFKC");
  const roomsAsked = new Set(Array.from(rawHay.matchAll(/(?<![0-9])([0-9]{3,5})(?:号室|号|室)?(?![0-9万円㎡帖畳])/g)).map((m) => m[1]));
  const keep: string[] = [];
  const removed: string[] = [];
  for (const e of i.ng) {
    const { name, room } = splitNgEntry(e);
    const n = normBuildingName(name);
    if (n.length < 3 || !hay.includes(n)) { keep.push(e); continue; }
    // 同じ建物の別の号室だけを聞いている時は、この号室は残す（断られた部屋の守り）
    if (room && roomsAsked.size > 0 && !roomsAsked.has(room)) { keep.push(e); continue; }
    removed.push(e);
  }
  return { ng: keep, removed };
}

/**
 * route（最終チェックの ctx を作る所）から呼ぶ1か所。外せる行があれば印 fc_ng_asked（off でも付く＝効く番の印）を数え、
 * FC_NG_EXCLUDE_ASKED が on の時だけ狭めた名簿を返す（off は名簿そのまま＝今まで通り）。
 */
export function ngForFinalCheck(ng: ReadonlyArray<string>, o: {
  customerText?: string | null; quotedText?: string | null;
  brainMeta?: { current_property?: unknown; turn_contract?: { asks?: Array<{ property?: unknown }> | unknown } | null } | null;
  env?: Record<string, string | undefined>;
}): string[] {
  if (!ng.length) return [...ng];
  const asks = Array.isArray(o.brainMeta?.turn_contract?.asks) ? (o.brainMeta!.turn_contract!.asks as Array<{ property?: unknown }>) : [];
  const r = ngExcludeAsked({
    ng, customerText: o.customerText, quotedText: o.quotedText,
    currentProperty: typeof o.brainMeta?.current_property === "string" ? o.brainMeta.current_property : null,
    askedProperties: asks.map((a) => (typeof a?.property === "string" ? a.property : null)),
  });
  if (!r.removed.length) return [...ng];
  noteWriterMark("fc_ng_asked", 1);
  const on = ngExcludeAskedStagedOn(o.env);
  console.log(JSON.stringify({ tag: "final-check:ng-asked", on, removed: r.removed.slice(0, 5), kept: r.ng.length }));
  return on ? r.ng : [...ng];
}
