// scripts/lib/aix-registry.ts — AIX をデータベースで管理する表の行を作る（台帳 #1771・KB f79e159e・純関数・DB/LLM なし）
//
// 竹内さんの OK（確認事項 d9c1b1f7・12/26 20:03）「つくってよい（基本竹内で）／抜けないないようにちゃんと実行と反映していくように／これループで強化」
//   → 案ア: 画面のボタン×ピッカーに1行（aix_registry）＋竹内さんが押した番ごとの「なぜここで押したか」（aix_press_whys）を番の表とつなぐ。
//
// 形（直す前の理解・CLAUDE.md 8）:
//   ①形＝順に行う手（毎朝1回: 押した記録を読む → 番ごとの「なぜ」を作る → ボタンごとの行を作る → 2つの表に上書き）。分かれ道は無い
//   ②前提＝前: コードの一覧（aix-catalog の意味・使う時・境目／aix-map のブレインの知り方・おすすめ・送った後の記録／now-button の生まれた日）と
//      DB（aix_usage_logs＝全スタッフの押した記録・conductor_turn_vectors＝竹内さんの番・brain_decision_logs＝その時のブレインの読み）。
//      後: 表を読む所（ブレイン・AIX ブレイン・第2の竹内）＝次の段で配線（済みの線: 持つ→届く→使う→反映）。
//      例外: ブレインの判断が無い番（9/01 より前・お客様の発言から竹内さんの送信までの間に判断が無い）は読みを空にして数えない・画面に無い鍵（押した記録だけにある）は extra の行
//   ③入れ物＝鍵（catalogKeyOfPress の "ボタン" か "ボタン/ピッカーの値"）で2つの表をつなぐ。番の表は source_key（msg:<id>）で conductor_turn_vectors とつなぐ
//      （状況の文は写さない＝番の表から引く・写すのは駅・分かれ道・下の段の鍵とブレインの読みの短い欄だけ）
//   ④竹内さんの言葉の言い直し: 「AIX の一致が低いのは、それぞれの AIX のバックデータが取れていないから・なぜここで押すのかを理解できていない」
//      → ボタンごとに、意味と境目・押した数・ブレインの当たり・押した後に起きた事を1行にまとめ、竹内さんの押した番ごとに、その時の地図の位置と
//        ブレインの読み（AIX-META）と押した後を並べる。基準は竹内さんの番（全スタッフの数は参考の列）
//
// 2026-12-27 夕 #1771 ②（整理・LLM なし・竹内さん 12/27「AIXボタンそれぞれのボタンの意味とそれぞれのピッカーの意味ちゃんとデータベースにいれておく　整理して入れれば…」）:
//   ①形＝順に行う手（意味の欄を作る1手を「ボタン×ピッカーの行を作る」の中に足すだけ・分かれ道はボタン全体の行／ピッカーの行の2つ）
//   ②前提＝意味の正本はコード（aix-catalog の目的・送る情報・使う時・線・ピッカーの変わる事と兄弟との境目／aix-catalog-map の押す条件と隣／
//      aix-catalog-boundary-notes の境目の行／aix-dict-card の竹内さんの答えの境目）。表はその写し（毎朝上書き）＝竹内さんが確かめた意味は
//      コード（AIX_MEANING_CONFIRMED の KB の id）と設計知見に残り、朝の作り直しで消えない。例外: 一覧に無いボタン（押した記録だけ）は意味を空のまま
//   ③入れ物＝今ある列（meaning・when_use・boundary・decision_ids）に見出し（MEANING_HEAD）を付けて入れる（列は足さない・DDL なし）。
//      ピッカーの行で兄弟との境目が無い物は赤 no_sibling（まず押した数の多い5つのボタンだけ書いた）
//   ④言い直し: 「ボタンとピッカーの意味を整理して表に入れ、そこから竹内さんに確かめていけば質が上がる」→ 意味をばらばらの5か所から1行に集め、
//      出所（決めの id）を残し、確かめた物は確かめた印（KB の id）で守る
//
// 2026-12-30 #1771【線】①（統括役の OK の書面・LLM なし）: 決めの id の出所に対応表 aix-registry-decisions.ts（鍵→設計知見の P0/P1 の id8・
//   本文まで読んで付けた物だけ）を1つ足す。decision_ids と赤 no_decision_id だけが変わる（意味の欄・ブレインの一覧・判断は変えない・
//   ブレインはこの列を読まない）。押した記録だけの鍵（extra）には付けない
//
// 2026-12-30 夜 #2125 案4（統括役 16:50 の OK・LLM なし）: 画面の【物件について】のピッカーのうち一覧（AIX_CATALOG）に無い2つ
//   （入居日について about_move_in・設備について sent_equipment）を、表の行だけに足す（下の REGISTRY_ONLY_CATALOG）。押した記録は鍵
//   property_check_result/<値> で来るので、今までは extra（画面に無い鍵）と読まれ、意味と決めの id が空だった。一覧・ブレインの材料・画面・AIX の文は変えない
import { AIX_REGISTRY_DECISIONS, registryDecisionIdsOf, type RegistryDecisionFound } from "./aix-registry-decisions";
import { AIX_CATALOG, AIX_MEANING_CONFIRMED, MAIN_PICKER_FIELD, buttonMeaningOf, catalogKeyOfPress, topicKey, type CatalogEntry } from "../../app/lib/aix-catalog";
import { AIX_CATALOG_BOUNDARY_NOTES } from "../../app/lib/aix-catalog-boundary-notes";
import { BUTTON_MAP, SUB_ROWS, type ButtonMapRow } from "../../app/lib/aix-catalog-map";
import { AIX_LEARNED } from "../../app/lib/aix-catalog-learned";
import { aboutLabelOf } from "../../app/lib/aix-check-about";
import { KB_BOUNDARIES } from "../../app/lib/aix-dict-card";
import { AIX_RECORDS, aixMapGaps, aixMapRows, type AixMapRow } from "../../app/lib/aix-map";
import { MOVEIN_ABOUT_CHECK_PATTERN } from "../../app/lib/aix-movein-about";
import { moveInRouteWhen } from "../../app/lib/movein-doc-route"; // 2026-12-31 作業員W1（#2168）: 入居の分かれ道の表の字
import { PROPERTY_INFO_BUTTON } from "../../app/lib/aix-new-pickers";
import { AIX_PICKERS } from "../../app/lib/aix-pickers";
import { SENT_EQUIPMENT_CHECK_PATTERN } from "../../app/lib/aix-sent-equipment";
import { AIX_BUTTON_LABELS } from "../../app/lib/aix-taxonomy";
import { existedAt, jstDayOf } from "../../app/lib/now-button";

