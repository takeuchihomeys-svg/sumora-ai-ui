// scripts/lib/guide-measure.ts — 誘導の物差し（純関数・LLM なし・DB なし・費用0）
//
// 2026-11-18 作業員L（竹内さん 11/15「その部分も具体的に細かく強化していく・必要な土台も増やしていく」・統括役の決め 1→2→3→4→5）。
//   ① 竹内さん本人の番ごとに、一手の前と後（次のお客様の返事まで・48時間以内）に、お客様が申込までの地図のどの駅にいたかを数え、
//      進んだ・止まった・戻った・離れた に分ける（申込以降は外す・審査落ちの切り替えは残す）。
//   駅は判断の記録（brain_decision_logs.digest.sg＝customer_stage_now → apply-route-map の駅）で、一手の直前の判断と、返事の後の判断から取る。
//   一手 … AIX の種類（同じ番の AIX）／返信の締めの型（誘いの有無: 内覧・申込・見積・物件・日程・約束・待ち）。
//   返事 … customer-reaction-predict.classifyCustomerBurst（question・thanks・stall・complaint・proceed・silent・other）。48時間で返事が無ければ silent。
// ② 型の表（guideTable）: 駅 × 一手 × 気持ちの状態（今は返事の前のお客様の束の型＝数えられる物だけ）→ 次の駅に進んだ割合。数の少ない組は「少ない」。
// ③ 先読みの数え表（reactionTable）: 一手 → 次の返事の型の割合（customer-reaction-table-data.ts を置き換える案の元）。
import { classifyCustomerBurst, type ReactionCat } from "../../app/lib/customer-reaction-predict";
import { applyInviteOf, closeSentencesOf, isAddonCloseSentence, isAddonAfterAix } from "../../app/lib/closing-chance";
import { MAIN_ROUTE, type RouteNodeId } from "../../app/lib/apply-route-map";
// 2026-12-25 作業員W2（台帳 #1682・統括役の決め1「guideTurnsOf を fullTurnsOf に揃える」）: opts.fullTurns の番の切り方の正本（全部の記録の物差しと同じ）
import { turnSegmentsOf, type TurnJoined } from "./turn-segments";

export type GMsg = { sender: string; text: string | null; created_at: string; staff_writer?: string | null; is_aix_generated?: boolean | null; /** 2026-12-02 作業員A（統括役の決め・L の調べ: 文の癖で「竹内さん」と付いた番に従業員の番が混ざる。直近8日の11件は端末で全部従業員）: 書き手の出所（device・group_speaker・style …） */ staff_writer_source?: string | null };
/** 端末で決まった書き手の出所（L の replay-turns の REPLAY_WRITER_SOURCES と同じ） */
export const DEVICE_WRITER_SOURCES: readonly string[] = ["device", "group_speaker"];
export type GAix = { aix_type: string | null; sent_at: string | null; created_at: string };
/** from: 駅をどの欄から取ったか（sg＝customer_stage_now・11/03 05:41Z から／cp＝ブレインの5段・それより前）。2026-11-23 作業員R の見つけ: cp は駅の中の進み（提案中→見積→内覧予定）が見えない */
export type GDecision = { created_at: string; stage: string | null; from?: "sg" | "cp" | null };
/** digest → 判断の行（sg が無ければ cp・どちらから取ったかの印つき） */
export function decisionOfDigest(createdAt: string, digest: { sg?: string | null; cp?: string | null } | null | undefined): GDecision {
  const sg = digest?.sg ?? null, cp = digest?.cp ?? null;
  return { created_at: createdAt, stage: sg ?? cp ?? null, from: sg ? "sg" : cp ? "cp" : null };
}
export type Outcome = "advanced" | "engaged" | "stuck" | "back" | "left";
export const OUTCOME_JA: Record<Outcome, string> = { advanced: "進んだ", engaged: "質問が返った（駅を問わず・11/23 から）・内覧待ち（viewingWait の時）", stuck: "止まった", back: "戻った", left: "離れた（48時間返事なし）" };

