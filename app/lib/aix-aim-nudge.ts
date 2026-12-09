// app/lib/aix-aim-nudge.ts — AIX の2通目の締めに、ブレインの狙い（申込までの地図の駅・逆算の この先）から内覧か申込への一言を1つだけ添える（純関数・DB/LLM なし）
//
// 2026-12-09 作業員L2（台帳 #796・竹内さんが AIX の提案 87e7dba6 を採用・930c3a63 と同じ線）。
//   言い回しは竹内さん本人が AIX の2通目にそのまま書いた型だけ（60日の本人の送信で数えた）:
//     内覧「お気に召されたお部屋ご都合よろしいお日にちにご案内させて頂きます！！」（約40行で一番多い）
//     申込「お気に召されましたらお申込しお部屋抑えさせて頂きます！！」（2〜3行）
//   見積は本人が AIX の2通目に書いた誘いの型が無い（「御見積書同封させて頂きました」の事実だけ）→ 統括役の決め（12/09）で入れない。狙いが見積の時は添えない。
//   決める所: 狙い（地図の駅 → route-backplan.aheadOf の この先）→ 一言の種類。決まらない時は添えない。
//   添えない場面: 申込以降（applying・won・apply_prep）／分かれ道が断り・保留・検討・すぐ来られない・他社で内覧・番手待ち／
//     お客様の今の連投が断り・保留／同じ誘い（内覧の案内・申込で抑える）が本文に既にある／締めの行（ご査収・お気軽に）が無い文（物件の資料だけの通）。
//   ③ 竹内さん本人の文に当てた（scripts/audit-aix-aim-nudge.ts・60日・締めの行がある 122通）: 狙いだけで決めると、竹内さんが入れた番の同じ向きは 47/62 だが、
//     入れなかった番 60 のうち 45 に添えてしまう（ピックアップ・提案中の送信で竹内さんが誘うのは約半分・狙いの駅では分かれない）。
//     分かれ目は**その会話で前に送った2通目に誘いがあったか**（前に誘った 22/25 が誘う・前に誘わなかった 3/26・初めての送信は 27/54 で五分）
//     ＝お客様ごとの書き方を続けている。→ 前の2通目に同じ誘いがあった時だけ添える（初めて・前に無い時は決まらない＝添えない）。
//   既定 off（AIX_BRAIN_AIM_NUDGE・段の表で読む）。足すだけ（本文は消さない）。置く所は締めの行の前（竹内さんの並び: 誘い → ご査収）。
// 実物での照らし: scripts/audit-aix-aim-nudge.ts（竹内さん本人の AIX の文に当てる）
import { aheadOf } from "./route-backplan";
import type { RouteNodeId } from "./apply-route-map";
import { stagedOn, STAGE_OFF } from "./switch-stage";

export type AimNudgeKind = "viewing" | "apply";
export const AIM_NUDGE_LINE: Record<AimNudgeKind, string> = {
  viewing: "お気に召されたお部屋ご都合よろしいお日にちにご案内させて頂きます！！",
  apply: "お気に召されましたらお申込しお部屋抑えさせて頂きます！！",
};

export const aixBrainAimNudgeOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) =>
  stagedOn("AIX_BRAIN_AIM_NUDGE", env, STAGE_OFF);

/** 本文に既にある誘い（内覧の案内・申込で抑える） */
export const HAS_VIEWING_INVITE_RE = /ご案内(?:させ|致し|いたし|可能|出来|でき)|ご内覧(?:頂|いただ|可能)|内覧(?:可能|頂|いただ|のご案内)/;
export const HAS_APPLY_PUSH_RE = /お申し?込み?(?:し|して|頂き|いただき|頂けれ|いただけれ)[^\n]{0,8}(?:お部屋)?(?:を)?抑え|お申し?込み?し審査/;
/** 締めの行（竹内さんの2通目の最後の行） */
const CLOSING_LINE_RE = /^[^\n]*(?:ご査収ください|お気軽にお申し付けください|お気軽にご連絡ください)[^\n]*$/m;
/** お客様の断り・保留（今の連投） */
export const DECLINE_OR_HOLD_RE = /見送|やめ(?:て|ます|とき|まし)|今回は(?:大丈夫|結構|遠慮|見送)|一旦|いったん|保留|検討(?:します|させ|中|して)|考え(?:ます|させ|てみ)|また(?:ご?連絡)|他(?:社|の(?:不動産|会社))で決め|決まりました/;
const POST_APPLY_NODES: ReadonlySet<string> = new Set(["applying", "won", "apply_prep"]);
const HOLD_BRANCHES: ReadonlySet<string> = new Set(["declined", "postponed", "considering", "cannot_come_soon", "other_agent_viewing", "rank_waiting"]);

