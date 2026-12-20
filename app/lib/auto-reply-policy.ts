// app/lib/auto-reply-policy.ts
// 「自動」に切り替えたお客様だけ、セットされた下書きをそのまま自動で送る時の決まり（純関数・DB 依存なし）。
//
// 2026-09-18 竹内「自動ボタンをつける。デフォルトは自動ではない。自動ボタンに切り替えたお客さんは
//   AIX以外自動で返信されるようにする（時間は9:00〜21:00の間）。返信時間はランダム（3分〜21分）。
//   長文は10分以上あける。また10分とか分かりやすい時間差はあまり使わない。できれば奇数。
//   AIXで送信する際はスタッフがAIXから送信する。自動ボタンにする際は最終確認をいれる。
//   自動モードにしていないお客さんは絶対に勝手に自動モードにしない」
//   「今セットされる返信を自動返信として送る形」＝ conversations.ai_draft をそのまま送る。
//
// 【安全の考え方】この仕組みは**本物のお客様に自動で送る**ので、迷ったら送らない（fail-closed）。
//   送ってよい条件を全部満たした時だけ true を返し、1つでも欠けたら理由付きで false。
import { jstParts } from "./jst-date";
import { findStaffOnlyFact, findUngroundedAmount, findUngroundedAgeRange } from "./staff-confirm-facts";
import { firstUngroundedAixContent } from "./aix-content-gate";
import { STAFF_PICKUP_DECL_RE, STAFF_CONFIRM_DECL_RE, STAFF_ESTIMATE_DECL_RE } from "./reply-context";
import { findExtraApplyDocs } from "./apply-docs-guard";
import { findViewingDateReask } from "./viewing-reask";
import { MEETING_PROMISE_RE } from "./meeting-promise";
import { budgetSentenceKept } from "./rent-question";
import { findUngroundedFacts, groundingKinds } from "./draft-fact-grounding";
import { stageOn, type RolloutOverride } from "./rollout";

/** 送ってよい時間帯（JST）。この外では1通も送らない */
export const AUTO_REPLY_WINDOW = { startHour: 9, endHour: 21 } as const;

/**
 * 長文の線。実データ（90日・スタッフ実送信5,923通）で中央値103字・75%が140字・90%が228字。
 * 上位25%にあたる150字以上を「長文」とする（＝読むのに時間がかかる文）。
 */
export const LONG_TEXT_CHARS = 150;

/**
 * 待ち時間の候補（分）。竹内さんの指定:
 *   ・3分〜21分
 *   ・「10分」のような分かりやすい時間差は使わない → 5・10・15・20 を外す
 *   ・できれば奇数 → 全部奇数
 */
export const DELAY_CHOICES: readonly number[] = [3, 7, 9, 11, 13, 17, 19, 21];

/** 長文は10分以上あける（上の候補のうち11分以上） */
export const LONG_DELAY_CHOICES: readonly number[] = [11, 13, 17, 19, 21];

/** 文字数（空白を除く） */
export function visibleLength(text: string | null | undefined): number {
  return (text ?? "").replace(/\s/g, "").length;
}

/** その時刻が送ってよい時間帯か（JST） */
export function isWithinAutoWindow(iso: string): boolean {
  const p = jstParts(iso);
  if (!Number.isFinite(p.y)) return false;
  return p.hour >= AUTO_REPLY_WINDOW.startHour && p.hour < AUTO_REPLY_WINDOW.endHour;
}

/** 文字列から決まった数を作る（同じ会話・同じメッセージなら毎回同じ待ち時間＝cron が何度回っても予約が動かない） */
function seedOf(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 待ち時間（分）を選ぶ。長文なら10分以上の候補から。
 * seedKey は「会話ID＋お客様の発言時刻」を渡す（同じ場面なら何度計算しても同じ値）。
 */
export function pickDelayMinutes(text: string | null | undefined, seedKey: string): number {
  const pool = visibleLength(text) >= LONG_TEXT_CHARS ? LONG_DELAY_CHOICES : DELAY_CHOICES;
  return pool[seedOf(seedKey) % pool.length];
}

/** JST の年月日時分から ISO を作る */
function jstIso(y: number, m: number, d: number, hour: number, minute: number): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return new Date(`${y}-${p(m)}-${p(d)}T${p(hour)}:${p(minute)}:00+09:00`).toISOString();
}

