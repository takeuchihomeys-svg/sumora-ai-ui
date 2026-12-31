// app/lib/apply-route-map.ts — 問い合わせから申込までの地図（本線＋分かれ道）と、今どこにいるかを決める純関数（DB も fetch も LLM も持たない）
//
// 2026-10-20 竹内さん（設計知見 55bf37b6「申込までの地図」・9d41ce71「場面の狙い」・98bca000/e07a8b73「つなぎのブレイン」）:
//   「ブレインは問い合わせからゴールまで基本の流れとかは分かっていて、基本プラス応用で別ルートに行っても申込までのルートをちゃんと分かるようになっているのかな？」
//   今あるのは段階（customer-state の12段階・brain-stage の5段階）だけ。地図（本線・分かれ道の意味・次の一手・本線への戻り方）が無い。
//   ここはその地図をデータで持ち、既に計算済みの合図（customer-state・行動台帳・発言の型・場面の証拠・お客様の事情）から
//   「今どこ・申込へ向けた次の一手・開いている分かれ道」を決める（段1・決定論）。LINE のブレイン・AIX・つなぎのブレインが同じ物を読む芯。
//
// ── 線（P0 9eb6aa9c「判断はすべてブレイン基準」）──
//   位置は「候補の網」。どう返すか・AIX をどれにするかはブレインが決める（材料の文にもそう書く）。
//   合図は作り直さない: 段階＝customer-state.resolveCustomerState・約束＝action-ledger の facts・発言の型＝brain-route-type.routeTypeOf・
//   場面＝aix-scene-evidence・すぐ来られない＝customer-circumstances.holdFirstReason・他社で内覧＝other-agent-viewing・番手＝parallel-second.latestRankMention（申込んだ／案内を分ける）と2番手で申込中の1つの判定（post-apply.judgeParallelSecond）。
//   この表に無い分かれ道（相見積もり・入居時期が先）だけ、ここで小さな語の網を持つ（COMPETING_ESTIMATE_RE・MOVE_IN_LATER_RE）。
//
// ── ブレインへの渡し方 ──
//   applyRouteMapEnabled()（2026-10-22 から既定 on・止める APPLY_ROUTE_MAP=off）。置き場所は brain-core の毎回変わる並び（キャッシュの印の無い user の最後のブロック）。
//   off の時は空文字＝プロンプトは1バイトも変わらない（app/lib/__tests__/apply-route-map.test.ts）。
import type { CustomerStage, SearchingMark } from "./customer-state";
import type { LedgerFacts } from "./action-ledger";
import type { RouteType } from "./brain-route-type";
import type { SceneId } from "./aix-scene-evidence";
import { isOtherAgentViewingApplyQuestion, isOtherAgentViewingPlan } from "./other-agent-viewing";
import { latestRankMention } from "./parallel-second";
import { withRefinedNext, lapsedViewingOpens } from "./apply-route-next";
import { withInterestLeaf } from "./interest-leaf";
import { viewingUnconfirmedSignal, viewingLapsedFromHistoryOn, type LapsedHistoryRow } from "./viewing-lapsed-signal";
import { applyRoutePathLineOn, routePathBrainLine, routePathOf } from "./route-path";
import { applyCheckFirstOn, applyCheckFirstSignalOf, isApplyIntentForCheck } from "./apply-check-first";
import { moveInLaterBranch110On, moveInLaterBeyondLine } from "./move-in-later-branch-110";
import { fitRouteExtraLines, withRouteMapExtras } from "./route-map-extras";
import { withBrainRouteAsk } from "./brain-route-answer"; // 2026-12-31 4時台 作業員W1（#2003 L2 の4段目）: 判断する道の答えの欄の頼み（段を残した番だけ・地図の文の入口だけ）
import type { LiveAixRow, LiveEstimateLink, LiveSentRow, LiveViewingRow } from "./route-property-stages";
import type { StationExpectRead } from "./station-expect";
import type { MapTreeReadResult } from "./map-tree-read";
import type { BrainRouteSimilarSet } from "./brain-route-fit";

const N = (s: string | null | undefined) => String(s ?? "").normalize("NFKC");

// ═════════════════════════════════════════════════════════════════════════════
// 地図（データ）
// ═════════════════════════════════════════════════════════════════════════════

/** 本線の駅（申込へ向かう順） */
export type RouteNodeId =
  | "inquiry" | "hearing" | "pickup" | "proposing" | "interested" | "estimate"
  | "viewing_arrange" | "viewing_scheduled" | "viewed" | "apply_prep" | "applying" | "won";

/** 場面の狙い（9d41ce71 の一覧の言葉） */
export type SceneAim = "信用を頂く" | "条件を聞き出す" | "比べて選んでもらう" | "申込へ誘う" | "不安を解く" | "関係をつなぐ" | "断りを受け止める";

/**
 * 2026-12-29 作業員W2（台帳 #2055・統括役 12/29 12時台「駅の next に返信の手（例: 探す約束の返信）も持たせ、apply-route-map.ts:157 と route-next-stone.ts:33 の正本を 1つにする」・決まり8「入れ物を先に直す」）:
 *   ①形: 駅（と分かれ道）の次の一手は「この番に送る手」の分かれ道（返信か AIX か）で、その中の一部は順に行う2段（約束の返信 → 物・結果が手元に揃ってから AIX で約束を果たす＝2段目は後の番）。
 *   ②前提: 入口＝locateApplyRoute が選ぶ正本の一手（下の ROUTE_NODES／ROUTE_BRANCHES の next）。出口＝ブレインの材料の文（label と合う AIX・buildApplyRouteBrainText）・
 *      判断書の地図の声（conductor-decision・記録の next_aix）・全部の記録の表の mapNext → 当てはめの P1 の塊（scripts/lib/fit-loop mapBlockOf）。
 *      例外＝選び直しのスイッチ（apply-route-next・関心の葉・入居時期の分け）が作った一手は正本に無い＝正本で読めない（読み手は今まで通り AIX の並びだけ）。
 *   ③入れ物: 今までの RouteStep は AIX の並びだけ＝返信の手と「返信してから AIX」の順は label の文にしか無く（ヒアリング「約束の返信→物件ピックアップした」）、機械の欄から落ちていた。
 *      返信の手は route-next-stone の STONE_TOOLS.reply（実行時に読む物なし）に、約束を果たす AIX の種類は scripts/lib/route-progress の PROMISE_FULFILS にもう1つずつあった。
 *      → reply（返信の手）と afterPromise（約束の返信の後に果たす AIX）をこの欄に足し、STONE_TOOLS はここから作り、PROMISE_FULFIL_AIX はここに置く（正本1つ）。
 *      2段（afterPromise）を書くのは、正本の文（label）が2段を書いている一手だけ（ヒアリング・持ち込み・相見積もり・審査の相談・条件変更・交渉・申込の前の確かめ）。
 *      駅の返信の手は STONE_TOOLS にあった物（竹内さん本人の60日の番・11/26）をそのまま移した。ほかの一手（返信だけの分かれ道等）は書いていない＝今まで通り「空＝返信」。
 *   ④言い直し: 地図の次の一手の欄そのものに返信の手と順を入れ、読み手は同じ関数（routeStepMovesOf）で読む。ブレインの材料の文は label と aix だけを読む＝1字も変わらない（スイッチは要らない・試験で止める）。
 *   数え（全部の記録の表 12/28・竹内さん本人の番 1,483）: ヒアリング 164番の一手は 約束の返信 87・物件ピックアップした 18（地図の次は物件ピックアップした だけ）／条件変更 109番は 約束 47・物件ピックアップした 12。
 *     当てはめの輪 12/28（同じ組 120番・地図の版 m22fcdda4）: この7つの一手の43番で 道の当たり P0 65.1% → P1 46.5%（ほかの77番は 68.8% → 64.9%）・ヒアリング 24番は P0 20 → P1 11（P1 の1つ目が物件ピックアップした 15番）。
 */
/** 返信の手（返信の締めの型＝reply-direction.replyCloseKindOf・作戦の表 REPLY_CLOSES・当てはめの輪 REPLY_KINDS と同じ8つ・試験でそろえる。地図は作戦の表を import しない） */
export const ROUTE_REPLY_MOVES = ["promise", "answer", "invite_viewing", "invite_estimate", "invite_apply", "wait", "ask_schedule", "ask"] as const;
export type RouteReplyMove = (typeof ROUTE_REPLY_MOVES)[number];
/** 約束（探す・確かめる・見積る）を果たす AIX（2段の2段目になれる種類・KB 9e11ed47 ①「見積・物件ピックアップ・管理会社に確認した等は、まず返信で約束し、そのあと AIX で約束を果たす」）。
 *  scripts/lib/route-progress の地図の一致（promise_match）もこれを読む（前は同じ4つを別に持っていた） */
export const PROMISE_FULFIL_AIX: readonly string[] = ["property_send", "property_recommendation", "property_check_result", "estimate_sheet"];