export type AimNudgeInput = {
  /** ブレインの地図の駅（meta.apply_route.node） */ node: string | null | undefined;
  /** 開いている分かれ道（meta.apply_route.branch） */ branch?: string | null;
  /** お客様の今の連投（未返信） */ customerTurnText?: string | null;
  /** 2通目の本文 */ body: string;
  /** 内覧の日時が決まっている（customer-state の upcomingViewing 等）。駅が viewing_scheduled でなくても */ viewingScheduled?: boolean;
  /** この会話で前に送った AIX の2通目（締めの行がある通）の誘い。null＝前の2通目が無い。prevSecondInviteOf で作る */ prevInvite?: AimNudgeKind | "none" | null;
  /** 送る時刻（初めての2通目の深夜の外し・既定 Date.now()） */ nowMs?: number;
  /** 送る物件が内覧の対象外の地域（大阪府の外・尼崎と三ノ宮は除く。company-facts.outOfAreaInTexts） */ outOfArea?: boolean;
};
export type AimNudge = { kind: AimNudgeKind | null; reason: string; ahead: string[] };

/** 狙い → 一言の種類（決まらない時は kind=null）。本文に既にあるかは見ない＝竹内さんの文に当てて「同じ向きを選べたか」を数えるため（足すかは applyAimNudge） */
export function resolveAimNudgeKind(x: Omit<AimNudgeInput, "body">): AimNudge {
  const node = (x.node ?? "").trim();
  if (!node) return { kind: null, reason: "no_aim", ahead: [] };
  if (POST_APPLY_NODES.has(node)) return { kind: null, reason: "post_apply", ahead: [] };
  if (x.branch && HOLD_BRANCHES.has(x.branch)) return { kind: null, reason: `hold_branch:${x.branch}`, ahead: [] };
  if (x.customerTurnText && DECLINE_OR_HOLD_RE.test(x.customerTurnText)) return { kind: null, reason: "customer_decline_or_hold", ahead: [] };
  // 内覧の日時が決まっている・内覧済み → 次は申込（内覧の誘いは要らない）
  if (node === "viewed") return { kind: "apply", reason: "viewed_next_apply", ahead: ["apply_prep"] };
  if (node === "viewing_scheduled" || x.viewingScheduled) return { kind: null, reason: "viewing_already_scheduled", ahead: [] };
  let ahead: RouteNodeId[];
  try { ahead = aheadOf(node as RouteNodeId, "内覧あり"); } catch { return { kind: null, reason: "unknown_node", ahead: [] }; }
  // この先の最初の石が見積の時は添えない（統括役の決め 12/09: 見積の型が無い）。ただし地図で見積を飛ばすのが太い道（ピックアップ・提案中）は内覧の石を見る
  for (const n of ahead) {
    if (n === "viewing_arrange" || n === "viewing_scheduled") return { kind: "viewing", reason: `ahead:${n}`, ahead };
    if (n === "apply_prep") return { kind: "apply", reason: "ahead:apply_prep", ahead };
    if (n === "estimate") {
      if (node === "pickup" || node === "proposing" || node === "interested") continue; // 送った物件の中から選ぶ番＝見積の次の内覧まで見る
      return { kind: null, reason: "aim_estimate", ahead };
    }
  }
  return { kind: null, reason: "no_viewing_or_apply_ahead", ahead };
}

/** 2通目に一言を足す（足さない時は同じ文）。締めの行の前に置く */
export function applyAimNudge(x: AimNudgeInput): { text: string; added: AimNudgeKind | null; reason: string } {
  const r = resolveAimNudgeKind(x);
  if (!r.kind) return { text: x.body, added: null, reason: r.reason };
  if (HAS_VIEWING_INVITE_RE.test(x.body) || HAS_APPLY_PUSH_RE.test(x.body)) return { text: x.body, added: null, reason: "already_has_invite" };
  if (x.prevInvite == null) {
    // 2026-12-09 統括役の決め（87e7dba6 の読み直し）: 初めての2通目は内覧の一言だけ。深夜（JST 22〜8時）と府外（内覧の対象外の地域）は外す・申込は添えない
    //   竹内さん本人の初めての2通目 56 に当てて 同じ 40/48・誤り 4/56（手打ちの誘いも正解に入れた数え・scripts/audit-aix-aim-nudge-hand.ts --rule=v2）。
    //   申込の4件は、送った後に竹内さんが1部屋を手打ちで選び出して勧めた番＝2通目を作る時点の材料では決まらない
    if (r.kind !== "viewing") return { text: x.body, added: null, reason: "first_not_viewing" };
    const h = (new Date(x.nowMs ?? Date.now()).getUTCHours() + 9) % 24;
    if (h >= 22 || h < 8) return { text: x.body, added: null, reason: "first_late_night" };
    if (x.outOfArea) return { text: x.body, added: null, reason: "first_out_of_area" };
    const m0 = CLOSING_LINE_RE.exec(x.body);
    if (!m0) return { text: x.body, added: null, reason: "no_closing_line" };
    return { text: x.body.slice(0, m0.index) + AIM_NUDGE_LINE.viewing + "\n" + x.body.slice(m0.index), added: "viewing", reason: `first:${r.reason}` };
  }
  if (x.prevInvite !== r.kind) return { text: x.body, added: null, reason: `prev_style:${x.prevInvite}` };
  const m = CLOSING_LINE_RE.exec(x.body);
  if (!m) return { text: x.body, added: null, reason: "no_closing_line" };
  const line = AIM_NUDGE_LINE[r.kind];
  return { text: x.body.slice(0, m.index) + line + "\n" + x.body.slice(m.index), added: r.kind, reason: r.reason };
}

