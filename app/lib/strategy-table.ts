// app/lib/strategy-table.ts — 作戦（筋書き）の表の正本（台帳 #1681 段1・2026-12-25 作業員W1・純関数・DB も fetch も LLM も持たない）
//
// なぜ（竹内さん 12/24「次の1手や2手…どういったところをめがけてるんか…内覧持っていって、そこから契約申し込み流す…見積書作って、
//   そこから費用をどんだけ安くできるかっていうことをちゃんと伝えた上で、お客さんに気にならさせて、で、申し込みの方に誘導する、または内覧に誘導する」KB f94d233b／
//   12/25「作戦の表のところをちゃんと強化して…状況に合わせて…ブレインのところの質も上がるし、AIX の部分の質も上がるし、ピッカーの選択の部分も全部連動して上がる…めちゃくちゃ優先」KB 0769f158）。
// 弱かった訳: 11/12 に BRAIN_TURN_AIMS・APPLY_ROUTE_SUBSTATE を凍結した（候補が「進める一手」だけ＝どの番でも前へ進めた: q065・q425・q406）。
//   判断の後に文へだけ渡す形（TURN_AIMS_AFTER）のまま6週間、判断の側の代わりが無かった。作戦の考え（a8af7479 内覧か見積か・2b08b148 関心の葉・
//   f64e0f5d 目的と中期と長期・82d5dd50 誘導・7d6fe3eb 確かめる順番）は設計知見に散らばり、1つの表になっていなかった。
// 作戦の入れ物はすでに18ある（12/25 統括役の点検をコードで確かめた: 戦略の層の closing_strategy は毎番入り待つ選択肢が無い・購買シグナルの CTA は
//   STRONG→CTA／PEAK→完全クロージング・ほか STRATEGY_CONTAINERS）。ここに足し行をもう1本作らず、1つずつ「表から作る／畳む／退役／つなぐ」に振り分ける。
//
// この表の約束（loop-flow-map と同じ「手／分かれ道／合流」の形・試験 app/lib/__tests__/strategy-table.test.ts が止める）:
//   1. 作戦＝順に行う手（step）の並び。手＝葉＝葉 id × 入る合図 × 駅 × 次の1〜3手 × ピッカーの選び × 言い方の型 × 替える合図 × 待つ合図 × 考え方と訳 × 進める／待つ。
//   2. 分かれ道＝手にぶら下がる「替える合図」（別の作戦の手へ）と「待つ合図」（待つ作戦の手へ）。順に行う手ではない。
//   3. 合流は1つ＝申込で押さえる（join_apply）。どの葉も合流に着く。待つ葉は、お客様の反応で作戦を選び直す戻り先を持つ＝待った後も合流に着ける。
//   4. 待つ・答えるだけ・確かめる作戦も、進める作戦と同じ重さで持つ（f94d233b）。駅ごとに「進める」葉と「待つ」葉の両方を持つ（凍結の訳を繰り返さない）。
//   5. 数（何回・結末の割合）は表に書かない。夜の読み出し（scripts/strategy-table-readout.ts → exam-cache/strategy-table/）に置く（静的は正本・動的は出力）。
//      主の物差しは「次の駅に N 日以内に進んだか」（成約は1葉1〜2件と少ない）・10件未満の葉には順位を付けない（STRATEGY_MEASURE）。
//   6. 地図（apply-route-map）は道筋、この表は作戦。どちらも一手を決めない（2d1c4c74・P0 9eb6aa9c「判断はすべてブレイン基準」）。ブレインが作戦と次の1〜2手を選ぶ材料。
//      ブレインの判断の前に置くか後に置くかは c5fd146d（P2・後に置く）と f94d233b（P1・ブレインが選ぶ）が食い違う＝統括役が竹内さんに確かめる（STRATEGY_RULE_NOTES の1行目）。
//   7. つなぎは受け取る側ごとに STRATEGY_LINKS（名前は台帳 #1695 の正本＝linkage-gap-matrix の Sink 13＋正本を受け取る側 strategy・統括役 12/25。葉 id が ブレインの判断→AIX のボタンの選び→ピッカー→
//      文の設計図→返信の下書き／AIX の文（分かれ道）→最後の確かめ→スタッフへの引き継ぎ→影の比べ→試験→第2の竹内 まで残るか＝#1695 のたどり）。
//      コードでつなぐのは段2・段3（既定 off）。段1 はこの表と数えだけ＝どこからも読まない（本番のプロンプトは1バイトも変わらない）。
//   8. 言い方の型（say）は型の例（伏せた形）。お客様の名前・物件名・金額・日付は入れない（[日付] などの伏せ字）。段2 で全部の記録の実送信から伏せて置き換える。
import type { RouteNodeId, RouteBranchId } from "./apply-route-map";

// ═════════════════════════════════════════════════════════════════════════════
// 言葉（全部の記録の表 exam-cache/full-record の言葉にそろえる）
// ═════════════════════════════════════════════════════════════════════════════

export type StrategyId = "propose_choose" | "check_report" | "estimate_cheap" | "view_apply" | "want_view_apply" | "hold_first" | "rehear" | "keep_relation" | "answer_wait";
/** 考え方（0769f158 ②の5つ） */
export type StrategyMode = "advance" | "wait" | "check" | "cheap" | "show";
export const STRATEGY_MODE_JA: Readonly<Record<StrategyMode, string>> = { advance: "進める", wait: "待つ", check: "確かめる", cheap: "安さで気にならせる", show: "見てもらう" };
/** 進む側の考え方（駅ごとに、こちらと待つ・確かめる側の両方を持つ） */
export const FORWARD_MODES: ReadonlySet<StrategyMode> = new Set<StrategyMode>(["advance", "cheap", "show"]);
/** 書き手が読むのはこれだけ（段3・統括役 12/25「表の葉に進める／待つを必ず持たせる」）。考え方が「待つ」の葉は必ず「待つ」 */
export type StrategyPush = "進める" | "待つ";
export const STRATEGY_PUSH_MEANING: Readonly<Record<StrategyPush, string>> = {
  進める: "この番の締めで次の駅へ誘う（内覧の日時・申込・見積・物件を送って頂く 等の一歩を促す）",
  待つ: "誘わない（答える・受け止める・約束する・確かめる・伺うだけで締める）",
};
/**
 * 入る合図（全部の記録の表 scripts/lib/full-record-turns.ts の SIGNALS と同じ言葉・同じ並び・その他＝合図なし。揃っているかは strategy-readout.test が止める）。
 * 2026-12-25 W2 の頼み（5cadccfd8）: 「申込の意思」を「その他」の前に足した（駅の中の状態 apply_intent と決める合図に揃えた形）。
 *   見積の駅の申込の誘いは多くが合図なし（W2 の数え 16 のうち 8）＝合図は言葉でなく駅そのもの。葉で申込の意思を必須にしない（今の葉は "*" のまま）
 */
export const STRATEGY_SIGNALS = ["部屋を見たい", "費用を気にする", "遠方", "比べている", "入居が先", "家族と相談", "返事が止まった", "申込の意思", "その他"] as const;
export type StrategySignal = (typeof STRATEGY_SIGNALS)[number];
/** 返信の締めの型（全部の記録の表の一手 reply:<型>） */
export const REPLY_CLOSES = ["promise", "answer", "invite_viewing", "invite_estimate", "invite_apply", "wait", "ask_schedule", "ask"] as const;
export type ReplyClose = (typeof REPLY_CLOSES)[number];
export const REPLY_CLOSE_JA: Readonly<Record<ReplyClose, string>> = {
  promise: "約束の返信（2段の1段目）", answer: "答える返信", invite_viewing: "内覧へ誘う返信", invite_estimate: "見積へ誘う返信",
  invite_apply: "申込へ誘う返信", wait: "受け止めて待つ返信", ask_schedule: "日程を伺う返信", ask: "伺う返信",
};
/** 葉に入る駅（申込までの地図の本線・申込以降は対象外＝このツールは申込まで） */
export const STRATEGY_STATIONS: readonly RouteNodeId[] = ["inquiry", "hearing", "pickup", "proposing", "interested", "estimate", "viewing_arrange", "viewing_scheduled", "viewed", "apply_prep"];
/** 主の物差し（読み出しと朝の1行が同じ物を使う・統括役 12/25） */
export const STRATEGY_MEASURE = { main: "次の駅に N 日以内に進んだか", days: 7, minRankN: 10 } as const;

// ═════════════════════════════════════════════════════════════════════════════
// 形
// ═════════════════════════════════════════════════════════════════════════════

/** ピッカーの1つの値（aix-catalog の主のピッカー MAIN_PICKER_FIELD の値）と、それを選ぶ時。default＝この葉だけで決まる既定（無ければおすすめを付けない） */
export type StrategyPicker = { value: string; when: string; default?: true };
export type StrategyMove = { kind: "aix"; aix: string; label: string } | { kind: "reply"; close: ReplyClose; label: string };
/** 分かれ道（替える合図・待つ合図）。合図か地図の分かれ道のどちらかで開く */
export type StrategyFork = { when: readonly StrategySignal[]; whenBranch?: readonly RouteBranchId[]; why: string; to: string };

export type StrategyLeaf = {
  /** 葉 id（台帳 #1695: 読み手の記録にこの id がそのまま残る） */
  id: string;
  strategy: StrategyId;
  /** step＝順に行う手／join＝合流（申込で押さえる・1つだけ） */
  kind: "step" | "join";
  label: string;
  /** 葉に入る駅（STRATEGY_STATIONS） */
  stations: readonly RouteNodeId[];
  /** 地図の分かれ道で入る時（駅を問わない・分かれ道に当たれば合図は問わない） */
  branches?: readonly RouteBranchId[];
  /** 入る合図。"*"＝合図を問わない（加点なし）。それ以外はどれか1つがある番だけ入る（加点あり）。"その他"＝合図の無い番 */
  signals: readonly (StrategySignal | "*")[];
  mode: StrategyMode;
  /** 進める／待つ（書き手が読むのはこれだけ） */
  push: StrategyPush;
  /** 考え方の訳（竹内さんの決め・地図・AIX の一覧の言葉で。何回そうしたかは読み出しの出力） */
  why: string;
  /** 次の1〜3手（先頭がこの番の一手） */
  moves: readonly StrategyMove[];
  /** この番の一手の別の形（先頭の代わりに数える） */
  alt?: readonly StrategyMove[];
  /** ピッカーの選び（AIX の種類 → この葉で選ぶ値と時）。主のピッカーがある AIX は必ず持つ（試験が止める） */
  pick?: Readonly<Record<string, readonly StrategyPicker[]>>;
  /** 言い方の型（伏せた形・型の例） */
  say: string;
  /** 順に行く次の手（合流を含む・待つ葉は作戦を選び直す戻り先） */
  next: readonly string[];
  /** 替える合図（分かれ道・別の作戦の手か合流へ） */
  switchOn: readonly StrategyFork[];
  /** 待つ合図（分かれ道・待つ考え方の手へ） */
  waitOn: readonly StrategyFork[];
  /** どの駅・どの合図にも当たる広い葉（同じ点なら細かい葉を先に） */
  generic?: boolean;
  /** 結んだ設計知見（id の頭8字・確かめた物だけ。全部の結びは ④ の読み出し） */
  kb: readonly string[];
};

export type Strategy = { id: StrategyId; name: string; seed: string; goal: string; first: string; kb: readonly string[] };

// ═════════════════════════════════════════════════════════════════════════════
// 作戦（9つ）
// ═════════════════════════════════════════════════════════════════════════════

export const STRATEGIES: Readonly<Record<StrategyId, Strategy>> = {
  view_apply: { id: "view_apply", name: "内覧→申込（こちらから内覧へ）", seed: "竹内さん 12/24「内覧持っていって、そこから契約申し込み流す」",
    goal: "内覧で気に入って頂き、申込で押さえる", first: "va_invite", kb: ["a8af7479", "f94d233b"] },
  want_view_apply: { id: "want_view_apply", name: "気に入る・部屋を見たい人は内覧→申込", seed: "竹内さん 12/24「この物件めっちゃ気に入るし、お客さんはお部屋を見たい人…内覧して、そこから申し込みにつなげていく」",
    goal: "見たい気持ちのうちに内覧の日時を決め、内覧から申込へ", first: "wv_invite", kb: ["a8af7479", "2b08b148"] },
  estimate_cheap: { id: "estimate_cheap", name: "見積で安さを伝えて気にならせる→申込か内覧", seed: "竹内さん 12/24「見積書作って…費用をどんだけ安くできるかっていうことをちゃんと伝えた上で、お客さんに気にならさせて…申し込み…または内覧に誘導」",
    goal: "最大限割引の御見積書で熱量を上げ、反応で内覧か申込へ", first: "ec_invite", kb: ["f7ed2a87", "87ff68e1"] },
  hold_first: { id: "hold_first", name: "先に申込で押さえる", seed: "統括役 12/24（f94d233b の種）・地図の分かれ道 すぐ来られない／番手のご案内",
    goal: "遠方・すぐ来られない・先に取られそうな時は、申込で抑えてから内覧", first: "hf_invite", kb: ["f94d233b"] },
  rehear: { id: "rehear", name: "条件を聞き直す", seed: "統括役 12/24（f94d233b の種）・地図の分かれ道 条件変更",
    goal: "条件がそろっていない・言い直された時は、聞き直して新しい条件で探す", first: "rh_hearing", kb: ["f94d233b"] },
  keep_relation: { id: "keep_relation", name: "関係をつなぐ（待つ）", seed: "統括役 12/24（f94d233b・待つ作戦も同じ重さ）",
    goal: "相談・保留・入居が先・返事が止まった時は、押さずに関係をつなぎ、反応で作戦を選び直す", first: "kr_wait", kb: ["f94d233b"] },
  propose_choose: { id: "propose_choose", name: "物件を送って選んでもらう", seed: "全部の記録（竹内さんの一手で一番多い＝探す約束と物件を送る）",
    goal: "条件に合う物件を送り、1件に絞って推し、反応で確かめる・見積・内覧へ", first: "pc_promise", kb: [] },
  check_report: { id: "check_report", name: "確かめて結果で進める", seed: "全部の記録（確認の約束と確かめた結果）・確かめるのが基本 a2b2056b",
    goal: "空き・入居時期・費用・条件を管理会社で確かめ、結果で見積・内覧・代わりの物件へ", first: "cr_promise", kb: ["a2b2056b", "7d6fe3eb"] },
  answer_wait: { id: "answer_wait", name: "答えて待つ（答えるだけ）", seed: "全部の記録（答えるだけ）・f94d233b「待つ・答えるだけも作戦として同じ重さ」",
    goal: "聞かれた事に答えるだけにして、この番は進めず、反応で作戦を選び直す", first: "aw_answer", kb: ["f94d233b", "7d6fe3eb"] },
};

// ═════════════════════════════════════════════════════════════════════════════
// 葉（手）
// ═════════════════════════════════════════════════════════════════════════════