export type RouteStep = {
  /** 申込へ向けた次の一手（日本語・短く） */
  label: string;
  /** その一手に合う AIX（aix_type/ピッカー）。空＝返信・約束の返信で進める */
  aix: string[];
  /** 2026-12-29 作業員W2（#2055）: この一手を進める返信の手（返信の締めの型・竹内さん本人の番で多い順）。省く＝正本に書いていない（今まで通り aix だけで読む）・空＝返信の手なし */
  reply?: readonly RouteReplyMove[];
  /** 2026-12-29 作業員W2（#2055）: 約束の返信（reply の promise）の後に、物・結果が手元に揃ってから約束を果たす AIX（aix の中・PROMISE_FULFIL_AIX の中）。ある一手は2段＝この番は約束の返信が先 */
  afterPromise?: readonly string[];
};

/**
 * 2026-12-25 作業員W1（台帳 #1696 段2・CLAUDE.md 8「入れ物を先に直す」）: 駅の中の分かれ道の腕。
 *   next は駅ごとに1つ＝「既定は待つ・合図が出たら進める」も「番への返しと、時刻で送る手」も表せない入れ物だった。
 *   全部の記録（W2 #1682・対象の番で分かれ道なし）で地図の次の一手と竹内さんの一手が違う番: 内覧予定 53/75（71%）・内覧後 12/18（67%）・見積 93/150（62%）。
 *   地図の監査の番（竹内さん本人・7/11〜・804番）で読むと、内覧予定の一手は 答える・待つ 27/48・誘い 9・当日のご挨拶 5（内覧の日の朝に時刻で送った物を番の一手に数えた分・
 *   apply-route-next の ④ の注と同じ）。前日と当日の16番も一番多いのは 答える・待つ 6（誘い 4・当日のご挨拶 2・ほかの AIX 4）。内覧後は 答える・待つ 8/10。
 *   全部の記録の番で一手の種類を比べると 内覧予定 答える・待つ 44/75（素の next に合う 15）・内覧後 9/18（素の next に合う 4）。
 *   内覧後の残り（別の物件の確かめ・おすすめ・別の内覧の誘い 8）は入る合図が「その他」で見えない＝腕にしない（発言の型の欄が全部の記録の表に入ってから数える）。
 *   ＝どちらの駅も、番への返しの既定は「待つ」。当日のご挨拶は番への返しでなく、内覧の日の朝に時刻で送る手。
 *   段2＝データと純関数だけ。ブレインが読むのは今まで通り next（buildApplyRouteBrainText は腕を読まない・試験 route-arms.test）。
 *   段3 で既定 off のスイッチの後ろで材料に渡す（夜の試験・前例 c5fd146d／q065・q353 の悪化を見る）。見積の駅は合図で分かれる形が見えない＝腕を足さない（#1153 ROUTE_ESTIMATE_NEXT_REPLY の側）。
 */
export type RouteArmTrigger = "turn" | "time";
export type RouteArmCond = {
  /** お客様のこの番の発言の型（brain-route-type.routeTypeOf）のどれか（turn の腕だけ） */
  turnTypes?: readonly RouteType[];
  /** 時刻で送る時（time の腕だけ）: viewing_day＝内覧の日の朝 */
  timed?: "viewing_day";
};
export type RouteArm = {
  id: string;
  /** turn＝お客様の番への一手（routeArmOf が選ぶ）／time＝時刻で送る一手（番への返しにはしない） */
  trigger: RouteArmTrigger;
  /** 既定の腕（合図の無い番はここ）。駅に1本だけ・turn・条件を持たない */
  default?: true;
  /** 作戦の表の進める／待つ（strategy-table の STRATEGY_PUSH_MEANING・待つ＝誘わない） */
  push: "進める" | "待つ";
  /** いつ（説明） */
  when: string;
  cond?: RouteArmCond;
  /** 作戦の表（app/lib/strategy-table.ts）の葉 id。地図は作戦の表を import しない（葉の有無・駅・進める／待つ・AIX が合うかは試験 route-arms.test。
   *  2026-12-27 W1: 作戦の表と腕をブレインの材料にするのは段3 の包み route-map-extras だけ＝このファイルは腕の関数を渡すだけで作戦の表を読まない） */
  leaf: string;
  step: RouteStep;
  /** 腕の先で合流する駅（待つ腕は同じ駅）。どれも本線で申込準備に着く（validateRouteArms） */
  to: RouteNodeId;
};

export type RouteNode = {
  id: RouteNodeId;
  name: string;
  aim: SceneAim[];
  /** この駅にいると分かるお客様・こちらの合図（説明用） */
  signals: string;
  next: RouteStep;
  /** 本線で次の駅 */
  nextNode: RouteNodeId | null;
  /** 2026-11-25 作業員A（#728 作業員L の成約データ・統括役の決め①）: 本線の外の太い道（内覧なしで申込）。APPLY_ROUTE_NO_VIEWING_PATH=on の時だけ材料と選び直しに出す */
  altNext?: { node: RouteNodeId; label: string; aix: string[]; when: string };
  /** 2026-12-25 作業員W1（#1696 段2）: 駅の中の分かれ道の腕（上の RouteArm）。無い駅は next だけ */
  arms?: readonly RouteArm[];
};
/**
 * 2026-11-25 作業員A（竹内さん 11/25「地図は成約データから分析して流れ完全に理解できているのか」・作業員L の #728 deal_outcomes 518件）:
 *   申込146件のうち内覧の記録なしで申込 101（7割）。11/26 L: 推定の申込（成約の時刻を申込に使った分）27件を外すと 77/119（64.7%）＝材料はこちらの数。太い道は「物件送り→見積→申込」「見積→申込（内覧なし）」「物件送り→申込」＝地図の nextNode は内覧の1本道だった。
 *   内覧に入った件の申込到達は約2倍（内覧予定 61.5%・内覧後 65.2%・物件提案 31.1%・見積 35.9%）＝内覧を勧める本線は残し、お客様が申込の意思を示した時だけ内覧なしの道を候補に出す。
 *   竹内さん本人の申込の意思の番（brain-route-type 13番）: 返信 6・約束 6・AIX 1＝申込へは返信（フォーマットのご案内）が主・AIX【申込へ】は候補に並べるだけ。
 */
/**
 * 2026-11-25 作業員A（#687 ③・統括役の決め「入口の切れ目」）: 入口の統括の読み（conductor_intake）に駅を渡す1行（決まった計算・LLM なし）。
 *   本番の会話の最新の記録で、入口の読みに駅が届いていたのは 0/4（駅は brain-core の後の地図の所で決まる作り）。入口の前に resolveRouteNode で駅だけ出して1行渡す。
 *   既定 off（CONDUCTOR_INTAKE_ROUTE=on で入る）。off の時は空文字＝入口の材料は1文字も変わらない
 */
export function conductorIntakeRouteOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.CONDUCTOR_INTAKE_ROUTE ?? "").trim().toLowerCase() === "on";
}
export function intakeRouteLine(node: RouteNodeId | null): string {
  if (!node) return "";
  const n = ROUTE_NODES[node];
  const i = MAIN_ROUTE.indexOf(node);
  const after = i >= 0 ? MAIN_ROUTE.slice(i + 1, i + 3).map((x) => ROUTE_NODES[x].name).join("→") : "";
  return `【申込までの地図の駅（決まった計算・入口の材料）】今どこ: ${n.name}${after ? `（この先: ${after}）` : ""}／申込へ向けた次の一手の候補: ${n.next.label}${n.next.aix.length ? `（合う AIX: ${n.next.aix.join("・")}）` : ""}`;
}
export function applyRouteNoViewingPathOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.APPLY_ROUTE_NO_VIEWING_PATH ?? "").trim().toLowerCase() === "on";
}
const NO_VIEWING_ALT = { node: "apply_prep" as RouteNodeId, label: "お客様が申込の意思を示した時は、内覧なしでも申込のご案内（フォーマットと本人確認書類）へ", aix: ["application_push"], when: "申込の意思（抑えたい・申込みたい・進めたい）" };

/** 内覧予定の腕（#1696）: 番への返しは答えて待つ（既定・前日と当日も）／当日のご挨拶は内覧の日の朝に時刻で送る */
const VIEWING_SCHEDULED_ARMS: readonly RouteArm[] = [
  { id: "vs_wait_answer", trigger: "turn", default: true, push: "待つ", leaf: "va_wait_day", to: "viewing_scheduled",
    when: "内覧の日までのお問い合わせ・段取りの後のお礼（前日・当日の番も同じ）",
    step: { label: "お問い合わせに答えて内覧の日を待つ（申込を急がない）", aix: [] } },
  { id: "vs_day_greet", trigger: "time", push: "待つ", leaf: "va_greet", to: "viewed", cond: { timed: "viewing_day" },
    when: "内覧の日の朝に時刻で送る（お客様の番への返しにはしない）",
    step: { label: "内覧の日の朝に当日のご挨拶で確実にご来場頂く", aix: ["greeting_viewing"] } },
];
/** 内覧後の腕（#1696）: 既定は答えて待つ／お客様が申込の意思を示した番は申込のご案内 */
const VIEWED_ARMS: readonly RouteArm[] = [
  { id: "vd_wait_answer", trigger: "turn", default: true, push: "待つ", leaf: "aw_answer", to: "viewed",
    when: "内覧の後のお問い合わせ・お礼（申込の意思の無い番）",
    step: { label: "聞かれた事に答えて待つ（申込を急がない）", aix: [] } },
  { id: "vd_apply", trigger: "turn", push: "進める", leaf: "va_after", to: "apply_prep", cond: { turnTypes: ["apply_intent"] },
    when: "お客様が申込の意思を示した（抑えたい・申込みたい・進めたい）",
    step: { label: "気に入ったお部屋はお申込みでお部屋を抑える", aix: ["application_push"] } },
];

