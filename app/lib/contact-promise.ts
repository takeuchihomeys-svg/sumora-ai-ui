// app/lib/contact-promise.ts — 入居の時期が先のお客様への「理想の流れ＋連絡の日の約束」と、連絡の日の約束をカレンダーに置く決まり（純関数・DB なし）
//
// 2026-10-08 竹内さん「連絡する期間を約束したらカレンダーに入れる。また2月に引っ越すなどなれば、物件を抑える事ができるのは1ヶ月のため、
//   1ヶ月半前から探し出す形が理想の流れと伝えて、その日に連絡するように約束後カレンダーに組み込む。言い回しなどは実際の LINE にある」
//
// ■ 実際の LINE（竹内さんの送信 staff_writer='takeuchi'・全期間。scripts/audit-contact-promise.ts）
//   06-07 きむら（入居 8/20 頃）「お部屋の抑える事が出来るのが、伸ばす事が出来て30日となりますので、7月に入ってから本格的にお部屋探しを進めて頂くのがオススメです！！
//         7月1日にきむらさんのご条件に合ったお部屋をピックアップしお送りさせて頂きます！！ 引き続き何卒よろしくお願い致します！！」（連絡の日＝入居の約50日前）
//   06-14 あい（入居 8月末）「7月下旬（7月20日）に最新の物件で あいさんにオススメ出来るお部屋ピックアップし一度お送りさせて頂きます😊！！」（約41日前）
//   06-28 Hayato（9〜11月頃）「8月から本格的にお部屋探しを進めて頂く形で、8月に入りましたら…優先的にピックアップしてお送りさせて頂きます！！」
//   07-02 友哉（9/27〜30 入居）「8月後半から物件ピックアップを開始し、9月頭のお申込み・9月27〜30日頃のご入居に向けてしっかりサポートさせて頂きます😊！！」
//         → 翌日「8月後半に友哉さんへご連絡させて頂きます！！」
//   10-06 カメ（2028年3月）「弊社では2ヶ月前からお引越しのサポートをさせて頂いております。2028年1月からお部屋探しをさせて頂ければと思います😊！！」（2ヶ月前＝今回の1ヶ月半と食い違い・報告）
//   従業員の送信（中身だけ使う）: 「お申込みから1ヶ月以内で入居日を設定いただく必要がございます」（多数）・「延ばせて40日間」（YUYA）
//   → 順番: ①抑えられる期間（1ヶ月）→ ②〇月〇日頃から本格的に探すのが理想の流れ → ③〇月〇日に〇〇さんのご条件に合ったお部屋をピックアップしお送り（約束）→ ④引き続き何卒
//   連絡の日の決め方（竹内さん 10/08）: 入居の始まりの日の1ヶ月半前（暦で1ヶ月戻して15日戻す）。土日をずらすかは竹内さんに確認中（今はずらさない）
//
// 推測しない: 日付は決まった言い方だけ読む（「来年」「春」「未定」「すぐ」は読まない）。戻す: FAR_MOVE_IN_CONTACT=off（ブレイン）・CONTACT_PROMISE_CALENDAR=off（カレンダー）
import { jstParts, JST_OFFSET_MS } from "./jst-date";
import { MOVE_IN_SEARCH_NOW_DAYS } from "./time-map";

const DAY = 86_400_000;
const pad2 = (n: number) => String(n).padStart(2, "0");
export type Ymd = { y: number; m: number; d: number };
export const ymdStr = (p: Ymd) => `${p.y}-${pad2(p.m)}-${pad2(p.d)}`;
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const utcOf = (p: Ymd) => Date.UTC(p.y, p.m - 1, p.d);
const fromUtc = (ms: number): Ymd => { const d = new Date(ms); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }; };
const todayOf = (iso: string | number): Ymd => { const p = jstParts(iso); return { y: p.y, m: p.m, d: p.d }; };
export const daysBetween = (a: Ymd, b: Ymd) => Math.round((utcOf(b) - utcOf(a)) / DAY);

/** お部屋を抑えられる期間（会社の事実・竹内さんの言葉「1ヶ月」） */
export const HOLD_PERIOD_LABEL = "1ヶ月";
/** 連絡の日が今日からこの日数より先の時だけ「入居の時期が先」とする（それより近ければ今から探す） */
export function farMoveInMinDays(): number {
  const n = Number(process.env.FAR_MOVE_IN_MIN_DAYS);
  return Number.isFinite(n) && n > 0 ? n : 7;
}

const KANJI_NUM: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12 };
/** NFKC＋漢数字の月（「八月」→「8月」） */
export function normalizeDateText(s: string | null | undefined): string {
  return String(s ?? "").normalize("NFKC").replace(/(十[一二]|[一二三四五六七八九十])月/g, (_, k: string) => `${KANJI_NUM[k]}月`).replace(/[〜～~]/g, "〜")
    // 月の幅「9〜11月」→「9月〜11月」（始まりの月を読めるように。日の幅「27〜30日」は触らない）
    .replace(/(?<![\d\/])(\d{1,2})\s*(?:〜|-|から)\s*(\d{1,2})\s*月/g, "$1月〜$2月");
}

// 日付の言い方（年・月・日・旬）。順番が大事（年つき → 月日 → M/D → 月＋旬 → 月だけ → 日だけ）
const DATE_SRC = "(?:(来年|再来年)の?)?(?:(\\d{4})\\s*[年/]\\s*)?(\\d{1,2})\\s*月\\s*(?:(\\d{1,2})\\s*日?(?!\\d)|の?(上旬|初旬|頭|初め|はじめ|前半|中旬|半ば|中頃|中ごろ|下旬|後半|末))?|(?:(\\d{4})\\s*\\/\\s*)?(\\d{1,2})\\/(\\d{1,2})(?!\\d)";
const DATE_RE_G = () => new RegExp(DATE_SRC, "g");