const ALL = STRATEGY_STATIONS;
const R = (close: ReplyClose, label: string): StrategyMove => ({ kind: "reply", close, label });
const A = (aix: string, label: string): StrategyMove => ({ kind: "aix", aix, label });
const P = (value: string, when: string): StrategyPicker => ({ value, when });
const PD = (value: string, when: string): StrategyPicker => ({ value, when, default: true });
/** 待つ葉から作戦を選び直す戻り先（お客様の反応で） */
const REENTRY: readonly string[] = ["pc_promise", "cr_promise", "ec_invite", "va_invite", "wv_invite", "hf_invite"];
const W_FAMILY: StrategyFork = { when: ["家族と相談"], whenBranch: ["considering", "postponed", "declined"], why: "相談・検討・延期・見送り＝受け止めて待つ", to: "kr_wait" };
const W_SILENT: StrategyFork = { when: ["返事が止まった"], whenBranch: ["silent"], why: "返事が止まった（7日）＝追客で起こす", to: "kr_silent" };
const W_NEWWAIT: StrategyFork = { when: [], whenBranch: ["new_arrival_wait"], why: "出し切った・新着待ち＝新着が出たら1件", to: "kr_new" };
const W_LATER: StrategyFork = { when: [], whenBranch: ["move_in_later"], why: "入居時期が先（地図の分かれ道）＝時期を逆算して約束", to: "kr_time" };
const S_FAR: StrategyFork = { when: ["遠方"], whenBranch: ["cannot_come_soon"], why: "遠方・すぐ来られない＝申込で抑えてからの内覧（オンライン内見・撮影も）", to: "hf_invite" };
const S_VIEW: StrategyFork = { when: ["部屋を見たい"], why: "部屋を見たい＝内覧へ（内覧に入った件は申込が約2倍）", to: "wv_invite" };
const S_COST: StrategyFork = { when: ["費用を気にする", "比べている"], whenBranch: ["competing_estimate"], why: "費用・比べている・相見積もり＝見積で安さを伝える", to: "ec_invite" };
const S_BROUGHT: StrategyFork = { when: [], whenBranch: ["brought_property", "apply_check_first", "negotiation"], why: "持ち込み・申込の前の確かめ・交渉＝まず確かめる", to: "cr_promise" };
const S_REHEAR: StrategyFork = { when: [], whenBranch: ["condition_change"], why: "条件の言い直し・別の物件の依頼＝新しい条件で探す", to: "rh_change" };
const S_SCREEN: StrategyFork = { when: [], whenBranch: ["screening_concern"], why: "審査の不安＝保証会社の説明と通るまでのサポート", to: "cr_screening" };
const VIEW_PICK: readonly StrategyPicker[] = [PD("通常", "今見られる部屋の候補日をこちらから出す"), P("退去予定物件", "退去予定の部屋（先に内覧開始日）")];
const EST_PICK: readonly StrategyPicker[] = [P("single", "1件の御見積書"), P("multi", "複数件を並べて比べて頂く")];

