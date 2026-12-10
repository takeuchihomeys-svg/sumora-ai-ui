// app/lib/check-tag.ts — 確認の札（開いた確認の約束 → 結果が手元に → 結果を伝えた）。純関数・LLM/DB なし
//   2026-12-10 作業員F（竹内さん「それでおねがい」12/10 0時台・統括役の頼み・P0「スタッフだけが知る情報は AIX」）:
//     調べ（90日）: 約束から1時間内のお客様のお礼・相槌の番は 82 番中 51% で、スタッフが次に確認の結果を伝えた（AIX【物件確認した】108・手打ち 20）。
//       12時間を過ぎると 3%（電話や別の文で片付いたと思われる）。約束の無いまま電話で確かめてすぐ答えた番は、AI に「今確かめている」が見えない。
//     → 行動台帳の confirmation_promised（開く）／confirmation_reported（AIX・手打ちの結果の文・タスクの結果で閉じる）を「札」として1つにまとめ、
//       竹内さん 12/10「電話した後は内容をいれるように・テキストボックス表示してスタッフ入力」の電話の内容（callNotes）が入ったら
//       「結果が手元にある（in_hand）」にして、その内容を札の結果として持つ。お客様にはまだ伝えていないので closed にはしない
//       （closed にすると台帳の「報告済み」の行・recentDone が、伝えていない結果を伝えた事にしてしまう）。
//   記録: 台帳の facts.checkTag（既定で常に作る・判断は変えない）→ brain の digest.ck
//   材料: checkTagLine（スイッチ BRAIN_CHECK_RESULT_TURN・既定 off）。brain-core は overdue-nudge の1行の呼び口から読む
import type { LedgerEntry, LedgerSource } from "./action-ledger";
// switch-stage は node:async_hooks を読むので使わない（action-ledger は画面の束にも入る・staged-global は段階の口を globalThis から借りる）
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;

/** スタッフが電話の後に入れた内容（作業員L2 の入力欄・12/10 竹内さん）。object/propertyName は分かる時だけ */
export type StaffCallNote = { at: string; text: string; object?: string | null; propertyName?: string | null };

export type CheckTagState = "none" | "open" | "in_hand" | "closed";
export type CheckTag = {
  state: CheckTagState;
  /** 何を確かめるか（台帳の要件: 募集状況・ペット・初期費用 …） */
  object: string | null;
  propertyName: string | null;
  promisedAt: string | null;
  /** 約束からの時間（今の時刻まで・小数1桁） */
  hours: number | null;
  /** in_hand: 電話の内容（200字まで）／closed: 閉じた証拠の文 */
  result: string | null;
  resultAt: string | null;
  closedBy: LedgerSource | "call_note" | null;
};

const NONE: CheckTag = { state: "none", object: null, propertyName: null, promisedAt: null, hours: null, result: null, resultAt: null, closedBy: null };
const msOf = (iso: string | null | undefined): number => { const t = Date.parse(iso ?? ""); return Number.isFinite(t) ? t : NaN; };

/** 札（最後の確認の約束を見る）。entries は buildActionLedger の merged（fulfilledBy が付いた後） */
export function checkTagOf(entries: ReadonlyArray<LedgerEntry>, o: { nowMs: number; callNotes?: ReadonlyArray<StaffCallNote> | null }): CheckTag {
  let idx = -1;
  for (let i = entries.length - 1; i >= 0; i--) if (entries[i].kind === "confirmation_promised" && entries[i].status === "promised") { idx = i; break; }
  if (idx < 0) return NONE;
  const p = entries[idx];
  const pAt = msOf(p.at);
  const base = {
    object: p.detail.object ?? null,
    propertyName: p.detail.propertyName ?? null,
    promisedAt: p.at ?? null,
    hours: Number.isFinite(pAt) ? Math.round(((o.nowMs - pAt) / 3_600_000) * 10) / 10 : null,
  };
  const done = p.fulfilledBy != null ? entries[p.fulfilledBy] : undefined;
  if (done) return { ...base, state: "closed", result: (done.evidence ?? "").slice(0, 200) || null, resultAt: done.at ?? null, closedBy: done.source };
  const notes = (o.callNotes ?? []).filter((n) => (n.text ?? "").trim() && (!Number.isFinite(pAt) || msOf(n.at) >= pAt) && !(msOf(n.at) > o.nowMs));
  const note = notes.sort((a, b) => msOf(a.at) - msOf(b.at)).at(-1);
  if (note) return { ...base, propertyName: base.propertyName ?? note.propertyName ?? null, object: base.object ?? note.object ?? null, state: "in_hand", result: note.text.trim().slice(0, 200), resultAt: note.at, closedBy: null };
  return { ...base, state: "open", result: null, resultAt: null, closedBy: null };
}