function partDay(y: number, m: number, part: string | undefined): number {
  const p = part ?? "";
  if (/上旬|初旬|頭|初め|はじめ|前半/.test(p)) return 1;
  if (/中旬|半ば|中頃|中ごろ/.test(p)) return 11;
  if (/後半/.test(p)) return 16;
  if (/下旬/.test(p)) return 21;
  if (/末/.test(p)) return lastDay(y, m);
  return 1;
}

/** 1つの日付の言い方 → その始まりの日（年が無い時は言った日より前の月なら来年）。読めなければ null */
function resolveMatch(mm: RegExpMatchArray, said: Ymd): { ymd: Ymd; monthOnly: boolean } | null {
  let y: number | null = null; let m: number; let d: number | null = null; let part: string | undefined;
  if (mm[3]) {
    m = Number(mm[3]);
    if (mm[2]) y = Number(mm[2]);
    if (mm[4]) d = Number(mm[4]);
    part = mm[5];
    if (!y && mm[1]) y = said.y + (mm[1] === "再来年" ? 2 : 1);
  } else if (mm[7] && mm[8]) {
    m = Number(mm[7]); d = Number(mm[8]);
    if (mm[6]) y = Number(mm[6]);
  } else return null;
  if (!(m >= 1 && m <= 12)) return null;
  if (y == null) y = m < said.m ? said.y + 1 : said.y;
  if (y < said.y || y > said.y + 3) return null;
  const day = d != null ? d : partDay(y, m, part);
  if (!(day >= 1 && day <= lastDay(y, m))) return null;
  return { ymd: { y, m, d: day }, monthOnly: d == null && !part };
}

/** 入居の始まりの1ヶ月半前（暦で1ヶ月戻して15日戻す。2/30 等は月末にそろえる） */
export function contactDateFor(moveIn: Ymd): Ymd {
  let y = moveIn.y, m = moveIn.m - 1;
  if (m < 1) { m = 12; y -= 1; }
  const d = Math.min(moveIn.d, lastDay(y, m));
  return fromUtc(utcOf({ y, m, d }) - 15 * DAY);
}

/** 「1月6日」。年は今日から300日より先の時だけ付ける（竹内さんの送信「7月1日」「2028年1月から」） */
export const mdLabel = (p: Ymd, base?: Ymd) => `${base && daysBetween(base, p) > 300 ? `${p.y}年` : ""}${p.m}月${p.d}日`;

// ─────────────────────────────────────────────────────────────────────────────
// 1. お客様の入居・引越しの時期（お客様の発言・条件の入居時期から）
// ─────────────────────────────────────────────────────────────────────────────
const MOVE_WORD_RE = /入居|引っ?越|引越|転居|住み(?:始|替)/;
/** お部屋の入居可能日の質問・募集の話（お客様の入居の時期ではない） */
const PROPERTY_MOVE_Q_RE = /いつから(?:の)?入居|入居(?:可能|でき(?:ます|る)(?:の)?(?:でしょう)?か)|募集|退去予定|空き/;
const ASAP_RE = /すぐ|即|最短|至急|早め|早く|未定|いつでも|決まって(?:い)?ない/;

export type MoveInStart = { ymd: Ymd; evidence: string; label: string };

/** 2026-12-07 竹内さんの決め（至急）: 入居が約110日（#737・time-map.MOVE_IN_SEARCH_NOW_DAYS）より近い・期限の言い方（〇月までに）・
 *   早まってもよい旨（良い物件があれば早く引っ越す）の時は「〇月〇日頃から本格的に」の時期の約束にせず今から探す。止める FAR_MOVE_IN_SEARCH_NOW=off */
export function farMoveInSearchNowOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.FAR_MOVE_IN_SEARCH_NOW ?? "on").trim().toLowerCase() !== "off";
}
/** 日付のすぐ後の「まで(に)・迄・以内」（「2月までに」「1月中旬まで」「3月末迄」） */
export const MOVE_IN_DEADLINE_AFTER_RE = /^\s*(?:頃|ごろ|中|末|上旬|中旬|下旬|初旬|前半|後半|くらい|ぐらい)?\s*(?:まで|迄|以内)/;
/** 良い物件があれば早く引っ越す・早まってもよい（時期の約束にしない） */
export const MOVE_IN_EARLY_OK_RE = /(?:良い|いい|よい|良さそうな|気に入る|気に入った|条件に合う)(?:物件|お部屋|部屋|所|ところ|とこ)[^。\n]{0,12}(?:あれば|あったら|見つかれば|見つかったら|見つかり次第)|早(?:く|め|まっ)[^。\n]{0,6}?(?:ても|でも)(?:大丈夫|いい|良い|よい|OK|構いません|かまいません)|前倒し|見つかり次第|早(?:く|めに?)見つかれば|見つかれば\s*すぐ/;
/** 2026-12-07 作業員A（9e1690b14 の全件監査・60日のお客様の通 4,152 で③の当たり 13 のうち 9 が「いい物件があれば教えて／送って／紹介して」＝紹介の頼みで時期の話でない・
 *   1件〔a3cc571e・1月末・約111日先〕で正しい時期の約束を消していた）: 「良い物件があれば」「見つかり次第」は、同じ文の前後か直前20字に時期の語（入居・引越し・早め・早く・すぐ・前倒し・時期）
 *   がある時か、入居時期の欄そのもの（条件の move_in_time）の時だけ。「早くても大丈夫」「前倒し」は1語で時期の話なのでそのまま。
 *   取りこぼし（79f97cea「見つかればすぐにでも」）から「早く見つかれば」「見つかればすぐ」も足した */