export const STRATEGY_LEAVES: readonly StrategyLeaf[] = [
  // ── 物件を送って選んでもらう ──
  { id: "pc_promise", strategy: "propose_choose", kind: "step", label: "条件がそろった番は探す約束の返信（ピックアップしてお送りします）",
    stations: ["inquiry", "hearing", "pickup"], signals: ["*"], mode: "advance", push: "待つ",
    why: "条件がそろったら次の一手を約束で予告し、物件ピックアップした で約束を果たす（2段・地図のヒアリング）。約束の返信は誘わずに締める",
    moves: [R("promise", "ピックアップしてお送りする約束"), A("property_send", "約束どおり物件をお送りする")],
    pick: { property_send: [PD("normal", "そろった条件で初めて送る")] },
    say: "ご希望の条件で物件ピックアップしお送りさせて頂きます！！",
    next: ["pc_send"], switchOn: [S_COST, S_BROUGHT, S_SCREEN], waitOn: [W_FAMILY, W_LATER], kb: [] },
  { id: "pc_send", strategy: "propose_choose", kind: "step", label: "約束どおり物件をお送りする（物件ピックアップした）",
    stations: ["pickup", "hearing", "proposing", "inquiry", "interested", "estimate", "viewing_arrange", "viewing_scheduled"], branches: ["condition_change"], signals: ["*"], mode: "advance", push: "進める",
    why: "約束を果たす番（地図のピックアップ）。送る形（初回・新着・条件広げ・代替）はピッカーで選ぶ。気になるお部屋をお申し付け頂く締め。見積・内覧の途中でも、ほかの候補をお送りして比べて頂く番がある（全部の記録の読み出しの穴・12/25）。条件の言い直しの後は新しい条件で送る（地図の分かれ道 条件変更の次）",
    moves: [A("property_send", "物件ピックアップした")],
    pick: { property_send: [P("normal", "初めて・新しい条件で送る"), P("new_arrival", "新着が出た"), P("widen", "条件を広げた"), P("alternative", "募集終了・空きが無かった代わり")] },
    say: "ご希望の条件で物件ピックアップ致しましたので、お送りさせて頂きます！！お気になるお部屋ございましたらお気軽にお申し付けくださいませ",
    next: ["pc_recommend"], switchOn: [S_REHEAR], waitOn: [W_FAMILY, W_SILENT, W_NEWWAIT], kb: [] },
  { id: "pc_recommend", strategy: "propose_choose", kind: "step", label: "送った中から1件に絞って推す（物件オススメ）",
    stations: ["pickup", "proposing", "estimate", "viewing_arrange", "hearing", "interested", "viewing_scheduled", "viewed"], signals: ["*"], mode: "advance", push: "進める",
    why: "複数を送った直後に1件を推すと選びやすい（物件オススメの多くは送った中から）。返事が止まった・新着待ちの1件は待つ作戦（kr_silent・kr_new）。内覧の前後でも内覧の部屋と比べる1件を推す番がある（全部の記録の読み出しの穴・12/25）",
    moves: [A("property_recommendation", "物件オススメ（1件特にオススメ）")],
    pick: { property_recommendation: [PD("継続ピックアップ", "送った中から1件"), P("新規ピックアップ", "初回で1件だけ推す"), P("条件広げピックアップ", "条件を広げて1件"), P("代替ピックアップ", "代わりに1件")] },
    say: "お送りさせて頂きました中でも、特にこちらのお部屋オススメでございます！！",
    next: ["cr_promise", "ec_invite", "va_invite"], switchOn: [S_VIEW, S_COST, S_FAR, S_BROUGHT, S_REHEAR], waitOn: [W_FAMILY, W_SILENT, W_NEWWAIT], kb: [] },

  // ── 確かめて結果で進める ──
  { id: "cr_promise", strategy: "check_report", kind: "step", label: "確認の約束の返信（結果は物件確認した で）",
    stations: ["proposing", "interested", "estimate", "viewing_arrange", "viewing_scheduled", "viewed"], branches: ["brought_property", "apply_check_first", "negotiation"], signals: ["*"], mode: "check", push: "待つ",
    why: "空き・入居時期・費用・条件は管理会社で確かめてから送る（a2b2056b・地図の持ち込み／交渉／申込の前の確かめ）。確認の約束の段階では内覧へ誘わない（brain-core の返信の恒久ルール）。結果はスタッフだけが知る情報なので AIX で送る（ca55d42b）",
    moves: [R("promise", "確認の約束"), A("property_check_result", "確かめた結果を送る")],
    alt: [A("acknowledge_check", "確認します")],
    pick: { property_check_result: [P("available", "空いていた"), P("unavailable", "無かった"), P("alternative", "別の部屋が募集中")],
      acknowledge_check: [P("kanri_boshu", "管理会社に募集状況を確かめる"), P("daihyo_initial_cost", "代表に初期費用を確かめる")] },
    say: "管理会社に確認致しまして、ご連絡させて頂きます！！少々お待ちくださいませ",
    next: ["cr_result"], switchOn: [], waitOn: [W_FAMILY], kb: ["a2b2056b", "ca55d42b"] },
  { id: "cr_result", strategy: "check_report", kind: "step", label: "確かめた結果を送る（物件確認した／確認した（条件・交渉））",
    stations: ["proposing", "interested", "estimate", "pickup", "viewing_arrange", "viewing_scheduled", "viewed", "hearing", "inquiry"], branches: ["brought_property", "negotiation", "apply_check_first", "screening_concern"], signals: ["*"], mode: "check", push: "進める",
    why: "結果で次の作戦が分かれる: 空いていた→見積か内覧へ／無かった・別の部屋→代わりを送る（地図の持ち込みの戻り方）。交渉の結果も確認した（交渉）で送る",
    moves: [A("property_check_result", "物件確認した")],
    pick: { property_check_result: [P("available", "空いていた→見積か内覧の誘いを添える"), P("unavailable", "無かった→代わりを探す"), P("alternative", "別の部屋が募集中"), P("move_in_date", "入居日を確かめた"),
      P("vacate_date", "退去予定日を確かめた"), P("mgmt_initial_cost", "初期費用を確かめた"), P("mgmt_rent_negotiation", "家賃の交渉の結果"), P("mgmt_screening", "審査の相談の結果")] },
    say: "確認致しましたところ、現在もご紹介可能でございます！！",
    next: ["ec_sheet", "va_invite", "pc_send"], switchOn: [S_VIEW, { when: ["費用を気にする", "比べている"], why: "空いていて費用・比べている＝御見積書へ", to: "ec_sheet" }, S_FAR], waitOn: [W_FAMILY, W_SILENT], kb: ["a2b2056b"] },
  { id: "cr_screening", strategy: "check_report", kind: "step", label: "審査の相談は保証会社の説明と、通るまでサポートする旨（確かめてから）",
    stations: ["proposing", "interested", "estimate", "viewing_arrange", "viewing_scheduled"], branches: ["screening_concern"], signals: ["*"], mode: "check", push: "待つ",
    why: "審査の不安は、保証会社の説明と通るまでサポートする旨で解く（10/21 D3「通るまでサポート＋通りやすい物件」・地図の審査の相談）。名義・職業などの相談は確かめてから審査について（ご相談）。必要なら通りやすいお部屋もご提案",
    moves: [A("guarantor_info", "保証会社について"), R("promise", "名義・職業などの相談は確かめる約束"), A("property_check_result", "確認した（審査）")],
    pick: { property_check_result: [P("mgmt_screening", "審査について（ご相談）の結果"), P("mgmt_guarantor", "保証会社について（審査面）")] },
    say: "審査が通るまで全力でサポートさせて頂きますので、ご安心くださいませ！！",
    next: ["hf_invite", "pc_send"], switchOn: [], waitOn: [W_FAMILY], kb: ["f7ed2a87"] },
  { id: "cr_phone", strategy: "check_report", kind: "step", label: "込み入った確かめは電話で（電話をかける・19時まで）",
    stations: ALL, signals: ["*"], mode: "check", push: "待つ",
    why: "文で確かめきれない時・お客様が電話を望む時は電話で確かめる（スタッフの電話は19時まで）",
    moves: [A("phone_call", "電話をかける")],
    say: "お電話にてご説明させて頂きます！！ご都合よろしいお時間お申し付けくださいませ",
    next: ["cr_result"], switchOn: [], waitOn: [], kb: [] },

  // ── 見積で安さを伝えて気にならせる→申込か内覧 ──
  { id: "ec_invite", strategy: "estimate_cheap", kind: "step", label: "気になる物件を送って頂き、最大限割引の御見積書へ誘う",
    stations: ["inquiry", "hearing", "proposing", "pickup", "interested", "estimate"], signals: ["*"], mode: "cheap", push: "進める",
    why: "費用を聞かれた＝物件に食いついている合図。費用に納得すると熱量が上がる（10/21 D1・D2・f7ed2a87）。気になる物件を送って頂くのが見積の入口",
    moves: [R("invite_estimate", "気になる物件を送って頂ければ御見積書を作る誘い"), A("estimate_sheet", "見積書送る")],
    pick: { estimate_sheet: EST_PICK },
    say: "お気になるお部屋ございましたらお送り頂けましたら、最大限割引した御見積書お作りさせて頂きます！！",
    next: ["ec_sheet"], switchOn: [S_VIEW, S_BROUGHT], waitOn: [W_FAMILY, W_SILENT], kb: ["f7ed2a87"] },
  { id: "ec_promise", strategy: "estimate_cheap", kind: "step", label: "見積の約束の返信（御見積書を作成しお送りします）",
    stations: ["proposing", "interested", "estimate", "pickup"], branches: ["competing_estimate"], signals: ["費用を気にする", "比べている"], mode: "cheap", push: "進める",
    why: "見積る物件がある時は約束で予告し、御見積書で果たす（2段）。相見積もりは他社より抑えた見積の約束と申込への背中押し（地図の相見積もり・87ff68e1）",
    moves: [R("promise", "御見積書の約束"), A("estimate_sheet", "見積書送る")],
    pick: { estimate_sheet: EST_PICK },
    say: "最大限割引した御見積書作成しお送りさせて頂きます！！お気に召されましたらお申込みしお部屋抑えさせて頂きます",
    next: ["ec_sheet"], switchOn: [], waitOn: [W_FAMILY], kb: ["87ff68e1", "f7ed2a87"] },
  { id: "ec_sheet", strategy: "estimate_cheap", kind: "step", label: "最大限割引の御見積書を送る（見積書送る）",
    stations: ["proposing", "estimate", "interested", "inquiry", "hearing", "pickup", "viewing_arrange", "viewing_scheduled"], branches: ["competing_estimate"], signals: ["*"], mode: "cheap", push: "進める",
    why: "安さを数字で見せて気にならせる。見積の反応が良ければ内覧・申込へ（f7ed2a87）。迷う時は内覧へ（内覧に入った件は申込が約2倍・a8af7479）。見積は絶対の段ではない。内覧の日が決まった後に御見積書を送り、内覧で決めて頂く番もある（全部の記録の読み出しの穴・12/25）",
    moves: [A("estimate_sheet", "見積書送る"), R("invite_viewing", "反応が良ければ内覧へ"), R("invite_apply", "決める意思があれば申込で押さえる")],
    pick: { estimate_sheet: EST_PICK },
    say: "最大限割引した御見積書お送りさせて頂きます！！ご不明点等ございましたらお気軽にお申し付けくださいませ",
    next: ["va_invite", "hf_invite"], switchOn: [S_VIEW, S_FAR], waitOn: [W_FAMILY, W_SILENT], kb: ["f7ed2a87", "a8af7479"] },
  { id: "ec_answer", strategy: "estimate_cheap", kind: "step", label: "見積の後の費用の質問に答え、安さの訳を添える",
    stations: ["estimate", "interested"], signals: ["費用を気にする", "比べている"], mode: "cheap", push: "進める",
    why: "見積の後の費用の質問は食いついている合図。答えて安さの訳（最大限割引・抑えられる所）を伝え、内覧か申込へつなぐ（予算を超える・分割の質問もここ）",
    moves: [R("answer", "費用の質問に答える"), R("invite_viewing", "内覧へ")],
    say: "初期費用につきましては、最大限お安く抑えさせて頂いております！！",
    next: ["va_invite", "hf_invite"], switchOn: [S_VIEW, S_FAR], waitOn: [W_FAMILY], kb: ["f7ed2a87"] },
  { id: "ec_cost", strategy: "estimate_cheap", kind: "step", label: "初期費用の中身・安さの仕組みを説明する（初期費用について・初期費用を説明）",
    stations: ["estimate", "interested", "proposing"], signals: ["*"], mode: "cheap", push: "待つ",
    why: "御見積書の後に中身を聞かれた時は初期費用について、安さを不審に思われた時は初期費用を説明（aix-catalog の when）。この番は説明して納得して頂くだけで誘わない。仕組みは会社の事実なので返信で答える番も多い",
    moves: [A("cost_breakdown", "初期費用について")],
    alt: [A("cost_explain", "初期費用を説明")],
    pick: { cost_explain: [P("fee", "貸主から報酬あり"), P("no_fee", "貸主から手数料なし"), P("mechanism", "仕組みを説明（金額なし）")] },
    say: "初期費用の内訳につきましてご説明させて頂きます！！",
    next: ["va_invite", "hf_invite"], switchOn: [S_VIEW], waitOn: [W_FAMILY], kb: [] },

  // ── 内覧→申込（こちらから内覧へ） ──
  { id: "va_invite", strategy: "view_apply", kind: "step", label: "候補日を出して内覧のご案内（こちらから内覧へ）",
    stations: ["estimate", "proposing", "pickup", "interested", "hearing", "inquiry", "viewed"], signals: ["*"], mode: "show", push: "進める",
    why: "見積の後・物件を送った後に、候補日を2つ出して内覧へ（竹内さんの 12/10 の実送信・a8af7479）。内覧に入った件は申込が約2倍（apply-route-map の成約データ）。迷う時は内覧へ。内覧日調整を先に押す・ご都合を伺う番もこの葉（地図の見積の次＝内覧日調整）。内覧の後に他の部屋も見たい時の次の内覧もここ（全部の記録の読み出しの穴・12/25）",
    moves: [R("invite_viewing", "候補日を出して内覧へ誘う"), A("viewing_invite", "内覧日調整"), A("meeting_place", "待ち合わせ")],
    alt: [A("viewing_invite", "内覧日調整（候補日を AIX で出す）"), R("ask_schedule", "内覧のご都合を伺う")],
    pick: { viewing_invite: VIEW_PICK },
    say: "お送り頂きましたお部屋ご内覧可能ですので、ご都合よろしいお日にちご案内させて頂きます！！直近ですと[日付][時間]ご案内可能です！！",
    next: ["va_slots"], switchOn: [S_COST, S_FAR, S_SCREEN], waitOn: [W_FAMILY, W_LATER], kb: ["a8af7479"] },
  { id: "va_other", strategy: "view_apply", kind: "step", label: "他社で内覧する・した物件は、弊社で申込できると即答し弊社の内覧も伝える",
    stations: [], branches: ["other_agent_viewing"], signals: ["*"], mode: "show", push: "進める",
    why: "内覧はどこでもでき、申込は決めた会社でする。スモラで申込できると即答し、弊社でもご内覧できる旨を伝える（地図の他社で内覧）",
    moves: [R("answer", "弊社で申込できると即答"), R("invite_viewing", "弊社でもご内覧できる")],
    say: "弊社からもお申込み可能でございます！！弊社でもご内覧ご案内可能ですので、お気軽にお申し付けくださいませ",
    next: ["va_slots", "join_apply"], switchOn: [S_FAR], waitOn: [W_FAMILY], kb: [] },
  { id: "va_slots", strategy: "view_apply", kind: "step", label: "内覧日調整（候補日・退去予定・日時の指定・日程変更はピッカーで）",
    // 2026-12-30 作業員W2（#2081 ③・統括役 OK）: 決まった内覧の時間の変更は AIX【内覧日調整】で送る・返信だけで済ませない（決め f9df2089）＝内覧予定の駅にも入る（合うの置き場 viewing_dates@viewing_scheduled）
    stations: ["viewing_arrange", "interested", "apply_prep", "viewing_scheduled"], signals: ["*"], mode: "show", push: "進める",
    why: "内覧の希望が来たら、スタッフの空いている日時を AIX で出す（スタッフだけが知る情報・地図の内覧調整）。退去予定の部屋は先に内覧開始日を確かめる",
    moves: [A("viewing_invite", "内覧日調整")],
    pick: { viewing_invite: [P("通常", "今見られる部屋の候補日"), P("退去予定物件", "退去予定の部屋（内覧開始日）"), P("内覧日指定あり", "お客様が日時を指定した"), P("日程変更", "日程を変える")] },
    say: "ご内覧のお日にち[日付][時間]ご案内可能でございます！！ご都合いかがでしょうか",
    next: ["va_meet"], switchOn: [S_FAR], waitOn: [W_FAMILY], kb: [] },
  { id: "va_schedule", strategy: "view_apply", kind: "step", label: "日程のやり取りは返信で（候補日の出し直し・ご都合を伺う）",
    stations: ["viewing_arrange", "viewing_scheduled"], signals: ["*"], mode: "show", push: "進める",
    why: "日時が決まる前のやり取りは返信で進める。決まったら待ち合わせへ",
    moves: [R("invite_viewing", "候補日の出し直し・ご都合の確かめ"), A("meeting_place", "待ち合わせ")],
    alt: [R("ask_schedule", "ご都合を伺う返信")],
    say: "[日付]でしたら[時間]ご案内可能でございます！！",
    next: ["va_meet"], switchOn: [S_FAR], waitOn: [W_FAMILY], kb: [] },
  { id: "va_meet", strategy: "view_apply", kind: "step", label: "日時が決まったら待ち合わせの場所をお送りする（待ち合わせ）",
    stations: ["viewing_arrange", "viewing_scheduled"], signals: ["*"], mode: "show", push: "待つ",
    why: "日時が決まったら確定と待ち合わせの場所を AIX で送る（スタッフだけが知る情報・地図の内覧調整）。新しい誘いは入れない",
    moves: [A("meeting_place", "待ち合わせ")],
    say: "[日付][時間]にて、ご内覧確定致しました！！待ち合わせ場所お送りさせて頂きます",
    next: ["va_greet"], switchOn: [], waitOn: [W_FAMILY], kb: [] },
  { id: "va_wait_day", strategy: "view_apply", kind: "step", label: "内覧の日までの質問に答えて待つ（押さない）",
    stations: ["viewing_scheduled", "viewing_arrange"], signals: ["*"], mode: "wait", push: "待つ",
    why: "内覧が決まった後は、聞かれた事に答えて当日を待つ（ここで申込を急がない）",
    moves: [R("answer", "聞かれた事に答える")],
    say: "当日お待ちしております！！何かございましたらお気軽にお申し付けくださいませ",
    next: ["va_greet"], switchOn: [], waitOn: [], kb: [] },
  { id: "va_greet", strategy: "view_apply", kind: "step", label: "当日のご挨拶で確実にご来場頂く（挨拶 内覧前）",
    stations: ["viewing_scheduled"], signals: ["*"], mode: "show", push: "待つ",
    why: "内覧の当日はご挨拶で確実にご来場頂く（地図の内覧予定）。今日もう送った番は入らない",
    moves: [A("greeting_viewing", "挨拶（内覧前）")],
    pick: { greeting_viewing: [PD("before", "内覧前")] },
    say: "本日[時間]よりご内覧よろしくお願い致します！！",
    next: ["va_after"], switchOn: [], waitOn: [W_FAMILY], kb: [] },
  { id: "va_after", strategy: "view_apply", kind: "step", label: "内覧の後は、気に入ったお部屋はお申込みで押さえる（挨拶 内覧後→申込）",
    stations: ["viewed", "viewing_scheduled"], signals: ["*"], mode: "advance", push: "進める",
    why: "内覧の後の一手は申込で押さえる（地図の内覧後）。気に入らなかった時は引き続き探す",
    moves: [A("greeting_viewing", "挨拶（内覧後）")],
    alt: [R("invite_apply", "申込へ誘う返信"), A("application_push", "申込へ！")],
    pick: { greeting_viewing: [P("after:apply", "内覧後→申込"), P("after:apply_guide", "内覧後→申込誘導"), P("after:confirm_estimate", "確認事項（初期費用見積書）"),
      P("after:search_new", "引き続き探す（新着）"), P("after:search_expand", "条件を広げて探す"), P("after:search_change", "条件を変えて探す")],
      application_push: [PD("push", "申込誘導")] },
    say: "本日はご内覧頂きありがとうございました！！お気に召されましたらお申込みしお部屋抑えさせて頂きます",
    next: ["join_apply"], switchOn: [{ when: ["比べている"], why: "他も見たい・決めきれない＝引き続き探す（内覧後→引き続き物件探す）", to: "pc_send" }], waitOn: [W_FAMILY], kb: [] },
  { id: "va_lapsed", strategy: "view_apply", kind: "step", label: "内覧が流れた（実施の記録なし）は、ご内覧頂けたかを伺い、まだなら再調整",
    stations: [], branches: ["viewing_lapsed"], signals: ["*"], mode: "check", push: "待つ",
    why: "内覧の日が過ぎたが実施の記録が無い時は、ご内覧頂けたかとご感想を伺い、まだなら日程を再調整する（気に入って頂けていればお申込みで抑える・地図の内覧が流れた）",
    moves: [R("ask", "ご内覧頂けたか・ご感想を伺う"), A("viewing_invite", "日程の再調整")],
    pick: { viewing_invite: [PD("日程変更", "まだなら日程を再調整")] },
    say: "先日のご内覧いかがでしたでしょうか！！",
    next: ["va_after", "va_slots"], switchOn: [], waitOn: [W_FAMILY], kb: [] },

  // ── 気に入る・部屋を見たい人は内覧→申込 ──
  { id: "wv_invite", strategy: "want_view_apply", kind: "step", label: "部屋を見たい・気になるの言葉がある番は内覧へ誘う",
    stations: ["proposing", "pickup", "interested", "estimate", "hearing"], signals: ["部屋を見たい"], mode: "show", push: "進める",
    why: "見たいと言ってくれた人は内覧で決まる。費用より先に内覧へ（候補日を2つ出す・a8af7479・関心の葉 2b08b148）",
    moves: [R("invite_viewing", "候補日を出して内覧へ"), A("viewing_invite", "内覧日調整")],
    alt: [A("viewing_invite", "内覧日調整（候補日を AIX で出す）")],
    pick: { viewing_invite: VIEW_PICK },
    say: "ご内覧可能ですので、ご都合よろしいお日にちお部屋ご案内させて頂きます！！直近ですと[日付][時間]ご案内可能です！！",
    next: ["va_slots"], switchOn: [S_FAR], waitOn: [W_FAMILY], kb: ["a8af7479", "2b08b148"] },

  // ── 先に申込で押さえる ──
  { id: "hf_invite", strategy: "hold_first", kind: "step", label: "お申込みでお部屋を抑えてからのご内覧を提案する（先に押さえる）",
    stations: ["proposing", "interested", "estimate", "viewing_arrange", "viewing_scheduled", "pickup"], branches: ["cannot_come_soon"], signals: ["*"], mode: "advance", push: "進める",
    why: "遠方・すぐ来られない・先に取られそう・決める意思がある時は、申込で抑えてからの内覧（地図のすぐ来られない＝オンライン内見・撮影も）。見積の後の前向きな反応だけなら内覧が先（AIX の一覧の線）",
    moves: [R("invite_apply", "申込で抑えられる事を伝える"), A("application_push", "申込へ！")],
    alt: [A("application_push", "申込へ！")],
    pick: { application_push: [PD("push", "申込誘導")] },
    say: "お申込み頂けましたらお部屋抑えさせて頂きますので、抑えた状態でのご内覧も可能でございます！！",
    next: ["join_apply"], switchOn: [{ when: ["部屋を見たい"], why: "見に来られるなら内覧の日時へ", to: "va_slots" }, S_SCREEN], waitOn: [W_FAMILY], kb: [] },
  { id: "hf_rank", strategy: "hold_first", kind: "step", label: "先に申込が入っている物件は、番手で申込んで抑え、並行して代わりを探す",
    stations: [], branches: ["rank_offered"], signals: ["*"], mode: "advance", push: "進める",
    why: "このお部屋を気に入っているなら番手で申込んで抑え、並行して代わりの好条件のお部屋を探す（地図の番手のご案内・10/22 竹内さんの決定）",
    moves: [A("application_push", "申込へ！"), A("property_recommendation", "並行して代わりの1件")],
    alt: [A("property_recommendation", "並行して代わりの1件を先に（地図の番手のご案内の次）")],
    pick: { application_push: [PD("push", "番手で申込んで抑える")], property_recommendation: [PD("代替ピックアップ", "並行して代わりの好条件の1件")] },
    say: "お気に召されておりましたら、番手でお申込み頂きお部屋抑えさせて頂きます！！並行して他のお部屋もご紹介させて頂きます",
    next: ["join_apply"], switchOn: [], waitOn: [W_FAMILY], kb: [] },

  // ── 条件を聞き直す ──
  { id: "rh_hearing", strategy: "rehear", kind: "step", label: "条件ヒアリング（フォーム・会話に合わせて）",
    stations: ["inquiry", "hearing", "pickup", "proposing", "estimate"], signals: ["*"], mode: "check", push: "待つ",
    why: "条件がそろっていない番は探す前に聞く（地図のお問い合わせ＝ご挨拶と希望条件のヒアリング）。何から確かめるかは統括が選ぶ（7d6fe3eb）。物件を送った後・見積の後でも、合わない・決めきれない時は条件ヒアリングで聞き直す番がある（全部の記録の読み出しの穴・12/25）",
    moves: [A("condition_hearing", "条件ヒアリング")],
    alt: [R("ask", "条件を伺う返信")],
    pick: { condition_hearing: [P("generate", "AIX で作る"), P("conv_match", "会話に合わせる"), P("form_only", "フォームだけ送る")] },
    say: "より良いお部屋ご紹介させて頂く為に、ご希望の条件お伺いさせて頂けますでしょうか！！",
    next: ["pc_promise"], switchOn: [S_COST], waitOn: [W_LATER], kb: ["7d6fe3eb"] },
  { id: "rh_change", strategy: "rehear", kind: "step", label: "条件の言い直し・別の物件の依頼は、新しい条件で探す約束",
    stations: ["proposing", "pickup", "estimate", "viewing_arrange", "interested"], branches: ["condition_change"], signals: ["*"], mode: "check", push: "待つ",
    why: "送った後の条件の言い直し・物件への感想・別の物件の依頼は、新しい条件でピックアップしてお送りする（地図の条件変更＝約束の返信→物件ピックアップした）",
    moves: [R("promise", "新しい条件で探す約束"), A("property_send", "物件ピックアップした")],
    pick: { property_send: [P("widen", "条件を広げた"), P("alternative", "代わりを送る"), P("normal", "新しい条件で送る")] },
    say: "かしこまりました！！ご希望の条件で再度ピックアップしお送りさせて頂きます",
    next: ["pc_send"], switchOn: [], waitOn: [W_FAMILY], kb: [] },

  // ── 関係をつなぐ（待つ） ──
  { id: "kr_wait", strategy: "keep_relation", kind: "step", label: "受け止めて締める（相談・保留・延期・見送り）",
    stations: ALL, branches: ["considering", "postponed", "declined"], signals: ["*"], mode: "wait", push: "待つ",
    why: "検討・相談は受け止めて締める（必要なら柔らかい次の一手を1文）・延期は再開の時期を伺えれば約束に・見送りは押さずに関係をつなぐ（地図の分かれ道）。反応が来たら作戦を選び直す",
    moves: [R("wait", "受け止めて締める")],
    say: "ご検討の程よろしくお願い致します！！何かございましたらお気軽にお申し付けくださいませ",
    next: REENTRY, switchOn: [], waitOn: [], kb: [] },
  { id: "kr_silent", strategy: "keep_relation", kind: "step", label: "返事が止まった（7日）は、追客で会話を起こす",
    stations: ["proposing", "pickup", "estimate", "viewing_arrange", "hearing", "interested"], branches: ["silent"], signals: ["返事が止まった"], mode: "wait", push: "待つ",
    why: "こちらが送った後に返事が7日以上無い時は、AIX の追客（新着・状況の確かめ）で会話を起こす（10/21 D5・地図の音信不通）。押す文ではなく、気にかけている事を伝える",
    moves: [A("followup_revive", "追客する")],
    alt: [A("property_recommendation", "物件オススメ（新着・現状）")],
    pick: { followup_revive: [PD("search_continue", "物件探しを続けているか伺う"), P("apply_supplement", "申込の補足の催促")],
      property_recommendation: [P("新着1件", "新着が出た"), P("現状伝えて1件", "現状を伝えて1件")] },
    say: "その後お部屋探しの状況いかがでしょうか！！",
    next: REENTRY, switchOn: [], waitOn: [], kb: ["f7ed2a87"] },
  { id: "kr_new", strategy: "keep_relation", kind: "step", label: "出し切った後は、新着が出たら物件オススメで1件お送りする（新着待ち）",
    stations: [], branches: ["new_arrival_wait"], signals: ["*"], mode: "wait", push: "待つ",
    why: "条件に合う物件を出し切った後は、新着が出たら物件オススメで1件お送りする（地図の新着待ち）",
    moves: [A("property_recommendation", "物件オススメ（新着1件）")],
    pick: { property_recommendation: [PD("新着1件", "新着が出た"), P("現状伝えて1件", "現状を伝えて1件")] },
    say: "新着のお部屋出ましたのでお送りさせて頂きます！！",
    next: REENTRY, switchOn: [], waitOn: [], kb: [] },
  { id: "kr_rank_wait", strategy: "keep_relation", kind: "step", label: "番手で申込んで繰り上がりを待つ間は、並行して代わりをお送りする",
    stations: [], branches: ["rank_waiting"], signals: ["*"], mode: "wait", push: "待つ",
    why: "繰り上がりの結果は分かり次第お伝えし、並行して代わりの好条件のお部屋をお送りする（地図の番手で申込中）",
    moves: [A("property_recommendation", "並行して代わりの1件")],
    pick: { property_recommendation: [PD("代替ピックアップ", "並行して代わりの好条件の1件")] },
    say: "結果分かり次第ご連絡させて頂きます！！並行して他のお部屋もお送りさせて頂きます",
    next: REENTRY, switchOn: [], waitOn: [], kb: [] },
  { id: "kr_time", strategy: "keep_relation", kind: "step", label: "入居時期が先は、申込の時期を逆算して伝え、再開の時期を約束する",
    stations: [], branches: ["move_in_later"], signals: ["*"], mode: "wait", push: "待つ",
    why: "入居まで約110日を超える時は今から探さず、申込の時期を逆算して約束する（地図の入居時期が先）。110日以内・〇月までには今から探す。入るのは地図の分かれ道「入居時期が先」の時だけ",
    moves: [R("promise", "時期の約束")],
    say: "[時期]頃からお部屋探し再開させて頂き、ピックアップしお送りさせて頂きます！！",
    next: ["pc_promise"], switchOn: [], waitOn: [], kb: [] },
  { id: "kr_support", strategy: "keep_relation", kind: "step", label: "全力サポートで関係を固める",
    stations: ["hearing", "pickup", "proposing", "inquiry"], signals: ["*"], mode: "wait", push: "待つ",
    why: "ご満足頂けるまで探す事を伝えて関係を固める",
    moves: [A("zenryoku_support", "全力サポート")],
    say: "ご満足頂けるお部屋見つかるまで全力でサポートさせて頂きます！！",
    next: ["pc_send"], switchOn: [], waitOn: [], kb: [] },

  // ── 答えて待つ ──
  { id: "aw_answer", strategy: "answer_wait", kind: "step", label: "聞かれた事に答えるだけ（この番は押さない）",
    stations: ALL, signals: ["*"], mode: "wait", push: "待つ", generic: true,
    why: "聞かれた事に答えるだけにして、この番は進めず、反応で作戦を選び直す（待つ・答えるだけも同じ重さ・f94d233b）。何から確かめるかは統括が選ぶ（7d6fe3eb）",
    moves: [R("answer", "聞かれた事に答える")],
    say: "[聞かれた事への答え]でございます！！何かございましたらお気軽にお申し付けくださいませ",
    next: REENTRY, switchOn: [], waitOn: [], kb: ["f94d233b", "7d6fe3eb"] },

  // ── 合流（1つだけ） ──
  { id: "join_apply", strategy: "hold_first", kind: "join", label: "申込で押さえる（申込準備へ合流・フォーマットと本人確認書類）",
    stations: ["apply_prep", "viewed", "estimate", "interested", "viewing_scheduled", "proposing", "viewing_arrange"], signals: ["*"], mode: "advance", push: "進める",
    why: "どの作戦も最後はここに合流する（地図の申込準備・このツールは申込まで）。申込の意思でも空き・入居時期が確かめられていなければ先に確かめる（a2b2056b・地図の申込の前の確かめ）",
    moves: [A("application_push", "申込へ！")],
    pick: { application_push: [P("format", "申込フォーマットを送る"), P("docs_request", "書類の依頼"), P("confirm", "申込確定")] },
    say: "お申込みのフォーマットお送りさせて頂きます！！本人確認書類（裏表）もご準備お願い致します",
    next: [], switchOn: [{ when: [], whenBranch: ["apply_check_first"], why: "申込の意思でも空き・入居時期がまだ＝先に確かめる", to: "cr_promise" }], waitOn: [], kb: ["a2b2056b"] },
];

