// app/lib/apply-route-substate.ts — 申込までの地図の2段目「駅の中の細かい状態」と、状態ごとの目的・中期・長期・仕込み・先読みの深さ（純関数・DB/LLM なし）
//
// 2026-11-12 作業員7（竹内さん 11/12「目的・中期的・長期的思考」「地図は大まかな部分も細かい部分も必要」「状況に応じて何手先まで想定するか」・統括役の決め (a)）。
//   apply-route-map.ts は駅12・分かれ道15で駅ごとに次の一手が1つ（大まか）。ここはその下の段＝竹内さんの実物から数えた細かい状態。
//   数え（竹内さん本人の198通＝exam-cache/anatomy-seven/seven-all198.json と、同じ会話のその後45日・作業員7 11/12）:
//     先読みの深さ: 1＝この番だけ 33通（45日内に申込のフォーマット 18%）／2＝1〜2番先 77通（45%・押した 55）／3＝長い道 88通（28%）
//     仕込み: 申込で抑えてから内覧 7通→6通が2番後に使われ 5通が申込のフォーマットへ・1部屋のみ 6→4・費用 32・全力サポート 23・審査 10
//   ⚠ 深さ2の申込の割合は駅（申込準備・内覧）に寄る（深さが申込を生んだとは言えない）。n<4 の状態は few（例が少ない）で残す（捨てない）。
//
// ── 線（P0 9eb6aa9c「判断はすべてブレイン基準」）──
//   状態は「候補の網」。どの状態か・何番先まで見るかはブレインが会話を読んで選ぶ（材料の文にもそう書く）。道（返信か AIX か）はこの表で決めない。
//   既定 off（APPLY_ROUTE_SUBSTATE=on）。off の時は空文字＝プロンプトは1バイトも変わらない。
import type { RouteNodeId, RouteBranchId, ApplyRouteLocation } from "./apply-route-map";
import type { ReplyScene } from "./reply-scene";
import { stageOn } from "./rollout";
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
// ⛔ 2026-11-12 凍結（統括役の決め・既定 off のまま・消すのは後でまとめて）: ブレインの材料に渡すと効かなかった。
//   理由: 状態の候補があるだけでブレインが次の一手を進める側へ寄った（q065 off 4/4→on 0/4・q425 返信→AIX:viewing_invite・q406 と同じ型）。
//   代わり: 表（SUBSTATES）は残し、道が決まった後に turn-aims-after.ts（TURN_AIMS_AFTER）が文の統括へだけ渡す。
export const applyRouteSubstateOn =(env: Env = typeof process !== "undefined" ? process.env : {}) => (env.APPLY_ROUTE_SUBSTATE ?? "").trim().toLowerCase() === "on";

/** 仕込み（先の番のための一言）の型 */
export type Plant = "scarcity" | "hold_before_viewing" | "support" | "cost" | "screening" | "timing" | "ask_send";
export const PLANT_JA: Record<Plant, string> = {
  scarcity: "1部屋のみ・問い合わせが多い（先に取られる線）", hold_before_viewing: "申込で抑えてから内覧（申込の線を内覧の前に）",
  support: "全力サポート・ご満足頂けるまで（関係を固める）", cost: "最大限割引・初期費用を抑える（障壁を下げる）",
  screening: "審査のサポート・通りやすい保証会社", timing: "入居日・申込の時期（申込から30日 等）を先に", ask_send: "気になる物件を送ってもらう（見積の入口）",
};

export type Depth = 1 | 2 | 3;
export const DEPTH_JA: Record<Depth, string> = { 1: "この番だけ（答えて閉じる）", 2: "1〜2番先（内覧・申込・見積へ）", 3: "長い道（信用と仕込みで申込まで）" };

export type Substate = {
  id: string;
  /** 駅か分かれ道 */
  at: RouteNodeId | RouteBranchId;
  label: string;
  /** 竹内さんの番の数（11/12 の状態は198通の中・初期費用の確認は表の行・#1966 ⓪-1 の状態は全部の記録の番＝各行の注） */
  n: number;
  few?: boolean;
  /** 竹内さんがこの番で目指した事（今の1手） */
  turnAim: string;
  /** 次の2〜3番の狙い */
  midAim: string;
  /** 申込までの道で今どこを固めているか */
  longAim: string;
  plants: Plant[];
  /** 竹内さんが多く取った先読みの深さと、その数（深さ1/2/3） */
  depth: Depth;
  depthCount: [number, number, number];
  /** 深さを決めた合図 */
  depthWhy: string;
  /** 竹内さんの誘導先の多い順（説明用） */
  lead: string;
};