const MOVE_IN_TIMING_CTX_RE = /入居|引っ?越|早め|早く|早まっ|すぐ|前倒し|時期/;
export function moveInEarlyOk(text: string | null | undefined, o: { field?: boolean } = {}): boolean {
  const t = normalizeDateText(text);
  if (!t) return false;
  for (const m of t.matchAll(new RegExp(MOVE_IN_EARLY_OK_RE.source, "g"))) {
    if (o.field || MOVE_IN_TIMING_CTX_RE.test(m[0])) return true; // 「早くても大丈夫」「前倒し」「見つかればすぐ」はそれだけで時期の話
    const i = m.index ?? 0;
    const end = t.slice(i).search(/[。\n]/);
    const around = t.slice(Math.max(0, i - 20), i) + " " + t.slice(i + m[0].length, end < 0 ? undefined : i + end);
    if (MOVE_IN_TIMING_CTX_RE.test(around)) return true;
  }
  return false;
}

/** 入居時期の文（条件の move_in_time の値・お客様の1文）→ 始まりの日（幅は始まり・「9〜11月」は9月）。読めなければ null */
export function resolveMoveInStart(text: string | null | undefined, saidIso: string | number): MoveInStart | null {
  const t = normalizeDateText(text);
  if (!t.trim()) return null;
  const said = todayOf(saidIso);
  const mm = DATE_RE_G().exec(t);
  if (!mm || mm.index == null) return null;
  // 「すぐ・未定」が日付より前にあれば読まない（「すぐにでも、遅くとも3月」等は始まりが今）
  if (ASAP_RE.test(t.slice(0, mm.index))) return null;
  // 2026-12-07 竹内さん（「2月までに」が「2月から」と読まれ「12月17日頃から本格的に」の文が出た）: 「〇月まで(に)・迄・以内」は期限＝始まりは今。
  //   遠い先の始まりとして読まない（今から探す）。止める FAR_MOVE_IN_SEARCH_NOW=off
  if (farMoveInSearchNowOn() && MOVE_IN_DEADLINE_AFTER_RE.test(t.slice(mm.index + mm[0].length))) return null;
  const r = resolveMatch(mm, said);
  if (!r) return null;
  const label = mm[0].replace(/\s+/g, "").replace(/^(来年|再来年)の?/, "$1").replace(/^(\d{4})\/(\d{1,2})月?/, "$1年$2月");
  return { ymd: r.ymd, evidence: t.trim().slice(0, 40), label };
}

/** お客様の発言（1通）から、入居・引越しの時期を言った所（無ければ null） */
export function moveInFromCustomerText(text: string | null | undefined, saidIso: string | number): MoveInStart | null {
  const t = normalizeDateText(text);
  if (!MOVE_WORD_RE.test(t)) return null;
  // 文（行・句点）ごと。入居の語のある文に日付が無ければ、すぐ次の行の日付（「引っ越そうと思ってます！\n8月20頃」）
  const parts = t.split(/[。\n！!？?]+/).map((s) => s.trim()).filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const s = parts[i];
    if (!MOVE_WORD_RE.test(s) || PROPERTY_MOVE_Q_RE.test(s)) continue;
    const hit = resolveMoveInStart(s, saidIso) ?? (i + 1 < parts.length && !MOVE_WORD_RE.test(parts[i + 1]) ? resolveMoveInStart(parts[i + 1], saidIso) : null);
    if (hit) return hit;
  }
  return null;
}

export type FarMoveInPlan = {
  moveIn: Ymd; contact: Ymd; daysUntilContact: number;
  /** お客様の言い方（「2028年3月」「8月20」） */
  moveInLabel: string;
  /** 連絡の日（「7月5日」・年が今と違えば年つき） */
  contactLabel: string;
  source: "customer_text" | "condition";
  evidence: string;
  /** 2026-10-08 竹内さん「2028年など遠い先の人は『2ヶ月前からサポート・その頃から探します』」: 入居が遠い先（twoMonthMinDays 以上）の時 true。
   *  連絡の日は入居の月の2ヶ月前の月の1日・本文は「弊社では2ヶ月前から…」の型（竹内さん 10-06 カメ） */
  twoMonth?: boolean;
  /** twoMonth の時の探し始めの月（「2028年1月」） */
  startMonthLabel?: string;
};

/**
 * 入居まで何日以上先なら「遠い先」（2ヶ月前から）にするか。
 *   竹内さんの実送信（全期間・5件）: 入居 2〜3ヶ月先の4件は連絡が入居の 30〜50日前（中央 約41日＝1ヶ月半前）／約17ヶ月先の1件（10-06 カメ 2028年3月）だけ「2ヶ月前から」。
 *   実送信の間（3ヶ月〜17ヶ月）が無く線を数で決めきれない → 竹内さんの案「半年以上先」＝180日を置く（定数・テストで固定・FAR_MOVE_IN_TWO_MONTH_DAYS で変えられる）
 */
export function twoMonthMinDays(): number {
  const n = Number(process.env.FAR_MOVE_IN_TWO_MONTH_DAYS);
  return Number.isFinite(n) && n > 0 ? n : 180;
}

/** 入居の始まりから、連絡の日（1ヶ月半前）が今日から minDays 以上先なら計画を返す */
export function farMoveInPlan(start: MoveInStart, nowIso: string | number, source: FarMoveInPlan["source"], minDays = farMoveInMinDays()): FarMoveInPlan | null {
  const today = todayOf(nowIso);
  // 2026-12-07 竹内さんの決め（#737 の約110日を本番に・至急）: 入居まで約110日以内は時期の約束にしない＝今から探す
  if (farMoveInSearchNowOn() && daysBetween(today, start.ymd) <= MOVE_IN_SEARCH_NOW_DAYS) return null;
  // 2026-10-08: 入居が遠い先（半年以上）は「2ヶ月前から」＝入居の月の2ヶ月前の月の1日に連絡（戻す FAR_MOVE_IN_TWO_MONTH=off）
  if ((process.env.FAR_MOVE_IN_TWO_MONTH ?? "").toLowerCase() !== "off" && daysBetween(today, start.ymd) >= twoMonthMinDays()) {
    let y = start.ymd.y, m = start.ymd.m - 2;
    if (m < 1) { m += 12; y -= 1; }
    const contact2: Ymd = { y, m, d: 1 };
    const days2 = daysBetween(today, contact2);
    if (days2 >= minDays) {
      const startMonthLabel = `${daysBetween(today, contact2) > 300 || y !== today.y ? `${y}年` : ""}${m}月`;
      return { moveIn: start.ymd, contact: contact2, daysUntilContact: days2, moveInLabel: start.label, contactLabel: mdLabel(contact2, today), source, evidence: start.evidence, twoMonth: true, startMonthLabel };
    }
  }
  const contact = contactDateFor(start.ymd);
  const days = daysBetween(today, contact);
  if (days < minDays) return null;
  return { moveIn: start.ymd, contact, daysUntilContact: days, moveInLabel: start.label, contactLabel: mdLabel(contact, today), source, evidence: start.evidence };
}

