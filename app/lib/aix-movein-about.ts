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
// 2026-12-31 作業員W1（台帳 #2168・竹内さんの決め 7b576a28・統括役 12/31 16時台の書面2の OK）:
//   入居日の分かれ道（①物件について／②管理会社に確かめて確認した）を app/lib/movein-doc-route.ts の表1つで持ち、
//   ここの場面の証拠の注（R1）と出口（R4: 2段の直接・ブレインの値より証拠を使うか）がその表の道を使う。スイッチ AIX_MOVEIN_DOC_ROUTE（段階・既定 off）。
//   資料の読みが無い番（confirmTopic・contractTerms に入居の行が無い・off）は今まで通り（12/11 の読み）。
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { moveInDocRouteActive, moveInRouteOf, moveInDocRouteRuleText, moveInCaseFromDocs, moveInDocRouteMarks, MOVEIN_ROUTE_HAND, type MoveInCase, type MoveInDocSource } from "./movein-doc-route";
export { moveInRouteOf, moveInCaseOf, moveInCaseFromDocs, moveInDocRouteActive, aixMoveInDocRouteOn, MOVEIN_CASE_ROUTE, MOVEIN_CASES, MOVEIN_ROUTE_HAND, type MoveInCase, type MoveInRoute, type MoveInDocSource } from "./movein-doc-route";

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
export function moveInAboutDirect(i: { moveInAbout?: boolean; coreSource?: string | null; firstContact?: boolean; postApply?: boolean; broughtCount?: number; moveInCase?: MoveInCase | null }, env?: Env): boolean {
  if (!i.moveInAbout || !aixMoveInAboutOn(env)) return false;
  // 2026-12-31 作業員W1（#2168・7b576a28・AIX_MOVEIN_DOC_ROUTE 既定 off）: 資料で ②（退去予定・清掃中・入居日が分からない）に決まった番は直接にしない（約束・ブレインの手のまま）
  if (i.moveInCase && moveInDocRouteActive(env) && moveInRouteOf(i.moveInCase) === "mgmt") return false;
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
export function keepMoveInAboutOverBrain(ruleCheckPattern: string | null | undefined, brainValue: unknown, env?: Env, moveInCase?: MoveInCase | null): boolean {
  if (ruleCheckPattern !== MOVEIN_ABOUT_CHECK_PATTERN || !aixMoveInAboutOn(env)) return false;
  // 2026-12-31 作業員W1（#2168）: 資料で ② に決まった番は about_move_in を使わない（下の keepMoveInMgmtOverBrain が受け持つ）
  if (moveInCase && moveInDocRouteActive(env) && moveInRouteOf(moveInCase) === "mgmt") return false;
  const b = typeof brainValue === "string" ? brainValue.trim() : "";
  return !b || b === "null" || b === "mgmt_move_in" || b === MOVEIN_ABOUT_CHECK_PATTERN;
}

/**
 * 2026-12-31 作業員W1（#2168・7b576a28 ②・AIX_MOVEIN_DOC_ROUTE 既定 off）: 資料で ②（退去予定・清掃中・資料から入居日が分からない）に決まった番は、
 *   場面の証拠（資料を読む前に作られる＝about_move_in のことがある）・ブレインが入居日の値（about_move_in・mgmt_move_in・値なし）の時、確認した→入居日について（mgmt_move_in）を使う。
 *   ブレインが別の事（募集状況 等）を言った時はブレインのまま（keepMoveInAboutOverBrain と同じ線）。off・資料の読みが無い番は false（今まで通り）
 */
export function keepMoveInMgmtOverBrain(ruleCheckPattern: string | null | undefined, brainValue: unknown, env?: Env, moveInCase?: MoveInCase | null): boolean {
  if (!moveInCase || !moveInDocRouteActive(env) || moveInRouteOf(moveInCase) !== "mgmt") return false;
  if (ruleCheckPattern !== MOVEIN_ABOUT_CHECK_PATTERN && ruleCheckPattern !== "mgmt_move_in") return false;
  const b = typeof brainValue === "string" ? brainValue.trim() : "";
  return !b || b === "null" || b === "mgmt_move_in" || b === MOVEIN_ABOUT_CHECK_PATTERN;
}

/** ブレインへの場面の証拠の1文（check_pattern が about_move_in の時だけ・off は空） */
export function moveInAboutPromptNote(checkPattern: string | null | undefined, env?: Env): string {
  // 2026-12-31 作業員W1（#2168・7b576a28・AIX_MOVEIN_DOC_ROUTE 既定 off）: on は資料で分ける1文（表から作る）。場面の証拠は資料を読む前に作られるので、どちらかは資料の行で決める
  if (moveInDocRouteActive(env) && (checkPattern === MOVEIN_ABOUT_CHECK_PATTERN || checkPattern === MOVEIN_ROUTE_HAND.mgmt.checkPattern) && aixMoveInAboutOn(env)) {
    return checkPattern === MOVEIN_ABOUT_CHECK_PATTERN
      ? `／竹内さんの決め: ${moveInDocRouteRuleText()}。この番の部屋の資料の読みは、下の【🔎 お客様が聞いた入居・ペット・駐車場】か【📄 お客様が聞いた契約条件】の入居の行（行が無い時は資料を読めていない＝check_pattern 候補の about_move_in のまま・空室でも即入居でない物件は返信で入居日を言い切らない）`
      : "／竹内さんの決め（12/31 7b576a28・12/11 3b053f2f）: 会話で退去予定と分かる部屋の入居日は②＝本文で入居日を断言せず、先に確認の約束の返信→管理会社に確かめて"
        + ` AIX【${MOVEIN_ROUTE_HAND.mgmt.path}】（check_pattern=${MOVEIN_ROUTE_HAND.mgmt.checkPattern}）`;
  }
  if (checkPattern !== MOVEIN_ABOUT_CHECK_PATTERN || !aixMoveInAboutOn(env)) return "";
  return "／竹内さんの決定（12/11）: 退去予定でない物件の入居日の問いは、確認の約束の返信を挟まず AIX【物件確認した→物件について→入居日について】"
    + "（aix=property_check_result・check_pattern=about_move_in）から答える。資料に空室とあっても即入居でない物件はクリーニング中の事があるので、返信で入居日を言い切らない";
}

/**
 * 試験の印（場面の証拠が about_move_in の番だけ movein_about=1）。
 *   2026-12-31 作業員W1（#2168）: docs（brain-core の confirmTopic・contractTerms）を渡すと、AIX_MOVEIN_DOC_ROUTE が効く時だけ movein_doc_route（資料の分かれ道 1〜7・資料なし 9）も足す（off は今まで通り）
 */
export function moveInAboutMarks(e: { checkPattern?: string | null; scene?: string | null } | null | undefined, docs?: readonly MoveInDocSource[] | null, env?: Env): Record<string, number> {
  const base: Record<string, number> = e?.checkPattern === MOVEIN_ABOUT_CHECK_PATTERN ? { movein_about: 1 } : {};
  return docs ? { ...base, ...moveInDocRouteMarks(e, docs, env) } : base;
}

/** 出口（R4）が使う資料の分かれ道（brain-core の confirmTopic・contractTerms から・off・資料なしは null） */
export function moveInCaseForExit(docs: readonly MoveInDocSource[] | null | undefined, env?: Env): MoveInCase | null {
  return moveInDocRouteActive(env) ? moveInCaseFromDocs(docs) : null;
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
