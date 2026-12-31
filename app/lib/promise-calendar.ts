// app/lib/promise-calendar.ts
// お客様に約束した事（送信時の記録 sent_facts の promised）をカレンダーに【必ず】で置き、履行したら完了にする（純関数・DB 依存なし）。
//
// 2026-09-16 竹内（慶次・𝒮 さん事例）「今日約束した事はカレンダーに【必ず】と入れて、お客さん名と要件を入れる（AIX と合わせて）。
//   そうしたら予定漏れが無くなり、お客さんに対して漏れる事が無くなる。連絡漏れが多い」:
//   慶次 10:28「オススメできるお部屋ピックアップ出来次第お送りさせて頂きます！！／保証会社の件も確認させて頂きますので」→ カレンダーには
//   ブレインの推測（notes "[Brain AIX] action=property_send"・翌日）だけで、保証会社の確認は無かった。
//   𝒮 10:27「改めて管理会社に11月中旬でのご入居が可能か交渉頂きます！！／確認出来次第ご連絡させて頂きます」→ LLM の抽出（save-reply-example）で
//   1件だけ入った（1通に2つの約束があると1つしか拾わない・お客様名が付かない・完了は日付が過ぎたら自動）。
//   → 一次証拠（送信時の記録）から決定論で作る。印は手入力の型（【時間確保】と同じ notes 先頭）に合わせる。
//   【必ず】の行は日付が過ぎても自動で完了にせず、それを履行する送信（物件送付・御見積書送付・確認結果の報告）で完了にする。
import { jstParts } from "./jst-date";
import { promiseDueFromText } from "./promise-due-text";
import { aixNewPickers1020Enabled } from "./aix-new-pickers";
import { aixOccupantPickerEnabled, OCCUPANT_CONFIRM_TOPIC } from "./aix-occupant-picker";
import { isConfirmPartyObject, confirmTopicsForCheckPattern, checkPatternForConfirmTopic, type LedgerEntry, type LedgerKind } from "./action-ledger";
// 2026-10-01 竹内（和樹事例）「『引き続き新着で…お送り』は『新着が出たら送る』約束として扱う」: ピックアップの約束がいつやる約束か（promise-timing.ts）
import { classifyPickupPromiseTiming, isWaitPromiseNotes, PICKUP_TIMING_LABEL, WAIT_TIMINGS, type PickupPromiseTiming } from "./promise-timing";
// 2026-10-08 竹内さん「連絡する期間を約束したらカレンダーに入れる」: 「7月1日に…ピックアップしお送り」の様に日付つきの約束は連絡の日の行（contact-promise.ts）が持つ
import { parseContactPromise, isContactPromiseNotes } from "./contact-promise";
/** 2026-12-10 作業員C（#976）: お客様の材料待ちの確認の約束の印（ピックアップの【お客様待ち】と同じ印＝赤帯・やることリストは待ちとして扱う） */
const AWAIT_CUSTOMER_MARK = PICKUP_TIMING_LABEL.after_customer.mark;

/** お客様への約束の印（notes の先頭）。この印がある行＝履行するまで消えない */
export const PROMISE_MUST_MARK = "【必ず】";
const pad2 = (n: number) => String(n).padStart(2, "0");

export type PromiseKind = "pickup_declared" | "estimate_declared" | "confirmation_promised";
/**
 * その日のうちにやる約束（こちらの作業だけで完結し、送れば決まる）。
 * 2026-09-16 竹内（Hina 事例）「このように物件送ったら決まる場合は今日中のタスクなので【今日中】とつけてカレンダーに予定を入れる」。
 * 確認の約束は管理会社の回答待ちで当日とは限らないので付けない（実データ: 「明日管理会社に確認」の例が複数）
 */
const TODAY_KINDS: ReadonlySet<string> = new Set(["pickup_declared", "estimate_declared"]);
/** 今日中の印（カレンダーの行の頭） */
export const TODAY_MARK = "【今日中】";
/**
 * 確認の要件が「条件・交渉」（管理会社への確認結果を AIX【確認した（条件・交渉）】で送る種類）。
 * 2026-09-16 竹内（𝒮❦ 事例）: 入居時期の交渉の約束に「物件確認した（募集状況）」を案内していた（実データ: 入居時期の約束の後に
 * 募集状況の AIX が押された例は無い）。募集状況・空室・番手は従来どおり【物件確認した】
 */