export const SUBSTATES: Substate[] = [
  { id: "hearing_many_conditions", at: "hearing", label: "条件が多い・見つかるか不安", n: 30, turnAim: "条件を受け止め、ピックアップの約束", midAim: "条件に合う物件を送り反応を取る（1〜2番先）", longAim: "信用を頂く＝申込まで任せてもらう土台",
    plants: ["support", "cost"], depth: 3, depthCount: [1, 3, 26], depthWhy: "初回・条件のやり取り＝内覧・申込までの道が長い。全力サポート（16）と費用（6）を先に仕込む", lead: "関係をつなぐ（ピックアップの約束）24・申込3" },
  { id: "brought_vacancy", at: "brought_property", label: "持ち込み物件の空き・募集状況", n: 19, turnAim: "募集状況の確認の約束", midAim: "確認の結果→最大限割引の御見積書（2〜3番先）", longAim: "見積で決めてもらい内覧・申込へ",
    plants: ["cost"], depth: 3, depthCount: [0, 5, 14], depthWhy: "物件は決まっていないことが多い＝まず確認と見積の線。お客様の温度が高い（押した 6）時は 1〜2番先", lead: "関係をつなぐ14・見積3" },
  { id: "proposing_considering", at: "considering", label: "検討します（保留）", n: 16, turnAim: "受け止めて扉を残す", midAim: "内覧の扉（6）か新着の約束（4）を1文", longAim: "関係をつなぐ（急がない）",
    plants: [], depth: 2, depthCount: [4, 8, 4], depthWhy: "物件の残りが少ない・取られる不安がある時は申込の線（2）、そうでなければ先を急がず扉だけ", lead: "内覧6・関係をつなぐ4・答えだけ4・申込2" },
  { id: "proposing_detail_question", at: "proposing", label: "送った物件の中身の質問", n: 8, turnAim: "答える（資料・会社の事実）", midAim: "条件に足して探す／内覧へ", longAim: "比べて選んでもらう",
    plants: [], depth: 3, depthCount: [3, 1, 4], depthWhy: "答えだけで閉じる番（3）と、条件に足して探し直す番（4）に分かれる", lead: "関係をつなぐ4・答えだけ3" },
  { id: "proposing_mismatch", at: "condition_change", label: "条件と違う・他の候補を", n: 5, turnAim: "受け止めて新しくピックアップの約束", midAim: "新しい条件で物件を送る（1〜2番先）", longAim: "関係をつなぐ",
    plants: ["support"], depth: 3, depthCount: [0, 1, 4], depthWhy: "合わなかった＝道を戻して信用を固める", lead: "関係をつなぐ4・内覧1" },
  { id: "proposing_liked_one", at: "interested", label: "1件に好意・気になる", n: 4, turnAim: "好意を受けて次へ", midAim: "内覧・見積へ（1〜2番先）", longAim: "申込へ誘う",
    plants: ["ask_send", "cost"], depth: 2, depthCount: [0, 2, 2], depthWhy: "温度が上がった合図＝近い先（内覧）を見る", lead: "内覧2" },
  { id: "cost_over_budget", at: "estimate", label: "総額が予算を超える・高い", n: 10, turnAim: "費用を受け止め、抑える線を示す", midAim: "抑えられる物件・割引の御見積書（2〜3番先）", longAim: "障壁を下げて申込へ",
    plants: ["cost", "support"], depth: 3, depthCount: [2, 1, 7], depthWhy: "費用が壁＝急がず割引と物件の入れ替えで道を作る", lead: "関係をつなぐ7・答えだけ2" },
  { id: "cost_too_cheap", at: "estimate", label: "安すぎる・追加費用の不安", n: 4, turnAim: "仕組み・項目で答える", midAim: "安心してもらい見積で決めてもらう", longAim: "信用を頂く",
    plants: ["cost"], depth: 1, depthCount: [2, 1, 1], depthWhy: "不安に答える番＝この番で閉じる", lead: "答えだけ2" },
  { id: "cost_installment", at: "estimate", label: "分割・支払い方法", n: 3, few: true, turnAim: "支払い方法に答える（カード・3.24%）", midAim: "—", longAim: "障壁を下げる",
    plants: [], depth: 1, depthCount: [3, 0, 0], depthWhy: "答えだけの番", lead: "答えだけ3" },
  { id: "viewing_dates", at: "viewing_arrange", label: "内覧の日時の希望・都合", n: 15, turnAim: "日時を決める", midAim: "待ち合わせ→内覧→その場で申込（1〜2番先）", longAim: "申込へ誘う",
    plants: ["scarcity", "hold_before_viewing"], depth: 2, depthCount: [1, 13, 1], depthWhy: "日時が決まれば次は申込＝1部屋のみ・抑えてから内覧を内覧の前に仕込む（押した 6）", lead: "内覧11・申込2" },
  { id: "viewing_cannot", at: "viewing_arrange", label: "内見できない・オンライン", n: 5, turnAim: "オンライン・撮影・申込で抑える道を出す", midAim: "抑えてから内覧（2番先）", longAim: "申込へ誘う",
    plants: ["hold_before_viewing"], depth: 3, depthCount: [1, 1, 3], depthWhy: "すぐ見られない＝抑える線か関係をつなぐ", lead: "関係をつなぐ2" },
  { id: "viewing_no_view_doubt", at: "viewing_arrange", label: "内覧なしで決める迷い", n: 1, few: true, turnAim: "1部屋のみと抑えてから内覧を伝える", midAim: "申込（1番先）", longAim: "申込へ誘う",
    plants: ["scarcity", "hold_before_viewing"], depth: 2, depthCount: [0, 1, 0], depthWhy: "決める合図＋残り1部屋＝1〜2番先の申込だけを見る", lead: "申込1" },
  { id: "apply_screening_worry", at: "screening_concern", label: "審査の不安（属性）", n: 13, turnAim: "通るまでサポートと保証会社の説明", midAim: "審査をかけてみる（申込・1〜2番先）", longAim: "申込・審査通過",
    plants: ["screening"], depth: 2, depthCount: [2, 7, 4], depthWhy: "気に入った物件がある時は申込（2）、まだ無い時は通りやすい物件を探す長い道（3）", lead: "申込4・関係をつなぐ3・内覧3" },
  { id: "apply_timing", at: "apply_prep", label: "入居時期・支払い時期", n: 10, turnAim: "時期の線（申込から30日・抑えの期間）を答える", midAim: "時期に合わせて申込・抑える", longAim: "申込へ",
    plants: ["timing", "screening", "cost"], depth: 2, depthCount: [2, 4, 4], depthWhy: "入居時期が近い＝申込（2）、先＝連絡の日を約束（3）", lead: "関係をつなぐ4・申込3" },
  { id: "apply_intent", at: "apply_prep", label: "申込の意思・抑えたい", n: 5, turnAim: "受けて申込のフォーマット", midAim: "書類→申込（1番先）", longAim: "申込",
    plants: [], depth: 2, depthCount: [1, 3, 1], depthWhy: "決める合図＝すぐ先だけを見る", lead: "申込3" },
  // 2026-12-27 作業員W2（台帳 #1941 2d・統括役 12/27 23時台「初期費用の確認を 2d に: 地図の細かい状態の正本に1つ足す（試験つき）→固定300番で LLM＋網 v2 と比べる」）:
  //   2b（gpt-6-luna・表の竹内さんの番 1145）で一覧に無い新しい型の頭が「初期費用の確認」。名に初期費用＋確認・見積・内訳・日割の 29番を目で読み、29/29 が初期費用の金額・見積・内訳の問い。
  //   n と深さは表の竹内さんの番 29（12/27 作業員W2 が目で読んだ・上の 198通の数ではない）。竹内さんの一手: 見積書の AIX 12・御見積書を作る約束の返信 12・物件を送る 2・日割／フリーレントに答える 2・挨拶 1。
  //   置き場は一番多い駅（提案中 16・問い合わせ 3・内覧調整 3・見積 2・ピックアップ 2・ほか 3）。表の札だけの状態（SUBSTATE_TABLE_ONLY）＝ブレインの材料の候補（substatesFor）と網（turn-aims-after の MATCH）には出さない。
  { id: "cost_initial_question", at: "proposing", label: "初期費用の確認（金額・見積・内訳を聞く）", n: 29, turnAim: "初期費用の問いに御見積書で答える（見積書を送る／最大限割引の御見積書を作る約束）", midAim: "御見積書を送り、内覧・申込の話へ（1〜2番先）", longAim: "障壁を下げて申込へ",
    plants: ["cost"], depth: 2, depthCount: [1, 27, 1], depthWhy: "金額の問い＝御見積書で答えて次へ（答えだけで閉じたのはフリーレントの細かい問い 1・関係をつなぐ挨拶 1）", lead: "見積書 24（AIX 12・作る約束 12）・物件を送る 2・答える 2・関係をつなぐ 1" },
  // 2026-12-28 作業員W2（台帳 #1966 ⓪-1・統括役 12/28 2時台「⓪-1 細かい状態が決まっていない駅…→ 竹内さんの全部の記録から数えて作る（物件ピックアップ・内覧予定を先に）」・
  //   12/28 4時台「理解の書面（4点）を先に・11/12 の凍結（SUBSTATES をブレインに渡さない）は守る」）:
  //   形＝分かれ道（駅の中でお客様の通の場面で分かれる・順に行う手ではない・どの状態も駅の流れ＝次の駅か申込に合流する＝駅の次の一手は apply-route-map のまま）。
  //   数え: 竹内さんの全部の記録（exam-cache/full-record/turns.jsonl・2,293番・5/17〜12/27・申込以降の番は数えない）の駅ごと・場面ごとの番。
  //   場面＝お客様の束の文だけから読む場面（turn-situation.turnSceneOf＝reply-scene の場面・押した AIX からは作らない）。
  //   10番以上の場面だけ状態にした（strategy-table の STRATEGY_MEASURE.minRankN と同じ線＝細い枝を増やさない）。場面なし（お客様の通が無い・場面の決まりに当たらない）は作らない。
  //     物件ピックアップ 338番: 了承 146・条件 50・質問 31・持ち込み 31・費用 15 を作った（場面なし 52・申込 9・検討 3・内覧 1 は作らない）
  //     内覧予定 91番: 了承 38・内覧の連絡 14 を作った（申込 9・持ち込み 8・質問 8・場面なし 6・費用 5・条件 2・検討 1 は作らない）
  //   深さの数は竹内さんの狙い（記録の aim）の読み替え: 内覧・見積・申込で押さえる のどれかがある＝2／狙いが答えるだけ（だけ）＝1／ほか（物件を送る・確かめる/探す約束・
  //   確かめた結果・条件を聞く・関係をつなぐ・電話・狙いの記録が無い番）＝3。depth は数の一番多い深さ。lead は狙いの多い順（1番に狙いが2つ以上の番がある＝和は n より大きい）。
  //   仕込み（plants）は記録に無い＝空。申込に届いた回の割合（記録の end）: 物件ピックアップ 了承 42%・条件 22%・質問 35%・持ち込み 32%・費用 13%／内覧予定 了承 63%・内覧の連絡 64%。
  //   全部 表の札だけの状態（SUBSTATE_TABLE_ONLY）＝ブレインの材料の候補（substatesFor）と網（turn-aims-after の MATCH）には出さない（11/12 の凍結を守る）。
  //   番への割り振り（表の route_substate に書く）はこの段ではしない。入口は場面からの対応 SUBSTATE_BY_SCENE だけ（書くのは 控え→dry→統括役の OK の後）。
  { id: "pickup_waiting", at: "pickup", label: "探す約束の後の了承・お礼（物件を待っている）", n: 146, turnAim: "約束どおり物件をお送りする（物件ピックアップした・物件オススメ）", midAim: "送った物件の反応を取り、内覧へ（1〜2番先）", longAim: "選んでもらい、内覧・申込へ",
    plants: [], depth: 3, depthCount: [12, 45, 89], depthWhy: "了承の番は約束を果たして物件を送る番（79）が多く、内覧へ誘う番（39）は1〜2番先", lead: "物件を送る 79・内覧 39・（確かめる・探す）約束 20・答えるだけ 12・確かめた結果 6" },
  { id: "pickup_condition_add", at: "pickup", label: "探している間に条件を足す・言い直す", n: 50, turnAim: "新しい条件を受け止め、探す約束（新しい条件でピックアップしてお送りします）", midAim: "新しい条件で物件を送る（1〜2番先）", longAim: "条件をそろえて選んでもらう",
    plants: [], depth: 3, depthCount: [2, 9, 39], depthWhy: "条件の足し・言い直しは約束（25）と物件を送る（15）で道を作り直す番が多い", lead: "（確かめる・探す）約束 25・物件を送る 15・内覧 7・答えるだけ 2・見積 2" },
  { id: "pickup_question", at: "pickup", label: "探している間の質問（物件・手続き・会社）", n: 31, turnAim: "答える（資料・会社の事実）か、確かめる約束", midAim: "答えた上で物件を送る・内覧へ", longAim: "信用を頂き、選んでもらう",
    plants: [], depth: 3, depthCount: [7, 7, 17], depthWhy: "答えだけで閉じる番（7）と、物件を送る（8）・約束（7）・内覧（6）に分かれる", lead: "物件を送る 8・（確かめる・探す）約束 7・答えるだけ 7・内覧 6・確かめた結果 3" },
  { id: "pickup_brought", at: "pickup", label: "探している間にお客様が物件を送ってきた", n: 31, turnAim: "空き・募集状況を確かめる約束", midAim: "確かめた結果→見積・内覧（2〜3番先）", longAim: "持ち込みの物件で決めてもらう",
    plants: [], depth: 3, depthCount: [2, 5, 24], depthWhy: "まず確かめる（約束 10・結果 6）か条件を聞く（5）＝見積・内覧の前に確かめの線（31番のうち分かれ道 持ち込み 16＝その番は brought_vacancy も置ける）", lead: "（確かめる・探す）約束 10・確かめた結果 6・条件を聞く 5・見積 4" },
  { id: "pickup_cost_worry", at: "pickup", label: "探している間の費用の質問・不安", n: 15, turnAim: "費用を受け止め、探す・確かめる約束か答える", midAim: "抑えた物件・御見積書へ（2〜3番先）", longAim: "障壁を下げて選んでもらう",
    plants: [], depth: 3, depthCount: [2, 3, 10], depthWhy: "費用の不安は約束（6）で道を作る番が多く、答えるだけ（2）・見積（2）は少ない", lead: "（確かめる・探す）約束 6・答えるだけ 2・見積 2・関係をつなぐ 2" },
  { id: "viewing_set_ack", at: "viewing_scheduled", label: "内覧の日時が決まった後の了承・お礼（内覧を待っている）", n: 38, turnAim: "受けて答える（押さない）・待ち合わせの場所や当日のご挨拶", midAim: "内覧→その場で申込（1〜2番先）", longAim: "内覧で決めて頂き申込へ",
    plants: [], depth: 1, depthCount: [19, 10, 9], depthWhy: "日時が決まった後は答えて待つ番（19）が多く、内覧・申込に触れる番（10）は1〜2番先", lead: "答えるだけ 19・内覧 7・物件を送る 3・関係をつなぐ 3・申込で押さえる 3" },
  { id: "viewing_set_detail", at: "viewing_scheduled", label: "内覧の時間・場所・日時の変更の連絡", n: 14, turnAim: "時間・場所に答える・日時を合わせ直す", midAim: "内覧→申込（1〜2番先）", longAim: "内覧で決めて頂き申込へ",
    plants: [], depth: 1, depthCount: [6, 5, 3], depthWhy: "連絡に答える番（6）と、内覧へ誘い直す番（5）", lead: "答えるだけ 6・内覧 4・確かめた結果 1・物件を送る 1" },
  // 12/28 作業員W2（#1966 ⓪-1 の続き・問い合わせ＝最初の客・同じ数え方）: 問い合わせ 106番: 条件 32・持ち込み 32・質問 11 を作った（場面なし 12・費用 9・申込 4・検討 4・了承 1・内覧 1 は作らない）。
  //   10番未満の場面は ⓪-2（入れ子か駅×話題か）の比べの後に決める（統括役 12/28 4時台 (ア)）。深さが同じ数の時は浅い方（押さない側）。
  //   申込に届いた回の割合: 条件 25%・持ち込み 41%・質問 64%。持ち込み 32番のうち分かれ道 持ち込み 10（その番は brought_vacancy も置ける＝重なりは ⓪-2 で決める）
  { id: "inquiry_conditions", at: "inquiry", label: "問い合わせで条件を伝えてきた（探してほしい）", n: 32, turnAim: "条件を受け止め、探す約束（ピックアップしてお送りします）", midAim: "条件に合う物件を送る・見積へご案内（1〜2番先）", longAim: "信用を頂き、選んでもらう",
    plants: [], depth: 3, depthCount: [2, 7, 23], depthWhy: "最初の条件は探す約束（18）で道を作る番が多く、見積へ誘う番（5）は1〜2番先", lead: "（確かめる・探す）約束 18・見積 5・物件を送る 2・条件を聞く 2・内覧 2" },
  { id: "inquiry_brought", at: "inquiry", label: "問い合わせでお客様が物件を送ってきた（見積の入口）", n: 32, turnAim: "最大限割引の御見積書を送る（見積書送る）か、御見積書へご案内", midAim: "御見積書→内覧・申込（1〜2番先）", longAim: "持ち込みの物件で決めてもらう",
    plants: [], depth: 2, depthCount: [1, 23, 8], depthWhy: "持ち込みの最初の通は見積で答える番（21）が多い（確かめた結果 5・約束 3）", lead: "見積 21・確かめた結果 5・（確かめる・探す）約束 3・内覧 2" },
  { id: "inquiry_question", at: "inquiry", label: "問い合わせの最初の質問（物件・手続き・会社）", n: 11, turnAim: "答える（資料・会社の事実）・条件を伺う", midAim: "条件を伺い、物件を送る・内覧へ（1〜2番先）", longAim: "信用を頂き、選んでもらう",
    plants: [], depth: 1, depthCount: [4, 3, 4], depthWhy: "答えるだけ（4）と長い道（4）が同じ数＝浅い方。内覧へ誘う番（3）もある", lead: "答えるだけ 4・内覧 3・条件を聞く 2・（確かめる・探す）約束 2" },
];
/** 表の札だけの状態（近い過去の番の表＝バックデータの札にだけ使う・#1941 2d）。ブレインの材料の候補（substatesFor）には出さない＝本番の材料・受け渡しは1字も変わらない。
 *  候補に出すなら、ここから外す前に網（turn-aims-after の MATCH）と材料の試験を先に（統括役の決め） */
