// app/lib/aix-catalog-about-siblings.ts — ブレインの AIX の一覧（aix-catalog.ts の catalogBlockForBrain）に【物件について】の兄弟のピッカー
//   設備について（sent_equipment）を出し、確認した（条件・交渉）の 設備について（mgmt_equipment）の線を境目の文にする（純関数・DB/LLM なし）
//
// なぜ（2026-12-31 作業員W1・台帳 #2125 案5・統括役 12/31 13時台の頼みと OK＝乙「設備だけ」）:
//   入口と出口のずれ: 出口（brain-check-pattern の normalizeBrainCheckPattern）は SENT_SCOPE_EQUIPMENT_AIX の時に sent_equipment を読む
//   （本番は 12/30 09:23 から all）。ところが一覧を作る所（aix-catalog の buildAixCatalog）が、同じ名札「設備について」の mgmt_equipment と
//   1つにまとめて sent_equipment を落とす＝ブレインの一覧に【物件について→設備について】が出ない。ブレインが sent_equipment を知る道は、
//   送った範囲の語が揃う番の材料の1行（sent-scope-equipment-question）だけだった。
//   さらに一覧の 設備について（mgmt_equipment）の線は、資料に書いてある設備は返信、のまま＝今の決め（私の要約: 設備は資料にあっても
//   AIX【物件について→設備について】・7aef7138・ebf25577）を古い線が上書きする（根本③）。
//   数（手元の結果のファイル・12/31）: 全部の結果 963回・12,864答えで、生の sent_equipment は 26（全部 q565・最後の道まで残ったのは 25）。
//   q565 は返信 8/42・mgmt_equipment 4/42、q088（返信が言ってはいけない）は返信 11/42。本番の押下は 90日で sent_equipment 0・mgmt_equipment 3。
// 置き方:
//   ・定数 AIX_CATALOG は変えない（辞書・地図・表の行など全部の使い手が off でも変わるため）。ブレインの一覧を作る所でだけ兄弟の行を足す。
//   ・スイッチ AIX_CATALOG_ABOUT_SIBLINGS（段階・既定 off）。off は一覧が1字も変わらない（試験で今の main の一覧と比べた）。
//   ・兄弟は出口が読む時だけ出す（SENT_SCOPE_EQUIPMENT_AIX も on の時だけ）＝ブレインが出口で捨てられる値を知らされる事は無い。
//   ・入居日（about_move_in・mgmt_move_in・move_in_date）は入れない。場面の証拠の入居日の読み（aix-scene-evidence → aix-movein-about の 12/11 の読み）と
//     今の決め 2331d3a4 が食い違うので、一覧の行だけ直すと同じ番に逆の手掛かりが2つ届く（統括役 12/31・次の行で一緒に作る）。
//   ・画面（aix-pickers・AixModal・aix/action）と brain-core は触らない。読むのは staged-global だけ（画面の束に switch-stage を入れない）。
//   ・行の文は私の要約（出所は決め 379f3ca0・2d752774・7aef7138・ebf25577・cd550b96・1a149e22 の本文。竹内さんの言葉そのものではない）。
// 自己点検: catalogExitGaps（一覧に出る値を出口が読むか・出口が読む値が一覧に出るか）を試験が全部の場面で当てる。
import type { CatalogEntry } from "./aix-catalog";
import { AIX_PICKERS } from "./aix-pickers";
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
const envOf = (env?: Env): Env => env ?? (typeof process !== "undefined" ? process.env : {});