// ═════════════════════════════════════════════════════════════════════════════
// 読み手とつなぎ（③ 段1 は決めて書くだけ・コードでつなぐのは段2・段3）
// ═════════════════════════════════════════════════════════════════════════════

/** 葉 id を受け取る側（台帳 #1695 の正本＝linkage-gap-matrix の Sink の 13 ＋ 正本を受け取る側 strategy・統括役 12/25 2時）。
 *  Sink の型を広げるのは W2（#1695 ①）＝ここは同じ名前を持つだけ（試験が Sink の名前が全部ここに在るかを見る）。 */
export const STRATEGY_READERS = [
  "intake", "brain", "compose", "writer", "aix2", "final", "combo",
  "aix_button", "aix_picker", "handoff", "shadow", "exam", "second_takeuchi", "strategy",
] as const;
export type StrategyReader = (typeof STRATEGY_READERS)[number];
export const STRATEGY_READER_JA: Readonly<Record<StrategyReader, string>> = {
  intake: "統括の入口", brain: "ブレインの判断", compose: "文の設計図", writer: "返信の下書き", aix2: "AIX の文", final: "最後の確かめ",
  combo: "土台どうしの組み合わせ（連鎖の見立て）", aix_button: "AIX のボタンの選び", aix_picker: "ピッカーの選び", handoff: "スタッフへの引き継ぎ・やること",
  shadow: "影の比べの記録", exam: "試験の結果", second_takeuchi: "第2の竹内", strategy: "作戦の表の葉（KB・地図・駅の決めが葉に届いているか）",
};
/** たどりの1段＝受け取る側1つか、分かれ道（その手が返信なら writer・AIX なら aix2＝どちらか一方だけが受け取る。一列に並べない） */
export type StrategyChainStep = StrategyReader | { either: { reply: StrategyReader; aix: StrategyReader } };
/** 葉 id のたどりの順（#1695・統括役 12/25「brain → aix_button → aix_picker → compose → writer／aix2 → final → handoff → shadow → exam → second_takeuchi」）。
 *  intake（判断の前の入口）・combo・strategy（正本を受け取る側）はたどりの外＝つなぎ（STRATEGY_LINKS）だけ持つ。 */
export const STRATEGY_CHAIN: readonly StrategyChainStep[] = [
  "brain", "aix_button", "aix_picker", "compose", { either: { reply: "writer", aix: "aix2" } }, "final", "handoff", "shadow", "exam", "second_takeuchi",
];
/** たどりの受け取る側を順に。kind を渡すとその1手の一本道（返信は writer・AIX は aix2）、渡さないと分かれ道は両方（2手の葉は手ごとにたどる） */
export function strategyChainReaders(kind?: "reply" | "aix", chain: readonly StrategyChainStep[] = STRATEGY_CHAIN): StrategyReader[] {
  return chain.flatMap((s): StrategyReader[] => (typeof s === "string" ? [s] : kind ? [s.either[kind]] : [s.either.reply, s.either.aix]));
}
/** 作ったまま off の役の文に書いた「読み手 X・Y」のうち受け取る側の名前に無い物（古い仮の名前 aix・conductor を残さない） */
export function staleReaderNamesOf(roles: readonly string[]): string[] {
  const known = new Set<string>(STRATEGY_READERS);
  const out: string[] = [];
  for (const r of roles) for (const m of r.match(/読み手 [a-z0-9_・]+/g) ?? []) for (const n of m.slice(4).split("・")) if (n && !known.has(n) && !out.includes(n)) out.push(n);
  return out;
}
/** 段2〜3 で各読み手の記録に残す葉 id の印の名前（仮・#1695 のたどりが読む） */
export const STRATEGY_LEAF_MARK = "strategy_leaf";

export type StrategyLink = { reader: StrategyReader; stage: "段1" | "段2" | "段3" | "段2〜3"; what: string; where: string; guard: string };
export const STRATEGY_LINKS: readonly StrategyLink[] = [
  { reader: "brain", stage: "段3",
    what: "今の位置（駅・分かれ道・合図）の葉の候補を、進める葉と待つ葉を必ず両方並べて1行で渡す。ブレインは葉 id（作戦の途中か・替えるか・まだ決めない）と次の1〜2手を選ぶ。同じ位置の竹内さんの流れ2〜4本（進めた流れと待った流れ）を添える（88e31fe3）。戦略の層の closing_strategy は作戦の id と葉 id を選ぶ形にする（待つ作戦も同じ重さ）",
    where: "brain-core の毎回変わる並び（前回の全体分析 buildFreshStrategyBlock の後）と戦略の層 STRATEGY_SYSTEM。brain-core に足すのは呼び出しの1行だけ（if・try の塊は足さない）",
    guard: "既定 off。置き場所（道を決める前か後か）は竹内さんの答えの後。夜の試験で off/on を比べ、守りの問題は spec の型（STRATEGY_GUARD_EXAM_TYPES）で選んで悪化0を確かめてから段を上げる" },
  { reader: "aix_button", stage: "段3",
    what: "作戦の手がボタンの候補を決める（葉の moves と alt の AIX）。今の決まりと食い違う所は STRATEGY_RULE_NOTES から始め、読み出しの数で確かめる",
    where: "AIX の候補（aix-brain-contract）",
    guard: "既定 off。AIX の生成の変更は AI提案タブを通す" },
  { reader: "aix_picker", stage: "段3",
    what: "葉のピッカーの選び（pick）をおすすめの層に足す。PickerMaterial に駅と葉 id の欄を足し、おすすめの記録に葉 id を残す（12/25 の30日: 224件のうちおすすめ無し178・当たり外れが付いたのは8＝材料が足りない）",
    where: "picker-suggest.ts の PickerMaterial・picker-suggest-log.ts（aix_usage_logs.prefill.picker_suggest）・aix-picker-map-brain",
    guard: "既定 off。既定（default）の無い葉はおすすめを付けない（一番上を決め打ちしない）。画面のファイル（use client）は switch-stage と node: を読まない" },
  { reader: "compose", stage: "段3",
    what: "文の設計図（趣旨・メインの1文・添え・締め）の締めを葉の push と言い方の型（say）から作る＝進める葉は誘いの締め・待つ葉は待つ締め（返信も AIX の文も同じ設計図の型）",
    where: "compose-blueprint.ts・writing-blueprint.ts（WRITING_BLUEPRINT）・AIX の文は aix-template-generate の AIX_FIRST_BLUEPRINT／AIX_SECOND_BLUEPRINT",
    guard: "既定 off。設計図の今の決まり（約束だけの番のご査収を外す等）は変えない。夜の試験で off/on を比べる" },
  { reader: "writer", stage: "段3",
    what: "返信の下書きは葉の push（進める／待つ）だけを読んで誘いを入れるか決める。購買シグナルの CTA（STRONG→CTA・PEAK→完全クロージング）と成約戦略の行を、葉の push と label に置き換える（今は fresh かつ wait の時だけ外れる＝押す形に戻る）。AIX の文は aix2（押す所は2つ合わせて8か所）",
    where: "generate-reply/route.ts（購買シグナルの塊・勝ちパターン×成約戦略）",
    guard: "既定 off。夜の試験で off/on を比べ、悪化0を確かめてから段を上げる" },
  { reader: "aix2", stage: "段3",
    what: "AIX の文も葉の push を読む（押す形を葉の push と label に置き換える）。ブレインの読みの札（目的・仕込み・誘い・駅）に葉 id を載せる",
    where: "aix-template-generate（SIGNAL_CTA_OVERRIDE・成約戦略）・aix/action（成約戦略 2か所）・analyze-aix-adapt／-property／-templates（成約戦略）",
    guard: "既定 off。AIX の文の変更は AI提案タブを通す" },
  { reader: "final", stage: "段2〜3",
    what: "葉ごとの手本の文（say）を最終の点検に通し、作戦の誘いを消さないか数える（APPLY_PUSH_NO_INTENT・ESTIMATE_NO_TRIGGER・CLOSING_FORWARD_PUSH・CONSIDER_PUSH）",
    where: "final-check.ts・final-check-scope.ts",
    guard: "点検の決まりは変えず、まず試験で数える（誤削除0でなければ出口は変えない）" },
  { reader: "handoff", stage: "段3",
    what: "スタッフへの引き継ぎ（やることリスト）に作戦の今（葉 id・進める／待つ・次の1〜2手・待つ合図）を1行で載せる＝スタッフが AIX で送る番（人だけが知る情報）を作戦の次の手と一緒に知る",
    where: "staff-todo-list.ts・staff-todo-instruction.ts（cron staff-todo-list の【やることリスト】）",
    guard: "既定 off。やることリストの形（staff-todo-format-v2）は変えず1行を足すだけ。お客様の名前・本文は出さない" },
  { reader: "shadow", stage: "段2",
    what: "影の比べの記録に葉 id を残し、ブレインが選んだ葉と竹内さんの実際の一手の葉を比べる",
    where: "brain-shadow-server（shadow_brain_runs）",
    guard: "記録だけ（判断・文は変えない）" },
  { reader: "exam", stage: "段2",
    what: "試験の問題に葉 id の札を付け、毎晩「作戦の合い方」「次の1〜2手の合い方」を数える",
    where: "札の表を別に持つ（brain-exam.ts・night-results.ts・problems.json は W2 の物で変えない）",
    guard: "札は正本の葉 id だけ（試験の側で葉を作らない）" },
  { reader: "intake", stage: "段3",
    what: "作戦の途中か（同じ作戦が続いているか・替える合図が出たか）で確かめる順番（7d6fe3eb）と材料を選ぶ。判断の後の受け渡しに葉 id と作戦の goal を入れる",
    where: "check-order.ts・check-order-guide.ts（GUIDE_FORBIDDEN_RE は統括の順の文から次の一手・誘導の語を消す＝置き場所の答えの後に見直す）・turn-aims-after.ts・conductor-handoff.ts",
    guard: "既定 off。返信か AIX かの道は変えない" },
  { reader: "second_takeuchi", stage: "段2",
    what: "竹内さんの記録と予想に葉 id を付け、予想の当たりを作戦の単位で数える。葉の考え方の訳に竹内さんの考えの id（takeuchi_thoughts）を付ける（④）",
    where: "takeuchi_records・takeuchi_thoughts（scripts/lib/second-takeuchi-thoughts.ts）",
    guard: "お客様の名前・文は外に出さない（伏せてから）。新しい欄は竹内さんの OK の後（migrate-schema も同時）" },
  { reader: "strategy", stage: "段1",
    what: "正本を受け取る側＝KB の P0〜P2・竹内さんの考え（takeuchi_thoughts）・地図（apply-route-map の駅と分かれ道）の決めが葉に届いているか。葉の kb と STRATEGY_THOUGHT_LINKS で結び、夜の読み出しで決まりの無い葉・どの葉にも結ばない行を数える",
    where: "この表（葉の kb・STRATEGY_THOUGHT_LINKS）・scripts/lib/strategy-kb-link.ts・scripts/strategy-kb-link.ts（exam-cache/strategy-table/kb-links.json）",
    guard: "決定論だけ（迷う行を DeepSeek で読むのは夜・伏せてから・件数と見込みの額を先に統括役へ）。KB の中身は写さない（id で結ぶ）" },
];