/** customer-state の段階 → 地図の駅（apply-route-map の STAGE_TO_NODE と同じ・searching は pickup に寄せる） */
const STAGE_NODE: Record<string, RouteNodeId | null> = {
  first: "inquiry", searching: "pickup", proposing: "proposing", interested: "interested", estimate_sent: "estimate",
  viewing_arranging: "viewing_arrange", viewing_scheduled: "viewing_scheduled", viewed: "viewed", apply_prep: "apply_prep",
  applying: "applying", won: null, dropped: null,
  // 旧の checkpoint_stage の値
  hearing: "hearing", viewing: "viewing_arrange", contract: null,
};
export const nodeOfStage = (s: string | null | undefined): RouteNodeId | null => (s ? STAGE_NODE[s] ?? null : null);
const idx = (n: RouteNodeId | null) => (n ? MAIN_ROUTE.indexOf(n) : -1);
const POST_APPLY = new Set<RouteNodeId>(["applying"]);
/** 2026-11-24 作業員A（11/23 の弱い駅の実物読み・a8dd6ec6＝仮抑えの後・25ccb676＝提携会社に引き継いだ後）: こちらの通にこの印が出た後の番は申込までの地図の対象の外 */
export const OUT_OF_SCOPE_STAFF_RE = /仮(?:抑え|押さえ)(?:させて|致し|いたし)|提携(?:会社|先)[^。！!\n]{0,40}(?:担当させて|ご連絡させて|ご案内させて)/;
/** こちら（手打ち・AIX）の通で、最初に対象の外の印が出た時刻（ISO・無ければ null） */
export function outOfScopeAtOf(msgs: ReadonlyArray<GMsg>): string | null {
  const m = [...msgs].filter((x) => x.sender === "staff" && OUT_OF_SCOPE_STAFF_RE.test(String(x.text ?? ""))).sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
  return m ? m.created_at : null;
}

/** 返信の締めの型（誘いの有無）。竹内さんの文の言葉から決まった形で（作らない・網） */
// 2026-12-09 作業員L2: 竹内さんの申込の型「お気に召されましたらお申込しお部屋抑えさせて頂きます」を申込の誘いに（前は answer に落ちていた・数え方 v4）
export function closeKindOf(text: string): string {
  const t = text.normalize("NFKC");
  // 前の数え方（v3 まで）で並べる時だけ GUIDE_CLOSE_APPLY_OLD=on（「お申込しお部屋抑え」を拾わない）
  // 2026-12-10 作業員L2（v5・統括役の頼み）: 「お申込しお部屋抑え」は添えの締め（お気に召されましたら…）・申込の手順（お送り頂き次第…）の文では申込の誘いにしない。v4 で並べる時だけ GUIDE_CLOSE_ADDON_OLD=on
  if (applyInviteOf(t, (process.env.GUIDE_CLOSE_APPLY_OLD ?? "").trim().toLowerCase() === "on" ? "v3" : (process.env.GUIDE_CLOSE_ADDON_OLD ?? "").trim().toLowerCase() === "on" ? "v4" : "v5")) return "invite_apply";
  if (/ご内覧|内覧(?:頂|いただ|のご案内|させて)|ご案内させて頂/.test(t)) return "invite_viewing";
  if (/御見積書|お見積/.test(t) && /(?:作成|お送り)/.test(t)) return "invite_estimate";
  if (/ご都合(?:の)?(?:よろしい|良い)|何時頃|お日にち/.test(t)) return "ask_schedule";
  if (/ピックアップ|お送りさせて頂きます|お調べ|確認(?:出来|でき)次第|確認させて頂きます/.test(t)) return "promise";
  if (/[？?]/.test(t)) return "ask";
  if (/お気軽に|ご検討|ごゆっくり|お待ちしております/.test(t)) return "wait";
  return "answer";
}

