// app/lib/check-source.ts — 「確かめた結果」のボタンとピッカーを、情報の出所で選ぶ（純関数・DB/LLM なし）
//
// 2026-12-16 竹内さんの決め（KB【決定】P1・統括役より）:
//   ・空きの有無 → AIX【物件確認した】→ 物件あった／なかった
//   ・入居日: 資料に空室などの記載がある → AIX【物件について】の入居日のピッカー（about_move_in）
//            退去予定・清掃中・即入居の記載なし → 管理会社に交渉 → AIX【確認した（条件・交渉）】の 管理会社に確認した（mgmt_move_in）
//   ・管理会社に確かめた条件・交渉の結果 → 【確認した（条件・交渉）】の 管理会社に確認した
//   ・送った資料に書いてある事を聞かれたら → 返信にせず AIX【物件について】の該当のピッカー（12/16 夜の竹内さん「資料の事実は全部 AIX」ebf25577・79d3d6ca「資料に書いてあれば返信」は退役。
//     2026-12-27 作業員W1 #1943: ここが古いまま「→ 返信」だった＝統括役の要約の時の文が残っていた。直した）
//   竹内さん「この考え方大切にすれば他の部分でも質上がるから深く考える」
//   芯（統括役の要約）: ボタンは情報の出所（募集の確認か・資料か・管理会社に聞いたか・交渉したか）で選ぶ。
//
// 今までの取り違え（W2 の洗い出し・30日の brain_decision_logs で property_check_result 125番のうち細目が空 89）:
//   ① resolveCheckKindWithBrain: ブレインが availability・決まりが条件の話題 → 条件の質問を募集状況のボタンに寄せた（availabilityFirstKind）
//   ② answerable_direct(check) が細目なしで property_check_result を立てる（空き＝物件確認した の番なのに出所が書かれない）
//   ③ aix-taxonomy の AIX_BUTTON_LABELS／AIX_LINE_NOTES が property_check_result を1つの名前「物件確認した（募集状況）」で呼ぶ
//   ④ 判断の手本が mgmt_* の一手を「AIX【物件確認した／mgmt_equipment】」と書く（2つのボタンを1つの名前で見せる）
// スイッチ CHECK_SOURCE_AXIS（段階・既定 off）。off の時はどの関数も今まで通り（呼ぶ側が見て何もしない）。
// 画面（aix-taxonomy 経由）からも読まれるので switch-stage は import しない（globalThis.__switchStagedOn の口・brain-judge-examples と同じ形）
import { aixPickerMove1219On, nearbyParkingPath } from "./aix-picker-move-1219"; // staged-global の口だけ（画面からも読まれる）
import { moveInDocRouteActive, moveInRouteWhen } from "./movein-doc-route"; // 2026-12-31 作業員W1（#2168）: staged-global の口だけ（movein-doc-route は check-source を読まない＝輪にしない）
type Env = Record<string, string | undefined>;
type StagedFn = (name: string, env: Env, d: { kind: "off" }) => boolean;

export function checkSourceAxisOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: StagedFn }).__switchStagedOn;
  return g ? g("CHECK_SOURCE_AXIS", env, { kind: "off" }) : (env.CHECK_SOURCE_AXIS ?? "").trim().toLowerCase() === "on";
}

/** 情報の出所。listing＝募集の確認（空きの有無・21時の線）／document＝物件の資料（AIX【物件について】）／mgmt＝管理会社（代表・オーナー）に聞いた・交渉した（18時の線）／at_hand＝手元の写真・URL／unused＝使わない（竹内さん）／undecided＝竹内さんに確認中 */
export type CheckSource = "listing" | "document" | "mgmt" | "at_hand" | "unused" | "undecided";

export type PickerSource = {
  /** 押すボタン→ピッカー（画面の言葉） */
  path: string;
  source: CheckSource;
  /** 決めた根拠（KB・竹内さんの日付）か、未決の問いの番号 */
  basis: string;
};