export const AIX_REGISTRY_V = "aix-registry@2";
export const AIX_REGISTRY_METRIC = "aix_registry:red";
/** ブレインの当たりを赤にする線（竹内さんの番でブレインの判断がある番が5以上・型の一致が半分未満） */
export const AIX_REGISTRY_LINES = { brainMinN: 5, brainHitMin: 0.5, recentDays: 30 } as const;
/** ブレインの読み（AIX-META）のうち表に写す欄（brain-layers.toFreshDigest の短い欄だけ・q（お客様の問いの文）は写さない） */
export const AIX_META_KEYS = ["intent", "emo", "emoF", "sig", "dir", "hes", "concern", "cond", "aix", "la", "ds", "ar", "timeline", "shift"] as const;

export type RowKind = "catalog" | "button_only" | "extra";
export const RED_CODES = ["never_pressed", "owner_zero", "no_meaning", "no_boundary", "no_sibling", "no_decision_id", "brain_unknown", "brain_regex", "result_not_in_material", "sub_result_not_in_material", "brain_low", "not_on_screen"] as const;
export type RedCode = (typeof RED_CODES)[number];
export const RED_JA: Readonly<Record<RedCode, string>> = {
  never_pressed: "誰も押していない",
  owner_zero: "竹内さんが押していない（基準の番が無い）",
  no_meaning: "意味（送る情報・使う時）が無い",
  no_boundary: "隣との境目が無い",
  no_sibling: "兄弟のピッカーとの境目（いつこちらを選ぶか）が無い",
  no_decision_id: "竹内さんの決めの id が無い",
  brain_unknown: "ブレインがこのピッカーを知らない",
  brain_regex: "おすすめが画面の決め打ち",
  result_not_in_material: "送った結果がブレインの材料に届かない",
  sub_result_not_in_material: "子のピッカーの結果がブレインの材料に届かない",
  brain_low: "ブレインの当たりが半分未満",
  not_on_screen: "画面の一覧に無い鍵（押した記録だけ）",
};

/** 全スタッフの押した記録（aix_usage_logs の1行） */
export type StaffPress = { aix_type: string | null; check_pattern: string | null; send_mode: string | null; app_sub_mode: string | null; picker_choices: unknown; created_at: string; conversation_id: string | null };
/** 竹内さんの AIX の番（conductor_turn_vectors の1行・aix_pickers.key が鍵） */
export type OwnerTurn = {
  /** turn_at＝その番のお客様の発言（続けて送った最初の通）の時刻・sent_at＝竹内さんの送信（source_key の通）の時刻 */
  // turn_at の正本は app/lib/conductor-turn-vectors.ts の TurnVectorRow（同じ列・2027-01-02 #2252）
  source_key: string; conversation_id: string; turn_at: string; sent_at: string | null; key: string | null;
  route_node: string | null; route_branch: string | null; route_substate: string | null;
  next_customer_kind: string | null; next_at: string | null; outcome_stage: string | null;
};
/** ブレインの判断（brain_decision_logs の1行・digest は読む時だけ）。decision_source＝判断の出所の符号（llm／rule:…／no_aix:rule:…／signal:…／promise:…） */
export type BrainDecision = { id: string; conversation_id: string; created_at: string; suggested_action: string | null; suggested_check_pattern: string | null; decision_source?: string | null };

export type PressWhy = {
  source_key: string; key: string; conversation_id: string; turn_at: string;
  station: string | null; branch: string | null; substate: string | null;
  existed: boolean | null;
  decision_id: string | null; decided_at: string | null; decision_source: string | null; aix_meta: Record<string, unknown> | null;
  /** ブレインの鍵（返信・判断なしは null）。type＝ボタンが同じか（判断が無い番は null）。
   *  picker＝ピッカーまで同じか（ブレインの記録がピッカーを持つのは物件確認した だけ・topicKey で結果の値を寄せる。他のボタンの番は比べられないので null） */
  brain_key: string | null; brain_type_hit: boolean | null; brain_picker_hit: boolean | null;
  next_kind: string | null; next_at: string | null; outcome_stage: string | null;
  v: string;
};