export const SUBSTATE_TABLE_ONLY: ReadonlySet<string> = new Set([
  "cost_initial_question",
  // #1966 ⓪-1（12/28）: 物件ピックアップ・内覧予定の場面から作った状態（11/12 の凍結を守る＝ブレインの材料・網には出さない）
  "pickup_waiting", "pickup_condition_add", "pickup_question", "pickup_brought", "pickup_cost_worry", "viewing_set_ack", "viewing_set_detail",
  "inquiry_conditions", "inquiry_brought", "inquiry_question", // #1966 ⓪-1 の続き（12/28）: 問い合わせ
]);
/**
 * 細かい状態の無かった駅の、場面から作った状態（#1966 ⓪-1・表の札だけ）: 駅 → 場面（turn-situation.turnSceneOf の場面＝全部の記録の scene）→ 状態の id。
 * 番への割り振りの入口（表のどの行に書くか・今の札とどちらを取るかは統括役の決めの後）。作っていない駅・場面は無い＝sceneSubstateOf が null。
 * 駅×場面の2つの軸の形（⓪-2 で入れ子の形と比べる）もこの表から読む。
 */
export const SUBSTATE_BY_SCENE: Readonly<Partial<Record<RouteNodeId, Readonly<Partial<Record<ReplyScene, string>>>>>> = {
  pickup: { ack: "pickup_waiting", conditions: "pickup_condition_add", question: "pickup_question", property_share: "pickup_brought", cost: "pickup_cost_worry" },
  viewing_scheduled: { ack: "viewing_set_ack", viewing: "viewing_set_detail" },
  inquiry: { conditions: "inquiry_conditions", property_share: "inquiry_brought", question: "inquiry_question" },
};
/** 駅と場面から作った状態の id（作っていない駅・場面・場面なし・空は null。表の名前でない鍵（constructor・__proto__ 等）も null） */
export function sceneSubstateOf(station: string | null | undefined, scene: string | null | undefined): string | null {
  if (!station || !scene || !Object.prototype.hasOwnProperty.call(SUBSTATE_BY_SCENE, station)) return null;
  const m = SUBSTATE_BY_SCENE[station as RouteNodeId];
  if (!m || !Object.prototype.hasOwnProperty.call(m, scene)) return null;
  return m[scene as ReplyScene] ?? null;
}
// 2026-12-28 作業員W2（台帳 #1966 ③・統括役 12/28 7時台「#1966 ③ は A で進めてください…札→場面の辞書は静的なのでコードに置いて構いません（正本は1つ）。
//   辞書に無い札が出たら「束ねない」に落ち、その数が朝の detail に出るようにしてください（静かに消さない）」）:
//   ③ の形＝枝の正本は駅×場面（⓪-2 の1つの段・表の route_node と scene の2つの列で表せる）。札（SUBSTATES）は「1つの駅に置く話題」で、駅×話題を表せない
//   （置けない札 377番のうち 195番は番の場面が札の話題と同じ＝別の駅の同じ話題・12/28 の写し）。札は名前の辞書で場面（話題）に束ね、「今どこ」の細かい読みとして残す。
//   辞書は札の話題の意味で引いた（場面から作った状態は SUBSTATE_BY_SCENE の逆＝字を2つに書かない）。null＝話題がどの場面にも当たらない札（1件に好意）＝束ねない。
//   読むのは朝の物差し（scripts/lib/map-check の label_scene）だけ。ブレインの材料（substatesFor・buildSubstateBrainText）と網は1字も変えない（11/12 の凍結）。
/** 札の話題 → 場面（場面から作っていない状態の分・札の意味で引いた） */
const SUBSTATE_TOPIC_SCENE: Readonly<Record<string, ReplyScene | null>> = {
  hearing_many_conditions: "conditions", brought_vacancy: "property_share", proposing_considering: "considering",
  proposing_detail_question: "question", proposing_mismatch: "conditions", proposing_liked_one: null,
  cost_over_budget: "cost", cost_too_cheap: "cost", cost_installment: "cost", cost_initial_question: "cost",
  viewing_dates: "viewing", viewing_cannot: "viewing", viewing_no_view_doubt: "viewing",
  apply_screening_worry: "apply", apply_timing: "apply", apply_intent: "apply",
};
/** 場面から作った状態の場面（SUBSTATE_BY_SCENE の逆） */
const sceneMadeSubstateScene = (): Record<string, ReplyScene> => {
  const out: Record<string, ReplyScene> = {};
  for (const m of Object.values(SUBSTATE_BY_SCENE)) {
    if (!m) continue;
    for (const sc of Object.keys(m) as ReplyScene[]) { const id = m[sc]; if (typeof id === "string" && id) out[id] = sc; }
  }
  return out;
};
/** 札 → 場面（名前の辞書の正本・#1966 ③）。全部の札が1つずつある（試験が止める）。凍っている＝読む側は書き換えない */
export const SUBSTATE_SCENE: Readonly<Record<string, ReplyScene | null>> = Object.freeze({ ...SUBSTATE_TOPIC_SCENE, ...sceneMadeSubstateScene() });
/** 札を束ねる先の場面。inDict=false＝辞書に無い札（空・字でない・名前の欄の外の鍵 constructor・__proto__ 等も）。scene=null＝束ねない（辞書に無いか、場面に当たらない札） */
export function substateSceneOf(id: string | null | undefined): { inDict: boolean; scene: ReplyScene | null } {
  const k = typeof id === "string" ? id : "";
  if (!k || !Object.prototype.hasOwnProperty.call(SUBSTATE_SCENE, k)) return { inDict: false, scene: null };
  return { inDict: true, scene: SUBSTATE_SCENE[k] ?? null };
}