/**
 * 実際に送る時刻を決める。
 *   お客様の発言時刻 ＋ 待ち時間。ただしその時刻が 9:00〜21:00 の外なら送らずにずらす:
 *     ・朝9時より前  → その日の 9時台（待ち時間と同じ奇数分）
 *     ・21時以降     → 翌日の 9時台
 *   下書きができるのが遅れて、もう待ち時間を過ぎている時は「今から少しだけ待って」送る。
 */
export function resolveAutoSendAt(o: {
  /** お客様の発言時刻 */
  customerMsgAt: string;
  /** 送る本文（長さで待ち時間が変わる） */
  draft: string;
  /** 今 */
  nowIso: string;
  /** 同じ場面で毎回同じ待ち時間にするための鍵（会話ID など） */
  seedKey: string;
}): { sendAt: string; delayMinutes: number; shifted: "none" | "morning" | "next_morning" } {
  const delay = pickDelayMinutes(o.draft, `${o.seedKey}|${o.customerMsgAt}`);
  const base = Date.parse(o.customerMsgAt);
  const nowMs = Date.parse(o.nowIso);
  // 下書きが遅れた時も「待ち時間より前」には送らない
  let target = Math.max(Number.isFinite(base) ? base + delay * 60_000 : nowMs + delay * 60_000, nowMs);
  let iso = new Date(target).toISOString();
  if (isWithinAutoWindow(iso)) return { sendAt: iso, delayMinutes: delay, shifted: "none" };

  const p = jstParts(iso);
  if (p.hour < AUTO_REPLY_WINDOW.startHour) {
    return { sendAt: jstIso(p.y, p.m, p.d, AUTO_REPLY_WINDOW.startHour, delay), delayMinutes: delay, shifted: "morning" };
  }
  // 21時以降 → 翌日の朝
  const next = new Date(Date.UTC(p.y, p.m - 1, p.d) + 86_400_000);
  return {
    sendAt: jstIso(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), AUTO_REPLY_WINDOW.startHour, delay),
    delayMinutes: delay,
    shifted: "next_morning",
  };
}

/** 自動送信を止める状態（申込以降は人が対応する） */
export const AUTO_REPLY_SKIP_STATUSES: ReadonlySet<string> = new Set([
  "applying", "application", "screening", "approved", "contract", "closed_won", "closed_lost", "lost",
]);

/** 下書きが本文として使えない印（社内用の合図・作りかけ） */
// 2026-09-21 竹内「完全にしまってたら返信しなくて大丈夫」: [返信不要] も本文ではない印
const SENTINEL_RE = /\[AIX誘導中\]|\[返信不要\]|__SHOWN__|<<<|>>>/;