export type RegistryRow = {
  key: string; aix_type: string; button: string;
  picker_field: string | null; picker_value: string | null; picker_label: string | null;
  row_kind: RowKind;
  born_on: string | null; born_by: string; first_press_on: string | null;
  meaning: string | null; when_use: string | null; boundary: string | null; brain_selectable: boolean | null; scenes: string[];
  /** 竹内基準で学んだ意味があるか・竹内さんのお手本が足りないか（aix-catalog-learned） */
  has_learned: boolean; needs_owner_gold: boolean | null;
  /** 竹内さんの決めの id（一覧の文の中の8字＋学んだ意味の kb） */
  decision_ids: string[];
  owner_n: number; owner_n30: number; staff_n: number; staff_n30: number;
  brain_knows: string | null; brain_recommend: string | null;
  /** 竹内さんの押した番のうちブレインの判断がある番・ボタンが同じ番・ピッカーまで比べられる番・ピッカーまで同じ番 */
  brain_n: number; brain_type_hit: number; brain_picker_n: number; brain_picker_hit: number;
  /** ボタンが違った番で、ブレインが言っていた事（鍵か「返信」）と判断の出所（decision_source）の上位5 */
  miss_brain_top: Record<string, number>; miss_source_top: Record<string, number>;
  result_ledger: string | null; result_records: string[]; result_material: string | null; result_in_material: boolean | null;
  /** 子のピッカー（主のピッカーでない欄）で結果が材料に届かない物（ボタン全体の行だけに付ける） */
  sub_not_in_material: string[];
  next_top: Record<string, number>; outcome_top: Record<string, number>;
  red: RedCode[];
  v: string;
};

const s = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const typeOfKey = (key: string): string => key.split("/")[0];
/** 決めの id（設計知見の id の先頭8字）。字を1つ以上含む物だけ（20261226 のような日付を拾わない） */
const ID8 = /\b(?=[0-9a-f]*[a-f])[0-9a-f]{8}\b/g;

/** 文の中の決めの id（8桁の16進・字を1つ以上含む）。無ければ空 */
export function decisionIdsIn(...texts: ReadonlyArray<string | null | undefined>): string[] {
  const out = new Set<string>();
  for (const t of texts) for (const m of String(t ?? "").matchAll(ID8)) out.add(m[0]);
  return [...out].sort();
}

// ─── 意味の欄（#1771 ②・出所はコードの一覧だけ・見出しで中身を分ける） ──────────────────────────
/** 意味の欄の見出し（組み立てと赤の点検で同じ文字を使う） */
export const MEANING_HEAD = {
  purpose: "目的: ", info: "送る情報: ", effect: "変わる事: ", when: "使う時: ", have: "押す条件: ",
  sibling: "兄弟との境目: ", lines: "線: ", decided: "竹内さんの決め: ", note: "境目: ", near: "隣: ",
  /** 文の作り（画面の実物 aix-pickers の textType＝固定の文か AI か・どの道か）＝テンプレートの出所 */
  template: "文の作り: ",
  /** 竹内さんが確かめた印（AIX_MEANING_CONFIRMED の日と KB の id）＝朝の作り直しでも表に出る */
  confirmed: "確かめた: ",
} as const;
/** スタッフだけが知る情報の無いボタン（定型の文・フォームを送るだけ）の「送る情報」 */
export const NO_STAFF_INFO = "（スタッフだけが知る情報なし・定型の文やフォーム）";
export type MeaningCols = { meaning: string | null; when_use: string | null; boundary: string | null; ids: string[] };
const joinParts = (xs: ReadonlyArray<string | false | null | undefined>): string | null => {
  const v = xs.filter((x): x is string => typeof x === "string" && !!x.trim()).join("／");
  return v || null;
};
/** ボタンの押す条件・隣の表の行（物件確認した は画面のボタン2つの行） */
function mapRowsOf(aixType: string): Array<{ label: string | null; row: ButtonMapRow }> {
  const r = BUTTON_MAP[aixType];
  if (r) return [{ label: null, row: r }];
  if (aixType !== "property_check_result") return [];
  return ["物件確認した（募集状況）", "確認した（条件・交渉）"].flatMap((k) => (SUB_ROWS[k] ? [{ label: k, row: SUB_ROWS[k] }] : []));
}

/**
 * ボタン全体の行（ボタンだけの行・ピッカーの無いボタンの一覧の行）の意味。
 *   意味＝目的・送る情報／使う時＝使う時・押す条件／境目＝線（今ブレインが読む文）・竹内さんの決めの境目（aix-dict-card の答え）・境目の行・隣のボタン
 */
export function buttonMeaningCols(aixType: string): MeaningCols {
  const b = buttonMeaningOf(aixType);
  if (!b) return { meaning: null, when_use: null, boundary: null, ids: [] };
  const maps = mapRowsOf(aixType);
  const lab = (l: string | null, x: string) => (l ? `【${l}】${x}` : x);
  const kb = KB_BOUNDARIES.filter((x) => x.aix === aixType || x.vs === aixType);
  const note = AIX_CATALOG_BOUNDARY_NOTES[aixType] ?? "";
  return {
    meaning: joinParts([b.purpose && MEANING_HEAD.purpose + b.purpose, MEANING_HEAD.info + (b.staffOnly || NO_STAFF_INFO), AIX_PICKERS[aixType]?.textType && MEANING_HEAD.template + AIX_PICKERS[aixType]!.textType]),
    when_use: joinParts([b.when && MEANING_HEAD.when + b.when, ...maps.map((m) => m.row.have && MEANING_HEAD.have + lab(m.label, m.row.have))]),
    boundary: joinParts([
      b.lines && MEANING_HEAD.lines + b.lines,
      ...kb.map((x) => `${MEANING_HEAD.decided}${x.when}→${x.take}（${x.source}）`),
      note && MEANING_HEAD.note + note,
      ...maps.map((m) => m.row.near && MEANING_HEAD.near + lab(m.label, m.row.near)),
    ]),
    ids: decisionIdsIn(b.purpose, b.staffOnly, b.when, b.lines, note, ...kb.map((x) => x.source), ...maps.flatMap((m) => [m.row.have, m.row.near])),
  };
}