/** その位置（駅・分かれ道）の状態の候補（表の札だけの状態は出さない） */
export function substatesFor(loc: Pick<ApplyRouteLocation, "node" | "branch"> | null | undefined, env?: Env): Substate[] {
  if (!loc) return [];
  if (!substateMultiStationOn(env)) return SUBSTATES.filter((s) => !SUBSTATE_TABLE_ONLY.has(s.id) && (s.at === loc.branch || s.at === loc.node));
  return SUBSTATES.filter((s) => !SUBSTATE_TABLE_ONLY.has(s.id) && substateStationsOf(s.id, env).some((st) => st === loc.branch || st === loc.node))
    .map((s) => (s.at !== loc.branch && s.at !== loc.node && (SUBSTATE_ALSO_TURN_ONLY.has(s.id) || (s.id === "proposing_liked_one" && ackSoftNextOnAny(env))) ? { ...s, midAim: ALSO_MID_AIM } : s));
  // 2026-11-27 作業員A（作業員L の ACK_SOFT_NEXT と同じ番の向きを1つに）: ACK_SOFT_NEXT（物件への反応の番の柔らかい次の一手・内覧か申込か）が on の時は、
  //   足した駅の「1件に好意」の次の2〜3番（内覧・見積へ）を駅の次の一手に従うに替える＝向きの言葉は ACK_SOFT_NEXT の1行だけ（両方が on の時だけ・どちらかが off なら今と同じ）
}
/** ACK_SOFT_NEXT（作業員L・段階で読む）が on か。rollout.stageOn（同期・表は渡さない＝env と _STAGE）で読む（stage-coverage の点検が数える形・画面からも読めるよう switch-stage の入れ物は使わない）。
 *  会話 id は渡さない＝pct・yuma の段は off 扱い（全部に on＝all の時だけ向きを1つにする・安全側） */
