// app/lib/switch-acted-marks.ts — 作ったまま off の部品が「この番で効いた」試験の印（純・記録だけ・2027-01-02 作業員W2・#2253 Q4）
//
// 見つけた所: on にする前の関所 ① で「印なし」だけが欠けの部品が28本。印が無いと、
//   - 1本ずつの組・作業員の対（off/on）は触れた問題が0＝効いた問題を数えられず、悪化0でも「どちらとも」（段上げの関所は no_effect）
//   - 全部 on の組は on の側にだけ立つ印が無い＝その部品の問題を分けられない
//   ＝試験を積んでも ① が動かない。部品ごとに brain-core へ if を足すと型の流れの解析の上限（TS2563）を越える（12/27 の直し）。
// 理解の書面（決まり8）:
//   ①形＝合流（部品ごとに散らばった「効いた」を、返す meta の material_marks の1か所で拾う）。
//   ②前提＝入口は brain-core が既に持っている値（経過の読み・広げた通・材料の並べ替えの記録・読みの候補・帳面の押さえの予定）。
//     出口は meta.material_marks（答案の brain.material_marks・朝の読み・① の効き）。例外＝off の番・shadow の段（記録だけの段は効きでない）・値が空の番。
//   ③入れ物＝印の名 → {スイッチ・on の読み・効いたかの読み}の表（この表）。brain-core は値を渡すだけ（式の1か所・分かれ道を足さない）。
//   ④言い直し: 「スイッチが on で、その部品の出した物がこの番で空でない時だけ印を立てる。off では何を渡しても立たない」
// 自己点検（統括役の決め Q4「off の時に印が立たない事を確かめる」）: 表の行ごとに on の読みを先に見る＝off では立たない作り。
//   試験 app/lib/__tests__/switch-acted-marks.test.ts が行ごとに off で立たない・on で空の値は立たない・on で効いた値は立つ、を確かめる。
//   朝の読み（scripts/lib/night-results.readGroup）も、off の側の答案にこの表の印が立っていたら offMarked に出す（作りの外れを晩ごとに見張る）。
// 止める: 表の行を消す（印だけ・本番の判断と文は1字も変わらない）
import { turnElapsedOn } from "./turn-elapsed";
import { applyReadinessWideOn, applyReadinessMessages, detectApplyReadiness, buildApplyReadinessBrainNote, type ApplyReadiness } from "./apply-readiness";
import { materialPriorityMode } from "./material-priority";
import { readCandidatesMode } from "./brain-read-candidates";
import { timelineViewingHoldOn } from "./situation-timeline";
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { ownerBookOnlyBase } from "./owner-thinking-book";
import { viewingNoViewOnePropertyApplyOn, matchSubstateOf, isOneProperty, turnAimsAfterOn } from "./turn-aims-after";