const CONDITION_FORM_RE = /【ご入居の時期】|ご希望のお部屋探しご条件|①/;
const PICKUP_ASK_RE = /(?:物件|お部屋|部屋)[^。\n]{0,10}(?:送って|探して|紹介|ピックアップ|ありますか|ありませんか)/;

/**
 * この番が「理想の流れを伝えて連絡の日を約束する返信」の番か（決定論）。
 *   ①今回のお客様の発言（連投）に入居・引越しの時期がある／条件のフォーム・物件の依頼の番で条件の入居時期が先
 *   ②連絡の日が今日から7日以上先
 *   ③こちらがまだ連絡の日を約束していない（直近のこちらの送信に未来の日付の連絡の約束が無い）
 */
export function farMoveInTurn(i: {
  customerTurn: ReadonlyArray<{ text: string | null | undefined; at: string }>;
  conditionMoveIn?: string | null;
  /** 2026-11-03 条件の入居時期を最後に直した時（条件の履歴→property_customers.updated_at→created_at）。CONDITION_MOVE_IN_UNIFIED=on の時だけ使う */
  conditionSetAt?: string | null;
  staffHistory: ReadonlyArray<{ text: string | null | undefined; at: string }>;
  nowIso: string;
}): FarMoveInPlan | null {
  if ((process.env.FAR_MOVE_IN_CONTACT ?? "").toLowerCase() === "off") return null;
  if (i.customerTurn.length === 0) return null;
  // 2026-12-07 竹内さん: 早く良い物件があれば引っ越す旨のお客様は時期の約束にしない（今から探す）
  if (farMoveInSearchNowOn() && (i.customerTurn.some((m) => moveInEarlyOk(m.text)) || moveInEarlyOk(i.conditionMoveIn, { field: true }))) return null;
  let plan: FarMoveInPlan | null = null;
  for (const m of [...i.customerTurn].reverse()) {
    const s = moveInFromCustomerText(m.text, m.at);
    if (s) { plan = farMoveInPlan(s, i.nowIso, "customer_text"); break; }
  }
  const unified = conditionMoveInUnifiedOn();
  if (!plan && i.conditionMoveIn && (unified || !(farMoveInStaleConditionOn() && conditionMonthsStale(i.conditionMoveIn, i.nowIso)))) {
    const asks = i.customerTurn.some((m) => CONDITION_FORM_RE.test(String(m.text ?? "")) || PICKUP_ASK_RE.test(normalizeDateText(m.text)));
    const r = asks && unified ? resolveConditionMoveIn(i.conditionMoveIn, { nowIso: i.nowIso, setAtIso: i.conditionSetAt ?? null }) : null;
    const s = !asks ? null : unified ? (r?.kind === "future" ? r.start : null) : resolveMoveInStart(i.conditionMoveIn, i.nowIso);
    if (s) plan = farMoveInPlan(s, i.nowIso, "condition");
  }
  if (!plan) return null;
  const today = todayOf(i.nowIso);
  for (const s of i.staffHistory) {
    const p = parseContactPromise(s.text, s.at);
    if (p && daysBetween(today, p.contact) >= -1) return null;
  }
  return plan;
}

/**
 * 2026-11-03 作業員2（q197 の調べ）: 登録の条件の入居の時期は「登録した日」に言った物なのに、今日を基準に読むと、過ぎた月が来年に回る
 *   （例: 9月に登録した「10月・11月」を 11/03 に読むと 2027年10月＝入居の時期が先 → rule:far_move_in_contact が物件の番を連絡の日の約束に書き換えた）。
 *   条件に並んだ月のどれかが今月か、ここ6ヶ月以内に過ぎた月（年の書き無し）なら、来年の話ではなく「今か過ぎた」＝入居の時期が先の番にしない。
 *   FAR_MOVE_IN_STALE_CONDITION=on の時だけ（既定 off・統括役が試験の後に決める）
 */
export function farMoveInStaleConditionOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  // 2026-11-21 作業員K2（統括役の決め）: 既定 on。試験 k1118-re-fmstale（7問・悪化は q174 の1回だけ）→ k2-1120-fmstale-q174-1 で q174 を3回流して3回とも合格（前の外れは揺れ）。止める FAR_MOVE_IN_STALE_CONDITION=off
  return (env.FAR_MOVE_IN_STALE_CONDITION ?? "").trim().toLowerCase() !== "off";
}
export function conditionMonthsStale(text: string | null | undefined, nowIso: string): boolean {
  const t = normalizeDateText(text);
  if (/来年|再来年|\d{4}\s*[年/]/.test(t)) return false;
  const now = todayOf(nowIso);
  const months = [...t.matchAll(/(\d{1,2})\s*月/g)].map((m) => Number(m[1])).filter((m) => m >= 1 && m <= 12);
  return months.some((m) => ((now.m - m + 12) % 12) <= 6);
}