export function ackSoftNextOnAny(env?: Env): boolean {
  return stageOn("ACK_SOFT_NEXT", null, env ?? (typeof process !== "undefined" ? process.env : {}), []);
}
/** 足した駅では今の1手だけ合う状態（次の2〜3番は駅の次の一手に従う）。照らし: 審査の不安をヒアリング・問い合わせで当てた番の竹内さんの一手は、申込ではなく探す約束（＋審査のサポートの1文）だった */
export const SUBSTATE_ALSO_TURN_ONLY: ReadonlySet<string> = new Set(["apply_screening_worry"]);
export const ALSO_MID_AIM = "（この駅は状態の置き場ではない＝次の2〜3番は駅の次の一手に従う）";
/** 足した駅で当たった状態があるか（印 substate_multi_station 用） */
export function substateAlsoHit(loc: Pick<ApplyRouteLocation, "node" | "branch"> | null | undefined, env?: Env): boolean {
  if (!loc || !substateMultiStationOn(env)) return false;
  return substatesFor(loc, env).some((s) => s.at !== loc.branch && s.at !== loc.node);
}

// 2026-11-27 作業員A（#804・統括役の頼み）: 状態ごとに「出てよい駅」を複数にする。細かい状態の外れの多くは、状態は合っているが置き場の駅（at）が1つだけで、
//   同じ状態がほかの駅にも出る形（照らしの json 60日・竹内さん本人の番: 審査の不安がヒアリング 7・問い合わせ 2・気に入った 2／検討しますが提案中 3／
//   1件に好意が提案中 2・ピックアップ 2）。足したのは2番以上出た駅だけ（1番だけの物は足さない＝揺れを置き場にしない）。数え: scripts/audit-substate-stations.ts
//   スイッチ SUBSTATE_MULTI_STATION: 既定 off（置き場の駅1つのまま＝substatesFor も今と同じ）
export function substateMultiStationOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  // 2026-11-27 作業員A（段階で読む・画面からも読まれうるので rollout.stageOn の同期の読み＝env と _STAGE・会話 id なし＝pct は off 扱い）
  // 2027-01-02 統括役（#2253）: 画面（use client 44本）から辿れるファイルに入っていない事を数えて確かめた → 段の表の段が効く読み口へ（表に行が無ければ今と同じ答え）
  return stagedOn("SUBSTATE_MULTI_STATION", env, STAGE_OFF);
}
/** 状態 → 置き場のほかに出てよい駅（駅の id・分かれ道の id） */
export const SUBSTATE_ALSO_AT: Readonly<Record<string, readonly string[]>> = {
  apply_screening_worry: ["hearing", "inquiry", "interested"],
  proposing_considering: ["proposing"],
  proposing_liked_one: ["proposing", "pickup"],
};
/** 状態の出てよい駅（off の時は置き場の駅1つ） */
export function substateStationsOf(id: string, env?: Env): string[] {
  const at = SUBSTATES.find((s) => s.id === id)?.at;
  const base = at ? [at] : [];
  return substateMultiStationOn(env) ? [...base, ...(SUBSTATE_ALSO_AT[id] ?? [])] : base;
}

