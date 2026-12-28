// app/lib/screening-static-texts-extra.ts — 網に通す前に取り除く、こちらの決まった文の足し分（作業員C・2026-12-10・統括役の決め）
//   12/09 晩の試験で「前の基準なし」と出た14問のうち13問は、前も今もブレインが null だった。元は審査の事情の網（screening-sensitive）が
//   こちらの道具の文（材料の欄の「答えの出所」・決まりの文の「夜職」等）に当たり、brain_fresh／brain_full を Claude に回して試験の歯止めで止まった事。
//   ここに置くのは、試験（testMode）のログ（llm-alt-provider の screeningHitLineForTest の line）で**本当に当たった文**だけ。
//   一字でも違えば残る（お客様の文は消えない）。網の語（RULES）は変えない。
//   今の表（screening-static-texts.ts の SCREENING_STATIC_TEXTS・既定で効く）には足さない: 本番で効かせると呼び先が Claude→DeepSeek に変わり答えが変わる。
//   スイッチ SCREENING_STATIC_TEXTS_EXTRA（既定 off・試験の係の examEnv で on → 試験で悪化0を見てから上げる）。
//   画面からも読まれ得る＝switch-stage を読まず、サーバーで置かれる globalThis.__switchStagedOn を使う（reply-context と同じ）
// ── DB の文の例外（統括役 12/25 の決め）────────────────────────────────────────────────
//   決まりは「お客様の値・他の会話の事情（RAG・Brain戦略・DB のナレッジの文）は入れない」。次の5本だけは例外として残す
//   （統括役の挙げた DB の5本のうち4本＋物件の資料の【条件】1本・2026-12-25 W1 が1本ずつ本文を読んで確かめた。本文はここに写さない）。
//   残す訳＝決まりの文・型の文で、お客様を特定できる事・そのお客様だけの事情（実際の会話から写した文）を含まない。
//     ・ai_reply_knowledge c4c9a0f3（「参照すべき重要ルール」の行・審査に不安があるお客様への返し方の決まり。お客様の文の写しは無い）
//     ・system_design_thinking 72b25e63 の題の頭（担当の札の竹内さんの決定の行）。12/14・12/21 の札の作り直しの後はどの札にも無い＝今は効いていない（次の見直しで外してよい）
//     ・aix_desk_cards property_check_result/mgmt_screening の入力欄の行（aix-pickers.ts の screening_topic の選択肢の名前をつないだ物）
//     ・system_design_thinking 2cefbfef の題の一節（mgmt_screening・mgmt_guarantor の札の竹内さんの決定の行）
//     ・物件の資料の【条件】の札の並び（物件の事実だけ・個人の情報は無い）
//   外した1本: ai_reply_knowledge f73752d8 の後ろの半分（その行はお客様が送った条件の文の写しを持ち、外していた半分もそのお客様の事情＝例外に当たらない）。
//   見直しの時: DB の本文が変わると一字どおりの取り除きは黙って効かなくなる（網に当たる側に戻るだけ＝お客様の事情は漏れない）。
//     試験のログの「本文に審査の事情」の当たりが増えたら、この5本の本文がまだ同じかを確かめる。札は作り直しの時に desk-card-screening-watch.ts が数える。
import { ANSWER_SOURCE_JA, STAFF_WHO_JA } from "./answer-source";
// 2026-12-28 作業員W1（台帳 #1972）: 決まった文を写しでなく元の定義から取る（どちらも import の無い定義だけのファイル＝輪にならない・switch-stage も node: も読まない）
import { GUARANTOR_TYPE_SCREENING_NOTE } from "./guarantor-companies";
import { AIX_PICKERS } from "./aix-pickers";
type StagedFn = (name: string, env: Record<string, string | undefined>, d: { kind: "off" }) => boolean;
// 2026-12-15 作業員W4（統括役の頼み・w4-nup-on1 で reply_generate が Claude の道に入り試験の歯止めで止まった穴）:
//   ① 前（main）の回は「指紋の名前を .env.local の値に戻して」回す（brain-exam の EXAM_ENV_FP）ので、係の examEnv の =on が前の回だけ消え、
//      前の回の下書き 7問が「滞納」「夜職」（こちらの決まった文）で止まり、比べが片側だけ壊れていた。→ 試験（LLM_TEST_MODE=deepseek-all）の中では既定で on
//      （=off を名指しした時だけ off）。本番（LLM_TEST_MODE なし）は今まで通り段で読む＝本番の呼び先は変わらない。
//   ② 今の回は COMPOSE_DECIDED の本質の帯の「［出所: 資料の値・…］」の「出所」が前科の語に当たっていた → 下の表に出所の札を足した（turn-contract の srcOf と同じ形）。
//   費用の漏れは無かった（止めた呼び出しは llm_usage_logs に test-blocked で残り、Claude には届いていない・12/15 の2回とも Claude の行は0）。
const examDeepseekAll = (env: Record<string, string | undefined>) => (env.LLM_TEST_MODE ?? "").trim().toLowerCase() === "deepseek-all";
export function screeningStaticExtraOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: StagedFn }).__switchStagedOn;
  const name = "SCREENING_STATIC_TEXTS_EXTRA";
  if (examDeepseekAll(env) && (env[name] ?? "").trim().toLowerCase() !== "off") return true;
  return g ? g(name, env, { kind: "off" }) : (env[name] ?? "").trim().toLowerCase() === "on";
}

