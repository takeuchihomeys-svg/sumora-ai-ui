// app/lib/check-result-aims.ts — AIX【物件確認した】の1通目の札に渡す「この番の目的・次の2〜3番の狙い」を、確認の結果（ピッカー）から決まった表で引く（台帳 #827 c の2・LLM なし）
//
// 2026-12-15 作業員W1（統括役の頼み）: 1通目の札に目的・中期が載らない（記録に無い）。最後のお客様の連投から作る網（AIMS_LIVE）は「確認の前の番の目的」を読むので
//   結果を送る番に合わない（写し5問で 2問が『確認の約束』＝過ぎた段・1問が画面の文字で的外れ）。結果は入力（ピッカー）で分かっている＝結果ごとの次の一手を表にする。
//   ■ 表に入れるのは竹内さんの決めが設計知見にある結果だけ（行ごとに KB id）。決まっていない結果は表に入れず、CHECK_RESULT_OPEN_QUESTIONS に竹内さんに聞く問いとして置く（推測で埋めない）。
//   ■ 目的・中期は向きだけ（言い回し・確認の結果・金額は入力と資料のまま）。札（aixBrainReadCard）が「この番の目的」「次の2〜3番の狙い」の行にする。
//   ■ 記録に目的・中期がある時は記録を使う（表は記録が無い時だけ）。AIMS_LIVE（網）より先に当てる（結果の分かる番では網より表が確か）。
//   ■ スイッチ AIX_READ_CARD_FIRST_RESULT_AIMS（段で読む・既定 off）。AIX_READ_CARD_FIRST が on の時だけ効く。印 aix_card_first_result_aims。
//   費用: 表を引くだけ＝0 円。増えるのは1通目の LLM の入力の札の2行（約80字≒約60トークン）＝Sonnet 5.5 で1通 約0.02円・DeepSeek pro で約0.01円。
//   どの決めも「探す約束は確認の結果を送っても閉じない」（7ea473e8）と重ねて読む（ここでは約束の台帳は触らない）。
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const checkResultAimsOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean => stagedOn("AIX_READ_CARD_FIRST_RESULT_AIMS", env, STAGE_OFF);

export type CheckResultAim = { turnAim: string; midAim: string; kb: readonly string[] };

/** 結果のピッカー（check_pattern の値）→ 目的・中期（竹内さんの決めがある物だけ） */
export const CHECK_RESULT_AIMS: Readonly<Record<string, CheckResultAim>> = {
  // 募集していた: 持ち込みの部屋は「募集状況の確認＋最大限割引の御見積書」の両方を果たす（44fd05d5）。次は内覧へ（迷う時は内覧・成約の確率が上がる a8af7479）。
  //   内覧調整中に空きを送った後は、まず返信で「空いております・ご都合のよろしいお日にちを」→乗ってきたら AIX【内覧へ！】（233150cd）
  available: { turnAim: "募集中の結果（持ち込みの部屋は最大限割引の御見積書も）を伝える", midAim: "内覧へ（内覧調整中なら返信で空きとご都合を聞き、乗ってきたら内覧へ）", kb: ["44fd05d5", "a8af7479", "233150cd"] },
  mgmt_availability: { turnAim: "募集中か・募集終了かの結果を伝える", midAim: "募集中なら内覧へ／募集終了なら代わりの物件（引き続きピックアップ）", kb: ["a8af7479", "357b2fb6", "5cb4bd2f"] },
  // 募集なし: 代わりの物件を出す（良い1件なら物件オススメ・複数なら物件ピックアップ 5cb4bd2f）・お礼だけの番は「都度確認＋引き続きピックアップ」（357b2fb6）・
  //   募集が無い物件に「お気に召されたら」を付けない（f13c2187）
  unavailable: { turnAim: "募集が無かった結果を伝える（お気に召されたらは付けない）", midAim: "代わりの物件（良い1件なら物件オススメ・複数なら物件ピックアップ）・都度確認＋引き続きピックアップ", kb: ["5cb4bd2f", "357b2fb6", "f13c2187", "7ea473e8"] },
  // 別の部屋が募集してた: 残り1部屋なら申込で押さえる案内（857788d6）・見積書同封の時も申込の状況（申込あり＝2番手以降）を出す（82027521）・
  //   お礼だけの番は「都度確認＋引き続きピックアップ」（216ef0bb）
  alternative: { turnAim: "聞かれた部屋は募集なし・同じ建物の別の部屋が募集中と伝える", midAim: "別の部屋が気に入れば申込で押さえる（残り1部屋の時）・お礼だけなら都度確認＋引き続きピックアップ", kb: ["857788d6", "82027521", "216ef0bb"] },
  // 申込状況（何番手）: 2番手は並行で別の物件も探す（ec4d5990）・「検討します」の番だけ空きを毎日確認＋すぐ連絡（fa3c2889・5e6912d4 両方有効）
  mgmt_application_status: { turnAim: "申込の状況（何番手か）を伝える", midAim: "2番手なら並行で別の物件も探す（検討しますの番は空きを毎日確認＋すぐ連絡）", kb: ["ec4d5990", "5e6912d4", "fa3c2889", "d08bc127"] },
};