/** 守りの問題は id でなく spec の型で選ぶ（統括役 12/25: q022・q057・q065 は札が空＝id で選ぶと抜ける。12/25 の数: 31・26・5） */
export const STRATEGY_GUARD_EXAM_TYPES = ["待って・閉じる", "一般的な事を保留しない", "保留の締め"] as const;

// ═════════════════════════════════════════════════════════════════════════════
// 今ある作戦の入れ物の振り分け（統括役 12/25「表は正本1つにし、これらを葉に振り分ける＝15本目の足し行にしない」）
//   表から作る＝届け先は残し、中身を表（選んだ葉）から作る／畳む＝中身を葉の欄か読み出しの数に移し、入れ物は薄くする／
//   退役＝表に置き換えて止める／つなぐ＝別の役の正本のまま、葉が id で引く。file と symbol はコードに実在する（試験が止める）
// ═════════════════════════════════════════════════════════════════════════════

export type ContainerAction = "表から作る" | "畳む" | "退役" | "つなぐ";
export type StrategyContainer = { name: string; file: string; symbol: string; today: string; action: ContainerAction; leaves: readonly string[] | "all"; how: string };
export const STRATEGY_CONTAINERS: readonly StrategyContainer[] = [
  { name: "戦略の層の closing_strategy", file: "app/lib/brain-core.ts", symbol: "STRATEGY_SYSTEM", today: "毎番（前回の全体分析の JSON）・「〜させて頂く」の行動宣言だけで待つ選択肢なし",
    action: "表から作る", leaves: "all", how: "作戦の id と葉 id を選ぶ欄にし、closing_strategy の文はその訳にする（待つ作戦も同じ重さで選べる）" },
  { name: "購買シグナルの CTA（返信）", file: "app/api/generate-reply/route.ts", symbol: "closingGatedByStance", today: "STRONG→CTA・PEAK→完全クロージング（fresh かつ wait の時だけ外れる）",
    action: "畳む", leaves: "all", how: "誘うかは葉の push で決める。熱量は語調だけに使う" },
  { name: "購買シグナルの CTA（AIX の文）", file: "app/api/aix-template-generate/route.ts", symbol: "SIGNAL_CTA_OVERRIDE", today: "peak・strong で CTA を強める（wait の時だけ外れる・fresh は見ない）",
    action: "畳む", leaves: "all", how: "誘うかは葉の push で決める" },
  { name: "成約戦略の行（AIX の文）", file: "app/api/aix/action/route.ts", symbol: "成約戦略", today: "closing_strategy をそのまま AIX の文の材料に（aix/action 2・analyze-aix 3・aix-template-generate 1）",
    action: "表から作る", leaves: "all", how: "成約戦略の代わりに選んだ葉の label・push・次の手を渡す" },
  { name: "押し引き engagement_stance", file: "app/lib/brain-core.ts", symbol: "ENGAGEMENT_STANCES", today: "ブレインの出力 push／wait（その通だけ）",
    action: "表から作る", leaves: "all", how: "選んだ葉の push（進める→push・待つ→wait）" },
  { name: "黄金フロー（成約の典型順）", file: "app/lib/brain-core.ts", symbol: "黄金フロー", today: "AIX の候補の説明に固定の順",
    action: "表から作る", leaves: "all", how: "作戦の並び（物件を送る→確かめる→見積→内覧→合流）から作る" },
  { name: "成約の典型順の1行", file: "app/lib/aix-flow-note.ts", symbol: "STRATEGY_FLOW_LINE", today: "戦略の層に固定の順",
    action: "表から作る", leaves: "all", how: "作戦の並びから作る（先走らない・待つの文は残す）" },
  { name: "気持ち×駅→一手の固定表（ROUTE_MINDSET_LINE）", file: "app/lib/mindset-station-move.ts", symbol: "MINDSET_STATION_MOVE_DATA", today: "既定 off",
    action: "畳む", leaves: "all", how: "葉の入る合図×駅→一手の読み出し（全部の記録）に置き換える" },
  { name: "逆算の計画（APPLY_ROUTE_BACKPLAN）", file: "app/lib/route-backplan.ts", symbol: "THICK_PATH", today: "既定 off",
    action: "表から作る", leaves: ["join_apply"], how: "2手先3手先は葉の next をたどって合流まで（strategyPathToJoin）" },
  { name: "次の石（route-next-stone）", file: "app/lib/route-next-stone.ts", symbol: "次の石", today: "駅ごとに一歩先の段",
    action: "表から作る", leaves: "all", how: "次の石＝その駅の進める葉の次の手の駅" },
  { name: "駅の中の状態（APPLY_ROUTE_SUBSTATE・SUBSTATE_FACT_LINE）", file: "app/lib/apply-route-substate.ts", symbol: "SUBSTATES", today: "11/12 凍結・事実の1行は既定 off",
    action: "畳む", leaves: "all", how: "状態の名前→葉 id（STRATEGY_SUBSTATE_LEAF）。目的・狙い・誘導先は葉の側に一本化" },
  { name: "ブレインの出力の目的・狙い（BRAIN_TURN_AIMS）", file: "app/lib/brain-turn-aims.ts", symbol: "BRAIN_TURN_AIMS_FIELD", today: "11/12 凍結（既定 off）",
    action: "退役", leaves: "all", how: "葉 id を選ぶ形に置き換える（進める候補だけを渡した凍結の訳を繰り返さない）" },
  { name: "判断の後の目的・中期・仕込み（TURN_AIMS_AFTER）", file: "app/lib/turn-aims-after.ts", symbol: "turnAimsAfterOn", today: "11/15 から既定 on",
    action: "表から作る", leaves: "all", how: "選んだ葉の label・作戦の goal・次の手から作る" },
  { name: "次の一手の行き先の語彙（NEXT_DEST）", file: "app/lib/next-move-types.ts", symbol: "NEXT_DEST", today: "語彙の表（古い語彙は toNextDest で読み替え）",
    action: "表から作る", leaves: "all", how: "葉の手から行き先に読み替える（語彙の表は残す）" },
  { name: "次の数手の計画（plan_ahead）", file: "app/lib/brain-need.ts", symbol: "BRAIN_PLAN_AHEAD_RULES", today: "ブレインの出力（BRAIN_PLAN_AHEAD）",
    action: "畳む", leaves: "all", how: "作戦の goal と葉の道（next）に置き換える" },
  { name: "関心の葉（APPLY_ROUTE_INTEREST_LEAF）", file: "app/lib/interest-leaf.ts", symbol: "INTEREST_VIEWING_WEIGHT", today: "既定 off",
    action: "畳む", leaves: ["wv_invite", "ec_invite", "va_invite"], how: "関心の言葉は葉の入る合図（部屋を見たい・費用を気にする）と入口の葉に" },
  { name: "D案の材料（brain-dplan）", file: "app/lib/brain-dplan.ts", symbol: "MATERIAL_KEYS", today: "既定 off（BRAIN_D_PLAN）",
    action: "つなぐ", leaves: "all", how: "D案の材料 applyRoute に葉の候補を入れる" },
  { name: "竹内さんの考え（takeuchi_thoughts）", file: "scripts/lib/second-takeuchi-thoughts.ts", symbol: "takeuchi_thoughts", today: "第2の竹内の考え26本（仮説）",
    action: "つなぐ", leaves: "all", how: "葉の考え方の訳に考えの id を付ける（④）" },
];

/** 駅の中の状態（apply-route-substate の SUBSTATES）→ 葉（畳む先・lead は竹内さんの記録の誘導先の数） */
export const STRATEGY_SUBSTATE_LEAF: Readonly<Record<string, readonly string[]>> = {
  // 2026-12-30 作業員W2（#2081 ③・統括役 OK・書面の4点）: 判断書の合うの置き場（app/lib/substate-places.ts の match の列）がその状態の葉に入るように3つ足した
  //   （va_slots の駅に viewing_scheduled と合わせて 葉に無い置き場 4→0・12/15〜12/29 の14日の 入る 98・合う 65・leaf_only 22 は同じ・この表は本番では読まれない＝点検と朝の数えだけ）:
  //   brought_vacancy に cr_result（前＝確認の約束・後＝確認の結果＝ピックアップの駅にも入る・pickup_brought と同じ組・分かれ道 持ち込みの次と同じ）
  //   cost_over_budget に ec_cost（提案中の駅の予算超え 5番のうち 4番は前に見積書を送っていた＝見積の後の総額・決め 10eb9a98「なぜ安い・高い」だけ→説明のボタン）
  //   cost_installment に aw_answer（決め 380bc8eb「聞かれた時だけクレジットカードの分割も可（3.24%）と答える・自分から言わない」＝答えるだけの番）
  hearing_many_conditions: ["pc_promise"], brought_vacancy: ["cr_promise", "cr_result"], proposing_considering: ["kr_wait", "va_invite"],
  proposing_detail_question: ["aw_answer"], proposing_mismatch: ["rh_change"], proposing_liked_one: ["va_invite", "ec_invite"],
  cost_over_budget: ["ec_answer", "ec_cost"], cost_too_cheap: ["ec_cost"], cost_installment: ["ec_answer", "aw_answer"], cost_initial_question: ["ec_sheet", "ec_promise"], // #1941 2d: 竹内さんの一手 見積書の AIX 12・作る約束 12（表の札だけの状態）
  viewing_dates: ["va_slots"], viewing_cannot: ["hf_invite"], viewing_no_view_doubt: ["hf_invite"],
  apply_screening_worry: ["cr_screening"], apply_timing: ["join_apply"], apply_intent: ["join_apply"],
  // #1966 ⓪-1（12/28 作業員W2）: 物件ピックアップ・内覧予定の場面から作った状態（表の札だけ）。畳み先は竹内さんの狙いの多い順で、その駅（持ち込みは分かれ道 持ち込み）に入る葉
  pickup_waiting: ["pc_send", "va_invite"], pickup_condition_add: ["rh_change", "pc_send"], pickup_question: ["pc_send", "aw_answer"],
  pickup_brought: ["cr_promise", "cr_result"], pickup_cost_worry: ["pc_promise", "aw_answer"],
  viewing_set_ack: ["va_wait_day", "va_meet"], viewing_set_detail: ["va_wait_day", "va_schedule"],
  inquiry_conditions: ["pc_promise", "ec_invite"], inquiry_brought: ["ec_sheet", "ec_invite"], inquiry_question: ["aw_answer", "va_invite"],
};

// ═════════════════════════════════════════════════════════════════════════════
// 作ったまま off の地図まわり（台帳）の割り当て
// 引いた条件（12/25 統括役の決め）: 台帳 work_items の stage=built_off で、switch_name に ROUTE・area に 地図・title に 地図／駅／次の一手／逆算／分かれ道 のどれか
//   （12/25 は30件）。地図でない物（好みの地図 PREF_MAP_*・物件検索・試験・返信の一致の物差し）は外す＝STRATEGY_BUILT_OFF_EXCLUDED に訳。
//   条件に当たるのに割り当ても外す訳も無い行が出たら赤（scripts/strategy-builtoff-check.ts・形は試験 strategy-table.test.ts）。
// ═════════════════════════════════════════════════════════════════════════════