/**
 * 2026-11-03 統括役の頼み（作業員1の洗い出し）: 条件の入居時期（年の無い月）の読みを1つに。far_move_in の条件の読みと、支払いの時期の入居の希望（customer-memo-server）が通る。
 *   基準: 条件の入居時期を最後に直した時（setAtIso＝条件の履歴→updated_at→created_at）から見て読む（move-in-want.parseMoveInWant と同じ考え）。
 *   基準が無い時: 今月・過去6か月以内の月で年の書きが無い物は過ぎた月（conditionMonthsStale）。
 *   読んだ始まりが今日より前なら past（far_move_in は先の入居にしない・支払いの時期は入居の希望を無い物とする）。
 *   CONDITION_MOVE_IN_UNIFIED=on（既定 off）。FAR_MOVE_IN_STALE_CONDITION の考えを含む（unified が on なら stale の切替は見ない）
 */
export function conditionMoveInUnifiedOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.CONDITION_MOVE_IN_UNIFIED ?? "").trim().toLowerCase() === "on";
}
export type ConditionMoveIn = { kind: "future"; start: MoveInStart } | { kind: "past"; start: MoveInStart | null } | { kind: "none" };
export function resolveConditionMoveIn(text: string | null | undefined, o: { nowIso: string; setAtIso?: string | null }): ConditionMoveIn {
  if (!String(text ?? "").trim()) return { kind: "none" };
  const today = todayOf(o.nowIso);
  const setAt = o.setAtIso && Number.isFinite(Date.parse(o.setAtIso)) ? o.setAtIso : null;
  if (!setAt && conditionMonthsStale(text, o.nowIso)) return { kind: "past", start: null };
  const s = resolveMoveInStart(text, setAt ?? o.nowIso);
  if (!s) return { kind: "none" };
  return daysBetween(today, s.ymd) < 0 ? { kind: "past", start: s } : { kind: "future", start: s };
}

/** ブレインの返信の方向（generate-reply がこの番の下書きを書く方向） */
export function farMoveInDirection(p: FarMoveInPlan): string {
  if (p.twoMonth) return `入居が遠い先（${p.moveInLabel}）なので、弊社では2ヶ月前からお引越しのサポートをしている事をお伝えし、${p.startMonthLabel}からお部屋探しをする事と、${p.contactLabel}にご条件に合ったお部屋をピックアップしてお送りする（ご連絡する）約束をする（今は物件を送らない・AIX なし）`.slice(0, 200);
  return `入居の時期が先（${p.moveInLabel}）なので、お部屋を抑えられるのはお申込みから${HOLD_PERIOD_LABEL}のため${p.contactLabel}頃から本格的にお部屋探しを進めるのが理想の流れとお伝えし、${p.contactLabel}にご条件に合ったお部屋をピックアップしてお送りする（ご連絡する）約束をする（今は物件を送らない・AIX なし）`.slice(0, 200);
}

/** ブレインへの短い注記（材料） */
export function farMoveInBrainNote(p: FarMoveInPlan): string {
  return `【入居の時期が先（決定論）】入居の始まり ${p.moveIn.m}/${p.moveIn.d}（${p.source === "customer_text" ? "お客様の発言" : "条件の入居時期"}「${p.evidence}」）→ 連絡の日＝1ヶ月半前の ${p.contactLabel}（今日から${p.daysUntilContact}日後）。`
    + `お部屋を抑えられるのはお申込みから${HOLD_PERIOD_LABEL}なので、今は物件ピックアップ（AIX）の番ではなく、理想の流れ（${p.contactLabel}頃から探す）を伝えて連絡の日を約束する返信の番（スタッフだけが知る情報は無い）。`;
}

/** この番の本文の芯（竹内さんの実送信 06-07 きむら・06-14 あいの文の形・数字と日付だけ差し替え）。決定論 */
export function farMoveInCoreText(p: { contactLabel: string; twoMonth?: boolean; startMonthLabel?: string }, customerName?: string | null): string {
  const name = (customerName ?? "").trim();
  // 2026-10-08 遠い先（竹内さん 10-06 カメ「弊社では2ヶ月前からお引越しのサポートをさせて頂いております。2028年1月からお部屋探しをさせて頂ければと思います」）
  //   ＋連絡の日の約束（カレンダーに置くため・parseContactPromise が読む形＝1ヶ月半前の型の2文目と同じ）
  if (p.twoMonth && p.startMonthLabel) return [
    "弊社では2ヶ月前からお引越しのサポートをさせて頂いております！！",
    `${p.startMonthLabel}からお部屋探しをさせて頂ければと思います😊！！`,
    `${p.contactLabel}に${name ? `${name}さん` : ""}のご条件に合ったお部屋をピックアップしお送りさせて頂きます！！`,
    "引き続き何卒よろしくお願い致します！！",
  ].join("\n");
  return [
    `お部屋を抑える事が出来るのが${HOLD_PERIOD_LABEL}となりますので、${p.contactLabel}頃から本格的にお部屋探しを進めて頂くのが理想の流れとなります！！`,
    `${p.contactLabel}に${name ? `${name}さん` : ""}のご条件に合ったお部屋をピックアップしお送りさせて頂きます😊！！`,
    "引き続き何卒よろしくお願い致します！！",
  ].join("\n");
}