// 2026-10-20 竹内さんの新しいピッカー（申込状況・バイク置き場・契約の条件・家賃の交渉・二人入居・ライフライン）も 確認した（条件・交渉）→〈要件〉
//   切替 AIX_NEW_PICKERS_1020=on の時だけ（off は今まで通りの語）
const CONDITION_TOPIC_RE_OFF = /入居時期|初期費用|退去時費用|保証会社|代理契約|ペット|駐車場|設備|退去|審査|内覧可否/;
const CONDITION_TOPIC_RE_ON = /入居時期|初期費用|退去時費用|保証会社|代理契約|二人入居|ライフライン|ペット|駐車場|バイク置き場|設備|退去|審査|申込状況|契約の条件|家賃の交渉|周辺の様子|内覧可否/;
function confirmAixLabel(object: string | null | undefined): string {
  const o = (object ?? "").trim();
  // 2026-10-23 入居者の条件（AIX_OCCUPANT_PICKER=on の時だけ 確認した（条件・交渉）→入居者の条件）
  return o && ((aixNewPickers1020Enabled() ? CONDITION_TOPIC_RE_ON : CONDITION_TOPIC_RE_OFF).test(o) || (o === OCCUPANT_CONFIRM_TOPIC && aixOccupantPickerEnabled())) ? `確認した（条件・交渉）→${o}` : "物件確認した（確認結果を送る）";
}
type PromiseDetail = { object?: string | null; estimateFor?: string[]; timing?: PickupPromiseTiming; propertyName?: string | null };
const PROMISE_SPEC: Record<PromiseKind, { eventType: string; label: (o: PromiseDetail) => string; aix: (o: { object?: string | null }) => string; fulfilledBy: LedgerKind }> = {
  // 2026-10-01: 待ちの約束は「新着が出たら物件送付【新着待ち】」等（promise-timing.PICKUP_TIMING_LABEL）。今日・日付は従来の「物件ピックアップ送付」
  pickup_declared: { eventType: "property_send", label: (o) => { const t = PICKUP_TIMING_LABEL[o.timing ?? "today"]; return `${t.label}${t.mark}`; }, aix: () => "物件ピックアップした（または 物件オススメ）", fulfilledBy: "properties_sent" },
  estimate_declared: { eventType: "estimate_sheet", label: (o) => o.estimateFor?.length ? `御見積書送付（${o.estimateFor.slice(0, 2).join("・")}${o.estimateFor.length > 2 ? " 他" : ""}）` : "御見積書送付", aix: () => "見積書送る", fulfilledBy: "estimate_sent" },
  // 2026-10-13 未桜事例: 約束の通にこちらが書いた物件名を末尾の（）に残す（「募集状況の確認→ご連絡（レジュールアッシュ難波MINAMI）」）
  confirmation_promised: { eventType: "follow_up", label: (o) => `${o.object ?? "確認事項"}の確認→ご連絡${o.propertyName ? `（${o.propertyName}）` : ""}`, aix: (o) => confirmAixLabel(o.object), fulfilledBy: "confirmation_reported" },
};
export const PROMISE_KINDS = Object.keys(PROMISE_SPEC) as PromiseKind[];
/**
 * 会話画面の【必ず】から開く AIX のピッカー（check_pattern）。行の「AIX: 【確認した（条件・交渉）→設備】」の要件から決める。
 * 2026-10-06 ⑫ 竹内（チンシャン事例）「確認したの管理会社に確認したの部分からスタッフが確認して送る」＝開いたら 管理会社に確認した→〈要件〉が選ばれた状態
 */
export function promiseCheckPatternOf(notes: string | null | undefined): string | null {
  const m = String(notes ?? "").match(/AIX: 【確認した（条件・交渉）→([^】]+)】/);
  return m ? checkPatternForConfirmTopic(m[1].trim()) : null;
}
/** 会話画面の【必ず】からそのまま開く AIX（event_type → AIX の action キー） */
export function promiseAixActionOf(eventType: string | null | undefined): "property_check_result" | "property_send" | "estimate_sheet" | null {
  switch (eventType) {
    case "follow_up": return "property_check_result";
    case "property_send": return "property_send";
    case "estimate_sheet": return "estimate_sheet";
    default: return null;
  }
}
/** 履行する done の種類 → 完了にする約束の種類 */
const FULFILLS_PROMISE: Partial<Record<LedgerKind, PromiseKind>> = {
  properties_sent: "pickup_declared",
  estimate_sent: "estimate_declared",
  confirmation_reported: "confirmation_promised",
};

export function isPromiseKind(kind: string): kind is PromiseKind {
  return kind in PROMISE_SPEC;
}
/** 約束の行か（notes の先頭が【必ず】） */
export function isPromiseMustNotes(notes: string | null | undefined): boolean {
  return (notes ?? "").trimStart().startsWith(PROMISE_MUST_MARK);
}
/** 約束の行の notes の1行目（【必ず】＋要件）。同じ要件の未完了の行があれば二重に作らない */
export function promiseHeadline(kind: PromiseKind, detail: PromiseDetail = {}): string {
  return `${PROMISE_MUST_MARK}${PROMISE_SPEC[kind].label(detail)}`;
}
function jstLabel(iso: string): string {
  const p = jstParts(iso);
  return `${p.m}/${p.d} ${pad2(p.hour)}:${pad2(p.minute)}`;
}