/**
 * 全部のピッカーを出所で並べた表（画面 AixModal・page.tsx の 確認した（条件・交渉）親ピッカー と同じ値）。
 *   via=about（物件について から開いた）と via=mgmt（管理会社に確認した から開いた）で同じ check_pattern の出所が変わる物は鍵を「about:」で分ける。
 */
export const PICKER_SOURCES: Record<string, PickerSource> = {
  // ── 物件確認した（募集状況）: 空きの有無 ──
  available: { path: "物件確認した→物件あった", source: "listing", basis: "12/16 決め（空きの有無）" },
  unavailable: { path: "物件確認した→物件なかった", source: "listing", basis: "12/16 決め（空きの有無）" },
  alternative: { path: "物件確認した→別の部屋が募集してた", source: "listing", basis: "12/16 決め（空きの有無）" },
  exclusive: { path: "物件確認した→専任物件だった", source: "listing", basis: "空きの有無の結果（募集の確認で分かる）" },
  interior_photo: { path: "物件確認した→室内写真を確認した", source: "at_hand", basis: "09/23 竹内さん（室内の写真は手元から）" },
  move_in_date: { path: "物件確認した→入居日確認した（退去日から計算）", source: "unused", basis: "12/18 竹内さん S1b「使わない」（資料に書いてある入居日は 物件について→入居日について・交渉が要れば 確認した→管理会社に確認した→入居日。ブレインの出せる値に元から無い）" },
  other_room_check: { path: "物件確認した→別の部屋について確認した", source: "listing", basis: "12/16 竹内さん S2（別の部屋の空きは空きと同じ・21時の線）" },
  // ── 物件確認した→物件について（資料・物件ページ） ──
  room_vacancies: { path: "物件確認した→物件について→募集号室について", source: "listing", basis: "10/20 竹内さん（募集一覧・物件ページで見た号室）" },
  about_move_in: { path: "物件確認した→物件について→入居日について", source: "document", basis: "12/16 決め（資料に空室などの記載）" },
  sent_equipment: { path: "物件確認した→物件について→設備について", source: "document", basis: "12/16 竹内さん S3（設備はいつも 物件について→設備について）" },
  "about:mgmt_initial_cost": { path: "物件確認した→物件について→初期費用について", source: "document", basis: "12/16 竹内さん S4・ebf25577（資料の事実は全部 AIX【物件について】）" },
  "about:vacate_date": { path: "物件確認した→物件について→退去予定日について", source: "document", basis: "12/16 竹内さん S4・ebf25577" },
  "about:other": { path: "物件確認した→物件について→その他物件の事（ペット・駐車場・保証会社 等）", source: "document", basis: "12/16 竹内さん S4・ebf25577" },
  // ── 確認した（条件・交渉）→管理会社に確認した ──
  mgmt_move_in: { path: "確認した（条件・交渉）→管理会社に確認した→入居可能日", source: "mgmt", basis: "12/16 決め（退去予定・清掃中・即入居の記載なし）" },
  vacate_date: { path: "確認した（条件・交渉）→管理会社に確認した→退去予定日", source: "mgmt", basis: "管理会社に聞いた退去予定日（資料に書いてある時は 物件について＝S4）" },
  mgmt_initial_cost: { path: "確認した（条件・交渉）→管理会社に確認した→初期費用・礼金の交渉", source: "mgmt", basis: "12/16 決め（交渉の結果）" },
  mgmt_rent_negotiation: { path: "確認した（条件・交渉）→管理会社に確認した→家賃の交渉", source: "mgmt", basis: "12/16 決め（交渉の結果）" },
  mgmt_contract_terms: { path: "確認した（条件・交渉）→管理会社に確認した→契約の条件", source: "mgmt", basis: "12/16 決め（管理会社に確かめた条件）" },
  mgmt_guarantor: { path: "確認した（条件・交渉）→管理会社に確認した→保証会社", source: "mgmt", basis: "12/16 決め（管理会社に確かめた条件）" },
  mgmt_pet: { path: "確認した（条件・交渉）→管理会社に確認した→ペット", source: "mgmt", basis: "12/16 決め（管理会社に確かめた条件）" },
  mgmt_parking: { path: "確認した（条件・交渉）→管理会社に確認した→駐車場", source: "mgmt", basis: "12/16 決め（管理会社に確かめた条件）" },
  mgmt_equipment: { path: "確認した（条件・交渉）→管理会社に確認した→設備", source: "mgmt", basis: "12/08 竹内さん（資料に記載が無い設備は 確認した→設備）" },
  mgmt_proxy: { path: "確認した（条件・交渉）→管理会社に確認した→代理契約", source: "mgmt", basis: "12/16 決め（管理会社に確かめた条件）" },
  mgmt_two_person: { path: "確認した（条件・交渉）→管理会社に確認した→二人入居", source: "mgmt", basis: "12/16 決め（管理会社に確かめた条件）" },
  mgmt_occupant: { path: "確認した（条件・交渉）→管理会社に確認した→入居者の条件", source: "mgmt", basis: "12/16 決め（管理会社に確かめた条件）" },
  mgmt_lifeline: { path: "確認した（条件・交渉）→管理会社に確認した→ライフライン", source: "mgmt", basis: "12/16 決め（管理会社に確かめた条件）" },
  mgmt_floor_color: { path: "確認した（条件・交渉）→管理会社に確認した→床の色", source: "mgmt", basis: "12/16 決め（管理会社に確かめた条件）" },
  mgmt_room_hold: { path: "確認した（条件・交渉）→管理会社に確認した→部屋の押さえ", source: "mgmt", basis: "管理会社に押さえを頼んだ結果" },
  mgmt_application_status: { path: "確認した（条件・交渉）→管理会社に確認した→申込状況", source: "mgmt", basis: "12/16 決め（管理会社に確かめた事）" },
  mgmt_surroundings: { path: "確認した（条件・交渉）→管理会社に確認した→周辺の様子", source: "mgmt", basis: "12/16 決め（管理会社に確かめた事）" },
  mgmt_screening: { path: "審査について（ご相談）", source: "mgmt", basis: "10/21 竹内さん C9（管理会社・保証会社に相談した結果）" },
  mgmt_company: { path: "確認した（条件・交渉）→管理会社に確認した→管理会社", source: "mgmt", basis: "12/16 竹内さん S5（管理会社の名前はいつも 確認した→管理会社）" },
  mgmt_availability: { path: "確認した（条件・交渉）→管理会社に確認した→募集状況", source: "unused", basis: "12/16 竹内さん S6（使わない＝空きは 物件確認した→物件あった／なかった）" },
  nearby_parking: { path: "確認した（条件・交渉）→近隣の月極駐車場を確認した", source: "document", basis: "12/16 竹内さん S7・12/18 竹内さん「両方変える」（物件について へ移す＝AIX_PICKER_MOVE_1219 の時の path は pickerSourceOf が 物件確認した→物件について→近くの月極駐車場 にする）" },
  owner_other: { path: "確認した（条件・交渉）→代表・オーナーに確認した", source: "mgmt", basis: "人に聞いた結果（管理会社と同じ扱い）" },
};