export type GuideTurn = {
  conv: string; at: string; writer?: string | null; /** 2026-12-02: 書き手の出所 */ writerSrc?: string | null; act: string; actKind: "aix" | "reply"; before: RouteNodeId | null; after: RouteNodeId | null;
  mood: ReactionCat; reply: ReactionCat; hours: number | null; outcome: Outcome;
  /** 型の表の駅（2026-11-23 作業員L・#583 の照らし）: お客様が物件を送ってきた番は "brought_property"（見張りの scene_key で読む）・他は before */
  station?: string | null;
  /** promiseWait の時だけ: 約束の番を「果たした後の次の返事」で測り直した（fulfilled＝果たした・not_fulfilled＝72時間で果たさず） */
  promiseWait?: "fulfilled" | "not_fulfilled";
  /** promiseWait=fulfilled の時: 約束から果たした AIX までの時間（時間・小数1桁） */
  fulfilH?: number;
  /** promiseWait=fulfilled の時: 果たした AIX の種類（property_send・property_recommendation・property_check_result・estimate_sheet・mgmt_*） */
  fulfilType?: string;
  /** 一手の窓（firstMoveH 時間・2026-12-31 #646 から既定 2時間）より後・次のお客様の通より前に送った AIX の種類と、竹内さんの通からの時間（時間・小数1桁）。窓なし（null）の時は無い */
  laterAix?: string;
  laterAixH?: number;
  /** opts.handInviteWithAix の時だけ: 一手が AIX の番で、AIX を送った後 30分以内・次のお客様の通より前の手打ちの誘い（invite_viewing／invite_apply） */
  handInvite?: "invite_viewing" | "invite_apply";
  /** 2026-12-25 W2（決め1）: opts.fullTurns の時だけ: first＝お客様の束の直後から／after_other＝ほかのスタッフが先に返した並びで竹内さんが続けた／followup＝追客（24時間以上空けて続けた送信） */
  joined?: TurnJoined;
  /** opts.fullTurns の追客の番だけ: こちらの前の通の時刻（地図に当てる時の lastStaffAt） */
  prevOursAt?: string;
};

/**
 * 2026-12-09 作業員L2（87e7dba6 の読み直し・統括役の頼み・KB 2a829fc2）: 竹内さんは AIX（物件の送り 等）の直後に、誘いを手打ちの別の通で送る事が多い
 *   （AIX の2通目の初めての番で、誘いなしと数えた 35 のうち 24）。番に AIX があると一手を aix_type だけにしていたので、その誘いが一手に入らなかった。
 *   手打ちの通の誘いは「お気に召／ご都合よろしい／お申込し」の行だけ（「退去予定のため〇月以降ご内覧可能」のお知らせは数えない）
 */
export const HAND_INVITE_AFTER_AIX_MS = 30 * 60_000;
const HAND_INVITE_LINE_RE = /お気に召|ご都合よろしい|お申し?込み?し/;
// 2026-12-10 作業員L2（統括役の決め・数え方 v6）: 同じ書き手の AIX の後10分以内の通の、添えの条件付きの文（「お気に召されましたら…ご案内させて頂きます」）は内覧の誘いに数えない。
//   AIX の2通目の狙いの一言（AIX_BRAIN_AIM_NUDGE・87e7dba6）が受け持つ物で、別の一手として数えると二度数える。条件の無い誘い・問いの文は数える。v5 で並べる時だけ GUIDE_HAND_VIEW_ADDON_OLD=on
export type HandInviteText = string | { text: string; afterAix10?: boolean };
export function handInviteOf(texts: ReadonlyArray<HandInviteText>): "invite_viewing" | "invite_apply" | undefined {
  let viewing = false;
  const viewAddonOld = (process.env.GUIDE_HAND_VIEW_ADDON_OLD ?? "").trim().toLowerCase() === "on";
  const items = texts.map((x) => (typeof x === "string" ? { text: x, afterAix10: false } : { text: x.text, afterAix10: !!x.afterAix10 }));
  for (const it of items) for (const line of it.text.split("\n")) {
    if (!HAND_INVITE_LINE_RE.test(line)) continue;
    const k0 = closeKindOf(line);
    // 行の中の内覧の誘いの文が全部「添えの条件付き」なら誘いにしない（問いの文は isAddonCloseSentence が外さない）
    const k = k0 === "invite_viewing" && !viewAddonOld && it.afterAix10 && closeSentencesOf(line).every((s) => isAddonCloseSentence(s) || closeKindOf(s) !== "invite_viewing") ? "answer" : k0;
    if (k === "invite_apply") return "invite_apply";
    if (k === "invite_viewing") viewing = true;
  }
  return viewing ? "invite_viewing" : undefined;
}