export const ROUTE_NODES: Record<RouteNodeId, RouteNode> = {
  inquiry: { id: "inquiry", name: "問い合わせ", aim: ["信用を頂く", "条件を聞き出す"], signals: "初めての連絡・こちらはまだ何も送っていない",
    next: { label: "ご挨拶と希望条件のヒアリング", aix: ["condition_hearing"], reply: ["promise", "invite_estimate"] }, nextNode: "hearing" },
  hearing: { id: "hearing", name: "条件ヒアリング", aim: ["条件を聞き出す", "信用を頂く"], signals: "条件のやり取り中・物件はまだ送っていない・探す約束もまだ",
    next: { label: "条件がそろったらピックアップしてお送りする（約束の返信→物件ピックアップした）", aix: ["property_send"], reply: ["promise"], afterPromise: ["property_send"] }, nextNode: "pickup" },
  pickup: { id: "pickup", name: "物件ピックアップ", aim: ["信用を頂く"], signals: "ピックアップしてお送りすると約束した（まだ送っていない）",
    next: { label: "約束どおり物件をピックアップしてお送りする", aix: ["property_send"], reply: ["promise", "invite_viewing"] }, nextNode: "proposing" },
  proposing: { id: "proposing", name: "物件の提案（反応待ち）", aim: ["比べて選んでもらう"], signals: "物件を送った・お客様の反応待ち",
    next: { label: "気になるお部屋を伺い、募集状況の確認・見積へ", aix: ["property_check_result", "property_recommendation"], reply: ["promise", "invite_viewing"] }, nextNode: "interested", altNext: NO_VIEWING_ALT },
  interested: { id: "interested", name: "気に入った物件あり", aim: ["申込へ誘う", "比べて選んでもらう"], signals: "確認の結果を報告した・送った物件への言及・お客様の共有",
    next: { label: "最大限割引の御見積書をお送りする", aix: ["estimate_sheet"], reply: ["promise", "invite_viewing", "invite_estimate"] }, nextNode: "estimate", altNext: NO_VIEWING_ALT },
  estimate: { id: "estimate", name: "見積", aim: ["申込へ誘う"], signals: "御見積書を送った",
    next: { label: "ご内覧のご案内（候補日）", aix: ["viewing_invite"], reply: ["invite_viewing", "promise"] }, nextNode: "viewing_arrange", altNext: NO_VIEWING_ALT },
  viewing_arrange: { id: "viewing_arrange", name: "内覧調整", aim: ["申込へ誘う"], signals: "内覧を打診した・お客様が内覧を希望・日時はまだ",
    next: { label: "日時を決めて待ち合わせ場所をお送りする", aix: ["viewing_invite", "meeting_place"], reply: ["promise", "ask_schedule"] }, nextNode: "viewing_scheduled" },
  viewing_scheduled: { id: "viewing_scheduled", name: "内覧予定", aim: ["信用を頂く"], signals: "内覧の日時が決まっている",
    next: { label: "当日のご挨拶で確実にご来場頂く", aix: ["greeting_viewing"], reply: [] }, nextNode: "viewed", arms: VIEWING_SCHEDULED_ARMS },
  viewed: { id: "viewed", name: "内覧後", aim: ["申込へ誘う"], signals: "内覧が済んだ（内覧後のお礼）",
    next: { label: "気に入ったお部屋はお申込みでお部屋を抑える", aix: ["application_push"], reply: ["invite_apply"] }, nextNode: "apply_prep", arms: VIEWED_ARMS },
  apply_prep: { id: "apply_prep", name: "申込準備", aim: ["申込へ誘う", "不安を解く"], signals: "申込のフォーマットを送った／フォームが届いた",
    next: { label: "フォーマットと本人確認書類（裏表）を揃えて頂き申込", aix: ["application_push"] }, nextNode: "applying" },
  applying: { id: "applying", name: "申込・審査", aim: ["不安を解く", "関係をつなぐ"], signals: "状態が申込以降（審査中）",
    next: { label: "（ゴール到達）審査の進み具合をお伝えする", aix: [] }, nextNode: "won" },
  won: { id: "won", name: "成約", aim: ["関係をつなぐ"], signals: "成約", next: { label: "（ゴールの先）", aix: [] }, nextNode: null },
};

export const MAIN_ROUTE: readonly RouteNodeId[] = ["inquiry", "hearing", "pickup", "proposing", "interested", "estimate", "viewing_arrange", "viewing_scheduled", "viewed", "apply_prep", "applying"];

// ── 駅の中の分かれ道の腕（#1696 段2・データと純関数だけ・本番はまだ読まない＝段3 で既定 off のスイッチの後ろ）──
export type RouteArmSignals = { routeType?: RouteType | null };
/**
 * この番の腕（turn の腕だけ）。分かれ道（ROUTE_BRANCHES）が開いている番は分かれ道の一手が強い＝null。腕の無い駅も null。
 * 条件の合う腕を並びの順に1本・無ければ既定の腕。time の腕（時刻で送る手）は番への返しに選ばない（routeTimedArmsOf）
 */
export function routeArmOf(loc: { node: RouteNodeId | null; branch?: string | null }, s: RouteArmSignals = {}, nodes: Readonly<Record<string, RouteNode>> = ROUTE_NODES): RouteArm | null {
  if (!loc.node || loc.branch) return null;
  const turn = (nodes[loc.node]?.arms ?? []).filter((a) => a.trigger === "turn");
  const rt = s.routeType ?? null;
  const hit = rt ? turn.find((a) => !a.default && (a.cond?.turnTypes ?? []).includes(rt)) : undefined;
  return hit ?? turn.find((a) => a.default) ?? null;
}
/** 時刻で送る腕（番への返しにはしない・例: 内覧の日の朝の当日のご挨拶） */
export function routeTimedArmsOf(node: RouteNodeId | null, nodes: Readonly<Record<string, RouteNode>> = ROUTE_NODES): RouteArm[] {
  return node ? (nodes[node]?.arms ?? []).filter((a) => a.trigger === "time") : [];
}
/** 待つ腕に載せない AIX（誘いの AIX＝申込へ・内覧日調整。strategy-table の 待つ＝誘わない） */
export const ROUTE_ARM_INVITE_AIX: readonly string[] = ["application_push", "viewing_invite"];
/**
 * 腕の自己点検（悪い地図を止める・空＝よい）: 本線の申込準備までの駅だけ・既定は1本で turn・条件なし／既定でない turn の腕は発言の型の条件・同じ駅で型が重ならない／
 * time の腕は時刻の条件だけ／待つ腕に誘いの AIX を載せない／腕の先は同じ駅か本線の先で、申込準備を飛ばさず、本線の nextNode をたどって申込準備に着く（合流）
 */
export function validateRouteArms(nodes: Readonly<Record<string, RouteNode>> = ROUTE_NODES, main: readonly RouteNodeId[] = MAIN_ROUTE): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  const goal = main.indexOf("apply_prep");
  for (const [key, n] of Object.entries(nodes)) {
    const arms = n.arms ?? [];
    if (!arms.length) continue;
    const at = main.indexOf(n.id);
    if (at < 0 || at > goal) out.push(`${key}: 腕は本線の申込準備までの駅だけ`);
    const defaults = arms.filter((a) => a.default);
    if (defaults.length !== 1) out.push(`${key}: 既定の腕は1本（今 ${defaults.length}）`);
    const types = new Set<string>();
    for (const a of arms) {
      if (ids.has(a.id)) out.push(`${key}: 腕の id ${a.id} が重なる`);
      ids.add(a.id);
      if (a.trigger !== "turn" && a.trigger !== "time") out.push(`${a.id}: trigger は turn か time`);
      if (a.push !== "進める" && a.push !== "待つ") out.push(`${a.id}: push は 進める か 待つ`);
      if (!a.step?.label) out.push(`${a.id}: 一手の文が空`);
      if (!/^[a-z]{2}_[a-z0-9_]+$/.test(a.leaf ?? "")) out.push(`${a.id}: 作戦の表の葉 id の形でない（${a.leaf}）`);
      if (a.default && (a.trigger !== "turn" || a.cond)) out.push(`${a.id}: 既定の腕は番への返し（turn）で条件を持たない`);
      if (!a.default && a.trigger === "turn" && !a.cond?.turnTypes?.length) out.push(`${a.id}: 既定でない番の腕は発言の型の条件が要る`);
      if (a.trigger === "turn" && a.cond?.timed) out.push(`${a.id}: 番の腕に時刻の条件`);
      if (a.trigger === "time" && (!a.cond?.timed || a.cond.turnTypes?.length)) out.push(`${a.id}: 時刻の腕は時刻の条件だけ`);
      for (const rt of a.trigger === "turn" ? a.cond?.turnTypes ?? [] : []) { if (types.has(rt)) out.push(`${key}: 発言の型 ${rt} が2本の腕に重なる`); types.add(rt); }
      if (a.push === "待つ" && (a.step?.aix ?? []).some((x) => ROUTE_ARM_INVITE_AIX.includes(x))) out.push(`${a.id}: 待つ腕に誘いの AIX`);
      const ti = main.indexOf(a.to);
      if (!nodes[a.to] || ti < 0) { out.push(`${a.id}: 腕の先 ${a.to} が本線の駅でない`); continue; }
      if (ti < at) out.push(`${a.id}: 腕の先 ${a.to} が駅より前（戻る道は分かれ道の表 ROUTE_BRANCHES へ）`);
      if (ti > goal) out.push(`${a.id}: 腕の先 ${a.to} が申込準備を飛ばす`);
      let cur: RouteNodeId | null = a.to;
      for (let i = 0; cur && cur !== "apply_prep" && i < main.length; i++) cur = nodes[cur]?.nextNode ?? null;
      if (cur !== "apply_prep") out.push(`${a.id}: 腕の先 ${a.to} から本線で申込準備に着かない`);
    }
  }
  return out;
}