/**
 * ピッカーの行の意味。変わる事・兄弟との境目（PICKER_MEANING）がある物は見出し付きで、無い物は今まで通り（送る情報・使う時・線）。
 *   兄弟との境目の無い行は赤 no_sibling（redOf が見出しで見る）
 */
export function pickerMeaningCols(e: Pick<CatalogEntry, "staffOnly" | "when" | "lines" | "effect" | "sibling">): MeaningCols {
  const info = MEANING_HEAD.info + (e.staffOnly || NO_STAFF_INFO);
  return {
    meaning: e.effect ? joinParts([MEANING_HEAD.effect + e.effect, info]) : s(e.staffOnly),
    when_use: s(e.when),
    boundary: e.sibling ? joinParts([MEANING_HEAD.sibling + e.sibling, e.lines && MEANING_HEAD.lines + e.lines]) : s(e.lines),
    ids: decisionIdsIn(e.staffOnly, e.when, e.lines, e.effect, e.sibling),
  };
}

/** ブレインの判断の鍵（返信・判断なしは null）。押した記録と同じ関数で鍵にする */
export function brainKeyOf(d: Pick<BrainDecision, "suggested_action" | "suggested_check_pattern"> | null | undefined): string | null {
  const a = s(d?.suggested_action);
  if (!a || a === "reply" || a === "none" || a === "no_action") return null;
  return catalogKeyOfPress({ aix_type: a, check_pattern: s(d?.suggested_check_pattern) }).key;
}

/** ブレインの読み（digest）から表に写す欄だけ取り出す（空なら null） */
export function aixMetaOf(digest: unknown): Record<string, unknown> | null {
  if (!digest || typeof digest !== "object" || Array.isArray(digest)) return null;
  const d = digest as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of AIX_META_KEYS) { const v = d[k]; if (v !== undefined && v !== null && v !== "") out[k] = v; }
  return Object.keys(out).length ? out : null;
}

/**
 * 押した番のブレインの判断＝お客様の発言（turn_at）から竹内さんの送信（sent_at）までの間で一番新しい判断（同じ会話）。無ければ null。
 *   竹内さんが押す時に見えていたブレインの読み。押す前で一番新しい判断（turn_at より前）を取ると前の番の判断になる（12/27 本番 644番で確かめた:
 *   前の番の取り方はボタンが同じ 67/323＝20.7%・この取り方は 191/387＝49.4%。見張りの番 line_watch_turns.decision_id とも 343/357 で同じ）
 */
export function decisionForTurn(turnAt: string, sentAt: string | null, decisions: ReadonlyArray<BrainDecision>): BrainDecision | null {
  const a = Date.parse(turnAt), b = sentAt ? Date.parse(sentAt) : NaN;
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  let best: BrainDecision | null = null, bestMs = -Infinity;
  for (const d of decisions) {
    const ms = Date.parse(d.created_at);
    if (!Number.isFinite(ms) || ms < a || ms > b) continue;
    if (ms > bestMs) { best = d; bestMs = ms; }
  }
  return best;
}

/** 竹内さんの押した番ごとの「なぜ」（その時の地図の位置・ブレインの読み・押した後）。鍵の無い番は作らない */
export function buildPressWhys(turns: ReadonlyArray<OwnerTurn>, decisionsByConv: ReadonlyMap<string, ReadonlyArray<BrainDecision>>, digestById: ReadonlyMap<string, unknown>): PressWhy[] {
  const out: PressWhy[] = [];
  for (const t of turns) {
    const key = s(t.key);
    if (!key) continue;
    const d = decisionForTurn(t.turn_at, t.sent_at, decisionsByConv.get(t.conversation_id) ?? []);
    const bk = d ? brainKeyOf(d) : null;
    const sameType = !!bk && typeOfKey(bk) === typeOfKey(key);
    // ピッカーまで比べるのは物件確認した の番だけ（ブレインの記録がピッカーを持つのはここだけ）。他のボタンは null
    const pickerHit = !d || typeOfKey(key) !== "property_check_result" ? null : !bk || !sameType ? false : topicKey(bk) === topicKey(key);
    const ex = existedAt(key, t.turn_at);
    out.push({
      source_key: t.source_key, key, conversation_id: t.conversation_id, turn_at: t.turn_at,
      station: s(t.route_node), branch: s(t.route_branch), substate: s(t.route_substate),
      existed: ex.existed,
      decision_id: d?.id ?? null, decided_at: d?.created_at ?? null, decision_source: d ? s(d.decision_source)?.slice(0, 120) ?? null : null,
      aix_meta: d ? aixMetaOf(digestById.get(d.id)) : null,
      brain_key: bk, brain_type_hit: d ? sameType : null, brain_picker_hit: pickerHit,
      next_kind: s(t.next_customer_kind), next_at: s(t.next_at), outcome_stage: s(t.outcome_stage),
      v: AIX_REGISTRY_V,
    });
  }
  return out;
}