/** 前の2通目の誘い（新しい順のこちらの AIX の通から、締めの行がある最初の1通を見る）。無ければ null */
export function prevSecondInviteOf(staffAixTextsNewestFirst: ReadonlyArray<string | null | undefined>): AimNudgeKind | "none" | null {
  for (const t of staffAixTextsNewestFirst) {
    const s = t ?? "";
    if (!CLOSING_LINE_RE.test(s)) continue;
    return HAS_APPLY_PUSH_RE.test(s) ? "apply" : HAS_VIEWING_INVITE_RE.test(s) ? "viewing" : "none";
  }
  return null;
}

/** 1通の誘いの種類。手打ちの通は「お気に召／ご都合よろしい／お申込し」の行だけを誘いと見る（「退去予定のため〇月以降ご内覧可能」のお知らせを誘いと数えない） */
const HAND_INVITE_LINE_RE = /お気に召|ご都合よろしい|お申し?込み?し/;
export function inviteKindOfText(text: string | null | undefined, opts?: { strictLine?: boolean }): AimNudgeKind | null {
  const s = text ?? "";
  if (!opts?.strictLine) return HAS_APPLY_PUSH_RE.test(s) ? "apply" : HAS_VIEWING_INVITE_RE.test(s) ? "viewing" : null;
  let viewing = false;
  for (const line of s.split("\n")) {
    if (!HAND_INVITE_LINE_RE.test(line)) continue;
    if (HAS_APPLY_PUSH_RE.test(line)) return "apply";
    if (HAS_VIEWING_INVITE_RE.test(line)) viewing = true;
  }
  return viewing ? "viewing" : null;
}

import { isAckOnlyTurn } from "./ack-topic-scope";

/** 添えない AIX の型（数えた範囲の外: 見積書・聞き取り・申込の案内・集合場所。見積書の2通目は竹内さんの誘い 53/89・申込 28 で別に数える） */
export const AIM_NUDGE_SKIP_ACTIONS: ReadonlySet<string> = new Set(["estimate_sheet", "condition_hearing", "application_push", "meeting_place"]);

export type NudgeMsg = { sender: string; text?: string | null; isAix?: boolean; atMs?: number | null };
/** 手打ちの誘いを AIX の2通目の続きと見る間（送った後30分以内・間にお客様の発言なし） */
export const HAND_INVITE_WINDOW_MS = 30 * 60e3;

/**
 * 前の2通目の誘い（会話の通を古い順で渡す）。2026-12-09 作業員L2（87e7dba6 の読み直し）:
 * 竹内さんは AIX の2通目に誘いを入れず、1〜26分後に手打ちの別の通で誘う事が多い（初めての2通目で誘いなしと数えた 35 のうち 24）。
 * AIX の通の中だけを見ると「前に誘っていない」と読み違えるので、締めの行がある最後の AIX の通の後、お客様の発言が来るまで（お礼だけの通は挟まってよい）・30分以内のこちらの手打ちの通も見る。
 * 無ければ null（前の2通目が無い）。
 */
export function prevSecondInviteFromMessages(msgsOldestFirst: ReadonlyArray<NudgeMsg>, opts?: { excludeText?: string | null }): AimNudgeKind | "none" | null {
  const isStaff = (m: NudgeMsg) => m.sender !== "customer";
  let j = -1;
  for (let i = msgsOldestFirst.length - 1; i >= 0; i--) {
    const m = msgsOldestFirst[i];
    if (!isStaff(m) || !m.isAix) continue;
    if (opts?.excludeText != null && m.text === opts.excludeText) continue;
    if (CLOSING_LINE_RE.test(m.text ?? "")) { j = i; break; }
  }
  if (j < 0) return null;
  const own = inviteKindOfText(msgsOldestFirst[j].text);
  if (own) return own;
  const t0 = msgsOldestFirst[j].atMs ?? null;
  for (let k = j + 1; k < msgsOldestFirst.length; k++) {
    const m = msgsOldestFirst[k];
    // 12/09 統括役の決め（dfca2838 10/29）: 間がお客様のお礼だけの通（ありがとうございます 等・質問や条件なし）なら挟まってよい
    if (!isStaff(m)) { if (isAckOnlyTurn(m.text)) continue; break; }
    if (m.isAix) continue;
    if (t0 != null && m.atMs != null && m.atMs - t0 > HAND_INVITE_WINDOW_MS) break;
    const kind = inviteKindOfText(m.text, { strictLine: true });
    if (kind) return kind;
  }
  return "none";
}
