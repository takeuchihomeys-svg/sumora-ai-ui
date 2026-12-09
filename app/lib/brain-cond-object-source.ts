// app/lib/brain-cond-object-source.ts（純関数＋スイッチ・DB/ネットに触れない）
// 2026-12-09 作業員F（竹内さん「これほかにもこんなことおきていないか。類似の部分もしらべていくかたちで」・KB 00a691b7）
//
// ■ 何を直すか（同じ外れが別の道から出ていた）
//   12/08 の守り BRAIN_COND_OBJECT_GUARD（brain-cond-object-guard.ts）は、ブレインの condition_change_type を
//   reply-context ④（往復の型）と generate-reply の条件の注記の2か所でだけ止めていた。ところが同じ値は他にも7つの道で使われている:
//     ① generate-reply の「現在話している物件」の行（値があると「新条件に合うお部屋を新たに探してお送り」と書き手に言う）
//     ② brain-core の two-stage（値があると送れる候補が新しくても「今送れる物」にしない＝探す約束の返信へ）
//     ③ 条件の橋（generate-draft-bg-async・Haiku で条件を抜いて登録の条件を書く）
//     ④ 条件ブレイン（runConditionBrain・登録の条件を書く）
//     ⑤ AIX の要対応（aix-action-items・物件ピックアップ待ちなら自動の物件検索を積み直す）
//     ⑥ 2択（two-choice.isResayTurn）・出し切りの後の条件（ack-exhausted-reply）
//     ⑦ 中身の判定（reply-context.mergeBrainEvidence の kinds）
//   12/07〜12/09 の2日だけでも、お客様が持ち込んだ物件（画像の資料・SUUMO の URL）にブレインが equip_add／pickup_request を立てた番が
//   3会話 5番（3bc32fb5 12/09 朝・af78236a 12/07 16:35・3ec3e8a4 12/08 17:57/18:03）あった（scripts/audit-sent-scope-similar.ts）。
//   スタッフはどれも募集状況の確認（AIX 物件確認した）か見積で、条件の変更ではない。
//
// ■ 直し: 値の出口（ブレインの出力を読んだ直後）で1回だけ消す＝下流の全部の道が同じ答えを読む（道ごとに守りを足さない）。
//   消すのは brainCondPointsAtObject が当たる番（送った範囲の語・「ここは／この物件」の指し示し・物件の画像／URL の持ち込み）で、
//   かつ、その指し示しの行を除いたお客様の言葉に条件の言い方（readConditionStatements・「〜とこがいい」「〜で探して」）が残らない時だけ。
//   残る時（「保証金かからないとこがいいです」＋URL 等）は今まで通り（消す方向は誤りが条件の取りこぼしになるので緩く）。
//   スイッチ BRAIN_COND_OBJECT_SOURCE（段階で読む・既定 off）。off の時は何もしない（ログも出さない）。
import { brainCondPointsAtObject, SENT_SCOPE_RE, type BrainCondObjectReason } from "./brain-cond-object-guard";
import { readConditionStatements } from "./condition-reading";
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const brainCondObjectSourceOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("BRAIN_COND_OBJECT_SOURCE", env, STAGE_OFF);

/** 指し示し・持ち込みの行（これを除いた残りに条件の言い方があるかを見る） */
const POINTER_LINE_RE = /(?:^|[\s、。！!？?])(?:ここ|こちら|この(?:物件|お部屋|部屋))(?:は|って|の|なら|なんです|です|も)|^\s*(?:\[画像\]|【物件の)|https?:\/\//;
/** お客様の希望の言い方（readConditionStatements が読まない形も拾う＝残す側に倒す） */
//   2026-12-09 試験の問題に当てて足した: 指し示しの行と別に「〜物件ってどんな感じですか」「10月後半に入れるところとかありますか」（新しく探す問い・q183/q092）
const WISH_LINE_RE = /(?:とこ|ところ|物件|お?部屋|家)(?:が|の方が)?(?:いい|良い|希望)|(?:で|を)(?:探して|お願い)|希望(?:です|で|は)|(?:以内|以下|まで)(?:で|が)|(?:物件|お?部屋|ところ|とこ)(?:って|とか|は)?(?:あんまり|あまり|他に|ほかに)?(?:どんな|あります|ありません|ないです|ない(?:でしょう)?か|ないですかね)/;

