// app/lib/estimate-check-first.ts（純関数＋スイッチ・DB/ネット/LLM に触れない）
// 2026-12-09 作業員F（統括役の頼み・昔の決まりの棚卸し）
//
// ■ 竹内さんの決め（KB a092eb66・12/02）
//   見積の約束の後の番は、約束の中身で分ける。
//   ①「募集状況を確認させて頂き、御見積書もお送りします」（確認＋見積）なら AIX【物件確認した】が先（その後に見積書）。
//   ②見積だけの約束なら、すぐ AIX【見積書送る】。
//
// ■ 決め打ちに入っていなかった所（90日の本番・line_watch_turns）
//   promise:estimate（aix-task-link.resolveStaffPromiseAix の G4）: 確認＋見積の約束でも、
//     (a) お客様が「空いていますか」と確認を頼んだ時だけ（customerRequestedCheck）、
//     (b) 約束の文が「確認させて頂きます」で終わる形だけ（「確認させて頂き、〜御見積書を」の続く形を拾わない）
//     に絞られていた。→ 4132bbcc（11/28・約束「募集状況を確認させて頂き、…御見積書を作成しお送り」）・
//     72dd34a6（11/17・約束「募集状況確認と、小型犬の飼育が…確認させて頂きます！！確認出来次第、…御見積書」）で
//     ブレインは【見積書送る】、スタッフは【物件確認した】（御見積書同封）。24番のうち合う 9・合わない 15。
//   signal:focused_estimate_request（9/26 KB 9de893ed「送って気に入った部屋の見積依頼は見積書送る 47/52」）:
//     こちらが送った部屋でも、送ってから日が経った・お客様が URL で出し直した部屋は、スタッフはまず空きを確かめていた。
//     90日の11番（URL のある番）: こちらが7日以内に送った部屋 → 見積書 3/3（3db9db75・3783f340・37677382）、
//     7日以内に送り・確かめていない部屋 → 物件確認した 4/4（fecda03f 11/03・3d2b1f6a 11/04・11/24・288d474a）。
//
// ■ 直し（ESTIMATE_CHECK_FIRST・段の表で読む・既定 off）
//   promiseEstimateCheckFirst: 見積の約束の AIX（kind estimate）で、最後のこちらの文（まだ果たしていない約束）が
//     確認＋見積の約束なら【物件確認した】（kind check）にする。お客様の確認の依頼は問わない（a092eb66 は約束の中身で分ける）。
//   focusedEstimateCheckFirst: 主のお部屋の見積の依頼で、こちらがその部屋を7日以内に送った・確かめた事が無ければ true
//     （brain-core は【物件確認した】にする）。7日は 10/16 竹内さんの estimate_stale（資料が7日以上前なら先に最新の募集状況）と同じ線。
//   FOCUSED_ESTIMATE_ASK_WIDE（12/09 all）で広がった依頼の読みも、ここを通る（見積書に倒す前に鮮度を見る）。
// ■ 2026-12-24 作業員W2（統括役「AI は見積書送る・スタッフは物件確認した」の30日11番の読み・ESTIMATE_CHECK_FIRST_WIDE・段の表で読む・既定 off）
//   23460（12/14・ESTIMATE_CHECK_FIRST all の後）で門が働かなかった2つ:
//   (1) 約束の形「6件それぞれの募集状況を確認し、最大限割引した初期費用の御見積書を…お送りさせて頂きます」（確認し、と続く形）を確認＋見積と読まない
//   (2) 確認＋見積の約束の後に、こちらが別の約束（ピックアップしてお送り）を書いた＝最後のこちらの文が確認＋見積でない。
//       resolveStaffPromiseAix は順の決め（約束が複数残る時は確認・見積を先に・10/07）で見積の約束を立てるのに、門は最後の文しか見ていなかった
//   直し（on の時だけ）: 最後の文で当たらない時は、まだ果たしていない一番新しい見積の約束の文（openEstimatePromiseText）を中身で分ける（a092eb66 ①）。
//     遡りは こちらが AIX で何か送った・確かめた報告の手打ち・見積だけの新しい約束 に当たったら止める（その前の約束は果たした／中身が見積だけ＝②）。
//   off の時は今と1字も変わらない（試験の版は estimate-check-first.test.ts）。brain-core は触らない（呼び出しは今のまま・messagesOldestFirst に is_aix_generated がある）
// テスト: app/lib/__tests__/estimate-check-first.test.ts（実物の4番の文）
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { estimatePromiseFirstOn } from "./estimate-promise-first"; // 2026-12-24 作業員W1（#1491・ce45f2ac・ESTIMATE_PROMISE_FIRST 既定 off）