/** 物件について から開いた時に出所が変わる check_pattern（aix-check-about の ABOUT_VIA_PATTERNS のうち about_move_in 以外） */
const ABOUT_SPECIFIC: Record<string, string> = { mgmt_initial_cost: "about:mgmt_initial_cost", vacate_date: "about:vacate_date" };

export function pickerSourceOf(checkPattern: string | null | undefined, via?: "about" | "mgmt" | null): PickerSource | null {
  const p = (checkPattern ?? "").trim();
  if (!p) return null;
  if (via === "about" && p !== "about_move_in" && p !== "room_vacancies" && p !== "sent_equipment" && p !== "nearby_parking") {
    return PICKER_SOURCES[ABOUT_SPECIFIC[p] ?? "about:other"] ?? null;
  }
  // 2026-12-19 作業員W1（AIX_PICKER_MOVE_1219 既定 off）: 近くの月極駐車場は 物件について の中（画面と同じ言葉）
  if (p === "nearby_parking" && aixPickerMove1219On()) return { ...PICKER_SOURCES.nearby_parking, path: nearbyParkingPath(true) };
  return PICKER_SOURCES[p] ?? null;
}

/** ボタン→ピッカーの言葉（出所で分かれた名前）。分からない値は null */
export function checkPathLabel(checkPattern: string | null | undefined, via?: "about" | "mgmt" | null): string | null {
  return pickerSourceOf(checkPattern, via)?.path ?? null;
}