/** 明日やる約束（「明日確認して連絡」「翌営業日」）。管理会社の営業時間外に約束した時の型 */
const TOMORROW_PROMISE_RE = /明日|翌営業日|朝イチ|朝一/;
/** 明日の約束をカレンダーに置く時刻（JST の午前中）。竹内「カレンダーには明日連絡午前中に必ず入れる」 */
const TOMORROW_PROMISE_HOUR = 10;
/**
 * 約束の行をカレンダーのいつに置くか。
 *   ふつうは約束した日（今日のうちにやること）。「明日確認してご連絡」と言った約束だけ翌日の午前中に置く
 *   （2026-09-16 竹内・💜 さん事例。19:20 に「明日〜確認出来次第ご連絡」と約束した行が 19:20 に立ち、
 *    その日の一覧の夜に埋もれていた＝翌朝やることが翌朝の場所に無かった）
 */
export function promiseStartAt(sentAt: string, sentence: string | null | undefined): string {
  if (!TOMORROW_PROMISE_RE.test(sentence ?? "")) return sentAt;
  const p = jstParts(sentAt);
  if (!Number.isFinite(p.y)) return sentAt;
  const next = new Date(Date.UTC(p.y, p.m - 1, p.d) + 86_400_000);
  const ymd = `${next.getUTCFullYear()}-${pad2(next.getUTCMonth() + 1)}-${pad2(next.getUTCDate())}`;
  return new Date(`${ymd}T${pad2(TOMORROW_PROMISE_HOUR)}:00:00+09:00`).toISOString();
}

/**
 * 2026-11-23 作業員L（統括役の頼み・e4bb495d・ac34b364）: カレンダーの【今日中】が、約束の文の日付（「12月17日に…お送り」「12月中旬ごろになりましたら…再開」）を
 *   読めずに約束した日を期日にしていた（行動台帳の dueText＝約束の言葉のある文を全部・文の終わりまで、からは 12/17・12/20 と読める）。
 *   CALENDAR_PROMISE_DUE_TEXT=on（既定 off）の時だけ、行動台帳と同じ promise-due-text で dueText から期日を読み、約束した日より後の日なら
 *   【今日中】を付けずにその日の朝（TOMORROW_PROMISE_HOUR の10時）に置く。読めない・同じ日の時は今まで通り
 */