/** 取り除く決まった文（testMode のログで当たった文だけ・出どころのファイルを添える）。8字未満は置かない（お客様の文と重なり得る） */
// 2026-12-12 作業員R3（統括役の頼み・W18 の夜の試験で brain_fresh が止まる根）: 12/10 20時〜12/12 0時の試験の出力 117本（exam-queue/results/*.out.log の
//   llm-alt「本文に審査の事情」の line）で、こちらの決まった文に当たった物だけ。お客様の値・他の会話の事情（RAG・Brain戦略・DB のナレッジの文）は入れない。
//   回数はその出力での当たり（重なりあり）。12/11 晩の c-dirfull-d-1211（W18 の確かめ）も brain_fresh が「出所」で 58回止まっていた
const EXTRA_RAW: string[] = [
  // app/lib/check-order.ts T2_question_fact の missing（確かめる順番・今の番の材料）。brain_fresh／brain_full が「出所」で前科に当たる（約230回）
  "答えの出所（会話・資料・会社の事実のどれにあるか）",
  // app/lib/check-order-guide.ts GUIDE_WHY.T8_cost の why（確かめる順番の「なぜ」）。brain_fresh が「出所」で前科に当たる（約110回）
  "対象の物件が決まっているか・会社の事実で答えられるかで、答えの出所が変わる",
  // app/lib/line-reply-prompts.ts SCREENING_BAN の allowNote（🚫 proposing／viewing フェーズ 絶対禁止ルール）。reply_generate が「滞納」で当たる（約140回）
  "お客様が審査・保証会社・滞納歴・職業・収入の不安を自ら発言した場合のみ可",
  // app/lib/line-reply-prompts.ts パターンK1 の1行。reply_generate が「夜職」で当たる（14回）
  "審査ハードル高い顧客（夜職・過去滞納歴・保証人なし）には STEP 2 と STEP 3 の間に「独立系保証会社でのご審査が可能です」を挟む",
  // aix_desk_cards（KB 72b25e63 の題＝竹内さんの決定の札・DB）。aix_desk_consult が「名義貸し」で当たる（約85回）。札は DB なのでログに出た所まで
  "竹内さんの決定: 名義貸し・審査面で怪しい話は AIX【電話をかける】で電話して状況と",
  // 2026-12-15 作業員W2（統括役・12/14 の札の作り直しで当たりが「名義貸し」から「外国籍」に移った・desk-card-screening-watch.ts）:
  //   aix_desk_cards の property_check_result/mgmt_screening の札の入力欄の行。出どころは aix-pickers.ts screening_topic の選択肢の名前（「／」でつなぐ）
  "保証人について／外国籍について",
  //   同じ札の題の行（KB 2cefbfef の題の一節・札では題が途中で切れるので切れない所まで）
  "中に審査内容の選択肢（職業・名義・保証人・外国籍・時期など）",
];
// 2026-12-15 作業員W4: 本質の帯（turn-contract の srcOf）の「［出所: <出所の名前>・」。名前は answer-source の正（ANSWER_SOURCE_JA・STAFF_WHO_JA）から作る＝名前が変わっても静かに外れない。
//   後ろの「・」まで含めて取り除く（お客様の文に「［出所: 資料の値・」が出る事は無い）。12/15 w4-nup-on1 で q563・q629 の下書きが「出所」で止まった
for (const [k, ja] of Object.entries(ANSWER_SOURCE_JA)) {
  if (k === "staff_only") for (const who of Object.values(STAFF_WHO_JA)) EXTRA_RAW.push(`［出所: ${ja}（${who}）・`);
  EXTRA_RAW.push(`［出所: ${ja}・`);
}
// 2026-12-16 作業員W4（統括役の頼み ②・w4-nup-ans-on1 の前の確かめ直し main 2490c5a）: 書き手の材料（compose-value-slots の値の札）の行
//   「- 答えの書き方（出所 K9 資料）: …」の「出所」が前科の語に当たり、reply_generate が試験の歯止めで4回止まった。
//   出所の名前（ANSWER_SOURCE_FORM の kind）は7種類で変わり得る＝前の決まった頭だけを外す（後ろの「K9 資料）」に網の語は無い）。
EXTRA_RAW.push("答えの書き方（出所 ");
// 2026-12-24 W1（統括役の頼み・12/23 rt-main-1223.out.log の「本文に審査の事情」205件のうち、今の表と足し分で取り除けず残った物から、こちらの決まりの文・物件の資料の字だけ）:
//   app/lib/template-echo-note.ts:43 のフォームの貼り返しの注（文の設計図の行）。reply_generate が「夜職」で当たる（14回）
EXTRA_RAW.push("審査に触れる実送信はお客様が夜職等と書いた時だけ");
//   ナレッジ ai_reply_knowledge c4c9a0f3（こちらの学びの決まりの文・お客様の値は無い）。reply_generate が「夜職」で当たる（番号つきで 16回）
EXTRA_RAW.push("夜職・給与明細なしなど審査に不安があるお客様には、審査の具体的な");
//   （ナレッジ ai_reply_knowledge f73752d8 の後ろの半分は 12/25 に外した＝頭の「DB の文の例外」の外した1本）
//   物件の資料の【条件】の札の並び（ログに出た所まで一字違わず・お客様の文に出ない長さ）。brain_full が「外国人」で当たる（6回）
EXTRA_RAW.push("【条件】ペット相談・外国人受け付け可能・業務利用可能・2人入居可能・保証人不要・高齢者");
// 2026-12-28 作業員W1（台帳 #1972・統括役 12/28 の決め 案A）: 写しでなく元の定義から取る（どちらの定義も変えない・網の RULES は緩めない・本番の文は1字も変えない）。
//   元が変われば足し分も同じ字になる。札の行の形や元の字とずれたら試験（screening-static-texts-extra.test の #1972 の塊）が落ちる。
//   ① guarantor-companies.ts の信用系の種類の説明（GUARANTOR_TYPE_SCREENING_NOTE.shinyou・竹内さんの定義の言葉）。竹内さんの実送信に入る1文で、
//      AIX の担当の札（guarantor_info の竹内さんの番）と会話の送った文から、担当の札の呼び出しが「過去の家賃滞納」で当たる（12/22〜12/27 の試験の出力で 51回）。
//      末の「！！」は外す（札の竹内さんの番は長さで切れ・送った文は記号が揺れる）。契約条件の返信の型（contract-terms-question.ts HOW.guarantor_company）の同じ1文もこれで外れる
//   ② aix-pickers.ts の【審査について（ご相談）】の国籍の欄（screening_nationality）を、札の入力欄の行の形（aix-desk-cards-build.ts の deskInputLabel）でつないだ物。
//      property_check_result/mgmt_screening の札の入力欄の行が「外国籍」で当たる（12/28 05:12 の札で確かめた・試験の出力にはまだ出ていない・12/15 の「保証人について／外国籍について」と同じ型）
//   LICC系の1文（mgmt_guarantor の札の竹内さんの番・「信用情報」で当たる・12/22〜12/27 で 4回）は元のコードに無い＝足さない
//     （札を作る側 aix-desk-cards-build.ts が、決まった文を外しても網に当たる番を札に載せない）
EXTRA_RAW.push(GUARANTOR_TYPE_SCREENING_NOTE.shinyou.replace(/[！!]+$/u, ""));
{
  const p = Object.values(AIX_PICKERS).flatMap((s) => s.pickers).find((x) => x.key === "screening_nationality");
  if (p?.options?.length) EXTRA_RAW.push(`${p.label}（${[...new Set(p.options.map((x) => x.label))].slice(0, 5).join("／")}）`);
}
export const SCREENING_STATIC_TEXTS_EXTRA: readonly string[] = EXTRA_RAW.filter((s) => typeof s === "string" && s.length >= 8);

export function stripScreeningStaticExtra(text: string, on: boolean = screeningStaticExtraOn()): string {
  if (!on) return text;
  let t = String(text ?? "");
  for (const s of SCREENING_STATIC_TEXTS_EXTRA) if (t.includes(s)) t = t.split(s).join(" ");
  return t;
}
