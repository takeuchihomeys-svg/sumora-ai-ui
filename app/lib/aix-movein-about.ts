// app/lib/aix-movein-about.ts — 物件の入居日の問いを AIX【物件確認した→物件について→入居日について】（about_move_in）から答える（純関数・DB/LLM なし）
//
// 2026-12-11 竹内さん（会話の頭8字 58ae93f3・14:27「ここの場合いつ頃入居になりますか？？」・KB【決定】P1）:
//   「これなんでAIXになっていないのか 物件についての入居日についてからおくるようにしたらスムーズになる
//    入居日については退去予定の物件じゃない場合はここから答えたら良いし 空室の場合は資料にかいているが即入居の物件出ない場合
//    クリーニング中の可能性もあるので念のためここのAIXの物件についての入居日についてのピッカーから送るようにする」
//   本番の外れ: 場面の証拠 S2_move_in が check_pattern=mgmt_move_in・timing=after_confirm（管理会社に確認の約束）を出し、
//   2段（rule:two_stage_promise(check_question)）が「管理会社に入居可能日を確認します」の約束の返信にした。
//   ピッカー about_move_in（12/10 作業員L2）はあるのに、ブレインの値の一覧に無く、場面の証拠も出さなかった（30日で about_move_in 0回）。
// 新（スイッチ AIX_MOVEIN_ABOUT_PICKER・段階で読む・既定 off）:
//   退去予定でない物件の入居日の問いは check_pattern=about_move_in・timing=now（約束を挟まず AIX を直接）。
//   退去予定の物件は今まで通り（mgmt_move_in・確認の約束）＝竹内さんの言葉で明言されていないので推測で変えない（統括役に1つ聞いている）。
//   off の時はどの関数も今まで通りの値を返す（プロンプト・印・道が1文字も変わらない）。
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;

export const MOVEIN_ABOUT_CHECK_PATTERN = "about_move_in" as const;

export const aixMoveInAboutOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean =>
  stagedOn("AIX_MOVEIN_ABOUT_PICKER", env, STAGE_OFF);

/**
 * 場面の証拠 S2_move_in の check_pattern と timing。
 *   on かつ 退去予定でない（unknown・vacant 等）→ about_move_in・now／それ以外（off・退去予定）→ mgmt_move_in・after_confirm（今まで通り）
 */
export function moveInScenePattern(propertyStatus: string | null | undefined, env?: Env): { checkPattern: "about_move_in" | "mgmt_move_in"; timing: "now" | "after_confirm" } {
  if (aixMoveInAboutOn(env) && propertyStatus !== "move_out_scheduled") return { checkPattern: MOVEIN_ABOUT_CHECK_PATTERN, timing: "now" };
  return { checkPattern: "mgmt_move_in", timing: "after_confirm" };
}

/**
 * 2段（two-stage）で、確認の約束（check・check_question）に倒れた番を AIX 直接（物件確認した）にするか。
 *   場面の証拠が about_move_in の番だけ（＝on・退去予定でない・物件を特定した入居日の問い）。
 *   初回・申込以降・お客様の持ち込み（募集状況の確認が先）は外す。
 */
export function moveInAboutDirect(i: { moveInAbout?: boolean; coreSource?: string | null; firstContact?: boolean; postApply?: boolean; broughtCount?: number }, env?: Env): boolean {
  if (!i.moveInAbout || !aixMoveInAboutOn(env)) return false;
  // 確認の約束のうち、聞かれた事の確認（check_question）と物件確認したの確認（check）だけ（内覧・室内写真・持ち込み・お仕事面は別の約束）
  if (!/^rule:two_stage_promise\((?:check|check_question)\)$/.test(i.coreSource ?? "")) return false;
  if (i.firstContact || i.postApply || (i.broughtCount ?? 0) > 0) return false;
  return true;
}

/**
 * ブレインの check_pattern より場面の証拠の about_move_in を使うか。
 *   ブレインが入居日の確認（mgmt_move_in）・値なしの時だけ（ブレインに資料の読みが無くても退去予定と書く外れがあった＝58ae93f3）。
 *   募集状況（availability）等の別の事を言った時はブレインのまま。
 */