export type BuiltOffRow = { id: number; stage: string | null; switch_name: string | null; area: string | null; title: string | null };
export function builtOffMatches(r: BuiltOffRow): boolean {
  if (r.stage !== "built_off") return false;
  return /ROUTE/i.test(r.switch_name ?? "") || /地図/.test(r.area ?? "") || /地図|駅|次の一手|逆算|分かれ道/.test(r.title ?? "");
}
export const STRATEGY_BUILT_OFF: readonly { id: number; sw: string; leaves: readonly string[] | "all"; role: string }[] = [
  { id: 75, sw: "AIX_SECOND_APPEAL_POINTS", leaves: ["pc_send"], role: "言い方: 2通目の訴求の要素の数（竹内さんの形）" },
  { id: 175, sw: "BRAIN_READ_CANDIDATES", leaves: "all", role: "置き方の前例: 事実の欄として道の前に（次の一手・誘導の語は入れない）＝段3 の置き場所の答えの材料" },
  // 2026-12-29 統括役（改善の流れの点検の赤「built_off でなくなった割り当て #330」）: PICKUP_FOCUS_ONE は 12/28 09:20 に all＝台帳 on＝条件（stage=built_off だけ）に
  //   当たらない＝下の #1400・#1764 と同じく消した。段を戻して built_off に戻ったら赤で出る（その時ここに { id: 330, sw: "PICKUP_FOCUS_ONE", leaves: ["pc_send"], role: "言い方: …" } を戻す）
  { id: 439, sw: "INFO_FILL_MAP", leaves: ["rh_hearing", "cr_promise"], role: "今の駅で足りない情報＝聞く・確かめる葉の入口" },
  { id: 617, sw: "APPLY_ROUTE_NEXT_BY_TURN", leaves: ["ec_answer", "va_wait_day", "aw_answer"], role: "番の型・内覧の日で一手を選び直す＝葉の入る合図と駅で選ぶ（畳む）" },
  // 2026-12-26 作業員W2（#745 を built_off にした・統括役 12/26 09:3x「sw は #745 のスイッチ・葉と役目はあなたの判断で」）: 台帳の switch_name は空。
  //   材料のスイッチ APPLY_ROUTE_BACKPLAN は #873 の行（下の join_apply）が持つ＝同じスイッチを2行に書かない。#745 だけが持つスイッチは書き手への1行 BACKPLAN_TO_WRITER
  //   （11/26 の #745 の直し・次の石 BACKPLAN_NEXT_STONE も #745・どちらも台帳の行が無い）。葉は #745 で増えた3つの働きの先:
  //   入居の期限からの申込の幅と間に合い方の札（余裕＝早すぎる）→ 入居時期が先の葉 kr_time「申込の時期を逆算して伝える」／ゴール側の一言の言い方 → 見積 ec_invite・申込で押さえる join_apply。
  //   記録だけの番ごとの計画と実際に変わった駅（turn-backdata@5）は葉の next の2手先・3手先の当たりを数える側（葉に入る印ではない）
  { id: 745, sw: "BACKPLAN_TO_WRITER", leaves: ["kr_time", "ec_invite", "join_apply"], role: "逆算の計画の土台（#873 APPLY_ROUTE_BACKPLAN の元・書き手への1行 BACKPLAN_TO_WRITER と次の石 BACKPLAN_NEXT_STONE は既定 off）: 入居の期限から申込の幅（入居の30〜14日前）と間に合い方の札（余裕＝入居時期が先の葉で申込の時期を逆算して伝える）・ゴール側の一言の言い方（見積・申込で押さえる）／記録だけ: 番の時点の計画と実際に変わった駅を近い過去の番の表に＝葉の next の2手先・3手先の当たりを全部の記録で数える" },
  { id: 827, sw: "AIX_BRAIN_READ_CARD", leaves: "all", role: "AIX の文へブレインの読み（目的・仕込み・誘い・駅）＝葉の label・push・次の手を渡す（読み手 aix2）" },
  { id: 871, sw: "APPLY_ROUTE_ACK_SETUP_NOT_TODAY", leaves: ["va_wait_day"], role: "段取りの後のお礼で内覧が2日以上先＝内覧の日までは答えて待つ" },
  { id: 872, sw: "APPLY_ROUTE_GREETING_SENT_SKIP", leaves: ["va_greet"], role: "今日もう当日のご挨拶を送った＝ご挨拶の葉に入らない" },
  { id: 873, sw: "APPLY_ROUTE_BACKPLAN", leaves: ["join_apply"], role: "逆算の計画＝葉の next をたどって合流まで（表から作る）" },
  { id: 1108, sw: "APPLY_ROUTE_INTEREST_LEAF", leaves: ["wv_invite", "ec_invite", "va_invite"], role: "関心の葉＝入る合図（部屋を見たい・費用を気にする）" },
  { id: 1153, sw: "ROUTE_ESTIMATE_NEXT_REPLY", leaves: ["va_invite"], role: "見積の駅の次の一手を返信へ（STRATEGY_RULE_NOTES の見積の駅の行）" },
  { id: 1180, sw: "BRANCH_SPLIT_PREVAIX", leaves: ["rh_change"], role: "条件変更を直前の AIX で分ける＝条件の言い直しの葉の入口" },
  { id: 1181, sw: "AIX_LINK_TO_INTAKE", leaves: "all", role: "入口の統括に場面ごとの AIX の割合＝読み出しの葉ごとの数で作る（読み手 intake）" },
  { id: 1195, sw: "SUBSTATE_FACT_LINE", leaves: ["cr_screening", "ec_cost", "ec_answer", "hf_invite", "join_apply", "va_slots"], role: "駅の中の状態＝STRATEGY_SUBSTATE_LEAF で葉へ（畳む）" },
  { id: 1197, sw: "BROUGHT_CHECK_PENDING_BRANCH", leaves: ["cr_promise", "cr_result"], role: "持ち込みの確認の結果がまだ＝確かめる葉" },
  { id: 1204, sw: "NEW_ARRIVAL_WAIT_STATE_LINE", leaves: ["kr_new"], role: "新着待ちの状態（約束から何日・言い直し）＝新着待ちの葉" },
  { id: 1292, sw: "VIEWING_LAPSED_FROM_HISTORY", leaves: ["va_lapsed"], role: "内覧が流れた（実施は未確認）＝内覧が流れた葉" },
  { id: 1293, sw: "VIEWING_SCHEDULED_STATE_LINE", leaves: ["va_wait_day", "va_greet", "va_meet"], role: "内覧予定の駅の事実（何日・待ち合わせ・挨拶）＝内覧の日までの葉" },
  { id: 1311, sw: "AIX_BRAIN_AIM_NUDGE", leaves: "all", role: "AIX の文へブレインの狙い＝葉の push と次の手（読み手 aix2）" },
  { id: 1388, sw: "APPLY_INTENT_CHECK_FIRST", leaves: ["join_apply", "cr_promise"], role: "申込の意思でも先に確かめる分かれ道＝合流の替える合図" },
  { id: 1471, sw: "RELATION_MORE_LINE", leaves: ["kr_wait", "kr_silent", "kr_new"], role: "関係の地図（進み・温度・見込み）＝関係をつなぐ作戦" },
  { id: 1472, sw: "SIMPLE_REC_TAKEUCHI_FORM", leaves: ["pc_recommend", "kr_new"], role: "言い方: 簡易の物件の勧めの竹内さんの形" },
  // 2026-12-27 作業員W1（統括役 12/27 13時台・流れの点検の赤「地図まわりの作ったまま off が作戦の表の葉に割り当てられていない」）: #1759 は題の「地図」で条件に当たる・台帳の switch_name は空。
  //   #1759（地図のブレイン）は 44aef8a01 でスイッチを4つ作った（どれも既定 off・読むのはブレイン）: 作戦の表の候補 STRATEGY_TABLE_LINE・腕 ROUTE_ARMS_LINE・大きな地図の木 SCENE_TREE_LINE
  //   （3つとも applyRouteBrainTextIfEnabled の包み＝今の位置の葉に1行ずつ）と条件の地図の1行 CONDITION_MAP_LINE（brain-pickup-tiers の後ろ）。1つの id は1行（2回は赤）＝sw は作戦の表の1行・残り3つは役に書く
  { id: 1759, sw: "STRATEGY_TABLE_LINE", leaves: "all", role: "地図のブレイン（読み手 brain）: 作戦の表の候補（今の位置の葉を竹内さんのこの駅の一手の数で 進める2・待つ2）を地図の文の包みに1行。同じ #1759 の off の3つ＝腕 ROUTE_ARMS_LINE（地図の次の一手と別の送る手）・大きな地図の木 SCENE_TREE_LINE（節の深さ）・条件の地図の1行 CONDITION_MAP_LINE（前の検索で拡張が使った値と条件の食い違い＝聞く・確かめる葉の材料）" },
  // 2026-12-27 作業員W2（統括役 12/27 の見回り「#1764 が todo に戻ったので built_off でなくなった割り当てと出ている」）: 12/26 に足した #1764
  //   （近い過去の番の表 conductor_turn_vectors に地図の位置の列・記録だけ・sw 無し）の行は、台帳の段が todo に戻った＝条件（builtOffMatches は stage=built_off だけ）に
  //   当たらない＝外した（下の #1400 と同じ扱い）。また built_off になったら赤で出る＝その時に { id: 1764, sw: "", leaves: "all", role: "バックデータ（記録だけ）…" } を戻す
  // 2026-12-29 統括役（改善の流れの点検 15:42 の赤「地図まわりの作ったまま off の割り当て無し 7」のうち地図の5つ・台帳の switch_name はどれも空＝sw は作った物の段の名前）:
  //   どれも既定 off（段の名簿 app/lib/switch-stage.ts）・葉と役目は台帳の題と作った物のコメントから。sw が空の2つは自分のスイッチが無い（#2038 は #1759 の CONDITION_MAP_LINE を数える・
  //   #2055 は地図の正本の入れ物の直しでブレインの材料は1字も同じ）＝同じスイッチを2行に書かない
  { id: 1890, sw: "NEAR_MAP_KEY", leaves: "all", role: "AIX-META を近い過去の番の鍵に（並べ替えた近い番の意見を入口の意見の1行に・地図の段の近い番・判断の手本・成約事例も AIX-META の近さで引く・記録の1行は NEAR_MAP_KEY_RECORD）＝どの葉でも近い過去の番の材料（読み手 intake・brain）" },
  { id: 1971, sw: "PROPERTY_STAGE_LINE", leaves: ["ec_invite", "va_invite", "va_after", "join_apply"], role: "生きている物件ごとの段（送った→見積→内覧の調整・予定→内覧後→申込）の1行・駅は会話に1つのまま上書きしない＝一番進んだ物件の段で見積・内覧・内覧後・申込の葉のどれに入るかを確かめる材料（駅との食い違いは記録だけの物差しで数える・読み手 brain）" },
  { id: 2003, sw: "MAP_TREE_ROUTES_LINE", leaves: "all", role: "逆算の道 k=3 通り（竹内さん本人の番の木の今の節から申込まで・1手先の駅と道ごとの網の割合・その道の会話が申込まで行った割合・数だけ）＝葉の next の2手先・3手先の候補（どの道で進めるかはブレインが選ぶ P0 9eb6aa9c・読み手 brain）" },
  { id: 2038, sw: "", leaves: ["rh_change", "rh_hearing"], role: "条件の地図の1行（スイッチ CONDITION_MAP_LINE は #1759 の行が持つ）の機会の大きさを竹内さんの全部の記録で数える物差し（記録だけ・LLM 0・スイッチ無し）＝前の検索の値と条件がずれた番で、竹内さんの次の一手がずれを直す方（探し直し・条件の確かめ）だった数（少なければ止める・多ければ影の比べ・読み手 shadow）" },
  { id: 2055, sw: "", leaves: ["pc_promise", "cr_promise", "ec_promise", "cr_screening", "rh_hearing", "rh_change"], role: "地図の次の一手の入れ物（RouteStep の返信の手 reply・約束の後に果たす AIX afterPromise・2段は文が2段を書く7つだけ: ヒアリング・持ち込み・相見積もり・審査の相談・条件変更・交渉・申込の前の確かめ）＝約束の返信の葉が「返信してから AIX」の順を持つ（スイッチ無し・ブレインの材料は1字も同じ・読み手 strategy）" },
];
export const STRATEGY_BUILT_OFF_EXCLUDED: readonly { id: number; sw: string; why: string }[] = [
  { id: 1231, sw: "PREF_MAP_RANK", why: "好みの地図（条件の好み）＝申込までの地図ではない" },
  { id: 1233, sw: "PREF_MAP_EQUIP", why: "好みの地図" },
  { id: 1235, sw: "PREF_MAP_AIX_ABOUT", why: "好みの地図" },
  { id: 1237, sw: "PREF_MAP_BRAIN", why: "好みの地図" },
  { id: 1238, sw: "PREF_MAP_AIX_PICKUP", why: "好みの地図" },
  { id: 1436, sw: "REPLY_MATCH_BURST_ROUTE", why: "返信の一致の物差し（道＝返信か AIX か）＝地図ではない" },
  // 2026-12-26 作業員W2（strategy-builtoff-check の知らせ 09:3x）: #1400 AREA_MODE_DIST_MORE（物件検索・12/26 05:31 に all＝on）と #1587 EXAM_FOUNDATION_WIDE（試験・done）は
  //   built_off でなくなった＝条件（builtOffMatches は stage=built_off だけ）に当たらない＝外す訳も要らない＝消した。段を戻して built_off に戻ったら赤で出る（その時ここに1行戻す）
  // 2026-12-26 統括役（改善の流れの点検の赤「作ったまま off の割り当て無し #1445」）: 題の「駅」で条件に当たるが、拡張が押せなかった駅・言葉の学び＝物件検索。
  //   on になって built_off でなくなったら、上の #1400 と同じく消してよい
  { id: 1445, sw: "STATION_MAP_SERVE_STATIONS_ONLY", why: "物件検索（拡張が押せなかった駅・言葉の学び）＝申込までの地図ではない" },
  // 2026-12-27 作業員W2（統括役 12/27 の見回りの赤「#1665 が STRATEGY_BUILT_OFF に無い」）: 題の「次の一手の抜け」で条件に当たるが、作った物は
  //   返信の読み違いの物差し（app/lib/root-cause-diff.ts の7層の数え方の直し・記録だけ・スイッチ無し＝sw は空）。「次の一手の抜け」は読み違いの型の名前で、地図の葉の手ではない。
  //   直しがブレインの次の一手（地図の葉の手）に触れるスイッチを作った時は、そのスイッチで上の STRATEGY_BUILT_OFF に移す
  { id: 1665, sw: "", why: "返信の読み違いの物差し（根本の差分 root-cause-diff の層の数え方・記録だけ・スイッチ無し）＝地図ではない" },
  // 2026-12-29 統括役（改善の流れの点検 15:42 の赤「割り当て無し 7」のうち物件検索の2つ）: 題の「駅」で条件に当たるが、拡張の検索の表と第二・第三希望の行＝物件検索。
  //   on になって built_off でなくなったら、上の #1400 と同じく消してよい
  { id: 2022, sw: "SITE_STATION_ALIAS_LEARN", why: "物件検索（サイトの駅の札の読み替えの表 site_station_aliases・拡張は起動の時に読むだけ）＝申込までの地図ではない" },
  { id: 2024, sw: "SECOND_PREF_CHILD", why: "物件検索（第二・第三希望の行と条件の段・拡張の検索の段）＝申込までの地図ではない" },
];
/** 条件に当たるのに割り当ても外す訳も無い行（赤） */
export function builtOffUnassigned(rows: readonly BuiltOffRow[]): BuiltOffRow[] {
  const known = new Set<number>([...STRATEGY_BUILT_OFF.map((x) => x.id), ...STRATEGY_BUILT_OFF_EXCLUDED.map((x) => x.id)]);
  return rows.filter((r) => builtOffMatches(r) && !known.has(Number(r.id)));
}

// ═════════════════════════════════════════════════════════════════════════════
// 第2の竹内の考え（takeuchi_thoughts）→ 表のどこが読むか（台帳 #1681 ④・2026-12-25 作業員W1・0769f158 ③「第2の竹内＝記録と予想に作戦を付ける」）
//   考えの id は scripts/lib/second-takeuchi-thoughts.ts の seedThoughts（ST2_THOUGHT_ID_RE）と同じ。軸は表の欄（駅・合図・手・進める／待つ・ピッカー）に、
//   原則と順番は葉に結ぶ。書き方（st:）は言い方の欄の外（書き手の決まり）なので外す。考えが増えて結びが無ければ試験と scripts/strategy-kb-link.ts が知らせる
// ═════════════════════════════════════════════════════════════════════════════