export const AIX_CATALOG_ABOUT_SIBLINGS_SWITCH = "AIX_CATALOG_ABOUT_SIBLINGS";
/** on＝ブレインの一覧に【物件について】の兄弟の行と境目の線を出す（段階・既定 off・env の =on も効く） */
export function aboutSiblingsOn(env?: Env): boolean {
  return stagedOnGlobal("AIX_CATALOG_ABOUT_SIBLINGS", envOf(env));
}
/** 出口が sent_equipment を読むか（sent-scope-equipment-question の sentScopeEquipmentAixOn と同じスイッチ・ここは staged-global で読む） */
export function sentEquipmentExitOn(env?: Env): boolean {
  return stagedOnGlobal("SENT_SCOPE_EQUIPMENT_AIX", envOf(env));
}
/** 兄弟の行を出す時か（このスイッチと出口の両方） */
export function sentEquipmentSiblingOn(env?: Env): boolean {
  return aboutSiblingsOn(env) && sentEquipmentExitOn(env);
}

const PCR = "property_check_result";
export const SENT_EQUIPMENT_VALUE = "sent_equipment";
export const SENT_EQUIPMENT_KEY = `${PCR}/${SENT_EQUIPMENT_VALUE}`;
export const MGMT_EQUIPMENT_KEY = `${PCR}/mgmt_equipment`;
/** 同じボタン【物件について】の今ある行（場面・ボタン名・送る情報の頭はこの行から写す＝同じ組に並ぶ） */
export const ROOM_VACANCIES_KEY = `${PCR}/room_vacancies`;

/** 兄弟の行の文（私の要約） */
export const SENT_EQUIPMENT_STAFF_ONLY = "送った物件のうち、資料で確かめてその設備がある部屋（物件ごとに あり／なし／資料に無い）";
export const SENT_EQUIPMENT_WHEN = "送った物件（1件でも）の設備の有無を聞かれた（資料に書いてあっても返信にせずこのピッカー・約束を挟まない・7aef7138・2d752774）";
export const SENT_EQUIPMENT_LINES = "資料に記載が無い物件は 確認した（条件・交渉）→設備について（mgmt_equipment）で別に送る・送った物件に1つも無い時の探し直す約束もこの AIX の文に入る（379f3ca0）";
/** 確認した→設備について（mgmt_equipment）の境目の線（今の一覧の、資料に書いてある設備は返信、の線と差し替える） */
export const MGMT_EQUIPMENT_BOUNDARY = "送った資料に記載が無い設備を管理会社に確かめた結果（確認の約束の返信を挟まずすぐこの AIX・cd550b96／18時以降は明日確認の返信→翌日この AIX・1a149e22）。"
  + "資料に書いてある設備は返信にせず 物件について→設備について（sent_equipment・7aef7138・2d752774）";
/** 【物件について】の送る情報に足す字（組に兄弟の行がある時だけ） */
export const ABOUT_INFO_TAIL = "／送った物件の資料で確かめた設備の有無（資料の事実）";

/** 画面の check_pattern の選択肢の sent_equipment（名札は画面の物を使う＝画面の名前が変わってもずれない） */
function screenOption(value: string): { value: string; label: string } | null {
  const o = (AIX_PICKERS[PCR]?.pickers.find((p) => p.key === "check_pattern")?.options ?? []).find((x) => x.value === value);
  return o ? { value: o.value, label: o.label } : null;
}
/** 一覧の文の中の兄弟の行の頭（印と試験が使う） */
export function sentEquipmentLineHead(): string {
  const o = screenOption(SENT_EQUIPMENT_VALUE);
  return o ? `・${o.label}（${o.value}）: ` : "";
}

/**
 * 一覧の行に兄弟（物件について→設備について）を足す。足す所は同じボタンの 募集号室について の直後。
 *   off・出口が読まない・同じ組の行が無い・一覧にもう同じ鍵がある・画面の選択肢に無い時は、受け取った配列をそのまま返す（1字も変えない）。
 */
