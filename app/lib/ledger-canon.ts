// app/lib/ledger-canon.ts — AIX を通った資料の画像は AIX の読み（台帳 image-read-ledger）を正本にし、別の読み口が読み直さず同じ読みを引く（台帳 #2223・純関数＋小さな判定）
//
// 2027-01-01 作業員W2（竹内さん 01/01 14時台「物件のことはさ、AIX ツールと連携してさ…AIX ツール通ってる資料やったとしたらさ、そこに聞いたらさ、ちゃんと分かるようになるはず…
//   資料の読み取り能力も AIX ツールの方が読み取ってたりするから」・KB 9eb64800・c3be4761）
// 理解の書面（CLAUDE.md 8）:
//   ① 形: 合流。同じ画像を読む所が4本（AIX の台帳・送った画像の詳しい読み image_details・送った画像の物件名と値 sent_image_properties.facts・売上サポの行）に割れている。
//      AIX を通った画像は台帳に合流させる。分かれ道は1つ（台帳を引けた／引けない）＝引けない時だけ今まで通り読む。
//   ② 前提: 入口は画像の URL（と会話・分かる時は指紋）。台帳は物件の AIX で画像を選んだ時（先読み AIX_IMAGE_LEDGER_PREFETCH）と生成の時にできる。
//      例外: 申込中・線より前の守りは各読み口のまま（台帳を引く事は DeepSeek に新しく渡さない）／2部屋以上の一覧・物件でない資料は写さない（本文を持たない）／
//      ledger null（読みの途中）は無い物として扱う／売上サポの行の資料は行が正本（台帳も行から作る＝savedLedgerFromPickup）ので行を先に見る／AIX を通らない画像は今まで通り。
//   ③ 入れ物: 表 image_read_ledgers（URL が鍵・hash の索引・RLS）が既にある。足りないのは引く側だった:
//      findStoredLedger は覚えとその会話の生成ログ（直近40本）だけを見て表を見ない／ensureImageDetail は表を見ずに書き写しを読み直す／sent_image_properties.facts に出所の印が無い。
//      01/01 の本番 30日: 送った画像 969枚のうち AIX の読みがある 427枚・image_details が台帳を写した 129・読み直した 275（267 は台帳が先にあった）・facts は表にだけ台帳がある 286 が読み直し。
//   ④ 竹内さんの言葉の言い直し: AIX が読んで持っている資料の事は、返信・ブレインが別に読み直さず AIX に聞けば分かる。読みの力も AIX の方が上なので、そこにつなぐ。
// 戻す: AIX_LEDGER_CANON（段で読む・既定 off＝今と1字も変わらない）。試験: app/lib/__tests__/ledger-canon.test.ts・監査: scripts/audit-aix-ledger-canon.ts（aix_ledger:reuse／conflict）
import { stagedOn, STAGE_OFF } from "@/app/lib/switch-stage";
import type { ImageLedger } from "@/app/lib/image-read-ledger";

type Env = Record<string, string | undefined>;
export const ledgerCanonOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_LEDGER_CANON", env, STAGE_OFF);

/** 台帳をどこから引いたか（ログと監査の言葉） */
export type LedgerFrom = "mem" | "table_url" | "aix_log" | "table_hash";
export const LEDGER_FROM_JA: Readonly<Record<LedgerFrom, string>> = {
  mem: "処理の中の覚え", table_url: "表（URL）", aix_log: "その会話の生成ログ", table_hash: "表（同じ画像の指紋）",
};

/**
 * 引く順（純関数）。off＝今まで通り（覚え→その会話の生成ログ）。on＝覚え→表の URL→その会話の生成ログ→表の指紋。
 * 表の URL を生成ログより先にする訳: 先読みの読みは表にだけ残る（12/26 は物件の AIX 38回のうち生成ログに台帳があるのは 16回）。
 * 指紋を最後にする訳: 指紋を出すには画像を取りに行く（最大6秒）＝呼ぶ側が既に持っている時だけ使う
 */
export function ledgerLookupOrder(on: boolean, hasHash: boolean): LedgerFrom[] {
  if (!on) return ["mem", "aix_log"];
  return hasHash ? ["mem", "table_url", "aix_log", "table_hash"] : ["mem", "table_url", "aix_log"];
}

/**
 * 表から引いた台帳を、この会話の読みとして使ってよいか（純関数）。
 * 同じ会話の行はそのまま。別の会話の行（同じ URL・同じ指紋）は物件の資料の台帳だけ（物件でない資料の本文は会話をまたがせない）
 */
export function tableLedgerUsable(l: Pick<ImageLedger, "isProperty" | "kind"> | null, rowConversationId: string | null, conversationId: string | null): boolean {
  if (!l) return false;
  if (rowConversationId && conversationId && rowConversationId === conversationId) return true;
  return l.isProperty && l.kind === "property";
}

/**
 * 台帳の読みを image_details の1行にする（純関数）。物件の資料で条件の行がある時だけ・それ以外は null（読み直しの道へ）。
 * 形は /api/aix/action の「売上サポの行が無い資料は、台帳の条件の行を image_details にも写す」と同じ（model＝ledger:<台帳のモデル>）
 */
export function detailRowFromLedger(l: Pick<ImageLedger, "isProperty" | "kind" | "lines" | "model"> | null, imageUrl: string, conversationId: string | null):
  { image_url: string; conversation_id: string | null; kind: "property"; lines: string[]; model: string } | null {
  if (!l || !imageUrl) return null;
  if (!l.isProperty || l.kind !== "property") return null;
  const lines = (l.lines ?? []).map((x) => String(x ?? "").trim()).filter(Boolean);
  if (lines.length === 0) return null;
  return { image_url: imageUrl, conversation_id: conversationId, kind: "property", lines, model: `ledger:${l.model || "?"}` };
}

/** readResultFromLedger の印（property-image-read の読み結果が台帳から来たか） */
export const LEDGER_READ_RAW = "{\"ledger\":true}";
export const isLedgerRead = (raw: string | null | undefined): boolean => raw === LEDGER_READ_RAW;

/**
 * sent_image_properties.facts に付ける出所の印（on の時だけ・キー read_from＝"ledger"）。
 * src（"image"）は他の読み口が見ているので変えない＝印は別のキーにする（監査が reuse を数えられるように）
 */
export function withLedgerMark<T extends Record<string, unknown>>(facts: T, fromLedger: boolean, on: boolean): T & { read_from?: "ledger" } {
  if (!on || !fromLedger) return facts;
  return { ...facts, read_from: "ledger" as const };
}