/** 考えの id の形（app/lib/second-takeuchi-records.ts の ST2_THOUGHT_ID_RE と同じ・表を軽く保つため写し・試験が同じかを比べる） */
export const STRATEGY_THOUGHT_ID_RE = /^(ax|pr|or|em|st):[a-z][a-z0-9_]{1,39}$/;
export type StrategyThoughtField = "stations" | "signals" | "moves" | "push" | "pick" | "say" | "table";
export type StrategyThoughtLink = { id: string; field: StrategyThoughtField; leaves: readonly string[] | "all"; how: string };
export const STRATEGY_THOUGHT_LINKS: readonly StrategyThoughtLink[] = [
  // 軸（どの欄が読むか）
  { id: "ax:stage", field: "stations", leaves: "all", how: "お客様の段＝葉に入る駅（初回＝お問い合わせ・送付後＝提案・内覧が決まった＝内覧予定・内覧済み＝内覧後）。申込以降は対象外" },
  { id: "ax:temperature", field: "signals", leaves: ["wv_invite", "hf_invite", "va_after", "kr_wait"], how: "はっきり見たい＝合図 部屋を見たい（wv_invite）・気に入っている・前向き＝押さえる（hf_invite・va_after）・迷っている＝待つ（kr_wait）" },
  { id: "ax:circumstance", field: "signals", leaves: ["ec_invite", "va_other", "hf_invite"], how: "比べている＝合図 比べている（替える合図 S_COST）・他社で内覧予定＝分かれ道 他社で内覧（va_other）・遠方＝合図 遠方（替える合図 S_FAR）" },
  { id: "ax:timing", field: "signals", leaves: ["kr_time", "kr_silent"], how: "入居までの日数＝合図 入居が先・分かれ道 入居時期が先（kr_time）／会話が止まった＝合図 返事が止まった（kr_silent）" },
  { id: "ax:property_state", field: "pick", leaves: ["cr_promise", "cr_result", "va_invite", "va_slots", "hf_rank", "pc_send"], how: "空室か退去予定か＝内覧のピッカー（通常／退去予定物件）・募集終了＝物件を送るピッカー（代わり）・申込あり＝番手（hf_rank）・分からない＝確かめる（cr_promise）" },
  { id: "ax:certainty", field: "moves", leaves: ["cr_promise", "cr_result", "cr_phone", "aw_answer"], how: "確かに言えない時は確かめる作戦（約束→結果）・言える時だけ答える（aw_answer）" },
  { id: "ax:ask", field: "moves", leaves: ["aw_answer", "rh_hearing", "cr_promise"], how: "頼まれている事が答え＝答えるだけ・条件がそろっていない＝聞く・確かめる事＝確認の約束" },
  { id: "ax:role_size", field: "push", leaves: "all", how: "通の終わり方＝返信の締めの型（REPLY_CLOSES）と進める／待つ（誘い＝進める・約束・答え・了承・姿勢＝待つ）" },
  { id: "ax:volume", field: "pick", leaves: ["pc_send", "pc_recommend", "ec_sheet"], how: "複数を送った後は1件に絞って推す（pc_recommend）・見積は1件か並べるか（ピッカー single／multi）" },
  // 原則（ぶつかったら rank の小さい方が先）
  { id: "pr:aix_people_only", field: "moves", leaves: "all", how: "人だけが知る情報（空き・日時・見積の金額・確かめた結果）の手は AIX（葉の手の aix）＝表の手の種類の線" },
  { id: "pr:company_fact", field: "moves", leaves: ["ec_cost", "aw_answer"], how: "会社の事実（初期費用の仕組み・申込の流れ）は正しく答える" },
  { id: "pr:no_assert_without_basis", field: "moves", leaves: ["cr_promise", "cr_screening", "cr_phone"], how: "確かめずに言い切らない＝確認の約束で締めて結果で進める" },
  { id: "pr:privacy", field: "say", leaves: "all", how: "言い方の型は伏せた形（名前・物件名・金額・日付を入れない＝表の約束8・自己点検が止める）" },
  { id: "pr:move_next_step", field: "push", leaves: "all", how: "進める葉（内覧・見積・申込へ誘う）" },
  { id: "pr:no_push", field: "push", leaves: "all", how: "待つ葉（答える・受け止める・約束する・確かめる）。駅ごとに進める葉と待つ葉の両方を持つ（凍結の訳）" },
  { id: "pr:no_unasked", field: "moves", leaves: ["aw_answer", "va_wait_day", "kr_wait"], how: "頼まれていない誘いを足さない＝答えるだけ・待つ" },
  { id: "pr:actual_sends", field: "table", leaves: "all", how: "葉と言い方は竹内さんの全部の記録から（読み出しで葉に入る割合と穴を数える）" },
  { id: "pr:no_fixed_rule", field: "table", leaves: "all", how: "表は材料でブレインが選ぶ（表の約束6・決め打ちの1行にしない）" },
  { id: "pr:simple", field: "table", leaves: "all", how: "入れ物を足さず18を振り分ける（表から作る／畳む／退役／つなぐ）" },
  // 順番
  { id: "or:estimate_next_by_stage", field: "moves", leaves: ["ec_sheet", "ec_answer"], how: "見積書の後のお礼だけの番は段で次の扉: 内覧まだ→va_invite・内覧済みか申込の経験あり→申込（hf_invite→合流）" },
  { id: "or:invite_after_resolved", field: "moves", leaves: ["cr_result", "aw_answer", "va_invite"], how: "迷いが解けた質問の番は最後の1行で内覧へ（答えて待つ→内覧へ替える）。「迷いが解けた」は入る合図（STRATEGY_SIGNALS）に無い＝段2 で替える合図にする候補" },
  { id: "or:confirm_before_add_viewing", field: "moves", leaves: ["va_schedule", "cr_promise"], how: "決まった内覧に足す部屋は空きが分かる物だけそのまま・ほかは確かめてから（確認の約束）" },
  { id: "or:promise_then_aix", field: "moves", leaves: ["cr_promise", "cr_result", "ec_promise", "ec_sheet"], how: "手元にまだ無い結果（募集状況・御見積書・管理会社の答え）は約束の返信（cr_promise・ec_promise）が先→確かめた後に AIX（cr_result・ec_sheet）。開いた約束へのお礼・了承だけの番は約束を重ねず AIX で果たす" },
  { id: "or:check_before_estimate", field: "moves", leaves: ["cr_promise", "cr_result", "ec_promise", "ec_sheet"], how: "見積の前に最新の募集状況の確認を挟む（cr_promise→cr_result→ec_sheet）のは、送って7日以上・古い資料・持ち込み・自分で見つけた部屋・確認＋見積の約束の後の催促。見積だけの約束の後の催促（7日以内）・こちらが送った資料の送り返しは挟まない（ec_promise→ec_sheet）" },
  { id: "or:place_after_date_fixed", field: "moves", leaves: ["va_slots", "va_meet", "ec_promise"], how: "内覧の日にちが決まった番は AIX【待ち合わせ】（va_meet）を先に送る（内覧日調整 va_slots の次）・同じ番の別の用（見積の依頼 等）は後の返信で（ec_promise）。どちらか1つに寄せない" },
  // 2026-12-26 作業員W1（台帳 #1763・KB a033d71a・be51dbe5）: 次（葉の next）が2つ以上に分かれる葉だけ＝次の予想が要る所（試験 strategy-kb-link.test が next の数で見張る・葉が増えたら穴）
  { id: "or:situation_then_next", field: "moves", leaves: ["pc_recommend", "cr_result", "cr_screening", "ec_sheet", "ec_answer", "ec_cost", "va_other", "va_lapsed", "kr_wait", "kr_silent", "kr_new", "kr_rank_wait", "aw_answer"], how: "今の状況（駅・分かれ道＝葉に入る合図）→ 今回返す事（葉の手）→ 次の予想（葉の next）の順に読む。次が2つ以上に分かれる葉では、どの next に進みそうかを予想して次に要る知識を先に引く（予想の当たりは #1761・#1721 (c) で数える）" },
];
/** 結ばない考え（訳つき） */
export const STRATEGY_THOUGHT_EXCLUDED: readonly { prefix: string; why: string }[] = [
  { prefix: "st:", why: "書き方の型（改行・何卒・挨拶・書き出し）＝言い方の欄 say の外の書き手の決まり" },
];
/** 考えの id が結んであるか外す訳があるか（無ければ穴） */
export function thoughtUnlinked(ids: readonly string[]): string[] {
  const linked = new Set(STRATEGY_THOUGHT_LINKS.map((x) => x.id));
  return ids.filter((id) => !linked.has(id) && !STRATEGY_THOUGHT_EXCLUDED.some((e) => id.startsWith(e.prefix)));
}

// ═════════════════════════════════════════════════════════════════════════════
// 今の決まりとの食い違い・線（段3でつなぐ前に竹内さんの決めか数で確かめる物）
// ═════════════════════════════════════════════════════════════════════════════

export const STRATEGY_RULE_NOTES: readonly { rule: string; leaf: string; note: string }[] = [
  { rule: "置き場所: c5fd146d（P2・11/11「道を決めた後に文の側へ渡す」）と f94d233b（P1・12/24「ブレインは作戦を選んで次の1〜2手を決める」）", leaf: "aw_answer",
    note: "コードの4か所が古い方に従う（next-move-types.ts の置き場所の決まり・check-order-guide.ts の GUIDE_FORBIDDEN_RE・turn-aims-after.ts・BRAIN_TURN_AIMS の凍結）。統括役が竹内さんに確かめる（12/25）。段1 は表だけ" },
  { rule: "apply-route-map の見積の駅の次の一手（AIX 内覧日調整）", leaf: "va_invite",
    note: "12/25 の読み出しで確かめた: 見積の駅の内覧の誘いは返信（候補日を出す）が AIX（内覧日調整）より多い（数は exam-cache/strategy-table/summary.json の stationMoves）。台帳 #1153 ROUTE_ESTIMATE_NEXT_REPLY（作ったまま off）を on にする材料。AIX を先に押す番も va_invite の別の形に入れた" },
  { rule: "apply-route-map の気に入った物件ありの駅の次の一手（見積書）", leaf: "cr_result",
    note: "12/25 の読み出しで確かめた: この駅の一手は物件確認した（持ち込みの確かめ）が見積書より多く、一番多い。駅の当て方か地図の一手のどちらかを直す（地図の持ち主に渡す）。12/25 訂正（#1696）: 物件確認した 24 のうち 20 は持ち込みの分かれ道の番（地図の分かれ道どおり）を混ぜた数だった。分かれ道なしのこの駅（全部の記録 39番）は 見積書 9・約束 7・返信の内覧の誘い 6・答え 5・物件確認した 4＝地図と違う 38%（半分未満）＝地図の一手は直さない" },
  { rule: "apply-route-map の内覧後の駅の次の一手（申込へ！）", leaf: "va_after",
    note: "葉の先頭はご挨拶（内覧後→申込）・別の形に申込へ！と申込の返信。12/25 の読み出し: 内覧後の駅で申込へ！は竹内さんの番に無く、答える・待つ・確かめるが多い（申込は申込以降の番に入り対象の外に出る）。内覧の日の前と後は時刻が無いと分けられない（内覧予定の駅の申込の誘いは表の順で va_after に入る）。12/25 #1696 段2: 地図の内覧後の駅に腕を作った（既定 vd_wait_answer＝aw_answer の待つ・申込の意思の番だけ vd_apply＝この葉の申込へ！）。ブレインが読むのは段3（既定 off・夜の試験）" },
  { rule: "apply-route-map の内覧予定の駅の次の一手（当日のご挨拶）", leaf: "va_wait_day",
    note: "12/25 #1696: 竹内さんの番への返しは 答える・待つ が既定（地図の監査の 804番で 27/48・前日と当日の16番も一番多いのは 答える・待つ 6・当日のご挨拶は 2）。当日のご挨拶は内覧の日の朝に時刻で送る手で、番への返しではない。地図の内覧予定の駅に腕を作った（既定 vs_wait_answer＝この葉・時刻の腕 vs_day_greet＝va_greet）。ブレインが読むのは段3（既定 off・夜の試験）" },
  { rule: "竹内さん 10/21 D4（海外の人はオンライン内見→室内気に入れば申込）と地図のすぐ来られない（申込で抑えた状態でのご内覧）", leaf: "hf_invite",
    note: "順が逆（見てから申込／抑えてから見る）。12/25 の読み出し: 遠方の合図の番に申込の誘いは無く、内覧の誘いと見積が先（数が少ない＝10件未満）。葉はまだ分けない。替える合図 S_FAR の行き先（hf_invite）を D4 に合わせるかは統括役が竹内さんに確かめる候補" },
  { rule: "aix-catalog の application_push の線（見積書の後の前向きな反応だけでは内覧のご案内が先）", leaf: "ec_sheet",
    note: "食い違いではなく線。ec_sheet の3手目（申込へ誘う）は決める意思がある時だけ。12/25 の読み出し: 見積の駅では内覧の誘いが申込の誘いより多い（線どおり）。申込へ誘った番の多くは合図なし。12/25 W2 が全部の記録の表に合図「申込の意思」を足した（5cadccfd8・作戦の表の合図の名にも足した）: 見積の駅で申込に誘った番 16 のうち合図なし 8・申込の意思 2（W2 の数え）＝この駅の誘いの合図は言葉でなく駅そのもの。葉で申込の意思を必須にしない" },
  { rule: "書き手と AIX の文の押す形（購買シグナルの CTA・成約戦略の8か所）", leaf: "kr_wait",
    note: "葉が待つでも、今の書き手は STRONG・PEAK で誘いを入れる（fresh かつ wait の時だけ外れる）。段3 で書き手は葉の push だけを読む" },
  { rule: "最終の点検の4つ（APPLY_PUSH_NO_INTENT・ESTIMATE_NO_TRIGGER・CLOSING_FORWARD_PUSH・CONSIDER_PUSH）", leaf: "ec_sheet",
    note: "作戦の誘い（見積の後の内覧・申込の背中押し）を消す恐れ。段2〜3 で葉の手本の文を点検に通す試験" },
  { rule: "apply-route-substate（11/12 凍結）・BRAIN_TURN_AIMS", leaf: "aw_answer",
    note: "凍結の訳は進める候補だけを渡した事。この表は待つ葉・答える葉を駅ごとに必ず持つ（試験が止める）。段3 で渡す時も両方を並べる" },
];

// ═════════════════════════════════════════════════════════════════════════════
// 当て方（純関数・読み出しと段3の材料が同じ物を使う）
// ═════════════════════════════════════════════════════════════════════════════

export function strategyLeaf(id: string, leaves: readonly StrategyLeaf[] = STRATEGY_LEAVES): StrategyLeaf | undefined {
  return leaves.find((l) => l.id === id);
}
/** 一手の書き方（全部の記録の表の act と同じ: aix:<種類>／reply:<締めの型>） */
export function actOfMove(m: StrategyMove): string {
  return m.kind === "aix" ? `aix:${m.aix}` : `reply:${m.close}`;
}
/** この葉で「この番の一手」として数える形（先頭の手と別の形） */
export function leafFirstActs(l: StrategyLeaf): string[] {
  return [l.moves[0], ...(l.alt ?? [])].filter((m): m is StrategyMove => !!m).map(actOfMove);
}
/** この葉でこの AIX を押す時のピッカーの選び（無ければ空） */
export function leafPickFor(l: StrategyLeaf, aix: string): readonly StrategyPicker[] {
  return l.pick?.[aix] ?? [];
}
/** この葉だけで決まる既定の値（無ければ null＝おすすめを付けない） */
export function leafDefaultPick(l: StrategyLeaf, aix: string): string | null {
  return leafPickFor(l, aix).find((p) => p.default)?.value ?? null;
}

export type StrategyTurn = { station: RouteNodeId | string | null; branch: RouteBranchId | string | null; signals: readonly string[]; act: string | null };
export type StrategyMatch = { leaf: StrategyLeaf; score: number; by: { branch: boolean; station: boolean; signal: boolean } };

function leafAccepts(l: StrategyLeaf, t: StrategyTurn): { ok: boolean; branch: boolean; station: boolean; signal: boolean } {
  const branch = !!t.branch && (l.branches ?? []).includes(t.branch as RouteBranchId);
  const station = !!t.station && l.stations.includes(t.station as RouteNodeId);
  const specific = l.signals.filter((s) => s !== "*");
  const signal = specific.some((s) => t.signals.includes(s));
  const signalOk = l.signals.includes("*") || signal || branch;
  return { ok: (branch || station) && signalOk, branch, station, signal };
}