/** 分かれ道 */
export type RouteBranchId =
  | "brought_property" | "other_agent_viewing" | "competing_estimate" | "screening_concern" | "condition_change"
  | "negotiation" | "cannot_come_soon" | "move_in_later" | "rank_waiting" | "rank_offered" | "considering" | "new_arrival_wait"
  | "silent" | "postponed" | "declined"
  /** 2026-11-23 作業員R（#621）: 内覧が流れた（VIEWING_LAPSED_BRANCH=on の時だけ開く・apply-route-next.lapsedViewingBranchOn） */
  | "viewing_lapsed"
  /** 2026-12-13 作業員W3（竹内さんの決め a2b2056b）: 申込の意思の番で先に確かめる（APPLY_INTENT_CHECK_FIRST=on の時だけ開く・apply-check-first.ts） */
  | "apply_check_first";

export type RouteBranch = {
  id: RouteBranchId;
  name: string;
  /** その分かれ道の意味 */
  meaning: string;
  aim: SceneAim[];
  next: RouteStep;
  /** 本線への戻り方（どの駅へ・何をすれば戻るか） */
  wayBack: { to: RouteNodeId | null; how: string };
};

export const ROUTE_BRANCHES: Record<RouteBranchId, RouteBranch> = {
  brought_property: { id: "brought_property", name: "他社物件の持ち込み", meaning: "お客様が自分で見つけた物件（URL・画像）を送ってきた", aim: ["信用を頂く"],
    next: { label: "募集状況の確認の約束→結果を物件確認したで", aix: ["property_check_result"], reply: ["promise"], afterPromise: ["property_check_result"] },
    wayBack: { to: "interested", how: "募集中なら最大限割引の御見積書へ（気に入った物件ありに戻る）" } },
  other_agent_viewing: { id: "other_agent_viewing", name: "他社で内覧", meaning: "他社で内覧する／した物件の話（内覧はどこでもでき、申込は決めた会社でする）", aim: ["信用を頂く"],
    next: { label: "スモラで申込できると即答し、弊社でもご内覧できる旨を伝える", aix: [] },
    wayBack: { to: "viewing_arrange", how: "弊社での内覧の調整、または気に入ればそのまま弊社で申込（申込準備へ）" } },
  competing_estimate: { id: "competing_estimate", name: "相見積もり", meaning: "他社の見積と比べている", aim: ["比べて選んでもらう"],
    // 10/20 竹内さんの決定（87ff68e1）: 物件確認した ではなく、他社より抑えた見積の約束と申込への背中押し
    next: { label: "他社より抑えた見積の約束と申込への背中押し（見積ができたら御見積書）", aix: ["estimate_sheet"], reply: ["promise"], afterPromise: ["estimate_sheet"] },
    wayBack: { to: "estimate", how: "抑えた見積で決めて頂き、内覧へ" } },
  screening_concern: { id: "screening_concern", name: "審査の相談", meaning: "審査・保証会社・保証人の不安や問い", aim: ["不安を解く"],
    // 10/20 竹内さんの決定（a0c5ecf0・84519320）: 物件の審査の見込み→AIX【保証会社について】／名義・職業・保証人等の相談→確認の約束の後 AIX【管理会社に確認した→審査について（ご相談）】
    // 10/21 竹内さんの答え D3（f7ed2a87）: 次の一手は「通るまでサポート＋通りやすい物件」（今はこれ・今後変える）
    next: { label: "保証会社の説明と、通るまでサポートする旨（物件の審査の見込み→保証会社について／名義・職業などの相談→確認の後 審査について（ご相談））。必要なら審査の通りやすいお部屋もご提案", aix: ["guarantor_info", "property_check_result"], reply: ["promise"], afterPromise: ["property_check_result"] },
    wayBack: { to: "apply_prep", how: "気に入ったお部屋ならまず審査をかけてみる（申込へ）" } },
  condition_change: { id: "condition_change", name: "条件変更", meaning: "条件の言い直し・物件への感想・別の物件の依頼", aim: ["条件を聞き出す"],
    next: { label: "新しい条件でピックアップしてお送りする（約束の返信→物件ピックアップした）", aix: ["property_send"], reply: ["promise"], afterPromise: ["property_send"] },
    wayBack: { to: "pickup", how: "新しい条件で物件を送り、提案に戻る" } },
  negotiation: { id: "negotiation", name: "交渉", meaning: "礼金・家賃などの交渉の依頼", aim: ["申込へ誘う"],
    next: { label: "交渉の約束→結果を確認した（交渉）で", aix: ["property_check_result"], reply: ["promise"], afterPromise: ["property_check_result"] },
    wayBack: { to: "apply_prep", how: "交渉の結果でお申込みへ" } },
  cannot_come_soon: { id: "cannot_come_soon", name: "すぐ来られない", meaning: "遠方・海外・内覧に来られるのが先・予定が詰まっている", aim: ["申込へ誘う"],
    next: { label: "お申込みでお部屋を抑えた状態でのご内覧を提案（オンライン内見・撮影も）", aix: ["application_push"] },
    wayBack: { to: "apply_prep", how: "申込で抑えてから内覧" } },
  move_in_later: { id: "move_in_later", name: "入居時期が先", meaning: "入居・引越しの時期がまだ先", aim: ["関係をつなぐ"],
    next: { label: "申込の時期を逆算して伝え、再開の時期を約束する", aix: [] },
    wayBack: { to: "pickup", how: "約束した時期に条件の確認とピックアップを再開" } },
  // 2026-10-21 番手を2つに分けた（旧 rank_waiting は案内「2番手でのお申込可能」「お気に召されましたら2番手で…」にも当たり、申込んだ後に「番手での申込」を勧めていた）
  rank_offered: { id: "rank_offered", name: "申込が入っていた・番手のご案内", meaning: "先に申込が入っている物件で、番手（2番手以降）での申込をご案内した（まだ申込んでいない）", aim: ["申込へ誘う", "関係をつなぐ"],
    next: { label: "このお部屋を気に入っているなら番手で申込んで抑え、並行して代わりの好条件のお部屋を探す（2026-10-22 竹内さんの決定）", aix: ["application_push", "property_recommendation"] },
    wayBack: { to: "apply_prep", how: "番手で申込（申込準備へ）、または代わりの物件で提案に戻る" } },
  rank_waiting: { id: "rank_waiting", name: "番手で申込中", meaning: "2番手以降で申込んで繰り上がりを待っている（並行して探す）", aim: ["関係をつなぐ"],
    next: { label: "繰り上がりの結果は分かり次第お伝えし、並行して代わりの好条件のお部屋をお送りする", aix: ["property_recommendation"] },
    wayBack: { to: "applying", how: "繰り上がれば申込・審査へ、取れなければ代わりの物件で提案に戻る" } },
  considering: { id: "considering", name: "検討・保留", meaning: "検討します・家族と相談・確認してみます", aim: ["関係をつなぐ"],
    next: { label: "受け止めて締める（必要なら柔らかい次の一手を1文）", aix: [] },
    wayBack: { to: null, how: "お客様の反応で、見積・内覧・申込のいずれかへ" } },
  new_arrival_wait: { id: "new_arrival_wait", name: "新着待ち", meaning: "条件に合う物件を出し切り、新着が出次第お送りする約束", aim: ["関係をつなぐ"],
    next: { label: "新着が出たら物件オススメで1件お送りする", aix: ["property_recommendation"] },
    wayBack: { to: "proposing", how: "新着を送って提案に戻る" } },
  silent: { id: "silent", name: "音信不通", meaning: "こちらが送った後、お客様の返事が7日以上無い", aim: ["関係をつなぐ"],
    next: { label: "追客（新着・状況の確認）で会話を起こす", aix: ["followup_revive", "property_recommendation"] },
    wayBack: { to: null, how: "反応があった時の段階へ戻る" } },
  postponed: { id: "postponed", name: "延期・取りやめ", meaning: "内覧・お部屋探しの延期・体調不良・一旦なし", aim: ["断りを受け止める", "関係をつなぐ"],
    next: { label: "受け止めて待つ（再開の時期を伺えれば約束に）", aix: [] },
    wayBack: { to: "hearing", how: "再開の連絡で条件の確認から" } },
  declined: { id: "declined", name: "見送り・他社決定", meaning: "他で決まった・もう大丈夫", aim: ["断りを受け止める"],
    next: { label: "受け止めて関係をつなぐ（押さない）", aix: [] },
    wayBack: { to: "hearing", how: "また探す時に条件の確認から" } },
  // 2026-11-23 作業員R（#621）: customer-state は内覧の日が過ぎて内覧後のお礼が無い時に「内覧後（実施は未確認）」にする。駅の内覧後の一手（申込で抑える）は
  //   内覧した前提なので、実施の記録が無い時は先に内覧できたかを伺う。VIEWING_LAPSED_BRANCH=on（既定 off）の時だけ開く
  viewing_lapsed: { id: "viewing_lapsed", name: "内覧が流れた（実施の記録なし）", meaning: "内覧の日が過ぎたが、内覧した記録（内覧後のお礼）が無い", aim: ["関係をつなぐ", "申込へ誘う"],
    next: { label: "ご内覧頂けたかとご感想を伺い、まだなら日程を再調整する（気に入って頂けていればお申込みで抑える）", aix: [] },
    wayBack: { to: "viewing_arrange", how: "日程の再調整で内覧調整へ／内覧済みで気に入って頂けていれば申込準備へ" } },
  // 2026-12-13 作業員W3（竹内さんの決め 12/13 a2b2056b「確かめるのが基本」）: 申込の意思の番の分かれ道。入口＝申込の意思（申込準備の手前）、
  //   出口＝確かめた結果を【物件確認した】で送り、空いていて時期が合えば申込準備へ合流／空いていなければ提案へ戻る。開く線は apply-check-first.applyCheckFirstSignalOf
  apply_check_first: { id: "apply_check_first", name: "申込の前の確かめ", meaning: "申込の意思を頂いたが、お部屋の空き・入居可能時期がまだ確かめられていない（退去予定の部屋で時期を伝えていない等）", aim: ["信用を頂く", "申込へ誘う"],
    next: { label: "申込のご案内（フォーマット・書類）より先に、管理会社で空き・入居可能時期を確かめる約束の返信→結果を物件確認したで", aix: ["property_check_result"], reply: ["promise"], afterPromise: ["property_check_result"] },
    wayBack: { to: "apply_prep", how: "空いていて入居時期が合えば申込のご案内（申込準備へ）／空いていなければ代わりの物件で提案に戻る" } },
};