type CalEnv = Record<string, string | undefined>;
export const calendarPromiseDueTextOn = (env: CalEnv = typeof process !== "undefined" ? process.env : {}) => (env.CALENDAR_PROMISE_DUE_TEXT ?? "").trim().toLowerCase() === "on";
const jstYmdOf = (ms: number) => { const d = new Date(ms + 9 * 3_600_000); return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`; };
/** dueText から読んだ期日が約束した日より後なら、その日の朝の start_at（でなければ null） */
export function promiseLaterDueStartAt(sentAt: string, dueText: string | null | undefined): string | null {
  if (!dueText) return null;
  const at = Date.parse(sentAt);
  if (!Number.isFinite(at)) return null;
  const d = promiseDueFromText(dueText, at);
  if (d.by === "default72h") return null;
  const dueYmd = jstYmdOf(d.ms - 1);
  if (dueYmd <= jstYmdOf(at)) return null;
  return new Date(`${dueYmd}T${pad2(TOMORROW_PROMISE_HOUR)}:00:00+09:00`).toISOString();
}

export type PromiseEventRow = {
  title: string; event_type: string; customer_name: string | null; conversation_id: string;
  start_at: string; all_day: boolean; notes: string;
};

/**
 * 送信時の記録（1通分の分類）から、カレンダーに置く約束の行を作る。
 *   title: 「〇〇 物件ピックアップ送付」「〇〇 保証会社の確認→ご連絡」（手入力と同じ「お客様名 要件」）
 *   notes: 1行目【必ず】要件／約束した文／押す AIX／いつの送信か
 *   start_at: 約束した日（その日のうちにやること＝「今日約束した事」）
 */
export function promiseEventRows(
  entries: ReadonlyArray<Pick<LedgerEntry, "kind" | "status" | "evidence" | "detail">>,
  o: { customerName: string | null | undefined; conversationId: string; sentAt: string; env?: CalEnv },
): PromiseEventRow[] {
  const dueTextOn = calendarPromiseDueTextOn(o.env);
  const name = (o.customerName ?? "").trim();
  const out: PromiseEventRow[] = [];
  for (const e of entries) {
    if (e.status !== "promised" || !isPromiseKind(e.kind)) continue;
    // 2026-10-01 竹内（和樹事例）「『引き続き新着で…お送り』は『新着が出たら送る』約束として扱う形、これはLINEみていてもそうなっている」:
    //   ピックアップの約束がいつやる約束かを文から決める（promise-timing.classifyPickupPromiseTiming・実送信 979件で引いた線）。
    //   新着待ち・お客様待ち・時期待ちは【今日中】を付けず、見出しを「新着が出たら物件送付【新着待ち】」等にする（期日の無い約束）。
    //   旧: 「新着が出次第」（次第）だけは行を作らず（外の出来事待ち＝やることにしない・line_tasks と同じ）、それ以外は全部【今日中】。
    //   今は次第の約束も【新着待ち】の行にする（約束は消さない・物件を送ったら完了＝同じ property_send・赤帯では「必ず N日」にしない）
    const sentence = e.detail?.sentence ?? e.evidence ?? "";
    // 2026-10-08: 2日以上先の日付つきのピックアップの約束は、今日の【必ず】（【今日中】・【時期待ち】）にしない（連絡の日の行が持つ・contact-promise.ts）
    if (e.kind === "pickup_declared" && parseContactPromise(sentence, o.sentAt)) continue;
    const timing: PickupPromiseTiming | undefined = e.kind === "pickup_declared" ? classifyPickupPromiseTiming(sentence).timing : undefined;
    // 2026-12-10 作業員C（台帳 #976・統括役の決め）: お客様の材料（物件名・URL 等）待ちの確認の約束は、材料が届くまで【お客様待ち】の行にする
    //   （LEDGER_AWAIT_CUSTOMER_PROMISE=on の時だけ awaitingCustomer が付く）。旧: 約束の時刻で【必ず】の行になり、
    //   物件名が届く前からやることリストと赤帯に「遅れ」と出る恐れがあった。届いた後（materialAt あり）は届いた時刻から数える
    const awaitCust = !!e.detail?.awaitingCustomer && !e.detail?.materialAt;
    const waiting = (!!timing && WAIT_TIMINGS.has(timing)) || awaitCust;
    const detail: PromiseDetail = { object: e.detail?.object ?? null, estimateFor: e.detail?.estimateFor ?? [], timing, propertyName: e.detail?.propertyName ?? null };
    const head = `${promiseHeadline(e.kind, detail)}${awaitCust ? AWAIT_CUSTOMER_MARK : ""}`;
    const baseAt = e.detail?.awaitingCustomer && e.detail?.materialAt ? e.detail.materialAt : o.sentAt;
    if (out.some((r) => r.notes.split("\n")[0] === head)) continue;
    // 件名（title）には待ちの印を入れない（「和樹 新着が出たら物件送付」）
    const label = head.slice(PROMISE_MUST_MARK.length).replace(/【[^】]*待ち】$/, "");
    // 物件を送れば決まる約束（ピックアップ・御見積書）は今日中のタスク。カレンダーで一目で分かるよう頭に印を付ける
    //   2026-10-01: 待ちの約束と、日付の語（明日・週明け）がある約束には付けない（明日の約束に【今日中】が付いていた 𝑛𝑎 id 919）
    const laterDue = dueTextOn && !waiting ? promiseLaterDueStartAt(baseAt, e.detail?.dueText) : null;
    const today = TODAY_KINDS.has(e.kind) && !waiting && timing !== "date" && !laterDue ? TODAY_MARK : "";
    // 「明日確認してご連絡」と約束した分は翌日の午前中に置く（営業時間外の約束が当日の夜に埋もれない）。待ちの約束は約束した時のまま
    const startAt = waiting ? o.sentAt : laterDue ?? promiseStartAt(baseAt, sentence);
    out.push({
      title: `${today}${name ? `${name} ${label}` : label}`,
      event_type: PROMISE_SPEC[e.kind].eventType,
      customer_name: name || null,
      conversation_id: o.conversationId,
      start_at: startAt,
      all_day: true,
      notes: [
        today ? `${head}${TODAY_MARK}` : head,
        // 約束の文（何を確認するか）。旧: 正規表現の一致部分「確認出来次第」の6文字だけで中身が読めなかった（𝒮❦ 事例）
        `約束: 「${(e.detail?.sentence ?? e.evidence ?? "").trim()}」`,
        `AIX: 【${PROMISE_SPEC[e.kind].aix(detail)}】を送ったら完了`,
        // 2026-10-13 P1 0593a0aa: 物件名をブレインの今の物件にした時は、本文に書いた名前も残す（brain-property-display.resolvePromisePropertyName）
        ...(e.detail?.textPropertyName ? [`本文の名前: ${e.detail.textPropertyName}`] : []),
        `（${jstLabel(o.sentAt)} の送信から）`,
      ].join("\n"),
    });
  }
  return out;
}

/**
 * 既にある未完了の約束の行と比べて、新しく作る行だけを返す（同じ会話・同じ要件の未完了があれば作らない）
 */
/** 同じ約束かを比べるための見出し（【今日中】の印は比べない＝印を足す前に作った行と二重にならない） */
function headlineOf(notes: string | null | undefined): string {
  return ((notes ?? "").trimStart().split("\n")[0] ?? "").split(TODAY_MARK).join("");
}

/**
 * 2026-12-10 作業員C（台帳 #976・統括役の頼み「材料が届いて数え直し」）: 【お客様待ち】の確認の約束の行は、お客様の材料（物件名・URL・画像 等）が
 *   届いたら待ちの印を外し、届いた時刻に置き直す（そこから「遅れ」を数える）。届いていなければ何もしない（純関数・cron の calendar-auto-complete が呼ぶ）
 */
export function planAwaitCustomerRelease(
  rows: ReadonlyArray<{ id: number; notes: string | null; start_at: string; created_at?: string | null; is_done?: boolean | null }>,
  customerMsgs: ReadonlyArray<{ text: string | null; created_at: string }>,
  arrived: (text: string | null | undefined) => boolean,
): Array<{ id: number; notes: string; start_at: string }> {
  const out: Array<{ id: number; notes: string; start_at: string }> = [];
  for (const r of rows) {
    if (r.is_done || !isPromiseMustNotes(r.notes)) continue;
    const lines = (r.notes ?? "").split("\n");
    const head = lines[0] ?? "";
    if (!head.endsWith(AWAIT_CUSTOMER_MARK) || !head.includes("の確認→ご連絡")) continue;
    const from = Date.parse(r.created_at ?? r.start_at);
    const hit = [...customerMsgs].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
      .find((m) => Date.parse(m.created_at) > from && arrived(m.text));
    if (!hit) continue;
    out.push({ id: r.id, notes: [head.slice(0, -AWAIT_CUSTOMER_MARK.length), ...lines.slice(1)].join("\n"), start_at: new Date(Date.parse(hit.created_at)).toISOString() });
  }
  return out;
}

export function planPromiseInsert(
  rows: PromiseEventRow[],
  existingOpen: ReadonlyArray<{ id: number; notes: string | null; is_done?: boolean | null }>,
): PromiseEventRow[] {
  const openHeads = new Set(existingOpen.filter((r) => !r.is_done && isPromiseMustNotes(r.notes)).map((r) => headlineOf(r.notes)));
  return rows.filter((r) => !openHeads.has(headlineOf(r.notes)));
}

// ── 一覧の並び（2026-09-18 竹内「必ずのお客さんはLINEの上に上がるようにする。忘れないようにする為」）──
// 【必ず】は会話画面の赤帯と一覧のバッジには出ていたが、一覧は直近やり取り順だったため、
// 返事が来ていない約束ほど下に沈んでいた（新しいやり取りが上に積まれる＝放置が長いほど見えない）。
// バッジの経過日数と並びは同じ関数から作る（表示と並びが食い違わない）。

/** 一覧の並び・バッジが見る、その会話の未履行の約束（カレンダーの行の一部だけ） */
export type OpenPromiseRef = { start_at: string; notes?: string | null };

/** その会話の一番古い未履行の約束の時刻（ms）。約束が無ければ null */
export function oldestPromiseAtMs(promises: ReadonlyArray<OpenPromiseRef> | null | undefined): number | null {
  let oldest: number | null = null;
  for (const p of promises ?? []) {
    // 2026-10-01: 新着待ち・お客様待ち・時期待ちの約束は期日が無い＝経過日数（「🔴必ず N日」）に数えない（和樹 id 951 の形）
    if (isWaitPromiseNotes(p?.notes)) continue;
    const t = Date.parse(p?.start_at ?? "");
    if (!Number.isFinite(t)) continue;
    if (oldest === null || t < oldest) oldest = t;
  }
  return oldest;
}

/** 一覧のバッジに出す経過日数（一番古い約束から）。約束が無ければ null */
export function promiseOverdueDays(
  promises: ReadonlyArray<OpenPromiseRef> | null | undefined,
  nowMs: number,
): number | null {
  const oldest = oldestPromiseAtMs(promises);
  if (oldest === null) return null;
  return Math.max(0, Math.floor((nowMs - oldest) / 86_400_000));
}

// ── お客様の今の依頼が約束より新しい時の並び（2026-10-01 竹内・和樹事例）──
// 「ここは物件確認したから送る形なので、そのようにする」: 9/30 の約束「引き続き新着でオススメできるお部屋ピックアップしお送り」の
//   【必ず】物件ピックアップ送付 が、10/1 12:45 にお客様が送った SUUMO の物件（「ここはどうでしょうか？」）より上に赤帯で出ていた。
//   実送信（scripts/audit-customer-property-inquiry.ts・7/17〜）: ピックアップの約束が未履行のままお客様がポータルの URL を送ってきた回で、
//   次に押された AIX は 物件確認した 24・見積書送る 6・物件ピックアップ 1（31回中30回がお客様の物件が先）。
//   → ブレインが今のお客様の発言に 物件確認した／見積書送る（お客様の物件の確認・見積）を判断した時は、それより前の物件ピックアップの約束を
//     「後で」に回す（消さない・完了にしない。確認を送った後もピックアップを送るまで残る）。AIX の種類はブレインの判断のまま（画面は並べ替えるだけ）

/** お客様の物件の確認・見積の AIX（この判断が今の発言に出ている間は、ピックアップの約束より先にやる） */
const INQUIRY_FIRST_ACTIONS: ReadonlySet<string> = new Set(["property_check_result", "estimate_sheet", "acknowledge_check"]);

/**
 * 未履行の約束を「今やる」と「後で（お客様の物件の確認の後）」に分ける。
 *   brainAction: 最新のお客様の発言を見たブレインの AIX（aix-button-view の brainAixAction。古い判断は渡さない）
 *   latestCustomerAt: 最新のお客様の発言の時刻
 * 後で になるのは 物件ピックアップの約束（event_type=property_send）で、約束の時刻が最新のお客様の発言より前の物だけ。
 * 確認・見積の約束は今のお客様の依頼と同じ物件のことがあるので並べ替えない。
 */
export function splitPromisesForFreshInquiry<T extends { event_type: string | null; start_at: string; notes?: string | null }>(
  promises: ReadonlyArray<T>,
  ctx: { brainAction: string | null | undefined; latestCustomerAt: string | null | undefined },
): { now: T[]; later: T[] } {
  const now: T[] = [], later: T[] = [];
  const custMs = Date.parse(ctx.latestCustomerAt ?? "");
  const inquiry = !!ctx.brainAction && INQUIRY_FIRST_ACTIONS.has(ctx.brainAction) && Number.isFinite(custMs);
  for (const p of promises) {
    const promisedMs = Date.parse(p.start_at);
    // 「明日」の約束は start_at が翌日の午前（promiseStartAt）。後ろにずれた約束も、約束した時（notes の「（M/D HH:MM の送信から）」）より
    // お客様の発言が新しければ同じ扱いにしたいが、start_at が発言より後なら今日やる予定として今のまま出す（取り違えるより安全）
    if (inquiry && p.event_type === PROMISE_SPEC.pickup_declared.eventType && Number.isFinite(promisedMs) && promisedMs < custMs) later.push(p);
    else now.push(p);
  }
  return { now, later };
}

// 並び順そのものは conversation-order.ts（compareConversationOrder）。
// 【必ず】は一覧全体の先頭ではなく「メッセージが来ている組／来ていない組のそれぞれの中」で上に来る
// （2026-09-18 竹内の指摘。ここに並びの規則を2つ置かないよう、この節は約束の材料だけにする）

/** 確認の約束の要件（notes 1行目「【必ず】保証会社の確認→ご連絡」→「保証会社」） */
function confirmObjectOfNotes(notes: string | null | undefined): string | null {
  const head = headlineOf(notes).replace(AWAIT_CUSTOMER_MARK, ""); // #976: 材料待ちの印を外して読む
  const m = head.match(new RegExp(`^${PROMISE_MUST_MARK}(.+?)の確認→ご連絡(?:（[^）]*）)?$`));
  return m ? m[1] : null;
}
/**
 * 募集状況・空室・番手の確認は、物件や御見積書を送れば答えたことになる（確認結果は物件・見積に含まれる）。
 * 2026-09-16 𝒮❦ 事例: 入居時期・保証会社・退去などの条件・交渉の確認は、別の物件を送っても答えたことにならない（旧: 入居可能日も含めて閉じていた）。
 * 初期費用・割引は御見積書でだけ答えたことになる
 */
const CONFIRM_ANSWERED_BY_PROPERTY_RE = /募集状況|空室|空き|番手/;
const CONFIRM_ANSWERED_BY_ESTIMATE_RE = /募集状況|空室|空き|番手|初期費用|割引/;
// ─── 2026-11-23 作業員L（台帳 #652・カレンダーの【必ず】の閉じ忘れ・14日の数え）───
//   PROMISE_CALENDAR_CLOSE_WIDE=on（既定 off・カレンダーはスタッフも見る画面＝on の前に竹内さんに確かめる）の時だけ、閉じ方を2つ広げる:
//   ①要件の言い換え: 確認の約束「保証会社」と、報告の要件「審査」を同じ物として結ぶ（7f73dc32: 「保証会社の確認」の行が「審査」の報告で閉じなかった）
//   ②物件名のある「初期費用・割引の確認」の約束は、その物件の「募集に出ていない／別のお部屋」の報告で閉じる（dbe2cf9c）。
//     報告に物件名が無い・名前が合わない時は閉じない（別の物件の行を閉じない）。物件名の無い御見積書の約束を閉じる今の決まりと同じ向き
type Env = Record<string, string | undefined>;
export const promiseCalendarCloseWideOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => (env.PROMISE_CALENDAR_CLOSE_WIDE ?? "").trim().toLowerCase() !== "off"; // 2026-11-29 作業員L（竹内さん 11/29「全部推奨で」・確認の一覧 【3】）: 既定 on（=off で止まる）
/**
 * 2026-12-02 作業員L 2代目（台帳 #69・竹内さんの決め 12/02 昼「見積を約束した後に募集が終わったら、別の部屋の見積として約束を残す」）:
 *   PROMISE_ESTIMATE_KEEP_ALT=on（既定 off）の時、募集終了・別のお部屋の報告で物件名の無い御見積書の約束を閉じず、見出しを「御見積書送付（別のお部屋）」に付け替えて残す。
 *   この file は画面の側からも読まれる＝switch-stage を import せず、サーバーで置かれる globalThis.__switchStagedOn の口で段階に読む（口が無い画面は env の =on だけ）
 */
type KeepAltStagedFn = (name: string, env: Env, d: { kind: "off" }) => boolean;
export const promiseEstimateKeepAltOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean => {
  const g = (globalThis as { __switchStagedOn?: KeepAltStagedFn }).__switchStagedOn;
  return g ? g("PROMISE_ESTIMATE_KEEP_ALT", env, { kind: "off" }) : (env.PROMISE_ESTIMATE_KEEP_ALT ?? "").trim().toLowerCase() === "on";
};
export const ESTIMATE_ALT_HEADLINE = "御見積書送付（別のお部屋）";
/** 募集終了・別のお部屋の報告で、物件名の無い御見積書の約束か（純関数） */
function estimateGoneBy(d: { kind: LedgerKind; checkPattern?: string | null }, r: { event_type: string | null; notes: string | null }): boolean {
  return r.event_type === PROMISE_SPEC.estimate_declared.eventType && d.kind === "confirmation_reported"
    && (d.checkPattern === "unavailable" || d.checkPattern === "alternative") && !headlineOf(r.notes).includes("（");
}
/** 付け替える約束（スイッチ on の時だけ・off は空）: 見出しを「御見積書送付（別のお部屋）」に。見出しに（）が付くので、次の募集終了の報告では閉じない */
export function planEstimateCarryOver(
  done: ReadonlyArray<{ kind: LedgerKind; checkPattern?: string | null }>,
  existingOpen: ReadonlyArray<{ id: number; event_type: string | null; notes: string | null; is_done?: boolean | null }>,
  env?: Env,
): Array<{ id: number; notes: string }> {
  if (!promiseEstimateKeepAltOn(env)) return [];
  const out: Array<{ id: number; notes: string }> = [];
  for (const r of existingOpen) {
    if (r.is_done || !isPromiseMustNotes(r.notes) || out.some((x) => x.id === r.id)) continue;
    if (!done.some((d) => estimateGoneBy(d, r))) continue;
    const head = headlineOf(r.notes);
    // 見出しの頭の【必ず】（と【今日中】は headlineOf が外す）は残し、見出しの言葉だけを替える
    const word = head.startsWith(PROMISE_MUST_MARK) ? head.slice(PROMISE_MUST_MARK.length) : head;
    out.push({ id: r.id, notes: word ? String(r.notes).replace(word, ESTIMATE_ALT_HEADLINE) : `${PROMISE_MUST_MARK}${ESTIMATE_ALT_HEADLINE}` });
  }
  return out;
}
const CONFIRM_SYNONYMS: ReadonlyArray<ReadonlyArray<string>> = [["保証会社", "審査"]];
const synonymMatch = (a: string, b: string) => CONFIRM_SYNONYMS.some((g) => g.some((x) => a.includes(x)) && g.some((x) => b.includes(x)));
/** 約束の要件と報告の要件が同じか（相手だけの要件＝管理会社・確認事項は何にでも当たる） */
function confirmObjectMatches(rowObj: string | null, doneObj: string | null | undefined, wide = false): boolean {
  const d = (doneObj ?? "").trim();
  if (isConfirmPartyObject(rowObj) || isConfirmPartyObject(d)) return true;
  const r = rowObj as string;
  return r.includes(d) || d.includes(r) || (wide && !!d && synonymMatch(r, d));
}
/**
 * 2026-11-23 作業員L（台帳 #655・数え方の直し）: 確認の約束の要件（sent_facts.detail.object）を、確認の報告（object・AIX の check_pattern）が答えたか。
 *   カレンダーの閉じ方（planPromiseCompletion）と同じ照らし（AIX の check_pattern の要件が先・相手だけの要件は何にでも当たる・要件の無い約束は何にでも当たる）。
 *   行動台帳の数（promise-ledger-metrics の --confirm-object）が使う
 */
export function confirmReportAnswers(promiseObj: string | null | undefined, report: { object?: string | null; checkPattern?: string | null }, wide = false): boolean {
  const p = (promiseObj ?? "").trim();
  if (!p) return true;
  const topics = confirmTopicsForCheckPattern(report.checkPattern ?? null);
  const doneObjs: Array<string | null> = topics.length ? topics : [report.object ?? null];
  return doneObjs.some((o) => confirmObjectMatches(p, o, wide));
}
/** 行の見出しの（物件名） */
function propertyOfHeadline(notes: string | null | undefined): string | null {
  const m = headlineOf(notes).replace(AWAIT_CUSTOMER_MARK, "").match(/（([^）]+)）\s*$/);
  return m ? m[1].trim() : null;
}
const normName = (s: string) => s.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
const sameProperty = (a: string, b: string) => { const x = normName(a), y = normName(b); return !!x && !!y && (x.includes(y) || y.includes(x)); };

/**
 * 履行した送信で完了にする約束の行の id（決定論）。
 *   物件送付 → ピックアップの約束（＋募集状況・空室・番手・中身不明 の確認の約束）
 *   御見積書送付 → 御見積書の約束（＋同上＋初期費用・割引の確認の約束）
 *   確認結果の報告 → 確認の約束（AIX の check_pattern か報告の要件が行の要件と同じ行。相手だけの要件は何にでも一致）
 *   募集終了・別部屋の報告 → 物件名の無い御見積書の約束も閉じる（対象の部屋が無くなった。実データ ev520）
 *   保証会社の案内 → 保証会社の確認の約束だけ
 *   批評（Fable5・2026-09-16）: 種類一致だけだと「確認します」と言って物件・見積書で答えた分（14日で 40件中 12件）が
 *   偽の連絡漏れとして残る。逆に 2026-09-16 𝒮❦ 事例: 要件の1語一致だと「オーナー様に確認したところ」の報告で閉じず、
 *   別物件の送付で閉じていた（相手の語を照合に使わない・条件の確認は送付で閉じない）
 */
export function planPromiseCompletion(
  done: ReadonlyArray<{ kind: LedgerKind; object?: string | null; checkPattern?: string | null; propertyNames?: ReadonlyArray<string> | null }>,
  existingOpen: ReadonlyArray<{ id: number; event_type: string | null; notes: string | null; is_done?: boolean | null }>,
  env?: Env,
): number[] {
  const wide = promiseCalendarCloseWideOn(env);
  const ids = new Set<number>();
  // 連絡の日の約束（【連絡日 …】）は contact-promise.planContactPromiseSync が閉じる（物件の送付・連絡の日の連絡）
  const open = existingOpen.filter((r) => !r.is_done && isPromiseMustNotes(r.notes) && !!r.event_type && !isContactPromiseNotes(r.notes));
  for (const d of done) {
    const k = FULFILLS_PROMISE[d.kind];
    // 2026-10-20: 1つのピッカーが閉じる要件は2つ以上のことがある（駐車場について→駐車場・バイク置き場）
    const patternTopics = confirmTopicsForCheckPattern(d.checkPattern);
    for (const r of open) {
      const isConfirm = r.event_type === PROMISE_SPEC.confirmation_promised.eventType;
      const obj = isConfirm ? confirmObjectOfNotes(r.notes) : null;
      // 2026-11-23 ②（PROMISE_CALENDAR_CLOSE_WIDE=on の時だけ）: 物件名のある初期費用・割引の確認は、その物件の募集終了・別のお部屋の報告で閉じる
      if (wide && isConfirm && obj && /初期費用|割引/.test(obj) && d.kind === "confirmation_reported" && (d.checkPattern === "unavailable" || d.checkPattern === "alternative")) {
        const prop = propertyOfHeadline(r.notes);
        if (prop && (d.propertyNames ?? []).some((n) => sameProperty(prop, n))) { ids.add(r.id); continue; }
      }
      if (k && r.event_type === PROMISE_SPEC[k].eventType) {
        if (k === "confirmation_promised") {
          // AIX の check_pattern があればそれが報告の要件（本文の先頭語より確か）。無ければ報告の要件で照合
          const doneObjs: Array<string | null> = patternTopics.length ? patternTopics : [d.object ?? null];
          if (!doneObjs.some((o) => confirmObjectMatches(obj, o, wide))) continue;
        }
        ids.add(r.id);
        continue;
      }
      if (isConfirm && d.kind === "properties_sent" && (!obj || isConfirmPartyObject(obj) || CONFIRM_ANSWERED_BY_PROPERTY_RE.test(obj))) ids.add(r.id);
      if (isConfirm && d.kind === "estimate_sent" && (!obj || isConfirmPartyObject(obj) || CONFIRM_ANSWERED_BY_ESTIMATE_RE.test(obj))) ids.add(r.id);
      if (isConfirm && d.kind === "guarantor_explained" && obj && /保証会社|審査/.test(obj)) ids.add(r.id);
      // 募集終了・別のお部屋の報告: 対象の部屋が無くなったので、物件名を持たない御見積書の約束は閉じる
      //   2026-12-02 作業員L 2代目（#69）: PROMISE_ESTIMATE_KEEP_ALT=on の時は閉じない（planEstimateCarryOver が「別のお部屋」の見積として残す）
      if (estimateGoneBy(d, r) && !promiseEstimateKeepAltOn(env)) ids.add(r.id);
    }
  }
  return [...ids];
}