export const SUBSTATE_TEXT_MAX = 900;
/** 材料の文（候補が無ければ空）。道を決めるのはブレイン */
export function buildSubstateBrainText(loc: Pick<ApplyRouteLocation, "node" | "branch"> | null | undefined): string {
  const cands = substatesFor(loc);
  if (!cands.length) return "";
  const lines = cands.map((s, i) => `${i + 1}) ${s.label}（竹内さんの番 ${s.n}${s.few ? "・例が少ない" : ""}）: 目的=${s.turnAim}／中期=${s.midAim}／長期=${s.longAim}`
    + `／先読み=${DEPTH_JA[s.depth]}（${s.depthWhy}）${s.plants.length ? `／仕込み=${s.plants.map((p) => PLANT_JA[p]).join("・")}` : ""}`);
  let text = `\n【この駅の細かい状態の候補（竹内さんの実物の数・材料）】\n${lines.join("\n")}\n※状態と何番先まで見るかはあなたが会話（お客様の温度・入居時期・物件の残り・段階）を読んで選ぶ。道（返信か AIX か）はこの表で決めない。`;
  if (text.length > SUBSTATE_TEXT_MAX) text = text.slice(0, SUBSTATE_TEXT_MAX - 1) + "…";
  return text;
}

/** brain-core から呼ぶ入口。off の時は必ず空文字 */
/** 2026-11-12 作業員7（統括役の決め ①）: 一般の手続き・会社の事実で答えられる問い（PROCEDURE の網に当たる番）では状態の候補を出さない。
 *  q065（最速の入居）で候補「物件ピックアップ」と仕込みが、返信で答える問いを確認の約束へ引いた（on 0/4・off 4/4） */
/** 手続きの網（procedure-question・最短）に当たらない「最速で入居」「いつ頃入居」も、状態の候補を出さない番に数える（q065 は網に当たらなかった・網そのものは変えない） */
export const SUBSTATE_SKIP_MOVE_IN_RE = /(?:最短|最速|いつ(?:頃|ごろ|くらい))[^。\n？?]{0,14}(?:入居|住め|入れ|引っ?越)/;
export function substateBrainTextIfEnabled(loc: Pick<ApplyRouteLocation, "node" | "branch"> | null | undefined, env?: Env, opts: { procedureTurn?: boolean } = {}): string {
  if (opts.procedureTurn) return "";
  return applyRouteSubstateOn(env) ? buildSubstateBrainText(loc) : "";
}