// ─── 一手の読み（2026-12-29 作業員W2・#2055・読み手は全部ここを通す＝判断書の地図の声・当てはめの P1 の塊）────────────────
/** 正本の文（label）が2段（約束の返信 → 後で AIX）を書いている形。validateRouteSteps が欄 afterPromise と食い違わないかを見る */
export const ROUTE_TWO_STEP_LABEL_RE = /約束(?:の返信)?→|約束[^→]*できたら|確認の後/;
/** 一手を手に読んだ物（手の名前は判断書と同じ: 返信は "reply"・AIX は "aix:<鍵>"） */
export type RouteStepMoves = {
  /** この番に送る手。2段＝返信（約束）が先・2段目でない AIX も並べる／2段でない一手＝AIX の並び・空なら返信（今までの読みと同じ） */
  now: string[];
  /** 約束の返信の後に、物・結果が手元に揃ってから約束を果たす AIX（2段の一手だけ・ほかは空） */
  later: string[];
  two: boolean;
  /** 返信の手（正本に書いていない一手は null） */
  reply: RouteReplyMove[] | null;
};
export function routeStepMovesOf(step: (Pick<RouteStep, "aix"> & Partial<Pick<RouteStep, "reply" | "afterPromise">>) | null | undefined): RouteStepMoves | null {
  if (!step) return null;
  const aixRaw: readonly unknown[] = Array.isArray(step.aix) ? step.aix : [];
  const aix = [...new Set(aixRaw.filter((k): k is string => typeof k === "string" && !!k))];
  const reply: RouteReplyMove[] | null = Array.isArray(step.reply) ? [...(step.reply as readonly RouteReplyMove[])] : null;
  const afterRaw: readonly unknown[] = Array.isArray(step.afterPromise) ? step.afterPromise : [];
  const after = afterRaw.filter((k): k is string => typeof k === "string" && aix.includes(k));
  const two = after.length > 0 && !!reply?.includes("promise");
  if (!two) return { now: aix.length ? aix.map((k) => `aix:${k}`) : ["reply"], later: [], two: false, reply };
  return { now: ["reply", ...aix.filter((k) => !after.includes(k)).map((k) => `aix:${k}`)], later: after.map((k) => `aix:${k}`), two: true, reply };
}
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
/**
 * 駅・分かれ道の id から正本の一手を引く（分かれ道があれば分かれ道の一手＝locateApplyRoute と同じ）。読み手が持っている AIX の並びが正本と同じ時だけ返す
 *   （aix＝判断の記録の next_aix＝頭3つ／全部の記録の表の mapNext＝全部）。label（判断の記録の next＝文の頭40字）がある時は文も比べる。
 *   違えば null＝選び直しのスイッチが作った一手・古い地図の記録＝読み手は今まで通り AIX の並びだけで読む
 */
export function routeStepAt(at: { node?: unknown; branch?: unknown; aix?: unknown; label?: unknown } | null | undefined): RouteStep | null {
  if (!at || !Array.isArray(at.aix)) return null;
  const b = typeof at.branch === "string" && at.branch ? at.branch : null;
  const n = typeof at.node === "string" && at.node ? at.node : null;
  const step = b ? (own(ROUTE_BRANCHES, b) ? ROUTE_BRANCHES[b as RouteBranchId].next : null) : n && own(ROUTE_NODES, n) ? ROUTE_NODES[n as RouteNodeId].next : null;
  if (!step) return null;
  const ra = at.aix.map((x) => String(x));
  const same = (xs: readonly string[]) => xs.length === ra.length && xs.every((k, i) => k === ra[i]);
  if (!same(step.aix) && !same(step.aix.slice(0, 3))) return null;
  if (at.label !== undefined && at.label !== step.label.slice(0, 40)) return null;
  return step;
}
/** 判断の記録（meta.apply_route＝brain-core の { node, branch, next: 文の頭40字, next_aix: AIX の頭3つ }）から正本の一手。文の無い記録は引かない（選び直しの一手と分けられない） */
export function routeStepOfRecord(rec: { node?: unknown; branch?: unknown; next?: unknown; next_aix?: unknown } | null | undefined): RouteStep | null {
  if (!rec || typeof rec.next !== "string") return null;
  return routeStepAt({ node: rec.node, branch: rec.branch, aix: rec.next_aix, label: rec.next });
}
/**
 * 一手の自己点検（悪い地図を止める・空＝よい）: 返信の手は8つの語の中で重ならない／2段目の AIX は aix の中で約束を果たす種類（PROMISE_FULFIL_AIX）／
 *   2段なら返信の手に約束がある／文が2段を書く一手（ROUTE_TWO_STEP_LABEL_RE）⇔ 欄 afterPromise がある／本線の申込準備の手前の駅は返信の手を書く
 */
export function validateRouteSteps(nodes: Readonly<Record<string, RouteNode>> = ROUTE_NODES, branches: Readonly<Record<string, RouteBranch>> = ROUTE_BRANCHES, main: readonly RouteNodeId[] = MAIN_ROUTE): string[] {
  const out: string[] = [];
  const steps: Array<[string, RouteStep]> = [...Object.entries(nodes).map(([k, x]) => [k, x.next] as [string, RouteStep]), ...Object.entries(branches).map(([k, x]) => [`分:${k}`, x.next] as [string, RouteStep])];
  for (const [k, st] of steps) {
    const reply: readonly string[] = st.reply ?? [];
    for (const r of reply) if (!(ROUTE_REPLY_MOVES as readonly string[]).includes(r)) out.push(`${k}: 返信の手 ${r} が語の外`);
    if (new Set(reply).size !== reply.length) out.push(`${k}: 返信の手が重なる`);
    const after = st.afterPromise ?? [];
    for (const a of after) {
      if (!st.aix.includes(a)) out.push(`${k}: 2段目の AIX ${a} が aix の外`);
      if (!PROMISE_FULFIL_AIX.includes(a)) out.push(`${k}: 2段目の AIX ${a} が約束を果たす種類でない`);
    }
    if (after.length && !reply.includes("promise")) out.push(`${k}: 2段なのに返信の手に約束が無い`);
    if (ROUTE_TWO_STEP_LABEL_RE.test(st.label) !== after.length > 0) out.push(`${k}: 文の2段（約束→）と欄 afterPromise が食い違う`);
  }
  for (const id of main.slice(0, Math.max(0, main.indexOf("apply_prep")))) if (!nodes[id]?.next.reply) out.push(`${id}: 本線の駅に返信の手が書いていない`);
  return out;
}