type MapInfo = { knows: AixMapRow["brainKnows"] | null; recommend: string | null; notInMaterial: boolean; subNotIn: string[] };
const KNOW_RANK: Readonly<Record<AixMapRow["brainKnows"], number>> = { catalog: 2, button: 1, no: 0 };
/**
 * ボタン×主のピッカーの地図の行（aix-map が正本）。ピッカーの無いボタンは pickerKey が null の行・それも無ければボタンの子の行の一番よい知り方。
 *   子のピッカー（主のピッカーでない欄）の「結果が材料に届かない」は subNotIn に（ボタン全体の行だけが使う）
 */
function mapInfoOf(aixType: string, field: string | null, rows: ReadonlyArray<AixMapRow>, notIn: ReadonlySet<string>): MapInfo {
  const mine = rows.filter((x) => x.aixType === aixType);
  if (!mine.length) return { knows: null, recommend: null, notInMaterial: false, subNotIn: [] };
  const idOf = (x: AixMapRow) => `${x.aixType}.${x.pickerKey ?? "-"}`;
  const subNotIn = mine.filter((x) => x.pickerKey !== null && x.pickerKey !== field).map(idOf).filter((id) => notIn.has(id)).sort();
  const main = mine.find((x) => (field ? x.pickerKey === field : x.pickerKey === null)) ?? null;
  if (!main) {
    let knows: AixMapRow["brainKnows"] = "no";
    for (const x of mine) if (KNOW_RANK[x.brainKnows] > KNOW_RANK[knows]) knows = x.brainKnows;
    return { knows, recommend: null, notInMaterial: false, subNotIn };
  }
  return { knows: main.brainKnows, recommend: `${main.recommend.source}:${main.recommend.where}`.slice(0, 120), notInMaterial: notIn.has(idOf(main)), subNotIn };
}

const top = (m: Map<string, number>, n = 5): Record<string, number> => Object.fromEntries([...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n));
const bump = (m: Map<string, number>, k: string | null) => { const key = k ?? "-"; m.set(key, (m.get(key) ?? 0) + 1); };

// ─── 表の行だけに足す一覧の鍵（#2125 案4・2026-12-30 W1・統括役 16:50 の OK・LLM なし） ──────────────────────────
//   ①形＝順に行う手（行を作る一覧の既定に2つ足すだけ・分かれ道なし）
//   ②前提＝画面の【物件について】のピッカー（app/lib/aix-check-about の ABOUT_MAIN_CHOICES）のうち2つが一覧（AIX_CATALOG）に無い:
//      入居日について（about_move_in）は check_pattern の主のピッカーの値に無い（物件について の画面だけにある）。
//      設備について（sent_equipment）は値にあるが、一覧を作る所（aix-catalog の buildAixCatalog）が同じ名札「設備について」の mgmt_equipment と1つにまとめて落とす。
//      押した記録は鍵 property_check_result/<値> で来る（catalogKeyOfPress）ので、今までは extra（画面に無い鍵・赤 not_on_screen）と読まれ、意味と決めの id が空だった。
//      退去予定日（vacate_date）・初期費用（mgmt_initial_cost）・その他（mgmt_*）は一覧の鍵と同じ値なので一覧の行に入る（足さない）
//   ③入れ物＝この表の行だけ（AIX_CATALOG・ブレインの一覧・画面・AIX の文は変えない＝ブレインの材料は1文字も変わらない）。
//      兄弟との境目（sibling）はまだ書かない＝ほかのピッカーと同じく赤 no_sibling（境目の書面は別に出す）。一覧に同じ鍵が入ったら一覧の行を使う。
//      brainSelectable＝ブレインの出口の名簿（app/lib/brain-check-pattern）が読む値か（about_move_in は AIX_MOVEIN_ABOUT_PICKER・sent_equipment は送った物件の設備のスイッチの時に読む）
//   ④言い直し: 画面にあるのに表で「画面に無い」と読まれていた2つのピッカーに、意味（送る情報・使う時・線）と決めの出所を持たせる
//   意味の文は私の要約（出所はコードの注と決め 2331d3a4（12/31 に 7b576a28 へ）・b2bcbbe4・379f3ca0・7aef7138・cd550b96 の本文・竹内さんの言葉そのものではない）。決めの id は aix-registry-decisions の表だけに書く
const PCR = "property_check_result";
const aboutPicker = (value: string): NonNullable<CatalogEntry["picker"]> => ({ field: MAIN_PICKER_FIELD[PCR] ?? "check_pattern", value, label: aboutLabelOf(value) ?? value });
export const REGISTRY_ONLY_CATALOG: readonly CatalogEntry[] = [
  {
    key: `${PCR}/${MOVEIN_ABOUT_CHECK_PATTERN}`, aixType: PCR, button: PROPERTY_INFO_BUTTON, picker: aboutPicker(MOVEIN_ABOUT_CHECK_PATTERN),
    staffOnly: "資料（募集の図面・物件ページ）で見た入居できる時期（空室・即入居など）",
    // 2026-12-31 作業員W1（#2168・7b576a28）: 資料の分け方は入居の分かれ道の表（movein-doc-route）の字＝(4) 空室だけ の行を替えるとここも動く
    when: `特定の物件の入居日（いつから住めるか）を聞かれ、資料が ${moveInRouteWhen("about")} の時（入居日が分かる記載）`,
    lines: `資料が ${moveInRouteWhen("mgmt")} の時は 確認した（条件・交渉）→管理会社に確認した（聞かれた番は確認の約束の返信が先）・空きの有無は 物件確認した（募集状況）`,
    brainSelectable: true, scenes: ["question"],
  },
  {
    key: `${PCR}/${SENT_EQUIPMENT_CHECK_PATTERN}`, aixType: PCR, button: PROPERTY_INFO_BUTTON, picker: aboutPicker(SENT_EQUIPMENT_CHECK_PATTERN),
    staffOnly: "送った物件のうち、資料で確かめてその設備（温水洗浄便座 等）がある部屋（物件ごとに あり／なし）",
    when: "送った物件の中に、ある設備が付いた部屋があるかを聞かれた（設備の問いは資料に書いてあってもこのピッカー）",
    lines: "資料に記載が無い物件は 確認した（条件・交渉）→設備について（mgmt_equipment）で別に送る・送った物件に1つも無い時は探し直す約束まで書く",
    brainSelectable: true, scenes: ["question"],
  },
];
/** 一覧の後ろに表の行だけの鍵を足す（一覧に同じ鍵があれば一覧の行だけ＝上書きしない・2つ目を足さない） */
export function withRegistryOnly(base: ReadonlyArray<CatalogEntry>, extra: ReadonlyArray<CatalogEntry> = REGISTRY_ONLY_CATALOG): CatalogEntry[] {
  const have = new Set(base.map((e) => e.key));
  return [...base, ...extra.filter((e) => !have.has(e.key))];
}
/** 表の行を作る一覧の既定（コードの一覧＋表の行だけの2つ） */
export const AIX_REGISTRY_CATALOG: readonly CatalogEntry[] = withRegistryOnly(AIX_CATALOG);