export function farMoveInReplyLine(p: { contactLabel: string; moveInLabel: string; twoMonth?: boolean; startMonthLabel?: string }, customerName?: string | null): string {
  return `- 📅 入居の時期が先（${p.moveInLabel}）: この返信は「理想の流れを伝えて連絡の日を約束する」番（実際の竹内さんの LINE の型）。`
    + `本文の芯は次の文（${p.twoMonth ? 4 : 3}文）をこの順にそのまま使う（日付・語を変えない・言い換えない）:\n「${farMoveInCoreText(p, customerName).replace(/\n/g, "／")}」\n`
    + `前に足してよいのはお客様の入居の時期の受け止め（「かしこまりました！！」「${p.moveInLabel}のご入居とのことで」等）だけ。`
    + `物件は送らない・ご条件を並べた「ピックアップさせて頂きます」「出来次第お送り」等の今の約束は書かない（約束は${p.contactLabel}の1つだけ）。抑えられる期間を「40日」「2ヶ月」等に言い換えない`;
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. こちらの送信の「連絡の日の約束」（カレンダーに置く）
// ─────────────────────────────────────────────────────────────────────────────
/** こちらがやる事の語（連絡・送付・ピックアップ・探しの開始/再開・再相談） */
const OUR_VERB_RE = /ご連絡(?:させて|致し|いたし|差し上げ|します)|お送り(?:させて|致し|いたし|します)|ピックアップ(?:し|して|させて|を?開始)|(?:お部屋)?探し(?:を)?(?:させて|開始させて|再開させて)|再相談|ご提案させて|サポート(?:を)?(?:開始|再開)させて/;
/** 約束でない形（お客様にお願い・条件つき・確認の約束＝別の仕組み） */
const NOT_PROMISE_RE = /お気軽にご連絡|ご連絡(?:ください|下さい|頂|いただ)|(?:頂|いただ)けましたら|(?<!入り)次第|ございましたら|ありましたら|(?:させて|て)(?:頂|いただ)きました|(?:致|いた)しました|オススメ(?:いたします|致します|です)/;
/** 日付の後ろ: 連絡の時期を言う形 */
const AFTER_OK_RE = /^[）)]?\s*(?:頃|ごろ|辺り|あたり)?\s*(?:に入りましたら|になりましたら|に入ってから|に入り次第|から|に(?!向))/;
/** 日付の後ろ: 入居・申込・内覧・退去の日（連絡の日ではない） */
const AFTER_NG_RE = /^[）)]?\s*(?:頃|ごろ)?\s*(?:の|に|まで|から|以降|中|・)*\s*(?:ご?入居|お?引っ?越|お?引越|お?申込|お?申し込|ご?内覧|ご?内見|退去|向け|まで|頃まで|迄)|^\s*から\s*\d{1,2}月[^。、]{0,8}?(?:頃|ごろ)?(?:に|の)?\s*ご?入居/;
/** 「15日頃にご連絡」（日だけ）の形 */
const DAY_ONLY_RE = /(?<![\d月\/])(\d{1,2})日(?:頃|ごろ)?に[^。\n]{0,20}ご連絡(?:させて|致し|いたし)/;

export type ContactPromise = {
  contact: Ymd; sentence: string;
  /** ピックアップ・送付の約束（pickup）か連絡だけ（contact） */
  kind: "pickup" | "contact";
  /** 送った文にある入居の時期（「11月」「9月27〜30日頃」）。無ければ null */
  moveInLabel: string | null;
};

/**
 * こちらの送信の文から「〇月〇日にご連絡・ピックアップしお送り」の約束を読む（決定論）。
 *   日付が読める時だけ・送った日から2日以上先の日だけ（明日・今日の約束は【必ず】の今の仕組み）。読めなければ null
 */