type Env = Record<string, string | undefined>;
export const estimateCheckFirstOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("ESTIMATE_CHECK_FIRST", env, STAGE_OFF);
/** 2026-12-24 作業員W2: 門の広げ（「確認し、」の形・最後の文でない見積の約束）。ESTIMATE_CHECK_FIRST も on の時だけ効く */
export const estimateCheckFirstWideOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("ESTIMATE_CHECK_FIRST_WIDE", env, STAGE_OFF);

/** 募集状況（空き）を確かめる約束（未来形）。「確認させて頂き、」の続く形・間に別の確かめ（ペット等）が挟まる形も拾う */
const VACANCY_CHECK_PROMISE_RE = /(?:募集状況|空室状況|空き状況|空室|空き)[^\n。！!]{0,40}?確認(?:させて(?:頂|いただ)き(?!まし)|いたし(?!まし)|致し(?!まし)|して(?:参|まい)ります)/;
/** 見積を送る約束 */
const ESTIMATE_PROMISE_RE = /御?見積(?:書|もり)?[^\n。！!]{0,20}(?:お送り|作成|ご連絡)|初期費用[^\n。！!]{0,20}(?:お送り|ご連絡)/;

/** 確認＋見積の約束の文か（a092eb66 ①） */
export function isCheckAndEstimatePromise(text: string | null | undefined): boolean {
  const t = String(text ?? "");
  if (!t.trim()) return false;
  return VACANCY_CHECK_PROMISE_RE.test(t) && ESTIMATE_PROMISE_RE.test(t);
}

type Msg = { sender: string; text?: string | null; is_aix_generated?: boolean | null };
type PromiseAix = { action: string; kind: string; alt?: string; checkPattern?: string } | null;

const isMedia = (t: string) => /^\[(?:画像|動画|スタンプ|ファイル)\]/.test(t.trim());

/** 2026-12-24 W2: 「募集状況を確認し、〜御見積書を…お送り」（確認し＋読点で続く形）。試験の問題のこちらの文 2,971通で当たるのは3通・3通とも確認＋見積の約束（誤り0） */
const VACANCY_CHECK_PROMISE_WIDE_RE = /(?:募集状況|空室状況|空き状況|空室|空き)[^\n。！!]{0,40}?確認し[、,]/;
/** 確かめた報告の手打ち（ここより前の約束は果たした扱い） */
const CHECK_REPORT_RE = /確認(?:させて(?:頂|いただ)き|致し|いたし)?まし(?:た|て)|募集中(?:と|で)(?:なり|ござい)|募集に出て(?:い|お)(?:ない|りません)|募集終了|同封させて/;
/** 確認＋見積の約束か（広げた形も読む・on の時だけ使う） */
export function isCheckAndEstimatePromiseWide(text: string | null | undefined): boolean {
  const t = String(text ?? "");
  if (!t.trim()) return false;
  return (VACANCY_CHECK_PROMISE_RE.test(t) || VACANCY_CHECK_PROMISE_WIDE_RE.test(t)) && ESTIMATE_PROMISE_RE.test(t);
}
/**
 * まだ果たしていない一番新しい見積の約束の文（こちらの手打ち）。新しい方から遡り、
 * こちらが AIX で何か送った（結果・資料・見積書）・確かめた報告の手打ちに当たったら null（その前の約束は果たした扱い）。
 * 見積の約束の文に当たったらそれ（見積だけの新しい約束ならその文＝確認＋見積ではない）。こちらの文を maxStaffTexts 通見ても無ければ null
 */
export function openEstimatePromiseText(messages: ReadonlyArray<Msg>, maxStaffTexts = 6): string | null {
  let seen = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.sender !== "staff") continue;
    if (m.is_aix_generated === true) return null;
    const tx = String(m.text ?? "");
    if (!tx.trim() || isMedia(tx)) continue;
    if (CHECK_REPORT_RE.test(tx)) return null;
    if (ESTIMATE_PROMISE_RE.test(tx)) return tx;
    if (++seen >= maxStaffTexts) return null;
  }
  return null;
}

/**
 * 見積の約束の AIX を、確認＋見積の約束なら【物件確認した】にする（a092eb66 ①）。
 * 最後のこちらの文（媒体を除く）が確認＋見積の約束の時だけ＝その後に確認の結果を送っていれば（最後の文が報告）変えない。
 */