export type RegistryInput = {
  staff: ReadonlyArray<StaffPress>;
  owner: ReadonlyArray<OwnerTurn>;
  whys: ReadonlyArray<PressWhy>;
  nowMs: number;
  /** 試験の会話か（全スタッフの数から外す） */
  isTest?: (conversationId: string | null) => boolean;
  /** 行を作る一覧（既定は AIX_REGISTRY_CATALOG＝コードの一覧＋表の行だけの2つ・#2125 案4） */
  catalog?: ReadonlyArray<CatalogEntry>;
  /** 竹内さんが意味を確かめた鍵（既定はコードの AIX_MEANING_CONFIRMED・試験で差し替える） */
  confirmed?: Readonly<Record<string, { kb: string; on: string }>>;
  /** 鍵ごとの竹内さんの決めの id（既定はコードの AIX_REGISTRY_DECISIONS・試験で差し替える・#1771 ①） */
  decisions?: Readonly<Record<string, RegistryDecisionFound>>;
  mapRows?: ReadonlyArray<AixMapRow>;
};

/** ボタン×ピッカーの行（一覧の鍵＋ピッカーのあるボタンのボタンだけの行＋押した記録だけにある鍵） */
export function buildRegistryRows(input: RegistryInput): RegistryRow[] {
  const catalog = input.catalog ?? AIX_REGISTRY_CATALOG;
  const confirmedMap = input.confirmed ?? AIX_MEANING_CONFIRMED;
  const decisionsMap = input.decisions ?? AIX_REGISTRY_DECISIONS;
  const mapRows = input.mapRows ?? aixMapRows();
  const notIn: ReadonlySet<string> = new Set(aixMapGaps(mapRows).notInMaterial);
  const d30 = input.nowMs - AIX_REGISTRY_LINES.recentDays * 86_400_000;
  const isTest = input.isTest ?? (() => false);

  type Count = { n: number; n30: number; first: string | null };
  const staff = new Map<string, Count>();
  for (const u of input.staff) {
    if (isTest(u.conversation_id)) continue;
    const k = catalogKeyOfPress({ aix_type: u.aix_type, check_pattern: u.check_pattern, send_mode: u.send_mode, app_sub_mode: u.app_sub_mode, picker_choices: u.picker_choices }).key;
    if (!k) continue;
    const c = staff.get(k) ?? { n: 0, n30: 0, first: null };
    c.n++; if (Date.parse(u.created_at) >= d30) c.n30++;
    const day = jstDayOf(u.created_at); if (day && (!c.first || day < c.first)) c.first = day;
    staff.set(k, c);
  }
  const owner = new Map<string, Count>();
  for (const t of input.owner) {
    const k = s(t.key); if (!k) continue;
    const c = owner.get(k) ?? { n: 0, n30: 0, first: null };
    c.n++; if (Date.parse(t.turn_at) >= d30) c.n30++;
    const day = jstDayOf(t.turn_at); if (day && (!c.first || day < c.first)) c.first = day;
    owner.set(k, c);
  }
  type Brain = { n: number; typeHit: number; pickerN: number; pickerHit: number; missBrain: Map<string, number>; missSource: Map<string, number>; next: Map<string, number>; outcome: Map<string, number> };
  const brain = new Map<string, Brain>();
  for (const w of input.whys) {
    const b = brain.get(w.key) ?? { n: 0, typeHit: 0, pickerN: 0, pickerHit: 0, missBrain: new Map<string, number>(), missSource: new Map<string, number>(), next: new Map<string, number>(), outcome: new Map<string, number>() };
    if (w.decision_id) {
      b.n++;
      if (w.brain_type_hit) b.typeHit++;
      else { bump(b.missBrain, w.brain_key ?? "返信"); bump(b.missSource, w.decision_source); }
      if (w.brain_picker_hit !== null) { b.pickerN++; if (w.brain_picker_hit) b.pickerHit++; }
    }
    bump(b.next, w.next_kind); bump(b.outcome, w.outcome_stage);
    brain.set(w.key, b);
  }

  const rows: RegistryRow[] = [];
  const seen = new Set<string>();
  const push = (key: string, aixType: string, button: string, picker: CatalogEntry["picker"], kind: RowKind, e: CatalogEntry | null) => {
    if (seen.has(key)) return;
    seen.add(key);
    const field = picker?.field ?? (kind === "button_only" ? MAIN_PICKER_FIELD[aixType] ?? null : null);
    const mi = mapInfoOf(aixType, field, mapRows, notIn);
    const wholeButton = kind === "button_only" || (kind === "catalog" && !picker);
    const learned = AIX_LEARNED[key] ?? null;
    const ex = existedAt(key, new Date(input.nowMs).toISOString());
    const sc = staff.get(key), oc = owner.get(key), bc = brain.get(key);
    const rec = AIX_RECORDS[aixType] ?? null;
    // 意味の欄（#1771 ②）: ボタン全体の行はボタンの意味・ピッカーの行はピッカーの意味。押した記録だけの鍵（extra）は空のまま
    const mc: MeaningCols = kind === "extra" ? { meaning: null, when_use: null, boundary: null, ids: [] } : wholeButton ? buttonMeaningCols(aixType) : pickerMeaningCols(e ?? { staffOnly: "", when: "" });
    const confirmed = confirmedMap[key] ?? null;
    // 竹内さんが確かめた鍵は意味の欄に印（日と KB の id）を付け、お手本の不足（needs_owner_gold）を外す（統括役 12/27 の OK「ownerConfirmed なら needs_owner_gold=false」）
    const meaning = confirmed ? joinParts([mc.meaning, `${MEANING_HEAD.confirmed}竹内さん ${confirmed.on}（${confirmed.kb}）`]) : mc.meaning, whenUse = mc.when_use, boundary = mc.boundary;
    const firsts = [sc?.first ?? null, oc?.first ?? null].filter((x): x is string => typeof x === "string").sort();
    const row: RegistryRow = {
      key, aix_type: aixType, button,
      picker_field: picker?.field ?? null, picker_value: picker?.value ?? null, picker_label: picker?.label ?? null,
      row_kind: kind,
      born_on: ex.from, born_by: ex.by, first_press_on: firsts[0] ?? null,
      meaning, when_use: whenUse, boundary, brain_selectable: e ? e.brainSelectable : null, scenes: e ? [...e.scenes] : [],
      has_learned: !!learned, needs_owner_gold: confirmed ? false : learned ? learned.needsOwnerGold : null,
      decision_ids: [...new Set([...mc.ids, ...(learned?.kb ?? []), ...(confirmed ? [confirmed.kb] : []), ...(kind === "extra" ? [] : registryDecisionIdsOf(key, decisionsMap))].filter((x) => /^[0-9a-f]{8}$/.test(x)))].sort(),
      owner_n: oc?.n ?? 0, owner_n30: oc?.n30 ?? 0, staff_n: sc?.n ?? 0, staff_n30: sc?.n30 ?? 0,
      brain_knows: mi.knows, brain_recommend: mi.recommend,
      brain_n: bc?.n ?? 0, brain_type_hit: bc?.typeHit ?? 0, brain_picker_n: bc?.pickerN ?? 0, brain_picker_hit: bc?.pickerHit ?? 0,
      miss_brain_top: bc ? top(bc.missBrain) : {}, miss_source_top: bc ? top(bc.missSource) : {},
      result_ledger: rec?.ledger ?? null, result_records: rec ? [...rec.records] : [], result_material: rec?.material ?? null, result_in_material: rec ? !mi.notInMaterial : null,
      sub_not_in_material: wholeButton ? mi.subNotIn : [],
      next_top: bc ? top(bc.next) : {}, outcome_top: bc ? top(bc.outcome) : {},
      red: [],
      v: AIX_REGISTRY_V,
    };
    row.red = redOf(row);
    rows.push(row);
  };
  for (const e of catalog) push(e.key, e.aixType, e.button, e.picker, "catalog", e);
  // ピッカーのあるボタンは、ピッカーの記録が無い押した番（catalogKeyOfPress の button_only）を受けるボタンだけの行も持つ
  for (const t of [...new Set(catalog.filter((e) => e.picker).map((e) => e.aixType))]) {
    push(t, t, AIX_PICKERS[t]?.button ?? AIX_BUTTON_LABELS[t] ?? t, null, "button_only", null);
  }
  // 押した記録だけにある鍵（画面の一覧に無い）
  for (const k of [...new Set([...staff.keys(), ...owner.keys()])].sort()) {
    const t = typeOfKey(k);
    push(k, t, AIX_PICKERS[t]?.button ?? AIX_BUTTON_LABELS[t] ?? t, null, "extra", null);
  }
  return rows;
}