/**
 * 番の一手の窓（時間）の既定。2026-12-31 作業員W1（台帳 #646＝#2098 の子・統括役 12/31 10:02「#646（内覧予定の葉で、後から送ったご挨拶を一手と数えた誤り）も
 *   同じ型なので、一緒に直してください」・KB b1092e9e＝数える番より後に分かった物を番の答えにしない）: 今までは opts.firstMoveH を渡した時だけ窓があり
 *   （晩の鎖の照らしは --first-move で渡していた）、渡さない数え（audit-guide・手で回す照らし）は、何日も後に時刻で送った AIX【当日のご挨拶】を前のお礼の番の一手と
 *   数えた。既定を 2時間（--first-move と同じ）にし、窓の外の AIX は laterAix に分ける。窓を外す古い数えは opts.firstMoveH: null（並べて比べる時だけ）
 */
export const GUIDE_FIRST_MOVE_H = 2;

/** 約束を果たしたと見る AIX（物件・確かめた結果・見積） */
const FULFIL_AIX = /^(?:property_send|property_recommendation|property_check_result|estimate_sheet|mgmt_)/;
export const PROMISE_FULFIL_H = 72;
/** お客様が物件を送ってきた番の見張りの場面（line_watch_turns.scene_key） */
/** 見張りの番が無い時の、お客様が物件を送ってきた印（画像の見出し・物件サイトの URL） */
export const BROUGHT_TEXT_RE = /【物件の画面|【物件の資料|https?:\/\/(?:[a-z]+\.)?(?:suumo\.jp|homes\.co\.jp|athome\.co\.jp|chintai\.net|realestate\.yahoo)/;
/** 物件を送ってきた番を読む窓（送信の前 30分のお客様の通） */
export const BROUGHT_RECENT_MS = 30 * 60_000;
export const BROUGHT_SCENE_RE = /^返信:持ち込み物件$|^AIX:property_check_result$|^AIX:acknowledge_check$/;

/**
 * 1つの会話（古い順の messages・AIX の記録・判断の記録）→ 竹内さん本人の番ごとの誘導の記録
 * opts.promiseWait（2026-11-21 作業員L・台帳 #414/#102・既定 false＝今と同じ）: 約束の番（reply:promise）の直後の返事が「ありがとう」だけの時は
 *   約束を待つお礼で窓が閉じている（#414 の掘りで36番中14番）。果たした AIX（72時間以内）の後の最初のお客様の返事で駅と結果を測り直す。果たさなければ left（promiseWait=not_fulfilled）
 */