// ═════════════════════════════════════════════════════════════════════════════
// 合図（既存の計算の値を受け取る）
// ═════════════════════════════════════════════════════════════════════════════

/** 他社の見積と比べている（既存の網に無いのでここで持つ） */
export const COMPETING_ESTIMATE_RE = /相見積|あいみつ|(?:他社|他の不動産|別の不動産|他の(?:会社|業者|お店))(?:さん)?[^\n。]{0,16}(?:見積|初期費用)|(?:見積|初期費用)[^\n。]{0,12}(?:比べ|比較)/;
/** 入居・引越しの時期がまだ先（既存の網に無いのでここで持つ）。「〇月」は今月から MOVE_IN_LATER_MONTHS か月以上先の時だけ（moveInLaterOf） */
export const MOVE_IN_LATER_RE = /(?:入居|引っ?越し?)[^\n。]{0,10}(?:来年|年明け|春頃)|(?:来年|年明け)[^\n。]{0,10}(?:入居|引っ?越)|まだ(?:先|時間がある)[^\n。]{0,8}(?:入居|引っ?越)/;
const MOVE_IN_MONTH_RE = /(?:入居|引っ?越し?)[^\n。]{0,12}?([0-9]{1,2})\s*月/;
export const MOVE_IN_LATER_MONTHS = 2;
/** 入居時期が先か（語・または「〇月」が今月から2か月以上先。月は日本時間で数える） */
export function moveInLaterOf(text: string, nowMs: number): boolean {
  const t = N(text);
  if (MOVE_IN_LATER_RE.test(t)) return true;
  const m = t.match(MOVE_IN_MONTH_RE);
  if (!m) return false;
  const mon = Number(m[1]);
  if (!(mon >= 1 && mon <= 12)) return false;
  const cur = new Date(nowMs + 9 * 3600_000).getUTCMonth() + 1;
  return ((mon - cur + 12) % 12) >= MOVE_IN_LATER_MONTHS;
}
/** 審査の不安（問いの形でない申告: 「クレカブラックなので」「夜職で明細が出せない」）。brain-route-type の screening_question は問いの形だけ拾う */
/** 条件のフォームの雛形（項目名に「審査」等の語が入る・お客様の申告ではない） */
export const CONDITION_FORM_RE = /[①②③]【|ご希望のお部屋探し|記入欄】/;
export const SCREENING_WORRY_RE = /ブラック|夜職|水商売|滞納|自己破産|債務整理|無職|(?:審査|保証会社)[^\n。]{0,8}(?:不安|心配|通(?:る|ら|り)|落ち)/;
/** 音信不通の線（こちらが送った後お客様の返事が無い日数） */
export const SILENT_DAYS = 7;

export type ApplyRouteSignals = {
  /** customer-state の段階（読めなかった時は null＝位置は unknown） */
  stage: CustomerStage | null;
  searching?: Pick<SearchingMark, "active" | "reason"> | null;
  /** 行動台帳の事実（brain-core の brainLedger.facts） */
  ledger?: Pick<LedgerFacts, "propertiesSentCount" | "pickupPromisedUnfulfilled" | "estimateSent" | "conditionAsked"> | null;
  /** 今のお客様の発言の型（brain-route-type.routeTypeOf） */
  routeType?: RouteType | null;
  /** 場面の証拠（aix-scene-evidence） */
  sceneId?: SceneId | null;
  /** まだ応えていないお客様の連投（無ければ空） */
  customerTurnText?: string | null;
  /** 直近のこちらの本文（72時間以内・新しい順） */
  recentStaffTexts?: ReadonlyArray<string>;
  /** 2番手で申込中（並行で探す）の1つの判定（post-apply.judgeParallelSecond）。分からなければ省く */
  parallelSecond?: boolean | null;
  /** customer-circumstances.holdFirstReason（すぐ来られない事情の文・無ければ null） */
  holdReason?: string | null;
  /** contact-promise.farMoveInTurn の結果（brain-core の farMoveInEarly が在るか）。渡された時はこちらを使い、語の網（moveInLaterOf）は使わない
   *  ＝「入居時期が先」は決まった線（連絡の日＝1ヶ月半前が7日以上先・竹内さんの決定 22c7e985/900059a6）と同じ所で開く。未指定（監査・試験）だけ語の網 */
  farMoveIn?: boolean | null;
  /** 最後の発言がこちら（スタッフ・AIX）の時、その時刻（お客様が最後なら null） */
  lastStaffAtIfStaffLast?: string | null;
  /** 2026-11-23 作業員R（#608）: 一番近い内覧の日（customer-state の upcomingViewing.ymd）。APPLY_ROUTE_NEXT_BY_TURN=on の時だけ次の一手の選び直しに使う（位置は変えない） */
  upcomingViewingYmd?: string | null;
  /** 2026-11-23 作業員A: 今日（JST）もう AIX【当日のご挨拶】を送った。APPLY_ROUTE_GREETING_SENT_SKIP=on の時だけ使う */
  greetingSentToday?: boolean | null;
  /** 2026-11-23 作業員R（#621）: 内覧後でも実施の記録が無い（customer-state の stageDetail「実施は未確認」）。VIEWING_LAPSED_BRANCH=on の時だけ使う */
  viewingUnconfirmed?: boolean | null;
  /** 2026-12-09 作業員D（#621）: 内覧の記録（viewing_history の scheduled_date・status）。VIEWING_LAPSED_FROM_HISTORY=on の時だけ viewingUnconfirmed の確かめに使う（viewing-lapsed-signal.ts） */
  viewingHistoryRows?: ReadonlyArray<LapsedHistoryRow & LiveViewingRow> | null;
  /** 2026-12-28 作業員W1（#1971 ③・PROPERTY_STAGE_LINE 既定 off）: 物件ごとの段の1行の材料（brain-core の sentProps・aixLogs をそのまま・値を渡すだけ・route-map-extras が読む）。off は読まない */
  stageSentProps?: ReadonlyArray<LiveSentRow> | null;
  stageAixLogs?: ReadonlyArray<LiveAixRow> | null;
  /** 2026-12-28 作業員W1（#1971・統括役 12/28 8時台）: 見積の記録と見積の AIX のつながり（on の時だけ route-property-stages-server が読む・off は空）。送った物件に合わない見積の物件の名前に使う */
  stageEstimateLinks?: ReadonlyArray<LiveEstimateLink> | null;
  /** 2026-12-28 作業員W1（#1964・STATION_EXPECT_LINE 既定 off）: 駅の想定の表の読み（station-expect-server.stationExpectNow・off は null＝読まない）。route-map-extras が1行と根拠の印にする */
  stationExpect?: StationExpectRead | null;
  /** 2026-12-28 作業員W1（#2004 ④・MAP_TREE_LINE 既定 off）: 地図の木の読み（map-tree-server.mapTreeNow・off は null＝読まない）。route-map-extras が木の節の1行と根拠の印（届いたか・時間切れ）にする */
  mapTree?: MapTreeReadResult | null;
  /** 2026-12-30 作業員W1（#2003 L2・BRAIN_ROUTE_FIT 既定 off）: 竹内さんの似た番の行と数える番の時刻（入口の意見の地図の段の読みから・駅と次の駅と次の駅の時刻だけ・無い番は null＝木の頭だけ）。route-map-extras が判断する道の候補の頭1 にする */
  routeFitSimilar?: BrainRouteSimilarSet | null;
  nowMs?: number;
  /** 2026-12-13 作業員W3: 最後に物件を送った時刻（sent_properties）。APPLY_INTENT_CHECK_FIRST の日数の線（未定＝env で入れた時だけ）に使う。渡さなければ使わない */
  lastPropertySentAt?: string | null;
  /** 2026-12-13 作業員W3: お客様の入居時期の元の文（property_customers.move_in_time）。入居の始まりの線（未定＝env で入れた時だけ）に使う */
  moveInRaw?: string | null;
};

export type ApplyRouteLocation = {
  node: RouteNodeId | null;
  branch: RouteBranchId | null;
  /** 申込へ向けた次の一手（分かれ道があればその一手） */
  next: RouteStep | null;
  /** 分かれ道から本線への戻り方 */
  wayBack: RouteBranch["wayBack"] | null;
  aim: SceneAim[];
  /** 位置の根拠（ログ・監査用・短く） */
  evidence: string[];
  /** 2026-12-27 作業員W1（#1759 柱4）: 包み route-map-extras が足した行（作戦の表の候補・駅の中の腕・大きな地図の木。どれも既定 off のスイッチの時だけ）。
   *  材料の文は ※の行の前に出す。後の段が位置を作り直しても（{ ...loc }）残る */
  extra?: readonly string[];
  /** 2026-12-31 4時台 作業員W1（#2003 L2 の4段目・BRAIN_ROUTE_FIT 既定 off）: 判断する道の答えの欄 route_fit の頼み（brain-route-answer.withBrainRouteAsk・段を地図の文に残した番だけ・
   *  地図の文の入口 applyRouteBrainTextIfEnabled だけが付ける＝② の読みの駅の地図の行には付かない）。材料の文の最後（上限で切った後）に出す。後の段が位置を作り直しても残る */
  ask?: string;
};