/** 出所が決まらない（竹内さんに確認中の）ピッカーの一覧 */
export function undecidedPickers(): Array<{ key: string } & PickerSource> {
  return Object.entries(PICKER_SOURCES).filter(([, v]) => v.source === "undecided").map(([key, v]) => ({ key, ...v }));
}

/** ブレインの出力の欄に足す「出所で選ぶ」の1文（on の時だけ・off は空＝プロンプトは1文字も変わらない） */
export function checkSourceSchemaNote(env?: Env): string {
  if (!checkSourceAxisOn(env)) return "";
  return "。【出所で選ぶ（竹内さん 12/16）】aix が property_check_result の時 check_pattern は null にしない。"
    + "先に情報の出所を決める: 空きの有無（募集の確認）→ availability／物件の資料に書いてある事実（設備・入居日・初期費用・退去予定日・ペット・駐車場 等）→ AIX【物件確認した→物件について】の該当ピッカー（返信にしない・竹内さん 12/16）／"
    // 2026-12-31 作業員W1（#2168・竹内さん 7b576a28・AIX_MOVEIN_DOC_ROUTE 既定 off）: on の時だけ入居日の分かれ道を表の字に（off は今まで通り＝2331d3a4 の時の字）
    + (moveInDocRouteActive(env)
      ? `資料に入居日が分かる記載（${moveInRouteWhen("about")}）がある物件の入居日 → about_move_in／資料が ${moveInRouteWhen("mgmt")} の入居日 → mgmt_move_in（管理会社に交渉・竹内さん 12/31 7b576a28）／`
      : "資料に空室などの記載がある物件の入居日 → about_move_in（使える時）／退去予定・清掃中・即入居の記載なしの入居日 → mgmt_move_in（管理会社に交渉）／")
    + "管理会社に確かめる条件・交渉の結果 → その mgmt_*。条件の質問に募集状況のボタンを使うのは、まだ空きを確かめていない物件の時だけ";
}

/**
 * 決まりの網の後で、出所の芯で細目を決め直す（on の時だけ呼ぶ）。
 *   ① ブレインが availability・決まりが条件の話題（＝持ち込みでない番）: お客様が空きも聞いている時だけ募集状況（話題つき）、空きを聞いていなければ条件の細目（管理会社）
 *   ② ブレインも決まりも空: 2段の出所が「空きの確認」（answerable_direct(check)・promise:check・two_stage(check)）なら availability。それ以外は空のまま（出所が決まらない＝印）
 */
export function sourceAxisDecision(i: {
  brainSaysAvailability: boolean;
  brainEmpty: boolean;
  ruleIsCondition: boolean;
  ruleEmpty: boolean;
  customerAsksAvailability: boolean;
  decisionSource: string | null | undefined;
}): "keep" | "condition_over_availability" | "availability_from_check" | "undecided" {
  if (i.brainSaysAvailability && i.ruleIsCondition) return i.customerAsksAvailability ? "keep" : "condition_over_availability";
  if (i.brainEmpty && i.ruleEmpty) {
    return /(?:answerable_direct|two_stage_promise)\(check\)|^promise:check|brought_both/.test(String(i.decisionSource ?? "")) ? "availability_from_check" : "undecided";
  }
  return "keep";
}