/**
 * 行の赤の理由（並びは RED_CODES の順）。ブレインの知り方・おすすめ・材料はピッカー（欄）の性質なので、ボタン全体の行
 * （ボタンだけの行・ピッカーの無いボタンの一覧の行）だけに付ける（値の行に付けると1つの欄の穴が値の数だけ赤になる）
 */
export function redOf(r: RegistryRow): RedCode[] {
  const whole = r.row_kind === "button_only" || (r.row_kind === "catalog" && r.picker_value === null);
  const red = new Set<RedCode>();
  if (r.owner_n === 0 && r.staff_n === 0) red.add("never_pressed");
  else if (r.owner_n === 0) red.add("owner_zero");
  // 2026-12-27 #1771 ②: ボタンだけの行も意味を持つ（ボタンの意味）＝意味・境目・決めの id の赤はボタンだけの行にも付ける
  if (r.row_kind === "catalog" || r.row_kind === "button_only") {
    if (!r.meaning && !r.when_use) red.add("no_meaning");
    if (!r.boundary) red.add("no_boundary");
    if (!r.decision_ids.length) red.add("no_decision_id");
  }
  // ピッカーの行は兄弟との境目（いつこちらを選ぶか）を自分で持つ（ボタンの線を受け継いだだけでは境目にならない）
  if (r.row_kind === "catalog" && r.picker_value !== null && !(r.boundary ?? "").startsWith(MEANING_HEAD.sibling)) red.add("no_sibling");
  if (whole) {
    if (r.brain_knows === "no") red.add("brain_unknown");
    if (r.brain_recommend && /^(regex|brain_card_only):/.test(r.brain_recommend)) red.add("brain_regex");
    if (r.result_in_material === false) red.add("result_not_in_material");
    if (r.sub_not_in_material.length) red.add("sub_result_not_in_material");
  }
  if (r.brain_n >= AIX_REGISTRY_LINES.brainMinN && r.brain_type_hit / r.brain_n < AIX_REGISTRY_LINES.brainHitMin) red.add("brain_low");
  if (r.row_kind === "extra") red.add("not_on_screen");
  return RED_CODES.filter((c) => red.has(c));
}