const STAGE_TO_NODE: Record<CustomerStage, RouteNodeId | null> = {
  first: "inquiry", searching: "hearing", proposing: "proposing", interested: "interested", estimate_sent: "estimate",
  viewing_arranging: "viewing_arrange", viewing_scheduled: "viewing_scheduled", viewed: "viewed", apply_prep: "apply_prep",
  applying: "applying", won: "won", dropped: null,
};

/** 本線の駅（customer-state の段階をそのまま写し、物件検索中だけ台帳で 条件ヒアリング／ピックアップ に分ける） */
export function resolveRouteNode(s: Pick<ApplyRouteSignals, "stage" | "searching" | "ledger" | "routeType">): { node: RouteNodeId | null; why: string | null } {
  if (!s.stage) return { node: null, why: null };
  // 初回の連絡で条件（条件のフォーム・希望）を出した＝ヒアリングの答えが来た（次はピックアップ）。分かれ道の「条件変更」ではない
  if (s.stage === "first" && s.routeType === "condition_feedback") return { node: "hearing", why: "初回・条件の答え" };
  if (s.stage === "searching") {
    const promised = !!s.ledger?.pickupPromisedUnfulfilled || s.searching?.reason === "pickup_promised" || s.searching?.reason === "watch_promised";
    if (s.searching?.reason === "sent_after_focus") return { node: "proposing", why: "物件検索中（送付を続けている）" };
    if (promised) return { node: "pickup", why: `物件検索中・探す約束あり（${s.searching?.reason ?? "pickup_promised"}）` };
    if ((s.ledger?.propertiesSentCount ?? 0) > 0) return { node: "pickup", why: "物件検索中・送付歴あり（次の物件を探す番）" };
    return { node: "hearing", why: "物件検索中・まだ送付も約束も無い" };
  }
  return { node: STAGE_TO_NODE[s.stage], why: `段階:${s.stage}` };
}
/**
 * 2026-12-31 作業員W2（台帳 #2095・地図の案 12/30 を統括役が採った）: 段ごとに resolveRouteNode が出しうる駅の集まり（段→駅は1対多）。
 *   駅の照らしの正本 route-record.sameStation はこの表を読む（段が first で地図が hearing＝初回で条件の答えの番を「違う」と数えない・12/29 の写しで外れ 15）。
 *   resolveRouteNode に場合分けを足したら、この表も同じに直す（app/lib/__tests__/stage-nodes-of.test.ts が全部の段×型×探す印×台帳で回して食い違いを止める）。
 *   読むのは照らしだけ＝本番の道・材料は変えない（resolveRouteNode と STAGE_TO_NODE はこの表を読まない）。
 */
export const STAGE_NODES_OF: Readonly<Record<CustomerStage, readonly RouteNodeId[]>> = {
  first: ["inquiry", "hearing"], searching: ["hearing", "pickup", "proposing"], proposing: ["proposing"], interested: ["interested"],
  estimate_sent: ["estimate"], viewing_arranging: ["viewing_arrange"], viewing_scheduled: ["viewing_scheduled"], viewed: ["viewed"],
  apply_prep: ["apply_prep"], applying: ["applying"], won: ["won"], dropped: [],
};

/** 開いている分かれ道（強い順に1つ） */
export function resolveRouteBranch(s: ApplyRouteSignals): { branch: RouteBranchId | null; why: string | null } {
  const turn = N(s.customerTurnText);
  const rt = s.routeType ?? null;
  const post = s.stage === "applying" || s.stage === "won";
  if (s.stage === "dropped" || rt === "decided_elsewhere") return { branch: "declined", why: s.stage === "dropped" ? "段階:dropped" : "型:decided_elsewhere" };
  if (rt === "postpone_cancel") return { branch: "postponed", why: "型:postpone_cancel" };
  if (turn && (isOtherAgentViewingApplyQuestion(turn) || isOtherAgentViewingPlan(turn))) return { branch: "other_agent_viewing", why: "他社で内覧の話" };
  // 番手（2026-10-21）: 2番手で申込中は申込の段階でも開く（並行で探すのが次の一手）。文は一番新しい番手の話で、申込んだ／案内を分ける
  if (s.parallelSecond === true && s.stage !== "won") return { branch: "rank_waiting", why: "2番手で申込中（並行で探す）" };
  const rank = post ? null : latestRankMention(s.recentStaffTexts ?? [], turn);
  if (rank === "applied") return { branch: "rank_waiting", why: "こちらが番手で申込んだ・繰り上がり待ちを伝えた後" };
  if (rank === "offered") return { branch: "rank_offered", why: "こちらが番手のご案内をした後" };
  if (turn && COMPETING_ESTIMATE_RE.test(turn)) return { branch: "competing_estimate", why: "相見積もりの語" };
  if (rt === "screening_question" || s.sceneId === "S3_screening" || (!post && SCREENING_WORRY_RE.test(turn) && !CONDITION_FORM_RE.test(turn))) return { branch: "screening_concern", why: rt === "screening_question" ? "型:screening_question" : s.sceneId === "S3_screening" ? "場面:S3_screening" : "審査の不安の語" };
  if (rt === "negotiation") return { branch: "negotiation", why: "型:negotiation" };
  if (rt === "brought_property") return { branch: "brought_property", why: "型:brought_property" };
  // 条件変更は物件を送った後だけ（送る前の条件のやり取りは本線のヒアリング）
  const sentBefore = (s.ledger?.propertiesSentCount ?? 0) > 0;
  //   場面の S7（「〜でも大丈夫」等の語）は時刻の相談にも当たるので使わず、発言の型だけで見る
  if (!post && sentBefore && (rt === "condition_feedback" || rt === "other_property")) return { branch: "condition_change", why: `型:${rt}` };
  if (!post && s.holdReason) return { branch: "cannot_come_soon", why: s.holdReason };
  const fmi = typeof s.farMoveIn === "boolean";
  if (!post && (fmi ? s.farMoveIn : !!turn && moveInLaterOf(turn, s.nowMs ?? Date.now()) && (!moveInLaterBranch110On() || moveInLaterBeyondLine(turn, s.nowMs ?? Date.now())))) /* 2026-12-16 作業員W3（#737・MOVE_IN_LATER_BRANCH_110 既定 off）: farMoveIn の無い読み手（スタッフの画面・統括の連携）も約110日の線で開く */ return { branch: "move_in_later", why: fmi ? "入居時期が先（farMoveInTurn）" : "入居時期の語" };
  if (rt === "considering") return { branch: "considering", why: "型:considering" };
  if (!post && s.searching?.reason === "watch_promised") return { branch: "new_arrival_wait", why: "新着が出次第の約束" };
  if (!post && s.lastStaffAtIfStaffLast) {
    const now = s.nowMs ?? Date.now();
    const t = Date.parse(s.lastStaffAtIfStaffLast);
    if (Number.isFinite(t) && now - t >= SILENT_DAYS * 86_400_000) return { branch: "silent", why: `こちらの送信から${Math.floor((now - t) / 86_400_000)}日返事なし` };
  }
  return { branch: null, why: null };
}