export function keepMoveInAboutOverBrain(ruleCheckPattern: string | null | undefined, brainValue: unknown, env?: Env): boolean {
  if (ruleCheckPattern !== MOVEIN_ABOUT_CHECK_PATTERN || !aixMoveInAboutOn(env)) return false;
  const b = typeof brainValue === "string" ? brainValue.trim() : "";
  return !b || b === "null" || b === "mgmt_move_in" || b === MOVEIN_ABOUT_CHECK_PATTERN;
}

/** ブレインへの場面の証拠の1文（check_pattern が about_move_in の時だけ・off は空） */
export function moveInAboutPromptNote(checkPattern: string | null | undefined, env?: Env): string {
  if (checkPattern !== MOVEIN_ABOUT_CHECK_PATTERN || !aixMoveInAboutOn(env)) return "";
  return "／竹内さんの決定（12/11）: 退去予定でない物件の入居日の問いは、確認の約束の返信を挟まず AIX【物件確認した→物件について→入居日について】"
    + "（aix=property_check_result・check_pattern=about_move_in）から答える。資料に空室とあっても即入居でない物件はクリーニング中の事があるので、返信で入居日を言い切らない";
}

/** 試験の印（場面の証拠が about_move_in の番だけ movein_about=1） */
export function moveInAboutMarks(e: { checkPattern?: string | null } | null | undefined): Record<string, number> {
  return e?.checkPattern === MOVEIN_ABOUT_CHECK_PATTERN ? { movein_about: 1 } : {};
}

// ─── 文の型（2026-12-11 16:20 竹内さん・KB【決定】P1 b2bcbbe4・AIX_MOVEIN_ABOUT_PICKER の中） ───
//   「AIXの物件についての入居日についてのピッカーはこのような返信にするようにするように こうすればちゃんと質高いので」
//   手本（実送信 12/11・お客様「12/30に入居することは可能でしょうか？」）:
//     〇〇さん／お世話になっております！！／（空行）／はい！！／KSレジデンス上新庄303号室12月下旬でのご入居可能です😊！！／（空行）／お気に召されましたらお部屋お申込みさせていただきます！！
//   分かれ道（決定論）:
//     ①「はい！！」は、お客様の問いが「〇日（〇月〇旬）に入れますか」の形で、入居可能時期がその日に間に合う時だけ（「いつ頃入居になりますか」には付けない）
//     ② 時期はスタッフがピッカーに入れた値（画面は資料の値を先に入れる＝propertyAboutFacts）。字のまま使う
//     ③ 希望日より入居可能が遅い時は「はい！！」を付けない（その時の文は統括役に確認中＝決まるまで今の型の「最短で〜」の行）
//   現況が 居住中・退去予定 の時は今の型のまま（手本は空室の物件・退去予定の行を落とさない）

/** お客様の希望の日（問いが「〇日に入れますか」の形の時だけ）。月・日（旬は上旬1・中旬11・下旬21・末/月末 28・頭/初め 1） */
export type MoveInWish = { month: number; day: number; word: string };
const WISH_RE = /(\d{1,2})\s*[\/月]\s*(\d{1,2}日?|上旬|中旬|下旬|末|頭|初め|はじめ)?/;
const ASK_IN_RE = /入居(?:する|すること|出来|でき|可能|って|は)|入れ(?:ます|る)|住め(?:ます|る)|引っ?越(?:せ|し)/;
const QUESTION_RE = /[?？]|ですか|ますか|でしょうか|かな|可能か|できるか/;
export function moveInWishOf(text: string | null | undefined): MoveInWish | null {
  const t = String(text ?? "").normalize("NFKC");
  if (/いつ|何日|何月|どのくらい|どれくらい|最短/.test(t)) return null;
  if (!ASK_IN_RE.test(t) || !QUESTION_RE.test(t)) return null;
  const m = t.match(WISH_RE);
  if (!m) return null;
  const month = Number(m[1]);
  if (!(month >= 1 && month <= 12)) return null;
  const d = m[2] ?? "";
  const day = /^\d/.test(d) ? Number(d.replace(/日$/, "")) : /中旬/.test(d) ? 11 : /下旬/.test(d) ? 21 : /末/.test(d) ? 28 : 1;
  if (!(day >= 1 && day <= 31)) return null;
  return { month, day, word: m[0] };
}

