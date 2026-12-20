// app/lib/move-in-want-score.ts — 入居時期の希望が「いつまで」で読めない時の AIX ツールの採点の札（純関数・DB/LLM なし）
//
// 2026-12-08 作業員C（竹内さんの決定 12/08「お客様の条件の欄は全部 AIX ツールの採点・判断に届かせる」P1・統括役の直しの向き①③）
//   直近30日で、入居時期の希望があるのに採点に入っていない物件は 139行・お客様 17人（欄の中でいちばん多い抜け）。
//   原因は全部「読みの欠け」: 資料の入居時期は全部ある（渡しの欠けではない）。parseMoveInWant が by・asap 以外
//   （past＝過ぎた月の希望「11月上旬」を12月に／none＝「いつでも」「部屋があれば」／vague・after＝「冬」「来年」「5月以降」）
//   を返すと termsReasonCodes が札を付けず、採点にも理由にも出なかった。
//   - past  → MOVE_IN_WANT_PAST「入居時期: 古い希望（要確認）」。推測で「すぐ」に読み替えない・減点しない（統括役の決め①）
//   - none  → MOVE_IN_ANY「入居時期の縛り無し」。採点に通す（点は 0・保留にしない）（③）
//   - vague・after（と none のうち「来年」「冬」等）→ MOVE_IN_WANT_VAGUE「入居時期: 幅のある希望（要確認）」。月の幅での読みは次の段（③）
//   - none のうち上のどれでもない（「21日16時希望」＝内覧の日時が欄に入った物）→ MOVE_IN_WANT_UNREAD（要確認・縛り無しと読まない。入口の直しは②で別に）
//   スイッチ MOVE_IN_WANT_KINDS_SCORE（段で読む・既定 off＝今のまま札なし）。12/08 統括役: 段（yuma→pct→all）で上げられるように、
//   段はサーバーの口（property-pickups-server の recordPickupBatch・会話の入れ物の中で stagedOn）で読み、judgeProperty には opts.moveInKinds で渡す。
//   property-brain.ts は画面（/conditions のクライアント）からも読まれ、switch-stage の node:async_hooks をブラウザの束に入れると
//   Turbopack のビルドが落ちる（12/08 tsc-remote で確かめた）ので、このファイルと property-brain は段の表を import しない。
//   札が付くのは資料の表（terms）を渡す口だけ＝売上サポの記録（recordPickupBatch）だけ。画面・judge の API は terms を渡さないので変わらない
import type { MoveInWantKind } from "./move-in-want";

/** 段の名簿の名前（switch-stage の STAGED_SWITCHES・読むのはサーバーの口だけ） */
export const MOVE_IN_WANT_KINDS_SCORE = "MOVE_IN_WANT_KINDS_SCORE";

export const MOVE_IN_KIND_LABELS = {
  MOVE_IN_WANT_PAST: "入居時期: 古い希望（要確認・過ぎた時期のまま）",
  MOVE_IN_ANY: "入居時期の縛り無し（いつでも・物件次第）",
  MOVE_IN_WANT_VAGUE: "入居時期: 幅のある希望（要確認）",
  MOVE_IN_WANT_UNREAD: "入居時期: 読めない希望（要確認）",
} as const;
/** 「縛り無し」と読んでよい言い方（parseMoveInWant の none のうち）。「21日16時希望」（内覧の日時が入居時期の欄に入った物）・「来年」は入れない */
const ANY_RE = /いつでも|未定|次第|(?:物件|部屋|ところ|とこ|良い|いい)[^。]{0,8}(?:が?あれば|見つかれば)|決まって(?:い)?ない|決めていない|特に(?:無|な)し|こだわり(?:は)?(?:無|な)/;
const VAGUE_WORD_RE = /来年|再来年|春|夏|秋|冬|年明け|年度/;
export type MoveInKindCode = keyof typeof MOVE_IN_KIND_LABELS;

/** 照合（by・asap）で札が付かなかった時の札。希望が無い・by／asap（照合の札がある）・資料が無い時は null */
export function moveInKindCode(kind: MoveInWantKind | null | undefined, raw?: string | null): MoveInKindCode | null {
  if (kind === "past") return "MOVE_IN_WANT_PAST";
  if (kind === "none") {
    const s = String(raw ?? "").trim();
    if (!s) return null;
    if (ANY_RE.test(s)) return "MOVE_IN_ANY";
    if (VAGUE_WORD_RE.test(s)) return "MOVE_IN_WANT_VAGUE";
    return "MOVE_IN_WANT_UNREAD";
  }
  if (kind === "vague" || kind === "after") return "MOVE_IN_WANT_VAGUE";
  return null;
}
