// app/lib/viewing-lapse-done.ts — 2026-12-09 作業員D（統括役の頼み・竹内さんの決め「1つ見つかれば後回しにしない」KB 00a691b7）
//   viewing-status-update の cron は、日付が過ぎた viewing_history の「予定」を全部 lapsed（日付経過・実施は未確認）にしていた。
//   実物（12/09 の軽い読み）: lapsed 151行のうち 105行は、その日の「本日はお時間頂きありがとうございました」（翌日の「昨日は…」）を送っている
//   ＝実施済み。done は 13行しか無い。customer-state はお礼を見て読み替えるが、viewing_history の status をそのまま読む所
//   （成約の台帳・内覧の数え・AIX の材料・見張り等）は「実施は未確認」と取り違える。
//   → lapsed にする前に実施の手がかりを見て done（actual_date=予定日）にする。スイッチ VIEWING_LAPSE_DONE_CHECK（既定 off）。
//   手がかりは2つだけ（誤って done にしない線）:
//     ① スタッフのお礼 STAFF_VIEWING_DONE_RE（customer-state・行動台帳と同じ1か所）の「言っている日」＝予定日
//        「本日は」は送った日・「昨日は」は前の日。送った日だけで当てない（翌日の「本日は」は日をずらした内覧＝別の行が多い・実物 6/7）
//     ② AIX【内覧挨拶】の内覧後（greeting_viewing・app_sub_mode after…）を予定日に送った
//   当たらない行は今まで通り lapsed（customer-state の当日〜翌日の読み替えは別にそのまま）。
//   ③ 例外（目読み 12/09・統括役の頼みで22行を読んで見つけた3行）: その日の内覧はあったが、**この行の物件**は
//      「〇〇がお申込みが入ってしまいご内覧が出来ない」と別の部屋に替わっていた（82e4ac12・9f694e52・2efe46d5）。
//      行に物件名があり、行を作ってから予定日の終わりまでのスタッフの文の**同じ行**に、その建物名の頭と「案内／内覧が出来ない・申込が入・募集終了・成約」
//      があれば done にしない（lapsed のまま）。同じ文でも別の行（箇条書きの別の部屋）は見ない（37586702 は別の部屋の申込＝実際に内覧した）
import { STAFF_VIEWING_DONE_RE } from "./viewing-thread";
import { jstYmd } from "./jst-date";

export type LapseCandidate = { id: string; conversation_id: string; scheduled_date: string; property_name?: string | null; created_at?: string | null };
export type LapseStaffMsg = { conversation_id: string; text: string | null; created_at: string };
export type LapseAixLog = { conversation_id: string; aix_type: string | null; app_sub_mode: string | null; created_at: string };
export type LapseDecision = LapseCandidate & { to: "done" | "lapsed"; why: string };

const nfkc = (s: string | null | undefined) => (s ?? "").normalize("NFKC");
const YESTERDAY_RE = /昨日(?:は)?(?:お時間|ご内覧)/;
/** この部屋は見られなくなった（同じ行に建物名の頭があるときだけ使う） */
export const PROPERTY_UNAVAILABLE_RE = /(?:案内|内覧|内見)[^\n]{0,8}(?:出来|でき)(?:ない|ません|なく)|申し?込み?が入|募集(?:終了|停止)|成約/;

/** 物件名の建物の頭（NFKC・空白の前・5文字）。3文字未満は使わない */
export function buildingHead(name: string | null | undefined): string | null {
  const h = nfkc(name).trim().split(/\s/)[0].slice(0, 5);
  return h.length >= 3 ? h : null;
}

/** 行を作ってから予定日の終わりまでに、この行の部屋が見られなくなったとスタッフが書いたか */
export function propertyMarkedUnavailable(row: LapseCandidate, staffMsgs: readonly LapseStaffMsg[]): boolean {
  const head = buildingHead(row.property_name);
  if (!head) return false;
  const end = Date.parse(`${String(row.scheduled_date).slice(0, 10)}T23:59:59+09:00`);
  const start = row.created_at ? Date.parse(row.created_at) : end - 14 * 86_400_000;
  return staffMsgs.some((m) => {
    if (m.conversation_id !== row.conversation_id) return false;
    const t = Date.parse(m.created_at);
    if (!(t >= start && t <= end)) return false;
    return nfkc(m.text).split("\n").some((line) => line.includes(head) && PROPERTY_UNAVAILABLE_RE.test(line));
  });
}

function prevYmd(ymd: string): string {
  const t = Date.parse(`${ymd}T12:00:00+09:00`) - 86_400_000;
  return jstYmd(t);
}

/** お礼が言っている内覧の日（JST の YYYY-MM-DD）。お礼でなければ null */
export function thankedViewingYmd(text: string | null | undefined, createdAt: string): string | null {
  const t = nfkc(text);
  if (!STAFF_VIEWING_DONE_RE.test(t)) return null;
  const ms = Date.parse(createdAt);
  if (!Number.isFinite(ms)) return null;
  const sent = jstYmd(ms);
  return YESTERDAY_RE.test(t) ? prevYmd(sent) : sent;
}

export function isAfterGreetingLog(l: Pick<LapseAixLog, "aix_type" | "app_sub_mode">): boolean {
  return l.aix_type === "greeting_viewing" && /^after(?::|$)/.test(String(l.app_sub_mode ?? ""));
}

/** 日付が過ぎた「予定」の行ごとに done か lapsed かを決める（純関数） */
export function decideLapsedOrDone(rows: readonly LapseCandidate[], staffMsgs: readonly LapseStaffMsg[], aixLogs: readonly LapseAixLog[] = []): LapseDecision[] {
  const thanked = new Set<string>();
  for (const m of staffMsgs) { const d = thankedViewingYmd(m.text, m.created_at); if (d) thanked.add(`${m.conversation_id}|${d}`); }
  const greeted = new Set<string>();
  for (const l of aixLogs) { if (!isAfterGreetingLog(l)) continue; const ms = Date.parse(l.created_at); if (Number.isFinite(ms)) greeted.add(`${l.conversation_id}|${jstYmd(ms)}`); }
  return rows.map((r) => {
    const k = `${r.conversation_id}|${String(r.scheduled_date).slice(0, 10)}`;
    if ((thanked.has(k) || greeted.has(k)) && propertyMarkedUnavailable(r, staffMsgs)) return { ...r, to: "lapsed" as const, why: "property_unavailable" };
    if (thanked.has(k)) return { ...r, to: "done" as const, why: "staff_thanks" };
    if (greeted.has(k)) return { ...r, to: "done" as const, why: "aix_after_greeting" };
    return { ...r, to: "lapsed" as const, why: "no_sign" };
  });
}