/** 表に無い結果（竹内さんの決めが設計知見に見つからない）＝竹内さんに聞く問い */
export type CheckResultQuestion = { picker: string; label: string; question: string; looked: string };
export const CHECK_RESULT_OPEN_QUESTIONS: readonly CheckResultQuestion[] = [
  { picker: "exclusive", label: "専任物件だった", question: "専任で弊社からご紹介できないと伝えた後の次の一手は、代わりの物件（1件なら物件オススメ・複数なら物件ピックアップ）ですか、それとも別の形ですか", looked: "kb「専任 物件 弊社でご紹介できない 代わり」— 申込が入っていた物件の次（5cb4bd2f）はあるが、専任の次は無い" },
  { picker: "mgmt_room_hold", label: "お部屋止めについて", question: "申込でお部屋を押さえられると管理会社に確認できた結果を送った後の次の一手は、申込へ（AIX【申込へ！】）ですか。押さえられなかった時はどうしますか", looked: "ffd6a7c2（押さえられますかは返信で手続きを答える）・cdd11c67（仮押さえは申込で）は問いへの答え方で、確認の結果の後の次は無い" },
  { picker: "mgmt_move_in / move_in_date", label: "入居日について／入居日確認した", question: "入居できる日を伝えた後の次の一手は、内覧へですか、それとも申込の時期の案内（入居日からの逆算）ですか", looked: "9b8dbfca（時期の質問は申込から入居まで約1ヶ月で逆算）・q065（最短の入居は手続きの問い）は答え方で、結果の後の次は無い" },
  { picker: "mgmt_pet / mgmt_equipment / mgmt_two_person / mgmt_occupant / mgmt_parking ほか条件の確認", label: "条件の確認の結果（ペット・設備・二人入居・駐車場 等）", question: "条件の確認の結果を送った後の次の一手は、一律で内覧へ（条件が合った時）／代わりの物件（合わなかった時）ですか", looked: "a8af7479（迷う時は内覧）は物件への関心の番の決めで、条件の確認の結果の後は無い" },
  { picker: "mgmt_initial_cost / mgmt_rent_negotiation", label: "初期費用・家賃の交渉の結果", question: "交渉の結果（下がった／下がらなかった）を送った後の次の一手は、申込へですか、内覧へですか", looked: "41b70b59（割引→代表確認→初期費用を説明の順）は交渉の進め方で、結果の後の次は無い" },
];

/** 1通目の札に使う目的・中期（off・表に無い結果・入力が無い時は null）。check_pattern はピッカーの値（"/" の後ろでも可） */
export function checkResultAimsFor(checkPattern: string | null | undefined, env?: Env): CheckResultAim | null {
  if (!checkResultAimsOn(env)) return null;
  const k = String(checkPattern ?? "").split("/").pop()?.trim() ?? "";
  return CHECK_RESULT_AIMS[k] ?? null;
}
