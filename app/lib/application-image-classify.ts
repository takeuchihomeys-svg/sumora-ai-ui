// app/lib/application-image-classify.ts — 申込の段のお客様の画像は 種類だけ分けて書き起こしをしない（サーバー専用・2026-12-02 作業員A）
//   竹内さんの決め（12/02 昼・fact_owner_decisions_1202_night）: 申込の間に AI が読むのはスタッフが送る物件資料だけ（お客様の書類は読まない）。
//   今まで: お客様の画像は申込の間も Claude Vision で書き起こし、本人確認・収入の書類だけ書き起こしを保存しなかった（personal-document-guard）。
//   on の時: 申込以降の会話（DRAFT_SKIP_STATUSES）のお客様の画像は、Vision に 種類の1行だけを頼み（中の文字は書き出させない・max_tokens 20）、書き起こしは保存も材料にもしない。
//     種類（image_type）は今まで通り残る＝「申込の画像が届いた」印と申込中への自動の切り替え（autoPromoteApplyingOnFormImage）はそのまま動く。
//   スイッチ APPLICATION_IMAGE_CLASSIFY_ONLY（既定 off・段階で読む）。個人の情報の守り＝純関数の試験と YUMA での確かめの後に既定 on（統括役の決め）
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { DRAFT_SKIP_STATUSES } from "./conversation-status";

type Env = Record<string, string | undefined>;
export const applicationImageClassifyOnlyOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("APPLICATION_IMAGE_CLASSIFY_ONLY", env, STAGE_OFF);

/** 会話の状態がこの扱い（申込以降）か（純関数） */
export function classifyOnlyForStatus(status: string | null | undefined, env?: Env): boolean {
  return applicationImageClassifyOnlyOn(env) && DRAFT_SKIP_STATUSES.has(String(status ?? "").trim());
}
/** 種類だけを頼む文（中の文字・数字・名前・住所は書き出させない） */
export const VISION_CLASSIFY_ONLY_PROMPT = "画像の種類だけを1行で出力してください。形式は「TYPE: estimate|floor_plan|property_photo|id_document|income_document|other」の1行だけです。"
  + "画像の中の文字・数字・名前・住所・番号は一切書き出さないでください（書き起こしをしない）。";
export const VISION_CLASSIFY_ONLY_MAX_TOKENS = 20;
/** Vision の答えから種類だけを残す（書き起こしは捨てる） */
export function classifyOnlyResult(r: { imageType: string; content: string }): { imageType: string; content: string } {
  return { imageType: r.imageType, content: "" };
}

type Db = { from: (t: string) => { select: (c: string) => { eq: (k: string, v: string) => { maybeSingle: () => PromiseLike<{ data: unknown }> } } } };
/** webhook から呼ぶ1つの口（会話の状態を1行だけ読む・off の時は読まない）。読めない時は false（今まで通り） */
export async function classifyOnlyForConversation(db: unknown, convId: string | null, env?: Env): Promise<boolean> {
  try {
    if (!convId) return false;
    // 2026-12-08 作業員A（統括役・C の点検の穴）: 画像の取り込み（fetchAndUploadLineImage）は会話の入れ物の外なので、この会話の段（yuma・pct）で読む。
    //   表の読みは 300ms で打ち切り・失敗は env だけ（今と同じ）
    const { withConversationStage } = await import("./staged-conv-server");
    if (!(await withConversationStage(convId, () => applicationImageClassifyOnlyOn(env)))) return false;
    const { data } = await (db as Db).from("conversations").select("status").eq("id", convId).maybeSingle();
    return DRAFT_SKIP_STATUSES.has(String((data as { status?: string | null } | null)?.status ?? "").trim());
  } catch { return false; }
}