/** 入居可能時期の始まり（「12月下旬」→12/21・「即入居」→今）。読めなければ null */
export function moveInTimingStart(timing: string | null | undefined): { month: number; day: number } | "now" | null {
  const s = String(timing ?? "").normalize("NFKC");
  if (/即|すぐ|今すぐ|即日/.test(s)) return "now";
  const m = s.match(/(\d{1,2})\s*[\/月]\s*(\d{1,2}日?|上旬|中旬|下旬|末|頭|初め|はじめ)?/);
  if (!m) return null;
  const month = Number(m[1]);
  if (!(month >= 1 && month <= 12)) return null;
  const d = m[2] ?? "";
  const day = /^\d/.test(d) ? Number(d.replace(/日$/, "")) : /中旬/.test(d) ? 11 : /下旬/.test(d) ? 21 : /末/.test(d) ? 28 : 1;
  return { month, day };
}

/** 希望日に間に合うか（fits＝入居可能の始まり ≦ 希望日・late＝遅い・unknown＝読めない）。月は今の月から先の12か月で並べる */
export function moveInWishFit(wish: MoveInWish | null, timing: string | null | undefined, nowMonth: number): "fits" | "late" | "unknown" {
  if (!wish) return "unknown";
  const st = moveInTimingStart(timing);
  if (!st) return "unknown";
  if (st === "now") return "fits";
  const ord = (m: number, d: number) => (((m - nowMonth) % 12) + 12) % 12 * 40 + d;
  return ord(st.month, st.day) <= ord(wish.month, wish.day) ? "fits" : "late";
}

export const MOVEIN_ABOUT_APPLY_LINE = "お気に召されましたらお部屋お申込みさせていただきます！！";

/**
 * 竹内さんの型（on の時だけ route が使う）。現況が空室でない時は null（今の型＝aboutMoveInTemplate のまま）。
 *   format の行: （時候の挨拶）／空行／［はい！！］／[物件名][号室]〜／空行／[誘導文]
 */
export function aboutMoveInTakeuchiTemplate(
  i: { status: string | null; moveInTiming: string; guidance?: "申込" | "内覧" | null },
  o: { customerText?: string | null; nowMonth: number; viewingLine: string; aboutViaRule: string },
): { label: string; format: string; rules: string; yes: boolean; fit: "fits" | "late" | "unknown" } | null {
  if (i.status !== "空室") return null;
  const wish = moveInWishOf(o.customerText);
  const fit = moveInWishFit(wish, i.moveInTiming, o.nowMonth);
  const yes = !!wish && fit === "fits";
  const now = moveInTimingStart(i.moveInTiming) === "now";
  const consult = /相談|応相談|未定|調整/.test(String(i.moveInTiming ?? "").normalize("NFKC"));
  const main = fit === "late"
    ? "[物件名][号室]は最短で[入居可能時期]からのご入居となります！！"
    : now ? "[物件名][号室]すぐにご入居可能です😊！！"
    : consult ? "[物件名][号室]のご入居日はご相談頂ける形となります！！"
    : "[物件名][号室][入居可能時期]でのご入居可能です😊！！";
  const lead = i.guidance === "内覧" ? o.viewingLine : MOVEIN_ABOUT_APPLY_LINE;
  return {
    label: "入居日",
    format: `（時候の挨拶）\n\n${yes ? "はい！！\n" : ""}${main}\n\n${lead}`,
    rules: `・この型の行・空行・記号（！！・😊）をそのまま使う。「確認させて頂きました」「現在空室となっております」の行は書かない
・[物件名]はスタッフ入力の「物件名」をそのまま使う（号室はスタッフ入力にある時だけ「○○号室」・物件名と号室の間に空白を入れない）
・[入居可能時期]はスタッフ入力の字のまま使う（日付・時期を作らない・言い換えない・「12月下旬」等）
・「はい！！」の行は型にある時だけ書く（足さない・消さない）
${o.aboutViaRule}`,
    yes,
    fit,
  };
}