/** 赤の理由ごとの行の数（quality_daily の detail と朝の1行） */
export function redCounts(rows: ReadonlyArray<RegistryRow>): Record<RedCode, number> {
  const out = Object.fromEntries(RED_CODES.map((c) => [c, 0])) as Record<RedCode, number>;
  for (const r of rows) for (const c of r.red) out[c]++;
  return out;
}

/** 毎朝の1行（quality_daily・1日1行の上書き・value＝赤の行の数） */
export function registryQualityRow(rows: ReadonlyArray<RegistryRow>, whys: ReadonlyArray<PressWhy>, day: string) {
  const redRows = rows.filter((r) => r.red.length).length;
  const withDecision = whys.filter((w) => w.decision_id).length;
  return {
    day, metric: AIX_REGISTRY_METRIC, scope: "takeuchi", value: redRows, n: rows.length, source: "scripts/aix-registry-build.ts",
    detail: {
      v: AIX_REGISTRY_V, rows: rows.length, byKind: { catalog: rows.filter((r) => r.row_kind === "catalog").length, button_only: rows.filter((r) => r.row_kind === "button_only").length, extra: rows.filter((r) => r.row_kind === "extra").length },
      red: redCounts(rows), whys: whys.length, whysWithDecision: withDecision, whysTypeHit: whys.filter((w) => w.brain_type_hit).length,
      whysPickerN: whys.filter((w) => w.brain_picker_hit !== null).length, whysPickerHit: whys.filter((w) => w.brain_picker_hit).length,
    },
  };
}

// ─── 書く所（読みは呼ぶ側・ここは書くだけ） ──────────────────────────
/** 表ごとの一意の鍵（upsert の onConflict） */
export const AIX_REGISTRY_UPSERT = { aix_registry: "key", aix_press_whys: "source_key", quality_daily: "day,metric,scope" } as const;
/** 回してよい時（営業時間 9〜22時は DB の全件読みをしない決まりの外＝22時〜翌9時の前） */
export function aixRegistryWindowOk(nowMs: number): boolean {
  const h = new Date(nowMs + 9 * 3_600_000).getUTCHours();
  return h >= 22 || h < 9;
}
type WriteRes = PromiseLike<{ error: { message: string } | null }>;
export type RegistryWriteClient = {
  from: (t: string) => {
    upsert: (rows: unknown[], o: { onConflict: string }) => WriteRes;
    update: (v: Record<string, unknown>) => { lt: (col: string, val: string) => WriteRes };
  };
};
/**
 * 2つの表に上書き（今回の行は is_current=true・今回書かなかった古い行は is_current=false にする＝消さない・柱9 の退役は消さない）＋
 * quality_daily に1日1行（day・metric・scope で上書き）。書けない時は投げる（黙って0にしない）
 */
export async function writeAixRegistry(
  sb: RegistryWriteClient, rows: ReadonlyArray<RegistryRow>, whys: ReadonlyArray<PressWhy>, q: ReturnType<typeof registryQualityRow>, builtAt: string, chunk = 200,
): Promise<{ registry: number; whys: number }> {
  const put = async (table: "aix_registry" | "aix_press_whys", xs: ReadonlyArray<object>) => {
    for (let i = 0; i < xs.length; i += chunk) {
      const { error } = await sb.from(table).upsert(xs.slice(i, i + chunk).map((x) => ({ ...x, is_current: true, built_at: builtAt })), { onConflict: AIX_REGISTRY_UPSERT[table] });
      if (error) throw new Error(`${table}: ${error.message}`);
    }
  };
  await put("aix_registry", rows);
  await put("aix_press_whys", whys);
  for (const table of ["aix_registry", "aix_press_whys"] as const) {
    const { error } = await sb.from(table).update({ is_current: false }).lt("built_at", builtAt);
    if (error) throw new Error(`${table} の古い行: ${error.message}`);
  }
  const { error } = await sb.from("quality_daily").upsert([q], { onConflict: AIX_REGISTRY_UPSERT.quality_daily });
  if (error) throw new Error(`quality_daily ${q.metric}: ${error.message}`);
  return { registry: rows.length, whys: whys.length };
}