export function promiseEstimateCheckFirst<T extends PromiseAix>(promiseAix: T, messages: ReadonlyArray<Msg>, convId: string | null = null, env: Env = typeof process !== "undefined" ? process.env : {}, marks: Record<string, number> | null = null): T {
  if (!promiseAix || promiseAix.kind !== "estimate" || promiseAix.action !== "estimate_sheet") return promiseAix;
  if (!estimateCheckFirstOn(env)) return promiseAix;
  const lastStaff = [...messages].reverse().find((m) => m.sender === "staff" && !isMedia(String(m.text ?? "")) && String(m.text ?? "").trim());
  const narrow = !!lastStaff && isCheckAndEstimatePromise(lastStaff.text);
  // 2026-12-24 作業員W2（ESTIMATE_CHECK_FIRST_WIDE・既定 off＝ここで今まで通り返る）: 最後の文で当たらない時だけ、まだ果たしていない見積の約束の文を広げた形で読む
  const wide = !narrow && estimateCheckFirstWideOn(env) && isCheckAndEstimatePromiseWide(openEstimatePromiseText(messages));
  if (!narrow && !wide) return promiseAix;
  // 2027-01-02 作業員W2（#2253 Q4・#1523）: 広げた形で当たった番の試験の印（wide は on の時だけ true＝off では立たない・答えは変えない・brain-core の markSink）
  if (wide && marks) marks.estimate_check_first_wide = 1;
  console.log(JSON.stringify({ tag: "brain:estimate-check-first", conversationId: convId, from: wide ? "promise_wide" : "promise", would: "estimate_sheet", to: "property_check_result" }));
  return { action: "property_check_result", kind: "check" } as T; // 呼び出し側の型（resolveStaffPromiseAix の答え）は action に property_check_result・kind に check を持つ
}

type RoomEvent = { kind: string; at: string };
/** こちらの側の新しさ（送った・確かめて空いていた・退去予定）。お客様の共有・言及は数えない */
const OUR_FRESH_KINDS = new Set(["sent", "check_available", "check_vacating"]);
export const ESTIMATE_FRESH_DAYS = 7;

/**
 * 主のお部屋の見積の依頼で、こちらがその部屋を7日以内に送った・確かめた事が無ければ true（【物件確認した】が先）。
 * 部屋が分からない（events が null）時は false（今まで通り）。
 */
export function focusedEstimateCheckFirst(o: { events: ReadonlyArray<RoomEvent> | null | undefined; nowMs: number; convId?: string | null }, env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  if (!estimateCheckFirstOn(env)) return false;
  if (!o.events) return false;
  const ours = o.events.filter((e) => OUR_FRESH_KINDS.has(e.kind)).map((e) => Date.parse(e.at)).filter((x) => Number.isFinite(x) && x <= o.nowMs);
  const latest = ours.length ? Math.max(...ours) : null;
  const ageDays = latest === null ? null : (o.nowMs - latest) / 86_400_000;
  if (ageDays !== null && ageDays < ESTIMATE_FRESH_DAYS) return false;
  console.log(JSON.stringify({ tag: "brain:estimate-check-first", conversationId: o.convId ?? null, from: "focused", ageDays: ageDays === null ? null : Math.round(ageDays * 10) / 10, to: "property_check_result" }));
  return true;
}

/**
 * brain-core の主のお部屋の見積の依頼（resolveFocusedEstimateRequest の答え）に、決めた AIX・出所・見積る部屋の名前を足す。
 * brain-core の関数が大きく、分かれ道を足すと型の流れの解析の上限を越える（TS2563）ので、分かれ道はここに置き、brain-core は値を読むだけにする。
 */
export function withFocusedEstimateCheckFirst<F extends { hit: boolean; focusName: string | null }>(fe: F, o: { events: ReadonlyArray<RoomEvent> | null | undefined; nowMs: number; convId?: string | null }, env: Env = typeof process !== "undefined" ? process.env : {}): F & { aix: "estimate_sheet" | "property_check_result"; source: string; overrideName: string | null } {
  const cf = fe.hit && focusedEstimateCheckFirst(o, env);
  // 2026-12-24 作業員W1（#1491・竹内さんの決め ce45f2ac「初期費用はどれくらい？」「見積も見せて」は、返信（作成してお送りします）→あとで AIX【見積書】・ESTIMATE_PROMISE_FIRST 既定 off）:
  //   on の時は AIX【見積書送る】への上書きだけ止める（hit を落とす＝ブレインの約束の返信のまま）。brain-core はこの上書きを「ブレインが AIX なし／物件確認した」の番にだけ当てるので、
  //   落とさないとブレインが選んだ見積の約束（AIX なし）が見積書の直接に戻る。ESTIMATE_CHECK_FIRST の【物件確認した】が先（cf）は今のまま（a092eb66・古い資料の確かめ）
  if (fe.hit && !cf && estimatePromiseFirstOn(env)) {
    console.log(JSON.stringify({ tag: "brain:estimate-promise-first", conversationId: o.convId ?? null, from: "focused_estimate_request", would: "estimate_sheet", to: "brain" }));
    return { ...fe, hit: false, aix: "estimate_sheet", source: "signal:focused_estimate_request+promise_first", overrideName: null };
  }
  return cf
    ? { ...fe, aix: "property_check_result", source: "signal:focused_estimate_request+check_first", overrideName: null }
    : { ...fe, aix: "estimate_sheet", source: "signal:focused_estimate_request", overrideName: fe.focusName };
}