/** 今どこ・次の一手・開いている分かれ道（純関数） */
export function locateApplyRoute(s: ApplyRouteSignals): ApplyRouteLocation {
  const n = resolveRouteNode(s);
  const b = resolveRouteBranch(s);
  const node = n.node ? ROUTE_NODES[n.node] : null;
  const br = b.branch ? ROUTE_BRANCHES[b.branch] : null;
  return {
    node: n.node,
    branch: b.branch,
    next: br ? br.next : node ? node.next : null,
    wayBack: br ? br.wayBack : null,
    aim: br ? br.aim : node ? node.aim : [],
    evidence: [n.why, b.why].filter((x): x is string => !!x),
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// ブレインへの材料（毎回変わる並び・2026-10-22 から既定 on）
// ═════════════════════════════════════════════════════════════════════════════

export function applyRouteMapEnabled(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.APPLY_ROUTE_MAP ?? "").trim().toLowerCase() !== "off";
}

export const APPLY_ROUTE_TEXT_MAX = 600;
/** 包み route-map-extras が足す行の上限（2026-12-27 作業員W1・既定 off のスイッチの時だけ）。2026-12-28 #1994 から正本は route-map-extras（行を作る側・同じ名前で出し直す） */
export { APPLY_ROUTE_EXTRA_MAX } from "./route-map-extras";

const nodeName = (id: RouteNodeId | null) => (id ? ROUTE_NODES[id].name : "—");

/** 材料の文（位置が分からない時は空文字）。上限 APPLY_ROUTE_TEXT_MAX 字 */
export function buildApplyRouteBrainText(loc: ApplyRouteLocation): string {
  if (!loc.node && !loc.branch) return "";
  const line = MAIN_ROUTE.map((id) => (id === loc.node ? `［${ROUTE_NODES[id].name}］` : ROUTE_NODES[id].name)).join("→");
  const parts: string[] = [
    `\n【申込までの地図（決定論の位置・材料）】本線: ${line}`,
    `今どこ: ${nodeName(loc.node)}${loc.aim.length ? `／この場面の狙い: ${loc.aim.join("・")}` : ""}`,
  ];
  if (loc.branch) {
    const br = ROUTE_BRANCHES[loc.branch];
    parts.push(`分かれ道: ${br.name}（${br.meaning}）／本線への戻り方: ${br.wayBack.how}${br.wayBack.to ? `（→${nodeName(br.wayBack.to)}）` : ""}`);
  }
  // 2026-11-23 作業員A（KB 2d1c4c74「地図は道筋」・APPLY_ROUTE_PATH_LINE=on の時だけ・既定 off＝今の1行のまま）: 次の一手の候補の1行を、道筋の言い方（本線の次の駅・その先・そこへ向かう一手の例）に替える
  if (applyRoutePathLineOn()) { const pl = routePathBrainLine(routePathOf(loc), loc.next?.label ?? null, loc.next?.aix ?? []); if (pl) parts.push(pl); }
  else if (loc.next) parts.push(`申込へ向けた次の一手の候補: ${loc.next.label}${loc.next.aix.length ? `（合う AIX: ${loc.next.aix.join("・")}）` : ""}`);
  // 2026-11-25 作業員A（#728 の成約データ・APPLY_ROUTE_NO_VIEWING_PATH=on の時だけ・既定 off＝1文字も変わらない）: 本線の外の太い道（内覧なしで申込）と、どの時にどちらかの材料
  if (applyRouteNoViewingPathOn() && loc.node && !loc.branch) { const alt = ROUTE_NODES[loc.node]?.altNext; if (alt) parts.push(`別の道（成約データ: 申込の約65%は内覧の記録なしで申込＝推定の申込を外して 77/119）: ${alt.when}が今の通にある時は${alt.label}。それ以外は本線（内覧に入った件の申込到達は約2倍＝内覧予定 61.5%・見積 35.9%）`); }
  // 2026-12-27 作業員W1（#1759）: 包みが足した行（loc.extra・既定 off のスイッチの時だけある）を ※の行の前に。上限は足した行の分だけ広げる（足した行は APPLY_ROUTE_EXTRA_MAX まで）＝無い時は今までと1バイトも同じ
  //   2026-12-28 作業員W1（#1994）: 上限を超える時は行の途中で切らず、行ごとに丸ごと落とす（fitRouteExtraLines・包みが先に同じ関数で落として印を残す＝ここで落ちる行は無い）。上限の内は1字も同じ
  const extraText = fitRouteExtraLines(loc.extra ?? []).kept.join("\n");
  if (extraText) parts.push(extraText);
  parts.push("※位置は網。どう返すか・AIX にするかはあなたが会話を読んで決める。");
  let text = parts.join("\n");
  const max = APPLY_ROUTE_TEXT_MAX + (extraText ? extraText.length + 1 : 0);
  if (text.length > max) text = text.slice(0, max - 1) + "…";
  // 2026-12-31 4時台 作業員W1（#2003 L2 の4段目）: 答えの欄の頼み（loc.ask）は上限で切った後の最後の1行（頼みを途中で切らない・無い番は今までと1バイトも同じ）
  return loc.ask ? `${text}\n${loc.ask}` : text;
}

/** 2026-11-23 作業員R（#621）: 内覧が流れた（実施の記録なし）の分かれ道を開いた位置（VIEWING_LAPSED_BRANCH=on・開く線は apply-route-next.lapsedViewingOpens・off はそのまま返す） */
export function withLapsedViewing(loc: ApplyRouteLocation, s: { viewingUnconfirmed?: boolean | null }, env?: Record<string, string | undefined>): ApplyRouteLocation {
  if (!lapsedViewingOpens(loc, s, env)) return loc;
  const br = ROUTE_BRANCHES.viewing_lapsed;
  return { ...loc, branch: br.id, next: br.next, wayBack: br.wayBack, aim: br.aim, evidence: [...loc.evidence, "内覧後・実施の記録なし"] };
}

/**
 * 2026-12-13 作業員W3（竹内さんの決め a2b2056b・APPLY_INTENT_CHECK_FIRST・既定 off）: 申込の意思の番で、お部屋の空き・入居可能時期がまだ確かめられていない時は
 *   「申込の前の確かめ」の分かれ道を開く。ほかの分かれ道が開いている時（番手・審査・延期 等）と申込以降は開かない。off はそのまま返す
 */
export function withApplyCheckFirst(loc: ApplyRouteLocation, s: ApplyRouteSignals, env?: Record<string, string | undefined>): ApplyRouteLocation {
  if (!applyCheckFirstOn(env)) return loc;
  if (loc.branch || s.stage === "applying" || s.stage === "won" || s.stage === "dropped") return loc;
  if (!isApplyIntentForCheck(s.customerTurnText)) return loc;
  const sig = applyCheckFirstSignalOf({ customerText: s.customerTurnText ?? null, nowIso: new Date(s.nowMs ?? Date.now()).toISOString(), lastSentAt: s.lastPropertySentAt ?? null, moveInRaw: s.moveInRaw ?? null, recentStaffTexts: s.recentStaffTexts ?? [] }, { env });
  if (!sig.reasons.length) return loc;
  const br = ROUTE_BRANCHES.apply_check_first;
  return { ...loc, branch: br.id, next: br.next, wayBack: br.wayBack, aim: br.aim, evidence: [...loc.evidence, `申込の前の確かめ:${sig.reasons.join("+")}`] };
}

/** brain-core から呼ぶ入口。off の時は必ず空文字（プロンプトを変えない） */
export function applyRouteBrainTextIfEnabled(s: ApplyRouteSignals, env?: Record<string, string | undefined>): { text: string; loc: ApplyRouteLocation | null } {
  if (!applyRouteMapEnabled(env)) return { text: "", loc: null };
  // 2026-11-23 作業員R（#608）: APPLY_ROUTE_NEXT_BY_TURN=on（既定 off）の時だけ、次の一手の候補を番の型・内覧の日で選び直す（apply-route-next.ts・off は同じ物を返す）
  // 2026-12-09 作業員D（#621・VIEWING_LAPSED_FROM_HISTORY・既定 off）: 実施は未確認を内覧の記録でも確かめる（その日に done の行があれば内覧した＝分かれ道を開かない）。off は viewingUnconfirmed のまま
  const vu = viewingUnconfirmedSignal({ stage: s.stage, stageDetail: s.viewingUnconfirmed ? "実施は未確認" : null, rows: s.viewingHistoryRows, nowMs: s.nowMs ?? Date.now() }, viewingLapsedFromHistoryOn(env));
  const loc0 = withLapsedViewing(locateApplyRoute(s), { viewingUnconfirmed: vu.why === "off" ? (s.viewingUnconfirmed ?? null) : vu.unconfirmed }, env);
  //   値が変わった番は位置の根拠に残す（印 lapsed_from_history の代わり・brain-core に分かれ道を足さないため）
  const locV = vu.marks.lapsed_from_history ? { ...loc0, evidence: [...loc0.evidence, `内覧の記録で実施を確かめた:${vu.why}`] } : loc0;
  const locR = withRefinedNext(locV, { routeType: s.routeType ?? null, upcomingViewingYmd: s.upcomingViewingYmd ?? null, greetingSentToday: s.greetingSentToday ?? null, nowMs: s.nowMs }, env);
  // 2026-12-10 作業員L2代目（KB 944f1baa→34c4e0e6・a8af7479・APPLY_ROUTE_INTEREST_LEAF・既定 off）: 提案中・気に入ったの駅の次の一手を葉（関心の示し方・費用の気配・申込の意思・内覧できるか）で選ぶ（interest-leaf.ts）
  const locI = withInterestLeaf(locR, { turnText: s.customerTurnText ?? null, routeType: s.routeType ?? null, farMoveIn: s.farMoveIn ?? null, holdReason: s.holdReason ?? null }, env);
  // 2026-12-27 作業員W1（#1759 柱4・STRATEGY_TABLE_LINE／ROUTE_ARMS_LINE／SCENE_TREE_LINE 既定 off）: 作戦の表の候補・駅の中の腕・大きな地図の木の1行（off は同じ物を返す・腕の関数はここから渡す）
  // 2026-12-31 4時台 作業員W1（#2003 L2 の4段目・BRAIN_ROUTE_FIT 既定 off）: 判断する道の段を地図の文に残した番だけ、答えの欄 route_fit の頼みを付ける（ここだけ）
  const loc = withBrainRouteAsk(withRouteMapExtras(withApplyCheckFirst(locI, s, env), s, env, { armOf: routeArmOf, timedArmsOf: routeTimedArmsOf }));
  return { text: buildApplyRouteBrainText(loc), loc };
}