export type AutoReplyInput = {
  /** 会話が「自動」に切り替えられているか（NULL/false は自動ではない） */
  autoSendEnabled: boolean | null | undefined;
  /** 最後の発言者 */
  lastSender: string | null | undefined;
  /** ブレインの返信モード。'aix' なら AIX なのでスタッフが送る */
  replyMode: string | null | undefined;
  /** ブレインが AIX を指しているか（action があれば AIX 待ち） */
  suggestedAixAction: string | null | undefined;
  /** 送る本文（セットされている下書き） */
  draft: string | null | undefined;
  /** 最終チェックで止められているか */
  draftHasBlock: boolean;
  /** 2026-11-12 作業員20（台帳 auto-gate:passes-without-final-check）: 最終チェックを3パス完走した証拠があるか（auto-gate-final-check.finalCheckStateOf）。
   *  "ok" 以外は送らない。呼び出し側が出さない（undefined）時は見ない＝今までの関所のまま（AUTO_GATE_FINAL_CHECK=off で呼び出し側が出さなくなる） */
  finalCheckState?: "ok" | "missing" | "incomplete" | "stale";
  /** 2026-10-21 自信の気づき（draft-confidence.ts）: 下書きの自信が低い（DRAFT_CONFIDENCE=on の時だけ呼び出し側が立てる）。立っていたら送らない＝人に残す */
  draftConfidenceLow?: boolean;
  /** 会話のステータス */
  status: string | null | undefined;
  /** 同じ会話に未送信の予約が既にあるか */
  hasPendingScheduled: boolean;
  /** 2026-10-02 ⑫: この会話の直近の通・登録の家賃（金額の根拠）。下書きに会話に無い金額があれば送らない（無ければ判定しない） */
  groundText?: string | null;
  /** 2026-10-02 ⑫ 17巡: ブレインが「2段の場面（約束の返信）」にした時の種類（suggested_aix_meta.two_stage）。無ければ判定しない */
  twoStageKind?: string | null;
  /** 2026-10-02 ⑫: ブレインが受けた予算の中の目安の文（meta.rent_market.budgetSentence）。あれば要の語が下書きに残っているかを見る */
  rentBudgetSentence?: string | null;
  /** 2026-11-27 作業員A（#812）: 見張りと同じ場面のキー（"返信:条件提示" 等・line-watch-turn の watchSceneFromTpo／watchSceneFromCustomer）。AUTO_GATE_SCENE_ALLOW・AUTO_GATE_POSTAPPLY_SCENE の時だけ使う */
  sceneKey?: string | null;
  /** 2026-12-11 作業員D（統括役: 関所3本を段の表で読む）: 段の表（rollout_overrides）。呼ぶ側が1回読んで渡す。渡さない呼び方は今まで通り env だけ */
  gateOverrides?: ReadonlyArray<RolloutOverride>;
  /** 同じく: 会話 id（段の yuma・pct のため・無ければ all／off だけ効く） */
  conversationId?: string | null;
};

/** 2段の場面の下書きに約束（ピックアップ・確認・御見積書の宣言）が入っているか。行動台帳が promised と読むのと同じ式（reply-context） */
export function hasTwoStagePromise(draft: string): boolean {
  return STAFF_PICKUP_DECL_RE.test(draft) || STAFF_CONFIRM_DECL_RE.test(draft) || STAFF_ESTIMATE_DECL_RE.test(draft);
}

export type AutoReplyVerdict = { ok: boolean; reason: string };

/**
 * この会話の下書きを自動で送ってよいか。
 * **1つでも欠けたら送らない**（迷ったら人に残す）。理由はログに出して後から追えるようにする。
 */
/** 2026-11-27 作業員A（#812）: 関所の穴を塞ぐ3つ（どれも既定 off・段階で読む）。場面の許しは AUTO_GATE_SCENE_ALLOW_LIST（"、"か","区切りの場面のキー）に無い場面を止める＝影で AIX の番が0だった場面だけを入れる */
//   2026-12-11 作業員D（統括役: 段の表は all なのに stageOn に空の表 [] を渡していた＝表が届かず env だけで off だった）: 段の表と会話 id を受け取って読む。
//   渡さない呼び方（試験・影の関所 shadow-auto-gate）は今まで通り env だけ。自動送信の cron（auto-reply-dispatch）は1回読んだ表を渡す
export function gateSceneStops(o: { sceneKey: string | null; finalCheckState?: string }, env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}, overrides: ReadonlyArray<RolloutOverride> = [], conversationId: string | null = null): string | null {
  if (stageOn("AUTO_GATE_POSTAPPLY_SCENE", conversationId, env, overrides) && /^対象外:申込以降/.test(o.sceneKey ?? "")) return "post_apply_scene";
  if (stageOn("AUTO_GATE_SCENE_ALLOW", conversationId, env, overrides)) {
    const allow = new Set(String(env.AUTO_GATE_SCENE_ALLOW_LIST ?? "").split(/[,、]/).map((x) => x.trim()).filter(Boolean));
    if (!o.sceneKey || !allow.has(o.sceneKey)) return "scene_not_allowed";
  }
  if (stageOn("AUTO_GATE_REQUIRE_FC_STATE", conversationId, env, overrides) && o.finalCheckState == null) return "final_check_unknown";
  return null;
}