export function parseContactPromise(text: string | null | undefined, sentIso: string | number): ContactPromise | null {
  const t = normalizeDateText(text);
  if (!t.trim()) return null;
  const sent = todayOf(sentIso);
  const sentences = t.split(/[。！!？?]+|\n{2,}/).map((s) => s.replace(/\s*\n\s*/g, "")).filter(Boolean);
  let moveInLabel: string | null = null;
  for (const s of sentences) {
    for (const mm of s.matchAll(DATE_RE_G())) {
      const after = s.slice((mm.index ?? 0) + mm[0].length);
      if (AFTER_NG_RE.test(after) && /入居|引っ?越|引越/.test(after.slice(0, 8))) { moveInLabel ??= mm[0].replace(/\s+/g, ""); }
    }
    const m2 = s.match(/(\d{1,2}月[^。、\n]{0,8}?)(?:頃|ごろ)?の?ご入居とのこと/);
    if (m2) moveInLabel ??= m2[1];
  }
  for (const s of sentences) {
    if (!OUR_VERB_RE.test(s) || NOT_PROMISE_RE.test(s)) continue;
    let found: Ymd | null = null;
    for (const mm of s.matchAll(DATE_RE_G())) {
      const after = s.slice((mm.index ?? 0) + mm[0].length);
      if (AFTER_NG_RE.test(after) || !AFTER_OK_RE.test(after)) continue;
      const r = resolveMatch(mm, sent);
      if (r) { found = r.ymd; break; }
    }
    if (!found) {
      const dm = s.match(DAY_ONLY_RE);
      if (dm) {
        const d = Number(dm[1]);
        const y = d >= sent.d ? sent.y : (sent.m === 12 ? sent.y + 1 : sent.y);
        const m = d >= sent.d ? sent.m : (sent.m === 12 ? 1 : sent.m + 1);
        if (d >= 1 && d <= lastDay(y, m)) found = { y, m, d };
      }
    }
    if (!found || daysBetween(sent, found) < 2) continue;
    const kind = /ピックアップ|お送り|探し|ご提案/.test(s) ? "pickup" : "contact";
    return { contact: found, sentence: s.trim().slice(0, 120), kind, moveInLabel };
  }
  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. カレンダーの行（【必ず】の約束と同じ仕組み・連絡の日の印【連絡日 YYYY-MM-DD】）
// ─────────────────────────────────────────────────────────────────────────────
/** 連絡の日の印（notes の1行目の末尾）。この日より前は待ちの約束（promise-timing.isWaitPromiseNotes）・当日からは今日の約束 */
export const CONTACT_DATE_MARK_RE = /【連絡日 (\d{4}-\d{2}-\d{2})】/;
export const contactDateMark = (p: Ymd) => `【連絡日 ${ymdStr(p)}】`;
/** 連絡の日の行の event_type（会話の画面の【必ず】から AIX【物件ピックアップした】を開く＝promise-calendar.promiseAixActionOf） */
export const CONTACT_EVENT_TYPE = "property_send";
const CONTACT_HOUR_JST = 10;

export function isContactPromiseNotes(notes: string | null | undefined): boolean {
  return CONTACT_DATE_MARK_RE.test(((notes ?? "").trimStart().split("\n")[0] ?? ""));
}
/** notes の連絡の日（YYYY-MM-DD・無ければ null） */
export function contactDateOfNotes(notes: string | null | undefined): string | null {
  const m = ((notes ?? "").trimStart().split("\n")[0] ?? "").match(CONTACT_DATE_MARK_RE);
  return m ? m[1] : null;
}

export type ContactEventRow = {
  title: string; event_type: string; customer_name: string | null; conversation_id: string;
  start_at: string; all_day: boolean; notes: string;
};

/** 約束 → カレンダーの行（title「〇〇さんに連絡（入居11月）」・連絡の日の 10:00 JST・【必ず】の約束の形） */
export function contactEventRow(p: ContactPromise, o: { customerName: string | null | undefined; conversationId: string; sentAt: string; moveInLabel?: string | null }): ContactEventRow {
  const name = (o.customerName ?? "").trim();
  const mv = (p.moveInLabel ?? o.moveInLabel ?? "").trim().slice(0, 16);
  const label = `${name ? `${name}さんに` : ""}連絡${mv ? `（入居${mv}）` : ""}`;
  const sp = jstParts(o.sentAt);
  const startAt = new Date(utcOf(p.contact) + CONTACT_HOUR_JST * 3600_000 - JST_OFFSET_MS).toISOString();
  return {
    title: label, event_type: CONTACT_EVENT_TYPE, customer_name: name || null, conversation_id: o.conversationId,
    start_at: startAt, all_day: true,
    notes: [
      `【必ず】${label}${contactDateMark(p.contact)}`,
      `約束: 「${p.sentence}」`,
      `AIX: 【物件ピックアップした】を送ったら完了（${p.contact.m}/${p.contact.d} にご連絡）`,
      `（${sp.m}/${sp.d} ${pad2(sp.hour)}:${pad2(sp.minute)} の送信から）`,
    ].join("\n"),
  };
}

export type OpenContactRow = { id: number; notes: string | null; is_done?: boolean | null };

/**
 * 送信1通での連絡の日の行の出し入れ（決定論）。
 *   閉じる: 物件・御見積書を送った（いつでも）／連絡の日の前日以降にこちらが送った（連絡した）／新しい日付の約束で置き換えた
 *   入れる: 送った文に連絡の日の約束があり、同じ日の未完了の行が無い時
 */
export function planContactPromiseSync(i: {
  open: ReadonlyArray<OpenContactRow>;
  promise: ContactPromise | null;
  sentAt: string;
  /** この送信で物件・御見積書を送った */
  delivered: boolean;
}): { closeIds: number[]; insert: boolean } {
  const open = i.open.filter((r) => !r.is_done && isContactPromiseNotes(r.notes));
  const sentDay = todayOf(i.sentAt);
  const closeIds = new Set<number>();
  const newDate = i.promise ? ymdStr(i.promise.contact) : null;
  for (const r of open) {
    const d = contactDateOfNotes(r.notes);
    if (!d) continue;
    if (newDate && d === newDate) continue; // 同じ約束の言い直し
    if (i.delivered || newDate) { closeIds.add(r.id); continue; }
    const [y, m, dd] = d.split("-").map(Number);
    if (daysBetween(sentDay, { y, m, d: dd }) <= 1) closeIds.add(r.id);
  }
  const insert = !!i.promise && !open.some((r) => contactDateOfNotes(r.notes) === newDate);
  return { closeIds: [...closeIds], insert };
}

/** 連絡の日が来ている（今日以前）未完了の行か。ターゲット一覧・要対応に「連絡の約束の日」として戻す */
export function contactDue(notes: string | null | undefined, nowMs: number): boolean {
  const d = contactDateOfNotes(notes);
  if (!d) return false;
  return d <= new Date(nowMs + JST_OFFSET_MS).toISOString().slice(0, 10);
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. 日付の無い連絡の約束（「来年再相談させて頂きます」「お時期が近づきましたらご連絡させて頂きます」）
//   2026-10-08 竹内さん「約束してカレンダーに入れる」＝日付の無い約束もカレンダーに入れる。日付は推測で作らない:
//   会話の画面の約束のバナーに「連絡の日を入れてください」の行を出し、スタッフが日付を選んだらカレンダーの【必ず】（連絡の日の行）に入れる。
//   戻す: CONTACT_PROMISE_UNDATED=off（サーバー）／NEXT_PUBLIC_CONTACT_PROMISE_UNDATED=off（画面）
// ─────────────────────────────────────────────────────────────────────────────
/** 先の時期を指す言い方（日付は無い）。今日・確認の約束（「確認出来次第」）・新着の待ち（promise-timing）は別の仕組み */
const UNDATED_CUE_RE = /来年|再来年|年明け|(?:春|夏|秋|冬)(?:頃|ごろ|先|以降|になりましたら|に(?:なり|入り)ましたら)|(?:お引っ?越し?の?|ご入居の?|お部屋探しの?)?(?:お?時期)(?:が|に)(?:来|近づ|近くな|なりましたら)|タイミングが(?:来|近づ)|その頃|頃になりましたら|近くなりましたら|近づきましたら|落ち着(?:き|かれ)ましたら|再相談|(?:数|[0-9０-９一二三]+)\s*[ヶか]月(?:後|先|程|ほど)/;
const UNDATED_EXCLUDE_RE = /新着|次第|本日|今日|明日|明後日|今週|来週/;
/** 日付の無い約束のこちらの動き（連絡・送付・ピックアップ・探し・再相談・ご案内・募集状況の確認） */
const UNDATED_VERB_RE = new RegExp(`${OUR_VERB_RE.source}|ご案内(?:させて|致し|いたし)|サポート(?:させて|致し|いたし)|(?:募集状況|空き状況|空室)[^。\n]{0,6}確認(?:させて|致し|いたし)`);

export type UndatedPromise = { sentence: string; sentAt: string };

/** こちらの送信1通から、日付の無い連絡・再開の約束の文（無ければ null）。日付の読める約束（parseContactPromise）は除く */
export function parseUndatedContactPromise(text: string | null | undefined, sentIso: string): UndatedPromise | null {
  if ((process.env.CONTACT_PROMISE_UNDATED ?? process.env.NEXT_PUBLIC_CONTACT_PROMISE_UNDATED ?? "").toLowerCase() === "off") return null;
  const t = normalizeDateText(text);
  if (!t.trim()) return null;
  if (parseContactPromise(t, sentIso)) return null;
  const sentences = t.split(/[。！!？?]+|\n{2,}/).map((s) => s.replace(/\s*\n\s*/g, "")).filter(Boolean);
  for (const s of sentences) {
    if (!UNDATED_VERB_RE.test(s) || NOT_PROMISE_RE.test(s) || UNDATED_EXCLUDE_RE.test(s) || !UNDATED_CUE_RE.test(s)) continue;
    return { sentence: s.trim().slice(0, 120), sentAt: sentIso };
  }
  return null;
}

/** 日付を選んだ時の印（notes に残す・同じ約束の文から2回入れない） */
export const UNDATED_FROM_MARK = "（日付の無い約束から・スタッフが日付を選んだ）";

/**
 * 会話の画面に「連絡の日を入れてください」を出す約束（無ければ null）。
 *   こちらの最後の会話文（資料文・画像以外）に日付の無い約束があり、その後に日付の約束・カレンダーの連絡の日の行が無い時だけ（60日以内）。
 * @param messages 古い順
 * @param contactRows この会話の連絡の日の行（未完了・完了どちらも・notes と作った時刻）
 */
export function pendingUndatedPromise(
  messages: ReadonlyArray<{ sender: string; text: string | null | undefined; createdAt: string }>,
  contactRows: ReadonlyArray<{ notes: string | null; created_at?: string | null }>,
  nowMs: number,
): UndatedPromise | null {
  const MATERIAL = /^\s*(?:【|🌟|[①-⑳]\s*【|\[(?:画像|動画|スタンプ|ファイル|通話リクエスト)\]|https?:\/\/|（室内イメージ）)/u;
  const staff = messages.filter((m) => m.sender === "staff" && (m.text ?? "").trim() && !MATERIAL.test(m.text ?? ""));
  const last = staff[staff.length - 1];
  if (!last) return null;
  const at = Date.parse(last.createdAt);
  if (!Number.isFinite(at) || nowMs - at > 60 * DAY) return null;
  const p = parseUndatedContactPromise(last.text, last.createdAt);
  if (!p) return null;
  // 約束の後に作った連絡の日の行（日付つきの約束・スタッフが選んだ日）があれば済み
  if (contactRows.some((r) => isContactPromiseNotes(r.notes) && (!r.created_at || Date.parse(r.created_at) >= at - 60_000))) return null;
  return p;
}

/** スタッフが選んだ日（YYYY-MM-DD）→ 連絡の日の約束（contactEventRow に渡す形）。今日より前・3年より先は null */
export function undatedPromiseToContact(p: UndatedPromise, ymd: string, nowIso: string | number): ContactPromise | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return null;
  const d: Ymd = { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
  if (!(d.m >= 1 && d.m <= 12 && d.d >= 1 && d.d <= lastDay(d.y, d.m))) return null;
  const today = todayOf(nowIso);
  const diff = daysBetween(today, d);
  if (diff < 0 || diff > 3 * 366) return null;
  return { contact: d, sentence: p.sentence, kind: /ピックアップ|お送り|探し|ご提案/.test(p.sentence) ? "pickup" : "contact", moveInLabel: null };
}

/**
 * 2026-11-13 作業員1（統括役・owner_questions 6e0adebc を閉じた件）: 入居の時期が先の会話で、連絡の日の約束の番ではない番（お礼・了承 等）にも、
 *   会社の事実（hold_period: 抑えられるのはお申込みから1ヶ月・入居の1ヶ月半前から本格的に探す）を事実の1行で渡す（指示は書かない・決めるのはブレイン）。
 *   2c0222c2（11/12・入居 2027年3月・条件のフォームの後の「よろしくお願いいたします！」）でブレインが「探し始めの時期（会社の方針）」を分からない事に出した。
 *   既定 off（FAR_MOVE_IN_FACT=on）。入居の始まりが今日から45日以上先の時だけ
 */
// 2026-11-13 作業員A: 11/13 束の試験で悪化0・既定 on（止める FAR_MOVE_IN_FACT=off）
export function farMoveInFactOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.FAR_MOVE_IN_FACT ?? "on").trim().toLowerCase() !== "off";
}
export function farMoveInFactLine(conditionMoveIn: string | null | undefined, nowIso: string, env?: Record<string, string | undefined>): string | null {
  if (!farMoveInFactOn(env) || !conditionMoveIn) return null;
  const r = resolveConditionMoveIn(conditionMoveIn, { nowIso });
  if (r.kind !== "future") return null;
  const days = daysBetween(todayOf(nowIso), r.start.ymd);
  if (!(days >= (farMoveInSearchNowOn(env) ? MOVE_IN_SEARCH_NOW_DAYS + 1 : 45))) return null; // 2026-12-07 竹内さん: 約110日以内は「1ヶ月半前から本格的に」を渡さない
  return `【会社の事実・探し始めの時期】入居の始まり ${r.start.label}（条件の入居時期「${r.start.evidence}」・約${days}日先）。お部屋を抑えられるのはお申込みから${HOLD_PERIOD_LABEL}なので、入居の1ヶ月半前から本格的にお部屋探しを始めるのが理想の流れ（会社の事実 hold_period）`;
}