export type CondObjectDrop = { reason: BrainCondObjectReason; kept: false } | { reason: BrainCondObjectReason; kept: true; why: string } | null;

/**
 * ブレインの condition_change_type を消す番か（純関数）。
 *   text: 未返信のお客様の言葉（画像の通は入らない＝brain-aix-feedback.unrepliedCustomerTurn の text）
 *   hasPropertyImage: その番に物件の画像（物件以外の画像だけでない）がある
 */
export function condObjectDropOf(input: { text: string | null | undefined; hasPropertyImage: boolean; sentAny: boolean; conditionChangeType: string | null | undefined }): CondObjectDrop {
  const cct = String(input.conditionChangeType ?? "").trim();
  if (!cct || cct === "none") return null;
  const own = String(input.text ?? "").normalize("NFKC");
  const reason = brainCondPointsAtObject(own + (input.hasPropertyImage ? "\n[画像]" : ""), { sentAny: input.sentAny });
  if (!reason) return null;
  const rest = own.split(/\n|(?<=[。！!？?])/).map((l) => l.trim()).filter((l) => l && !POINTER_LINE_RE.test(l) && !SENT_SCOPE_RE.test(l));
  const restText = rest.join("\n");
  if (restText) {
    const st = readConditionStatements(restText);
    if (st.length) return { reason, kept: true, why: `条件の言い方が残る:${st.map((s) => s.kind).join("・")}` };
    const w = WISH_LINE_RE.exec(restText);
    if (w) return { reason, kept: true, why: `希望の言い方が残る:${w[0]}` };
  }
  return { reason, kept: false };
}

/**
 * ブレインを呼ぶ前の印 cond_object_cand（on の時だけ・守りが当たりうる番＝ブレインが値を立てれば消す側）。
 * 影の比べ（brain-shadow の target_mark）が「on で変わりうる番」だけブレインを呼ぶための印。off の時は何もしない
 */
export function markCondObjectCandidate(input: { text: string | null | undefined; hasPropertyImage: boolean; sentAny: boolean }, marks: Record<string, number>, env?: Env): void {
  if (!brainCondObjectSourceOn(env)) return;
  const d = condObjectDropOf({ ...input, conditionChangeType: "equip_add" });
  if (d && !d.kept) marks.cond_object_cand = 1;
}

/**
 * brain-core から1行で呼ぶ: on で消す番なら parsed.condition_change_type を null にし、元の値は parsed.condition_change_type_raw に残す。
 * 印 cond_object_source（消した）・cond_object_source_kept（当たったが条件の言い方が残って消さない）。off の時は何もしない。
 */
export function applyCondObjectSource(parsed: Record<string, unknown>, input: { text: string | null | undefined; hasPropertyImage: boolean; sentAny: boolean }, marks?: Record<string, number>, conversationId?: string, env?: Env): void {
  if (!brainCondObjectSourceOn(env)) return;
  const cct = typeof parsed.condition_change_type === "string" ? parsed.condition_change_type : null;
  const d = condObjectDropOf({ ...input, conditionChangeType: cct });
  if (!d) return;
  if (d.kept) {
    if (marks) marks.cond_object_source_kept = 1;
    console.log(JSON.stringify({ tag: "brain:cond-object-source-kept", conversationId, cct, reason: d.reason, why: d.why }));
    return;
  }
  parsed.condition_change_type_raw = cct;
  parsed.condition_change_type = null;
  if (marks) marks.cond_object_source = 1;
  console.log(JSON.stringify({ tag: "brain:cond-object-source", conversationId, cct, reason: d.reason }));
}