export function canAutoReply(i: AutoReplyInput): AutoReplyVerdict {
  // ① 切り替えていない会話は絶対に送らない（NULL も false 扱い＝勝手に自動にしない）
  if (i.autoSendEnabled !== true) return { ok: false, reason: "auto_off" };
  // ② お客様の番でなければ送らない
  if (i.lastSender !== "customer") return { ok: false, reason: "not_customer_turn" };
  // ③ AIX が要る場面はスタッフが AIX から送る（竹内さん指定）
  if (i.replyMode === "aix") return { ok: false, reason: "aix_mode" };
  if (i.suggestedAixAction) return { ok: false, reason: "aix_suggested" };
  // ④ 申込以降は人が対応する
  const st = (i.status ?? "").trim();
  if (st && AUTO_REPLY_SKIP_STATUSES.has(st)) return { ok: false, reason: `status:${st}` };
  // ④-2 2026-11-27 作業員A（#812・竹内さんの決定 11/12 KB 2cd3c1c1 ①「関所の穴を塞ぐ」・どれも既定 off＝自動送信を on にする前の必須の条件として台帳に）:
  //   影の自動返信の数え（30日）で、関所を通る番の 26% はスタッフが AIX を押した番（返信か AIX かの外れ）・5番は場面が申込以降なのに status がまだ申込以降でない番だった
  {
    const g = gateSceneStops({ sceneKey: i.sceneKey ?? null, finalCheckState: i.finalCheckState }, undefined, i.gateOverrides ?? [], i.conversationId ?? null);
    if (g) return { ok: false, reason: g };
  }
  // ⑤ 送れる本文があるか
  const draft = (i.draft ?? "").trim();
  if (!draft) return { ok: false, reason: "no_draft" };
  if (SENTINEL_RE.test(draft)) return { ok: false, reason: "sentinel_draft" };
  if (visibleLength(draft) < 10) return { ok: false, reason: "draft_too_short" };
  // ⑥ 最終チェックで止められている文は送らない
  if (i.draftHasBlock) return { ok: false, reason: "final_check_block" };
  // ⑥-1a 2026-11-12 作業員20: 最終チェックを完走した証拠が無い下書き（結果なし・3パス未完走）は「block 0」でも送らない（迷ったら人に残す）
  if (i.finalCheckState && i.finalCheckState !== "ok") return { ok: false, reason: `final_check_${i.finalCheckState}` };
  // ⑥-1b 2026-10-21 自信の気づき（設計知見 a5838a0b）: 自信が低い下書きは人に残す（送る側には倒さない・低くない事は送ってよい理由にはならない）
  if (i.draftConfidenceLow === true) return { ok: false, reason: "low_confidence" };
  // ⑥-2 2026-10-02 竹内さんの決定「スタッフの確認が要る物は AIX で止める」: 空き状況・初期費用の金額・待ち合わせの住所・内覧の確定日時を
  //   言い切っている下書きは自動で送らない（スタッフが確かめてから送る）。本文は変えない＝人に残すだけ（staff-confirm-facts.ts）
  const staffFact = findStaffOnlyFact(draft);
  if (staffFact) return { ok: false, reason: `staff_only_fact:${staffFact.kind}` };
  // ⑥-2b 2026-10-08 竹内さん「AIX の事が分かっていたら止められるのでは？」: AIX の全ボタン×ピッカー（aix-catalog の staffOnly）を物差しに、
  //   どれかの AIX が送るべき中身（割引額・還元額・フリーレント・審査の結果・探した結果 等も）の言い切りで、会話・資料に無い物は自動で送らない（本文は変えない・aix-content-gate.ts・AIX_CONTENT_GATE=off）
  const aixContent = firstUngroundedAixContent(draft, i.groundText ?? "");
  if (aixContent) return { ok: false, reason: `aix_content:${aixContent.catalogKey}` };
  // ⑥-3 2026-10-02 ⑫ 11巡目: 会話に無い金額（相場・家賃帯・物件の金額）の言い切りは自動で送らない（本文は変えない）。
  //   AI の下書き 120日 920件で当たり 26・うちスタッフが金額を変えた/消した 23（scripts/audit-ungrounded-amount.ts）
  const ungrounded = findUngroundedAmount(draft, i.groundText);
  if (ungrounded) return { ok: false, reason: "staff_only_fact:ungrounded_amount" };
  // ⑥-3b 2026-10-02 ⑫ 21巡: 会話に無い築年数の幅（「築年数は古め（15〜25年程）」）も自動で送らない
  if (findUngroundedAgeRange(draft, i.groundText ?? "")) return { ok: false, reason: "staff_only_fact:ungrounded_age" };
  // ⑥-3c 2026-10-09 竹内「書いた後に事実と1つずつ照らして見直す」: 下書きの日付・時刻・号室・物件名で、材料（会話・送った資料・AIX の記録・内覧の予定・会社の事実）に無い物は
  //   自動で送らない（本文は変えない・人に残すだけ・draft-fact-grounding.ts）。線は 90日の下書きで誤検知 0（作った内覧の候補日・入居可能日だけが当たる）。
  //   戻す: DRAFT_FACT_GROUNDING=off ／ 種類は DRAFT_FACT_GROUNDING_KINDS
  {
    const hit = findUngroundedFacts(draft, i.groundText, groundingKinds())[0];
    if (hit) return { ok: false, reason: `staff_only_fact:ungrounded_${hit.kind}` };
  }
  // ⑥-4 2026-10-02 ⑫ 17巡: 2段の場面（今は送れる物が無い→約束の返信）なのに約束が無い下書きは自動で送らない（本文は変えない）。
  //   17巡 flow1_t03: お客様の3つの話（フリーレント・別エリア・URL）に「かしこまりました！！全力でサポート」だけで約束も答えも無いまま送られた。
  //   約束が無いと行動台帳に promised が立たず、後の AIX も立たない（仕事が消える）＝人に残す
  if (i.twoStageKind && !hasTwoStagePromise(draft)) return { ok: false, reason: "two_stage_no_promise" };
  // ⑥-5 2026-10-02 竹内さん「申込み時に必要なのはフォーマットと本人確認書類の裏表写真」: 申込の2つ以外の書類を求める下書きは自動で送らない（本文は変えない・apply-docs-guard.ts）
  if (findExtraApplyDocs(draft)) return { ok: false, reason: "staff_only_fact:extra_apply_docs" };
  // ⑥-6 2026-10-02 ⑫ 21巡: 内覧の日時が決まった後（直近の通に「◯/◯ ◯:◯◯からはよろしく」）に日にちを聞き直す下書きは自動で送らない（viewing-reask.ts・本文は変えない）
  if (i.groundText && findViewingDateReask(draft, [i.groundText])) return { ok: false, reason: "viewing_date_reask" };
  // ⑥-7 2026-10-02 竹内さん「おって連絡とかじゃあなくて内覧日決まったら 1件目の内覧場所を集合場所とする」: 待ち合わせ場所を後で送る約束の下書きは自動で送らない（AIX【待ち合わせ】で送る）
  if (MEETING_PROMISE_RE.test(draft)) return { ok: false, reason: "meeting_place_promise" };
  // ⑥-8 2026-10-02 竹内さん「築年数古めとなるってことをちゃんとお客さんに伝える」: 予算の中の目安の要の語（古め・築◯年程・◯〜◯㎡程）が抜けた下書きは自動で送らない
  if (i.rentBudgetSentence && !budgetSentenceKept(draft, i.rentBudgetSentence)) return { ok: false, reason: "rent_budget_missing" };
  // ⑦ 二重送信を防ぐ
  if (i.hasPendingScheduled) return { ok: false, reason: "already_scheduled" };
  return { ok: true, reason: "ok" };
}