/**
 * 判断の手本・ブレインの判断の書き方を出所で分ける（on の時だけ）。
 *   「AIX【物件確認した（property_check_result）／mgmt_equipment】」→「AIX【確認した（条件・交渉）→管理会社に確認した→設備（mgmt_equipment）】」
 *   「AIX【物件確認した（property_check_result）／available】」→「AIX【物件確認した→物件あった（available）】」
 *   細目の無い物・表に無い値は変えない。
 */
export function relabelCheckMoves(text: string): string {
  return String(text ?? "").replace(/AIX【物件確認した(?:（[^）]*）)?(?:（property_check_result）)?／([a-z_]+)】/g, (all, p: string) => {
    const path = checkPathLabel(p);
    return path ? `AIX【${path}（${p}）】` : all;
  });
}

/** LINE 通知の1行（細目が空の時の文）。on の時は1つの名前で呼ばず出所で分ける */
//   2026-12-27 作業員W1（#1943・統括役 12/27 20時台）: 「資料に書いてある事→返信」は 12/16 の決め（ebf25577）の前の線＝AIX【物件確認した→物件について】に直した（CHECK_SOURCE_AXIS が on の時だけ LINE に出る）
export const CHECK_RESULT_LINE_NOTE_BY_SOURCE = "出所で選ぶ: 空きの有無→AIX【物件確認した】／送った資料に書いてある事→AIX【物件確認した→物件について】（返信にしない）／管理会社に確かめた条件・交渉→AIX【確認した（条件・交渉）→管理会社に確認した】";

/**
 * 2026-12-16 竹内さんの決め（KB ebf25577・79d3d6ca「資料に書いてあれば返信」は退役）「資料の事実は全部 AIX」:
 *   資料に答えが全部ある番を返信にしていた決め打ち（rule:confirm_topic_in_material・rule:contract_terms_in_material の4か所）を、
 *   AIX【物件確認した→物件について】に向ける。スイッチ DOC_FACT_AIX（段階・既定 off）。印は decisionSource の「+doc_fact_aix」（W1 の決め打ちの洗い出しと分ける）。
 */
export function docFactAixOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: StagedFn }).__switchStagedOn;
  return g ? g("DOC_FACT_AIX", env, { kind: "off" }) : (env.DOC_FACT_AIX ?? "").trim().toLowerCase() === "on";
}
export const DOC_FACT_AIX_MARK = "+doc_fact_aix";

/** 資料の事実を 物件について から送る細目（PropertyCheckKind と同じ形）。細目が分からない時は その他物件の事 */
export function aboutKindFor(checkPattern: string | null | undefined, topic?: string | null): { check_pattern: string; ui_button: string; topic: string; note: string } {
  const p = (checkPattern ?? "").trim();
  const src = pickerSourceOf(p || "mgmt_pet", "about");
  const path = p === "about_move_in" || p === "mgmt_move_in" ? (PICKER_SOURCES.about_move_in.path)
    : p === "mgmt_equipment" || p === "sent_equipment" ? PICKER_SOURCES.sent_equipment.path
    : (src?.path ?? PICKER_SOURCES["about:other"].path);
  const cp = p === "mgmt_move_in" ? "about_move_in" : p === "mgmt_equipment" ? "sent_equipment" : p;
  const t = topic || "物件の資料に書いてある事";
  return {
    check_pattern: cp,
    ui_button: "物件について",
    topic: t,
    note: `AIX【${path}】を押してください: お客様が聞いた事（${t}）は物件の資料に書いてあります。資料の事実を物件について のピッカーから送る場面です（返信の本文で答えない・竹内さん 12/16「資料の事実は全部 AIX」。交渉が要る事だけ 確認した（条件・交渉）→管理会社に確認した）`,
  };
}