export function withAboutSiblings(rows: CatalogEntry[], env?: Env): CatalogEntry[] {
  if (!sentEquipmentSiblingOn(env)) return rows;
  if (rows.some((e) => e.key === SENT_EQUIPMENT_KEY)) return rows;
  const i = rows.findIndex((e) => e.key === ROOM_VACANCIES_KEY);
  const o = screenOption(SENT_EQUIPMENT_VALUE);
  if (i < 0 || !o || !rows[i].picker) return rows;
  const base = rows[i];
  const row: CatalogEntry = {
    key: SENT_EQUIPMENT_KEY, aixType: base.aixType, button: base.button,
    picker: { field: base.picker!.field, value: o.value, label: o.label },
    staffOnly: SENT_EQUIPMENT_STAFF_ONLY, when: SENT_EQUIPMENT_WHEN, lines: SENT_EQUIPMENT_LINES,
    brainSelectable: true, scenes: base.scenes, ...(base.purpose ? { purpose: base.purpose } : {}),
  };
  return [...rows.slice(0, i + 1), row, ...rows.slice(i + 1)];
}

/** ピッカーの線の差し替え（兄弟の行・確認した→設備について）。off・出口が読まない・ほかの鍵は null＝今の線のまま */
export function aboutSiblingLine(key: string, env?: Env): string | null {
  if (key !== SENT_EQUIPMENT_KEY && key !== MGMT_EQUIPMENT_KEY) return null;
  if (!sentEquipmentSiblingOn(env)) return null;
  return key === SENT_EQUIPMENT_KEY ? SENT_EQUIPMENT_LINES : MGMT_EQUIPMENT_BOUNDARY;
}

/** 【物件について】の送る情報に足す字（その組に兄弟の行が出る時だけ・無ければ空） */
export function aboutButtonInfoTail(groupKeys: readonly string[], env?: Env): string {
  if (!groupKeys.includes(SENT_EQUIPMENT_KEY)) return "";
  return sentEquipmentSiblingOn(env) ? ABOUT_INFO_TAIL : "";
}

/** 印: 一覧の文に兄弟の行・境目の線が届いた数（aix-catalog-map の catalogMapMarkInto から呼ぶ・届かなければ印を立てない） */
export const ABOUT_SIBLINGS_MARK = "aix_catalog_about_siblings";
export function aboutSiblingsMarkInto(marks: Record<string, number>, catalogText: string): void {
  const t = String(catalogText ?? "");
  const head = sentEquipmentLineHead();
  const n = (head && t.includes(head) ? 1 : 0) + (t.includes(MGMT_EQUIPMENT_BOUNDARY) ? 1 : 0);
  if (n) marks[ABOUT_SIBLINGS_MARK] = n;
}

// ─── 入口と出口の突き合わせ（自己点検の純関数） ─────────────────────────────────────────────

/** 一覧の文の中で、あるボタン（aix の値）の組に「・名札（値）: 」の形で出るピッカーの値（出た順・重ねない）。名札に（）があっても値を取る */
export function catalogPickerValues(catalogText: string, aixType: string): string[] {
  const out: string[] = [];
  let inBtn = false;
  for (const l of String(catalogText ?? "").split("\n")) {
    if (/^- /.test(l)) inBtn = l.startsWith(`- ${aixType}【`);
    if (!inBtn) continue;
    const m = /^\s+・.*?（([a-z_]+)）: /.exec(l);
    if (m && !out.includes(m[1])) out.push(m[1]);
  }
  return out;
}
export type CatalogExitGaps = {
  /** 一覧に出るのに出口が読まない（null にする）値 */
  shownNotRead: string[];
  /** 調べた値のうち、出口が読むのに一覧に出ない値 */
  readNotShown: string[];
};
/**
 * 入口（ブレインの一覧の文）と出口（ブレインの値を読む関数）の突き合わせ。read は出口の関数（試験では normalizeBrainCheckPattern）。
 *   candidates は出口が読みうる値の名前（一覧の主のピッカーに無い値も入れる・例 sent_equipment・about_move_in）。
 */
export function catalogExitGaps(catalogText: string, read: (v: string) => string | null, candidates: readonly string[], aixType = PCR): CatalogExitGaps {
  const shown = catalogPickerValues(catalogText, aixType);
  return {
    shownNotRead: shown.filter((v) => read(v) === null),
    readNotShown: candidates.filter((v) => !shown.includes(v) && read(v) !== null),
  };
}