/** 竹内さん（または誰か）の1番の一手が入る葉（一番合う物・同じ点なら表の順）。入らなければ null */
export function matchStrategyLeaf(t: StrategyTurn, leaves: readonly StrategyLeaf[] = STRATEGY_LEAVES): StrategyMatch | null {
  if (!t.act) return null;
  let best: StrategyMatch | null = null;
  for (const l of leaves) {
    if (!leafFirstActs(l).includes(t.act)) continue;
    const a = leafAccepts(l, t);
    if (!a.ok) continue;
    const score = (a.branch ? 4 : 0) + (a.station ? 1 : 0) + (a.signal ? 2 : 0) - (l.generic ? 0.5 : 0);
    if (!best || score > best.score) best = { leaf: l, score, by: { branch: a.branch, station: a.station, signal: a.signal } };
  }
  return best;
}

/** その位置で候補になる葉（一手を問わない・段3でブレインに並べる物）。進める葉と待つ葉の両方が入る */
export function leavesAt(t: Omit<StrategyTurn, "act">, leaves: readonly StrategyLeaf[] = STRATEGY_LEAVES): StrategyLeaf[] {
  return leaves.filter((l) => leafAccepts(l, { ...t, act: null }).ok);
}

/** 葉に入らない訳（表の穴の種類） */
export type StrategyHole = "no_station" | "no_leaf_at_station" | "move_not_in_table" | "signal_mismatch" | "no_act";
export const STRATEGY_HOLE_JA: Readonly<Record<StrategyHole, string>> = {
  no_station: "駅が分からない（地図の穴）", no_leaf_at_station: "その駅に葉が無い", move_not_in_table: "その駅・分かれ道で竹内さんの一手が表に無い",
  signal_mismatch: "一手の葉はあるが入る合図が合わない", no_act: "一手が読めない",
};
export function strategyHoleOf(t: StrategyTurn, leaves: readonly StrategyLeaf[] = STRATEGY_LEAVES): StrategyHole | null {
  if (!t.act || t.act === "aix:unknown") return "no_act";
  if (matchStrategyLeaf(t, leaves)) return null;
  if (!t.station && !t.branch) return "no_station";
  const here = leaves.filter((l) => (!!t.station && l.stations.includes(t.station as RouteNodeId)) || (!!t.branch && (l.branches ?? []).includes(t.branch as RouteBranchId)));
  if (!here.length) return "no_leaf_at_station";
  if (here.some((l) => leafFirstActs(l).includes(t.act as string))) return "signal_mismatch";
  return "move_not_in_table";
}

// ═════════════════════════════════════════════════════════════════════════════
// 形の点検（悪い表を止める・試験が使う）
// ═════════════════════════════════════════════════════════════════════════════

function edgesOf(l: StrategyLeaf): string[] {
  return [...l.next, ...l.switchOn.map((f) => f.to), ...l.waitOn.map((f) => f.to)];
}
/** from から次の手・分かれ道をたどって to に着けるか */
export function strategyCanReach(from: string, to: string, leaves: readonly StrategyLeaf[] = STRATEGY_LEAVES): boolean {
  const seen = new Set<string>();
  const stack = [from];
  while (stack.length) {
    const id = stack.pop() as string;
    if (id === to) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    const l = strategyLeaf(id, leaves);
    if (l) for (const x of edgesOf(l)) stack.push(x);
  }
  return false;
}
/** from から順に行く次の手（next）だけで合流までの一番短い道（逆算の計画の元・着かなければ null） */
export function strategyPathToJoin(from: string, leaves: readonly StrategyLeaf[] = STRATEGY_LEAVES): string[] | null {
  const join = leaves.find((l) => l.kind === "join");
  if (!join) return null;
  const prev = new Map<string, string | null>([[from, null]]);
  const queue = [from];
  while (queue.length) {
    const id = queue.shift() as string;
    if (id === join.id) {
      const path: string[] = [];
      for (let c: string | null = id; c != null; c = prev.get(c) ?? null) path.unshift(c);
      return path;
    }
    for (const x of strategyLeaf(id, leaves)?.next ?? []) if (!prev.has(x)) { prev.set(x, id); queue.push(x); }
  }
  return null;
}

/** AIX の一覧（試験が aix-catalog から作って渡す）: 種類・ key（種類/値）・主のピッカーがある種類 */
export type StrategyAixIndex = { types: ReadonlySet<string>; keys: ReadonlySet<string>; withPicker: ReadonlySet<string> };

/**
 * 表の形の点検。問題があれば文の一覧（空なら良い）。aix を渡すと、ボタンとピッカーの値が AIX の一覧に在るか・主のピッカーがある AIX に選びがあるかも見る。
 *   ・id が重ならない／行き先（next・替える・待つ）が実在する／合流（join）は1つで行き先を持たない
 *   ・作戦の最初の手が実在し、その作戦の物／どの葉も合流に着く（待つ葉は選び直しの戻り先から）
 *   ・待つ合図の行き先は待つ考え方の葉／替える合図の行き先は別の作戦の手か合流
 *   ・駅・合図・返信の型・考え方・進める／待つが言葉の一覧に在る／考え方が待つなら待つ／手は1〜3／訳と言い方の型がある／言い方に数字の金額・日付を書かない
 *   ・ピッカーの選びは葉の手の AIX だけ・既定は AIX ごとに1つまで
 *   ・駅ごとに 進める葉と待つ葉の両方・進む考え方と待つ／確かめる考え方の両方がある（凍結の訳＝進める候補だけ を繰り返さない）
 */
export function checkStrategyTable(
  leaves: readonly StrategyLeaf[] = STRATEGY_LEAVES,
  strategies: Readonly<Record<string, Strategy>> = STRATEGIES,
  aix?: StrategyAixIndex,
): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  for (const l of leaves) { if (ids.has(l.id)) out.push(`id が重なっている: ${l.id}`); ids.add(l.id); }
  const joins = leaves.filter((l) => l.kind === "join");
  if (joins.length !== 1) out.push(`合流（join）は1つだけ。今は ${joins.length}`);
  const join = joins[0];
  if (join && join.next.length) out.push(`合流 ${join.id} は行き先（next）を持たない（ここがゴールの手前の合流点）`);
  for (const s of Object.values(strategies)) {
    const f = strategyLeaf(s.first, leaves);
    if (!f) out.push(`作戦 ${s.id} の最初の手 ${s.first} が実在しない`);
    else if (f.strategy !== s.id) out.push(`作戦 ${s.id} の最初の手 ${s.first} は別の作戦（${f.strategy}）の物`);
    if (!leaves.some((l) => l.strategy === s.id)) out.push(`作戦 ${s.id} に葉が無い`);
  }
  const stations = new Set<string>(STRATEGY_STATIONS);
  const signals = new Set<string>([...STRATEGY_SIGNALS, "*"]);
  const closes = new Set<string>(REPLY_CLOSES);
  for (const l of leaves) {
    if (!strategies[l.strategy]) out.push(`${l.id} の作戦 ${l.strategy} が実在しない`);
    if (!STRATEGY_MODE_JA[l.mode]) out.push(`${l.id} の考え方 ${l.mode} が一覧に無い`);
    if (!STRATEGY_PUSH_MEANING[l.push]) out.push(`${l.id} の進める／待つ ${String(l.push)} が一覧に無い`);
    if (l.mode === "wait" && l.push !== "待つ") out.push(`${l.id} は考え方が待つなのに ${l.push}（待つにする）`);
    for (const x of edgesOf(l)) if (!ids.has(x)) out.push(`${l.id} の行き先が実在しない: ${x}`);
    if (!l.stations.length && !(l.branches ?? []).length) out.push(`${l.id} に入る所（駅か分かれ道）が無い`);
    for (const s of l.stations) if (!stations.has(s)) out.push(`${l.id} の駅 ${s} が一覧に無い（申込以降は対象外）`);
    if (!l.signals.length) out.push(`${l.id} に入る合図が無い（問わないなら "*"）`);
    for (const s of l.signals) if (!signals.has(s)) out.push(`${l.id} の合図 ${s} が一覧に無い`);
    if (l.moves.length < 1 || l.moves.length > 3) out.push(`${l.id} の手は1〜3（今 ${l.moves.length}）`);
    if (!l.why.trim()) out.push(`${l.id} に考え方の訳（why）が無い`);
    if (!l.say.trim()) out.push(`${l.id} に言い方の型（say）が無い`);
    if (/[0-9０-９]+\s*(?:円|万|月\s*[0-9０-９]+\s*日|日\s*\()/.test(l.say)) out.push(`${l.id} の言い方に金額・日付を書いている（伏せ字にする）`);
    const leafAix = new Set<string>();
    for (const m of [...l.moves, ...(l.alt ?? [])]) {
      if (m.kind === "reply") { if (!closes.has(m.close)) out.push(`${l.id} の返信の型 ${m.close} が一覧に無い`); continue; }
      leafAix.add(m.aix);
      if (aix && !aix.types.has(m.aix)) out.push(`${l.id} の AIX ${m.aix} が AIX の一覧に無い`);
      if (aix && aix.withPicker.has(m.aix) && !leafPickFor(l, m.aix).length) out.push(`${l.id} の AIX ${m.aix} は主のピッカーがあるのに、ピッカーの選び（pick）が無い`);
    }
    for (const [t, ps] of Object.entries(l.pick ?? {})) {
      if (!leafAix.has(t)) out.push(`${l.id} のピッカーの選び ${t} は葉の手に無い AIX`);
      if (!ps.length) out.push(`${l.id} のピッカーの選び ${t} が空`);
      if (ps.filter((p) => p.default).length > 1) out.push(`${l.id} のピッカーの選び ${t} の既定が2つ以上`);
      const vs = new Set<string>();
      for (const p of ps) {
        if (vs.has(p.value)) out.push(`${l.id} のピッカーの選び ${t}/${p.value} が重なっている`);
        vs.add(p.value);
        if (!p.when.trim()) out.push(`${l.id} のピッカーの選び ${t}/${p.value} に選ぶ時が無い`);
        if (aix && !aix.keys.has(`${t}/${p.value}`)) out.push(`${l.id} のピッカー ${t}/${p.value} が AIX の一覧に無い`);
      }
    }
    for (const f of l.waitOn) {
      const t = strategyLeaf(f.to, leaves);
      if (t && t.mode !== "wait") out.push(`${l.id} の待つ合図の行き先 ${f.to} は待つ考え方の葉ではない`);
      if (!f.when.length && !(f.whenBranch ?? []).length) out.push(`${l.id} の待つ合図に合図も分かれ道も無い`);
    }
    for (const f of l.switchOn) {
      const t = strategyLeaf(f.to, leaves);
      if (t && t.strategy === l.strategy && t.kind !== "join") out.push(`${l.id} の替える合図の行き先 ${f.to} が同じ作戦の手（替えていない）`);
      if (!f.when.length && !(f.whenBranch ?? []).length) out.push(`${l.id} の替える合図に合図も分かれ道も無い`);
    }
    if (join && l.id !== join.id && !strategyCanReach(l.id, join.id, leaves)) out.push(`${l.id} から合流（${join.id}）に着かない＝申込への道が無い`);
    if (l.kind === "step" && !l.next.length) out.push(`${l.id}（手）に次の手が無い＝行き止まり`);
  }
  for (const st of STRATEGY_STATIONS) {
    const here = leaves.filter((l) => l.stations.includes(st));
    if (!here.some((l) => l.push === "進める")) out.push(`駅 ${st} に進める葉が無い`);
    if (!here.some((l) => l.push === "待つ")) out.push(`駅 ${st} に待つ葉が無い（進める候補だけ＝11/12 の凍結の訳）`);
    if (!here.some((l) => FORWARD_MODES.has(l.mode))) out.push(`駅 ${st} に進む考え方（進める・見てもらう・安さ）の葉が無い`);
    if (!here.some((l) => !FORWARD_MODES.has(l.mode))) out.push(`駅 ${st} に待つ／確かめる考え方の葉が無い`);
  }
  return out;
}

/** 振り分け・割り当て・つなぎの形の点検（葉 id が実在するか・重なり・読み手の欠け） */
export function checkStrategyCompanions(leaves: readonly StrategyLeaf[] = STRATEGY_LEAVES): string[] {
  const out: string[] = [];
  const ids = new Set(leaves.map((l) => l.id));
  const leafRefs = (where: string, ls: readonly string[] | "all") => {
    if (ls === "all") return;
    if (!ls.length) out.push(`${where} の葉が空`);
    for (const x of ls) if (!ids.has(x)) out.push(`${where} の葉 ${x} が実在しない`);
  };
  const actions = new Set<string>(["表から作る", "畳む", "退役", "つなぐ"]);
  for (const c of STRATEGY_CONTAINERS) { if (!actions.has(c.action)) out.push(`入れ物 ${c.name} の振り分け ${c.action} が一覧に無い`); leafRefs(`入れ物 ${c.name}`, c.leaves); }
  for (const [k, ls] of Object.entries(STRATEGY_SUBSTATE_LEAF)) leafRefs(`駅の中の状態 ${k}`, ls);
  const seen = new Set<number>();
  for (const b of STRATEGY_BUILT_OFF) { if (seen.has(b.id)) out.push(`作ったまま off #${b.id} が2回`); seen.add(b.id); leafRefs(`作ったまま off #${b.id}`, b.leaves); if (!b.role.trim()) out.push(`作ったまま off #${b.id} に役が無い`); }
  for (const e of STRATEGY_BUILT_OFF_EXCLUDED) { if (seen.has(e.id)) out.push(`作ったまま off #${e.id} が割り当てと外すの両方`); seen.add(e.id); if (!e.why.trim()) out.push(`外した #${e.id} に訳が無い`); }
  const readers = new Set(STRATEGY_LINKS.map((x) => x.reader));
  const chain = strategyChainReaders();
  for (const r of chain) if (!readers.has(r)) out.push(`受け取る側 ${r} のつなぎ（STRATEGY_LINKS）が無い`);
  if (new Set(chain).size !== chain.length) out.push("たどりに同じ受け取る側が2回出る");
  for (const s of STRATEGY_CHAIN) if (typeof s !== "string" && s.either.reply === s.either.aix) out.push(`分かれ道の2つの腕が同じ ${s.either.reply}`);
  for (const n of staleReaderNamesOf(STRATEGY_BUILT_OFF.map((b) => b.role))) out.push(`作ったまま off の役の読み手 ${n} が受け取る側の名前に無い（古い仮の名前）`);
  for (const n of STRATEGY_RULE_NOTES) if (!ids.has(n.leaf)) out.push(`食い違いの行の葉 ${n.leaf} が実在しない`);
  const tseen = new Set<string>();
  for (const x of STRATEGY_THOUGHT_LINKS) {
    if (tseen.has(x.id)) out.push(`考え ${x.id} の結びが2回`);
    tseen.add(x.id);
    if (!STRATEGY_THOUGHT_ID_RE.test(x.id)) out.push(`考え ${x.id} の id の形が ST2_THOUGHT_ID_RE と違う`);
    if (STRATEGY_THOUGHT_EXCLUDED.some((e) => x.id.startsWith(e.prefix))) out.push(`考え ${x.id} は結ばない種類（${x.id.slice(0, 3)}）なのに結んである`);
    leafRefs(`考え ${x.id}`, x.leaves);
  }
  return out;
}
