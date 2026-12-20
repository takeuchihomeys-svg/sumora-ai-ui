// app/lib/move-in-line.ts — 入居の時期と期限の1行（ブレインの材料・既定 off・印 move_in_line）と、入居の時期の読み（作業員A の時間の地図の入力）（純関数・DB/LLM なし）
// 2026-11-27 作業員L（竹内さん 11/27「現状の把握…細分化」・葉×出す側の表の穴の4位: 入居の札は登録の条件に 63/90 番あるのに、ブレインに入居の時期の葉が無い＝判断の欄に一度も出ない）:
//   分け目（作業員A と決めた）: L＝入居の時期の読み（moveInFor）と材料の1行・A＝その読みを入力にした予定表（time-map）・逆算への渡し・葉の物差し。予定表は読み取りをやり直さない。
//   読み: 登録の条件（property_customers.move_in_time・parseMoveInWant）を先に、会話の新しいお客様の言い直し（入居・引越の語がある通・resolveMoveInStart）があれば上書き。
//   切替: MOVE_IN_LINE=on（既定 off）。申込以降は呼ぶ側で出さない。事実だけ（道の言葉は書かない）
import { parseMoveInWant } from "./move-in-want";
import { resolveMoveInStart } from "./contact-promise";
// 申込の目安の幅は作業員A の時間の地図と同じ定数（同じ数を2か所で持たない）。出所: 竹内さんの決定 10/20（KB 9b8dbfca・申込から入居まで1ヶ月以内がほとんど・1ヶ月前の申込がスムーズ）・審査期間 14日（KB 5bd1480b）
import { APPLY_LEAD_DAYS } from "./time-map";

type Env = Record<string, string | undefined>;
// 2026-12-09 作業員C（統括役の頼み・#808）: 11/27 に作ってから試験が無く、本番の env にも無いまま off だった（上げ忘れ）。段の表（rollout_overrides）でも読む形に（APPLY_READINESS_WIDE と同じ直し・既定 off は変えない）
export const moveInLineOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("MOVE_IN_LINE", env, STAGE_OFF);
/** 作業員A の時間の地図の入力の形 */
export type MoveInInput = { kind: "date" | "range" | "unknown"; startYmd?: string | null; endYmd?: string | null; source?: "registered" | "conversation" | null; label?: string | null };
const pad = (n: number) => String(n).padStart(2, "0");
const ymdOf = (p: { y: number; m: number; d: number }) => `${p.y}-${pad(p.m)}-${pad(p.d)}`;
const MOVE_WORD_RE = /入居|引越|引っ越|住み始め|退去|更新/;
/** 入居の時期（純関数）。会話の言い直しは、登録の条件より後のお客様の通で入居・引越の語がある物だけ（内覧の日などを入居と取り違えない） */
export function moveInFor(i: { registered?: string | null; registeredAt?: string | null; customerMsgs?: ReadonlyArray<{ text: string | null; created_at: string }>; nowIso: string }): MoveInInput {
  const msgs = [...(i.customerMsgs ?? [])].filter((m) => MOVE_WORD_RE.test(String(m.text ?? "")) && (!i.registeredAt || m.created_at > i.registeredAt)).sort((a, b) => b.created_at.localeCompare(a.created_at));
  for (const m of msgs) {
    const s = resolveMoveInStart(m.text, m.created_at);
    if (s && ymdOf(s.ymd) >= i.nowIso.slice(0, 10)) return { kind: "date", startYmd: ymdOf(s.ymd), endYmd: null, source: "conversation", label: s.label };
  }
  const w = parseMoveInWant(i.registered ?? null, { registeredAt: i.registeredAt ?? null, today: i.nowIso });
  if ((w.kind === "by" || w.kind === "asap") && w.wantBy) return { kind: "date", startYmd: w.wantBy, endYmd: null, source: "registered", label: w.label };
  if (w.kind === "after" || w.kind === "vague") return { kind: "unknown", startYmd: null, endYmd: null, source: "registered", label: w.label };
  return { kind: "unknown", startYmd: null, endYmd: null, source: null, label: null };
}
/** 材料の1行（事実だけ・日にちが読めない時は空）。あと何日・申込の目安（入居の APPLY_LEAD_DAYS.from〜to 日前＝作業員A の時間の地図・逆算と同じ定数） */
export function moveInLine(mi: MoveInInput, nowIso: string): string {
  if (mi.kind === "unknown" || !mi.startYmd) return "";
  const days = Math.round((Date.parse(`${mi.startYmd}T00:00:00+09:00`) - Date.parse(`${nowIso.slice(0, 10)}T00:00:00+09:00`)) / 864e5);
  const [, m, d] = mi.startYmd.split("-").map(Number);
  const from = mi.source === "conversation" ? "お客様の会話" : "登録の条件";
  return `【入居の時期と期限】${m}/${d}${mi.label ? `（${mi.label}）` : ""}・あと ${days}日（${from}）・申込の目安は入居の${APPLY_LEAD_DAYS.from}〜${APPLY_LEAD_DAYS.to}日前`;
}

// 2026-12-08 作業員C（竹内さんの決定 12/08「お客様の条件の欄は全部 AIX ツールの採点・判断に届かせる」・統括役の直しの向き①）:
//   入居時期の欄が過ぎた時期のまま（「11月上旬」を12月に）の会話は、採点（MOVE_IN_WANT_PAST）にもブレインにも「今の入居の時期が分からない」が届いていなかった
//   （直近30日の入居時期の抜けの最多・お客様の会話に言い直しが無い）。推測で「すぐ」に読み替えず、事実と聞き直しの候補をブレインの材料の1行に。
//   moveInFor が会話の言い直し（今日以降の入居の日）を読めた時は出さない（新しい希望がある）。申込以降は呼ぶ側で出さない。
//   切替: MOVE_IN_PAST_LINE（段で読む・既定 off）・印 move_in_past_line
import { stagedOn, STAGE_OFF } from "./switch-stage";
export const moveInPastLineOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("MOVE_IN_PAST_LINE", env, STAGE_OFF);
/** 過ぎた入居の希望の1行（純関数）。setAtIso＝入居時期を最後に書いた時（条件の履歴→作った日）。過ぎていない・言い直しがある時は空 */
export function moveInPastLine(i: { registered?: string | null; setAtIso?: string | null; customerMsgs?: ReadonlyArray<{ text: string | null; created_at: string }>; nowIso: string }): string {
  const raw = String(i.registered ?? "").trim();
  if (!raw) return "";
  const w = parseMoveInWant(raw, { registeredAt: i.setAtIso ?? null, today: i.nowIso });
  if (w.kind !== "past") return "";
  if (moveInFor({ registered: raw, registeredAt: i.setAtIso ?? null, customerMsgs: i.customerMsgs, nowIso: i.nowIso }).source === "conversation") return "";
  const jst = new Date(Date.parse(i.nowIso) + 9 * 3600e3);
  const shown = raw.length > 30 ? `${raw.slice(0, 30)}…` : raw;
  return `【入居の時期（登録の希望が過ぎている）】登録の条件の入居時期「${shown}」は今日（${jst.getUTCMonth() + 1}/${jst.getUTCDate()}）より前の時期のまま・会話に新しい入居の時期の言い直しは無い（今の入居の時期は分からない＝入居の時期を聞き直す候補・推測で「すぐ」と読まない）`;
}