export const checkResultTurnOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOnGlobal("BRAIN_CHECK_RESULT_TURN", env);

/** 約束から何時間までを「結果を伝える番」の候補にするか（12時間を過ぎると結果の番は 3%・24時間で切る） */
export const CHECK_TAG_MAX_HOURS = 24;

/** ブレインへの材料の1行（お客様の番で、札が open/in_hand・24時間以内の時だけ。off・当たらない番は ""） */
export function checkTagLine(tag: CheckTag | null | undefined, o: { isCustomerTurn: boolean }, env?: Env): string {
  if (!tag || !o.isCustomerTurn || !checkResultTurnOn(env)) return "";
  if (tag.state !== "open" && tag.state !== "in_hand") return "";
  if (tag.hours == null || tag.hours > CHECK_TAG_MAX_HOURS) return "";
  const what = [tag.propertyName, tag.object].filter(Boolean).join("の") || "確認事項";
  const h = tag.hours < 1 ? "1時間以内" : `${Math.round(tag.hours)}時間前`;
  const aix = "AIX【物件確認した】（管理会社の答え＝駐車場・設備・条件・交渉なら【確認した（条件・交渉）】）";
  if (tag.state === "in_hand") {
    return `【確認の札（材料）】${h}に約束した「${what}」の確認の結果がスタッフの手元にあります（電話の内容: ${tag.result ?? ""}）。`
      + `まだお客様に伝えていません。この番は結果を伝える番＝${aix}が候補。結果の中身はスタッフだけが知る事なので、返信の文に書かない。`;
  }
  return `【確認の札（材料）】${h}に「${what}」の確認を約束し、まだ結果を伝えていません。`
    + `確認の結果はスタッフだけが知る事なので、結果を伝える番なら${aix}が候補。結果がまだ無ければ、お客様の今の発言に返すだけ（確認の約束を言い直さない）。`;
}

/**
 * 2026-12-10 作業員F（統括役の頼み・影の比べの target_mark）: 確認の札の材料が実際に入った番だけ印 check_tag_line（字数）を立てる。
 *   on で札の1行が出る番＝on と off で材料が変わる番。off・当たらない番は何もしない（checkTagLine と同じ分かれ道）
 */
export function checkTagMarkInto(marks: Record<string, number>, tag: CheckTag | null | undefined, o: { isCustomerTurn: boolean }, env?: Env): void {
  const line = checkTagLine(tag, o, env);
  if (line) marks.check_tag_line = line.length;
}

/** digest.ck に残す形（札が無い番は undefined＝digest を太らせない）。brain-core の digest の1項目から呼ぶ（三項を brain-core に置かない・TS2563） */
// 2026-12-10 作業員L2代目（竹内さんの決定「電話の内容を入れるは電話完了した後に画面に表示・むきだしにしない」）: どの部屋（p）も残す＝AIX【電話する→電話終了後】の欄の初めの値に使う（記録だけ・digest.ck の1語は変えない）
export function checkTagDigest(tag: CheckTag | null | undefined): { s: CheckTagState; o: string | null; p?: string; h: number | null; r?: string; by?: string } | undefined {
  if (!tag || tag.state === "none") return undefined;
  return { s: tag.state, o: tag.object, ...(tag.propertyName ? { p: tag.propertyName.slice(0, 40) } : {}), h: tag.hours, ...(tag.result ? { r: tag.result.slice(0, 80) } : {}), ...(tag.closedBy ? { by: tag.closedBy } : {}) };
}

/** brain_decision_logs.digest.ck の1語（"状態|要件|時間|閉じた証拠"）。meta.check_tag（checkTagDigest の形）から作る。形の違う物は "" */
export function checkTagDigestStr(v: unknown): string {
  const d = v as { s?: unknown; o?: unknown; h?: unknown; by?: unknown } | null | undefined;
  if (!d || typeof d.s !== "string" || !["open", "in_hand", "closed"].includes(d.s)) return "";
  const clean = (x: unknown) => String(x ?? "").replace(/[|\s]/g, "").slice(0, 16);
  return [d.s, clean(d.o), typeof d.h === "number" ? String(d.h) : "", clean(d.by)].join("|");
}