export function guideTurnsOf(conv: string, msgs: ReadonlyArray<GMsg>, aix: ReadonlyArray<GAix>, decisions: ReadonlyArray<GDecision>, windowH = 48, opts: { promiseWait?: boolean; viewingWait?: boolean; burstAfter?: boolean; sgOnly?: boolean; firstMoveH?: number | null; sceneOf?: (fromIso: string, toIso: string) => string | null; handInviteWithAix?: boolean; fullTurns?: boolean } = {}): GuideTurn[] {
  // 2026-11-23 作業員L（作業員R の見つけ・台帳 #102・#414）: opts.sgOnly（既定 false＝今と同じ）の時は、cp から駅を取った判断を使わない
  //   （11/03 より前は sg が無く、cp の5段では駅の中で進んでも「止まった」に数えられる）。直前の判断が cp だけの番は数えない
  // 2026-11-23 作業員L（台帳 #102・統括役の頼み）: 返事の後の駅は「返事の始まりの後の最初の判断」で取っていた。お客様が続けて質問し同じ流れで
  //   次の段へ進んだ番（11/23 に読んだ c024b7: 確認の結果の後に質問が続き、その日のうちに申込へ）は、最初の判断の駅が古く「止まった」に見えた。
  //   opts.burstAfter（既定 false＝今と同じ）の時は、返事の束の後の次のこちらの通の直前の、一番新しい判断の駅で見る（無ければ今のまま）
  // 2026-12-31 #646: 一手の窓（渡さない＝既定 GUIDE_FIRST_MOVE_H・null＝窓なしの古い数え）
  const fmH: number | null = opts.firstMoveH === undefined ? GUIDE_FIRST_MOVE_H : opts.firstMoveH;
  const stageBefore = (iso: string, fromIso: string) => {
    const t = Date.parse(iso), t0 = Date.parse(fromIso);
    const d = [...ds].reverse().find((x) => { const xt = Date.parse(x.created_at); return xt <= t && xt >= t0; });
    return d ? nodeOfStage(d.stage) : null;
  };
  const afterOf = (replyStartIdx: number): RouteNodeId | null => {
    const first = stageAt(ms[replyStartIdx].created_at, true);
    if (!opts.burstAfter) return first;
    let j = replyStartIdx; while (j < ms.length && ms[j].sender === "customer") j++;
    // 束の後の次のこちらの通（無ければ最後のお客様の通の 30分後まで）
    const until = j < ms.length ? ms[j].created_at : new Date(Date.parse(ms[j - 1].created_at) + 30 * 60_000).toISOString();
    return stageBefore(until, ms[replyStartIdx].created_at) ?? first;
  };
  // 2026-11-22 作業員L（台帳 #102）: 内覧が決まった後（viewing_scheduled）に留まって返事が来る番は、内覧の日まで駅が進まないだけ＝止まりではない
  //   （「物件確認した の後に止まった」7番のうち3番がこれ）。opts.viewingWait（既定 false＝今と同じ）の時だけ engaged に数える
  // 2026-11-23 作業員L（台帳 #583 の照らし・82c4d3e8・統括役の決め）: お客様の聞き返し（質問）は、駅が提案中でなくても関わりが続いている形＝engaged
  //   （旧は提案中だけ。物件を送ってきた番の「見積はいつ頃ですか」が stuck に数えられていた）
  const keep = (before: RouteNodeId | null, after: RouteNodeId | null, reply: ReactionCat) =>
    reply === "question" || (!!opts.viewingWait && before === "viewing_scheduled" && after === "viewing_scheduled" && reply !== "silent");
  const ms = [...msgs].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const ds = [...decisions].filter((d) => d.stage && !(opts.sgOnly && d.from === "cp")).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const stageAt = (iso: string, after: boolean) => {
    const t = Date.parse(iso);
    const d = after ? ds.find((x) => Date.parse(x.created_at) >= t) : [...ds].reverse().find((x) => Date.parse(x.created_at) <= t);
    return d ? nodeOfStage(d.stage) : null;
  };
  const out: GuideTurn[] = [];
  const allW = !!(opts as { allWriters?: boolean }).allWriters, deviceOnly = !!(opts as { deviceOnly?: boolean }).deviceOnly;
  // 2026-12-25 作業員W2（台帳 #1682・統括役の決め1 12/25 2時「guideTurnsOf を fullTurnsOf に揃える（はい）」）: 番の候補（i＝番の最初のこちらの通・k＝番の終わり・
  //   束＝番の前のお客様の通・replyAt＝お客様の返事の始め／-1＝返事の前に自分の追客）。opts.fullTurns（既定 false＝今と同じ・ROUTE_PROGRESS_FULL_TURNS）の時は
  //   全部の記録の番（turn-segments の正本＝fullTurnsOf と同じ）: 最初の通が AIX の番・ほかのスタッフが先に返した並びで竹内さんが続けた番・追客の番も数える
  type Cand = { i: number; k: number; endAt: string | null; burstFrom: number; burstTo: number; replyAt: number; writer: string | null; writerSrc: string | null; joined?: TurnJoined; prevOursAt?: string | null };
  const cands: Cand[] = [];
  if (opts.fullTurns) {
    for (const sg of turnSegmentsOf(ms, { writer: allW ? "*" : "takeuchi" })) {
      const src = ms.slice(sg.start, sg.to).find((x) => x.staff_writer_source)?.staff_writer_source ?? null;
      if (deviceOnly && !DEVICE_WRITER_SOURCES.includes(String(src ?? ""))) continue;
      cands.push({ i: sg.start, k: sg.to, endAt: sg.endAt, burstFrom: sg.burstFrom, burstTo: sg.burstTo, replyAt: sg.last ? sg.nextCust : -1, writer: sg.writer, writerSrc: src, joined: sg.joined, prevOursAt: sg.prevOursAt });
    }
  } else {
    for (let i = 0; i < ms.length; i++) {
      const m = ms[i];
      // 2026-11-27 作業員A（#804・地図を全部の番に広げる）: opts.allWriters の時はスタッフ全員の番（既定 false＝竹内さんだけ・今と同じ）
      if (m.sender !== "staff" || m.is_aix_generated || (!allW && m.staff_writer !== "takeuchi")) continue;
      // 2026-12-02 作業員A（統括役の決め・L の調べ: 文の癖で「竹内さん」と付いた番に従業員の番が混ざる。直近8日の11件は端末で全部従業員）: deviceOnly の時は書き手が端末で決まった番だけ
      if (deviceOnly && !DEVICE_WRITER_SOURCES.includes(String(m.staff_writer_source ?? ""))) continue;
      // 番＝お客様の束の後の、竹内さんの最初の通（同じ番の続きの通は数えない）
      if (i > 0 && ms[i - 1].sender === "staff") continue;
      let j = i; while (j > 0 && ms[j - 1].sender === "customer") j--;
      if (j === i) continue;
      // この番のこちらの通（次のお客様の通まで）
      let k = i; while (k < ms.length && ms[k].sender !== "customer") k++;
      cands.push({ i, k, endAt: k < ms.length ? ms[k].created_at : null, burstFrom: j, burstTo: i, replyAt: k, writer: m.staff_writer ?? null, writerSrc: m.staff_writer_source ?? null });
    }
  }
  for (const c of cands) {
    const { i, k, endAt } = c;
    const m = ms[i];
    const full = !!opts.fullTurns;
    const prevCust = ms.slice(c.burstFrom, c.burstTo).map((x) => String(x.text ?? ""));
    const ours = ms.slice(i, k).filter((x) => !x.is_aix_generated).map((x) => String(x.text ?? ""));
    // 同じ間の AIX。全部の記録の番は fullTurnsOf と同じく、AIX の記録の時刻が通より少し前でも番に入れる（1秒）・AIX が2つなら早い方
    const inTurn = (a: GAix) => { const at = a.sent_at ?? a.created_at; return (full ? Date.parse(at) >= Date.parse(m.created_at) - 1000 : at >= m.created_at) && (!endAt || at < endAt); };
    // 2026-11-23 作業員A（R の代わり）: opts.firstMoveH（2026-12-31 #646 から既定 2時間・null で窓なし）の時は、番の一手の AIX を「竹内さんの通から firstMoveH 時間以内」に限る。
    //   それより後（次のお客様の通の前）の AIX は laterAix に分ける＝内覧の日の朝に時刻で送った当日のご挨拶を、何日も前のお礼の番の一手と数えない
    //   （申込までの地図の監査で、段取りの後のお礼 5番が「AIX【当日のご挨拶】」と数えられ、実物の最初の一手は5番とも手打ちの受けだけだった）
    const inFirst = (a: GAix) => fmH == null || Date.parse(a.sent_at ?? a.created_at) - Date.parse(m.created_at) <= fmH * 36e5;
    const aixHere = full ? aix.filter((a) => inTurn(a) && inFirst(a)).sort((x, y) => (x.sent_at ?? x.created_at).localeCompare(y.sent_at ?? y.created_at))[0] : aix.find((a) => inTurn(a) && inFirst(a));
    const laterAix = fmH == null ? undefined : aix.filter((a) => inTurn(a) && !inFirst(a)).sort((x, y) => (x.sent_at ?? x.created_at).localeCompare(y.sent_at ?? y.created_at))[0];
    //   返信の締めの型も、firstMoveH の時は窓の中の手打ちの通だけで見る（何日も後の手打ちの「ご案内」の文で誘いと数えない）
    const oursFirst = fmH == null ? ours : ms.slice(i, k).filter((x) => !x.is_aix_generated && Date.parse(x.created_at) - Date.parse(m.created_at) <= fmH * 36e5).map((x) => String(x.text ?? ""));
    // 全部の記録の番: AIX の通があるのに AIX の記録が無い番は aix:unknown（fullTurnsOf と同じ・手打ちの締めで数えない）。firstMoveH の時は窓の中の通だけ
    const anyAixMsg = full && ms.slice(i, k).some((x) => x.is_aix_generated && (fmH == null || Date.parse(x.created_at) - Date.parse(m.created_at) <= fmH * 36e5));
    const act = aixHere?.aix_type ? `aix:${aixHere.aix_type}` : anyAixMsg ? "aix:unknown" : `reply:${closeKindOf(oursFirst.join("\n"))}`;
    // 2026-12-09 作業員L2: AIX の番でも、AIX の後 30分以内・次のお客様の通より前の手打ちの誘いを一手に入れる（opts.handInviteWithAix・既定 false＝今と同じ）
    let handInvite: GuideTurn["handInvite"];
    if (opts.handInviteWithAix && (aixHere?.aix_type || anyAixMsg)) {
      const a0 = aixHere ? Date.parse(aixHere.sent_at ?? aixHere.created_at) : Date.parse(m.created_at);
      const aixMsgs = ms.slice(i, k).filter((x) => x.is_aix_generated).map((x) => ({ at: Date.parse(x.created_at), writer: x.staff_writer ?? null, aix: true }));
      handInvite = handInviteOf(ms.slice(i, k).filter((x) => !x.is_aix_generated && Date.parse(x.created_at) >= a0 && Date.parse(x.created_at) - a0 <= HAND_INVITE_AFTER_AIX_MS).map((x) => ({ text: String(x.text ?? ""), afterAix10: isAddonAfterAix({ at: Date.parse(x.created_at), writer: x.staff_writer ?? null, aix: false }, aixMsgs) })));
    }
    const before = stageAt(m.created_at, false);
    if (before && POST_APPLY.has(before)) continue; // 申込以降は外す
    if (opts.sgOnly && !before) continue; // sg の駅が無い番は数えない（cp の時代）
    // 返事: 全部の記録の番で、次が自分の追客の切れ（replyAt=-1）はお客様の返事が来ていない＝離れた（返事はその追客の番に数える）
    const reply: string[] = []; if (c.replyAt >= 0) for (let j = c.replyAt; j < ms.length && ms[j].sender === "customer"; j++) reply.push(String(ms[j].text ?? ""));
    const hours = c.replyAt >= 0 && endAt ? (Date.parse(endAt) - Date.parse(m.created_at)) / 36e5 : null;
    const replied = hours != null && hours <= windowH;
    const after = replied ? afterOf(c.replyAt) : before;
    const replyCat = replied ? classifyCustomerBurst(reply) : "silent";
    // 2026-11-21 作業員L（#414 の掘り・統括役の決め）: 物件提案中に送った物件へ質問が返る番は、駅が変わらなくても関わりが続いている形＝「止まった」と分ける（engaged）
    const outcome: Outcome = !replied ? "left" : idx(after) > idx(before) ? "advanced" : idx(after) < idx(before) && idx(after) >= 0 ? "back"
      : keep(before, after, replyCat) ? "engaged" : "stuck";
    // 2026-11-23 作業員L（#583 の照らし・統括役の決め）: お客様が物件を送ってきた番は、見張りの scene_key（持ち込み物件・property_check_result）を先に見て駅を「物件を送ってきた」に
    //   （旧は判断の sg=searching から pickup と読み、物件の募集状況と見積の確認の番が探す番に混ざった）。呼ぶ側が sceneOf を渡さない時は今まで通り before
    //   見るのは送信の前 30分のお客様の通だけ（82c4d3e8: お客様の束が前日の質問から続いていて、前日の見張りの番「返信:質問」を拾っていた）
    const recentFrom = Date.parse(m.created_at) - BROUGHT_RECENT_MS;
    //   全部の記録の番（従業員の後に続けた・追客）は番の前のお客様の束（burstTo の前）から見る（旧の番は burstTo＝i なので同じ）
    let ri = c.burstTo; while (ri > 0 && ms[ri - 1].sender === "customer" && Date.parse(ms[ri - 1].created_at) >= recentFrom) ri--;
    const recentCust = ms.slice(ri, c.burstTo).map((x) => String(x.text ?? ""));
    const sceneKey = opts.sceneOf && ri < c.burstTo ? opts.sceneOf(ms[ri].created_at, m.created_at) : null;
    //   見張りの番が無い番（82c4d3e8 の 11/22 05:26: 見張りの番は次のお客様の通から始まっていた）は、お客様の通の物件の画面の見出し・物件サイトの URL で読む
    const station = (sceneKey && BROUGHT_SCENE_RE.test(sceneKey)) || (!sceneKey && BROUGHT_TEXT_RE.test(recentCust.join("\n"))) ? "brought_property" : before;
    const row: GuideTurn = { conv, at: m.created_at, writer: c.writer, writerSrc: c.writerSrc, act, actKind: full ? (act.startsWith("aix:") ? "aix" : "reply") : aixHere ? "aix" : "reply", before, after, station, mood: classifyCustomerBurst(prevCust), reply: replyCat, hours: hours == null ? null : Math.round(hours * 10) / 10, outcome, ...(handInvite ? { handInvite } : {}),
      ...(c.joined ? { joined: c.joined, ...(c.prevOursAt ? { prevOursAt: c.prevOursAt } : {}) } : {}) };
    if (laterAix?.aix_type) { row.laterAix = laterAix.aix_type; row.laterAixH = Math.round((Date.parse(laterAix.sent_at ?? laterAix.created_at) - Date.parse(m.created_at)) / 36e5 * 10) / 10; }
    if (opts.promiseWait && act === "reply:promise" && replied && replyCat === "thanks") {
      const t0 = Date.parse(m.created_at);
      const ful = aix.map((a) => ({ type: a.aix_type ?? "", at: a.sent_at ?? a.created_at })).filter((a) => FULFIL_AIX.test(a.type) && Date.parse(a.at) > t0 && Date.parse(a.at) - t0 <= PROMISE_FULFIL_H * 36e5).sort((a, b) => a.at.localeCompare(b.at))[0];
      if (!ful) { row.promiseWait = "not_fulfilled"; row.outcome = "left"; }
      else {
        row.promiseWait = "fulfilled"; row.fulfilH = Math.round((Date.parse(ful.at) - t0) / 36e5 * 10) / 10; row.fulfilType = ful.type;
        const nx = ms.find((x) => x.sender === "customer" && x.created_at > ful.at);
        const h2 = nx ? (Date.parse(nx.created_at) - Date.parse(ful.at)) / 36e5 : null;
        if (!nx || h2 == null || h2 > windowH) { row.outcome = "left"; row.reply = "silent"; }
        else {
          const burst: string[] = []; for (let j = ms.indexOf(nx); j < ms.length && ms[j].sender === "customer"; j++) burst.push(String(ms[j].text ?? ""));
          const a2 = afterOf(ms.indexOf(nx)), r2 = classifyCustomerBurst(burst);
          row.after = a2; row.reply = r2;
          row.outcome = idx(a2) > idx(before) ? "advanced" : idx(a2) < idx(before) && idx(a2) >= 0 ? "back" : keep(before, a2, r2) ? "engaged" : "stuck";
        }
      }
    }
    out.push(row);
  }
  return out;
}