type Env = Record<string, string | undefined>;
const envNow = (): Env => (typeof process !== "undefined" ? process.env : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

export type ActedSpec = { switch: string; on: (env: Env) => boolean; acted: (v: unknown) => boolean; note: string };

type Msg = { sender: string; text: string | null; created_at?: string | null };
/** 広げた通で申込の読みが変わった番（窓の通だけの読みと、広げた通の読みの材料の字が違う） */
function wideChanged(v: unknown): boolean {
  const o = obj(v);
  const wide = arr(o?.wide) as Array<{ sender: string; text: string | null; createdAt: string }>;
  const typed = arr(o?.typed) as Msg[];
  const now = o?.now as ApplyReadiness | undefined;
  if (!wide.length || !now) return false;
  const win = typed.map((m) => ({ sender: m.sender, text: m.text, createdAt: String(m.created_at ?? "") }));
  if (applyReadinessMessages(win, wide) === win) return false;
  return buildApplyReadinessBrainNote(detectApplyReadiness(win, Date.now())) !== buildApplyReadinessBrainNote(now);
}

/** 内覧なしの迷いの番で、話しているお部屋が1つ＝on で番の目的を申込の意思に変える番（turn-aims-after.substateForProperty と同じ線） */
function noViewOneProperty(v: unknown): boolean {
  const o = obj(v);
  return !!o && matchSubstateOf(typeof o.text === "string" ? o.text : null)?.id === "viewing_no_view_doubt" && isOneProperty(o.currentProperty);
}
/** 印の名 → 部品（2027-01-02 の8本・残りの「印なし」は部品の中の口で足す） */
export const SWITCH_ACTED: Readonly<Record<string, ActedSpec>> = {
  turn_elapsed_line: { switch: "TURN_ELAPSED_TWO_CHOICE", on: (e) => turnElapsedOn(e), acted: (v) => !!obj(v), note: "今の番からの経過の1行を材料に足した番（brain-core の turnElapsedNow）" },
  apply_readiness_wide: { switch: "APPLY_READINESS_WIDE", on: (e) => applyReadinessWideOn(e), acted: wideChanged, note: "窓の外の7日の通で申込の読みの材料が変わった番" },
  material_priority_moved: { switch: "MATERIAL_PRIORITY", on: (e) => materialPriorityMode(e) === "on", acted: (v) => arr(obj(v)?.moved).length > 0, note: "「まず見る3つ」を材料の先頭へ動かした番（shadow は選ぶだけ＝立てない）" },
  read_candidates_on: { switch: "BRAIN_READ_CANDIDATES", on: (e) => readCandidatesMode(e) === "on", acted: (v) => !!obj(v) && Object.keys(obj(v)!).length > 0, note: "一通の読みの候補をブレインが返した番（shadow は立てない）" },
  contract_terms_parking: { switch: "CONTRACT_TERMS_PARKING_REQUEST", on: (e) => stagedOn("CONTRACT_TERMS_PARKING_REQUEST", e, STAGE_OFF), acted: (v) => obj(v)?.byParking === true, note: "駐車場を借りたいと頼む文から資料の駐車場の行を読んだ番（contract-terms-answer-server の byParking）" },
  owner_book_only_base: { switch: "BRAIN_OWNER_BOOK_ONLY_BASE", on: (e) => ownerBookOnlyBase(e), acted: (v) => arr(v).length > 0, note: "考え方の本のカードを札「竹内さんの土台」だけから引いた番（親の BRAIN_OWNER_BOOK=on の時だけ引く）" },
  viewing_no_view_apply: { switch: "VIEWING_NO_VIEW_ONE_PROPERTY_APPLY", on: (e) => viewingNoViewOnePropertyApplyOn(e) && turnAimsAfterOn(e), acted: noViewOneProperty, note: "内覧なしの迷い×お部屋が1つの番（番の目的を申込の意思に変える・道は変えない）" },
  timeline_viewing_hold: { switch: "TIMELINE_VIEWING_HOLD", on: (e) => timelineViewingHoldOn(e), acted: (v) => arr(obj(v)?.holds).length > 0, note: "帳面で未確定の内覧の押さえを内覧の予定から分けた番" },
};

/** スイッチ → 印（試験の表 SWITCH_TARGET_MARK と突き合わせる） */
export const ACTED_MARK_OF_SWITCH: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(SWITCH_ACTED).map(([m, s]) => [s.switch, m]));

/** brain-core の meta.material_marks の式（印が1つも無ければ undefined＝今まで通り欄なし） */
export function switchActedMarks(base: Record<string, number>, values: Partial<Record<keyof typeof SWITCH_ACTED, unknown>>, env: Env = envNow()): Record<string, number> | undefined {
  const out: Record<string, number> = { ...base };
  for (const [mark, v] of Object.entries(values)) {
    const s = SWITCH_ACTED[mark];
    try { if (s && s.on(env) && s.acted(v)) out[mark] = 1; } catch { /* 印だけ */ }
  }
  return Object.keys(out).length ? out : undefined;
}