export const FEW = 5;
export type Cell = { n: number; advanced: number; engaged: number; stuck: number; back: number; left: number; few: boolean };
const cell = (): Cell => ({ n: 0, advanced: 0, engaged: 0, stuck: 0, back: 0, left: 0, few: true });
/** ② 型の表: 駅 × 一手 × 返事の前の気持ちの型 → 結果の数（数の少ない組は few） */
export function guideTable(turns: ReadonlyArray<GuideTurn>): Map<string, Cell> {
  const m = new Map<string, Cell>();
  for (const t of turns) {
    const st = t.station ?? t.before;
    for (const key of [`${st ?? "?"}|${t.act}|*`, `${st ?? "?"}|${t.act}|${t.mood}`]) {
      const c = m.get(key) ?? cell(); c.n++; c[t.outcome]++; c.few = c.n < FEW; m.set(key, c);
    }
  }
  return m;
}
/** ③ 先読みの数え表: 一手 → 次の返事の型の数 */
export function reactionTable(turns: ReadonlyArray<GuideTurn>): Map<string, Record<string, number>> {
  const m = new Map<string, Record<string, number>>();
  for (const t of turns) { const r = m.get(t.act) ?? {}; r[t.reply] = (r[t.reply] ?? 0) + 1; m.set(t.act, r); }
  return m;
}
