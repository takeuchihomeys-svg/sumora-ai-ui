// app/lib/cond-unread.ts — 条件の読み残し（決定論の読みが読めなかった・言い方のまま残した）を集める（純関数・DB/LLM に触れない）
//
// 2026-12-11 作業員F（統括役・竹内さん 12/11 昼「何でこれ読みとるの弱いのか ブレイン判断できていないのか いろんな角度でりかいできていないのか
//   細部にこだわって強化する」・KB P1）:
//   今日の型（自転車・から・3キロの起点・並べた駅名・ペット不可・間取りの文・築年の言い方）は根が同じで、語の表に無い言い方を誰も見張っていなかった。
//   各読み（area-phrases・cond-text-numeric・floor-plan-column・move-in-deadline）を、今の列の値にもう一度当て、読めなかった言い方を集める。
//   毎朝の self-improve が「読み残しの言い方 上位10と人数」を1行出し（scripts/lib/cond-unread-daily.ts）、表に足す循環にする。
// 決まり:
//   - 読みは本番と同じ関数をそのまま使う（新しく読まない）。読めた／読めないの線は各読みの返りで決める。
//   - 言い方は型にまとめる（数字→N・「〇〇駅」→X駅・「〇〇区／市」→X区／X市）。個人の情報は入らない形にし、30字で切る。
import { readAreaPhrases } from "./area-phrases";
import { numericFromText } from "./cond-text-numeric";
import { normalizeFloorPlanColumn } from "./floor-plan-column";
import { resolveMoveInWindow } from "./move-in-deadline";
import { AREA_ORIGINAL_NOTE_HEAD } from "./desired-area-stations";

export type UnreadKind = "area" | "age" | "size" | "floor_plan" | "move_in";
export const UNREAD_KIND_JA: Record<UnreadKind, string> = { area: "エリア", age: "築年", size: "広さ", floor_plan: "間取り", move_in: "入居時期" };
export type Unread = { kind: UnreadKind; key: string };
export type UnreadRow = {
  desired_area?: string | null; floor_plan?: string | null; other_requests?: string | null; preferences?: string | null;
  move_in_time?: string | null; building_age?: number | null; floor_area_min?: number | null;
};

const nf = (s: unknown) => String(s ?? "").normalize("NFKC").trim();
/** 言い方を型にまとめる（数字・駅・区・市の名前を伏せる） */
export function unreadKey(s: string): string {
  return nf(s)
    .replace(/[0-9]+(?:\.[0-9]+)?|[一二三四五六七八九十]+(?=\s*(?:分|km|キロ|万|年|階|回|駅|畳|帖))/g, "N") // 漢数字は単位の前だけ（「近鉄八尾」の八は地名）
    .replace(/[^\s、,・/／()（）「」]{1,10}?駅/g, "X駅")
    .replace(/[^\s、,・/／()（）「」X]{1,6}?区/g, "X区")
    .replace(/[^\s、,・/／()（）「」X]{1,6}?市/g, "X市")
    .replace(/\s+/g, "")
    .slice(0, 30);
}
const noteOf = (other: string | null | undefined, head: string): string | null => {
  const l = String(other ?? "").split(/\r?\n/).map((x) => x.trim()).find((x) => x.startsWith(head));
  return l ? l.slice(head.length).trim() || null : null;
};
/** エリアの言い方の形（距離・時間・範囲・方角の語）。地名だけの節（難波・西区）は読み残しにしない */
export const AREA_SHAPE_RE = /\d+\s*分|km|キロ|圏内|圏|まで|から|付近|周辺|方面|沿い|沿線|エリア|寄り|近く|辺り|あたり|より|以内|乗り換え|乗換|通いやすい|行きやすい|出やすい/;
const DEADLINE_SOFT_RE = /いつでも|未定|最短|すぐ|即|早め|早く|可及的|物件次第|決まり次第|良い物件|いい物件|条件が合えば|次第/;
const AGE_WORD_RE = /築|新築|新しい|新しめ|浅い/;
const AGE_RELAXED_RE = /こだわらない|こだわりはない|気にしない|問わない|でも(?:可|いい|良い|大丈夫|OK|ok)|なくても|不要|以上/;

/** 1人の条件の列から読み残しを集める（純関数） */
export function condUnreadOf(r: UnreadRow, nowIso: string): Unread[] {
  const out: Unread[] = [];
  const push = (kind: UnreadKind, s: string) => { const key = unreadKey(s); if (key && !out.some((u) => u.kind === kind && u.key === key)) out.push({ kind, key }); };
  // エリア: 元の言い方（無ければ desired_area）の節のうち、形の語があるのに area-phrases が何も読めなかった節
  const areaText = noteOf(r.other_requests, AREA_ORIGINAL_NOTE_HEAD) ?? nf(r.desired_area);
  for (const seg of areaText.split(/[、,／/\n]|・(?=[^0-9])/).map((x) => x.trim()).filter(Boolean)) {
    if (!AREA_SHAPE_RE.test(nf(seg))) continue;
    if (readAreaPhrases(seg).length) continue;
    push("area", seg);
  }
  // 築年・広さ: その他・希望の文に当てる（cond-text-numeric と同じ読み）
  const text = [r.other_requests, r.preferences].map(nf).filter(Boolean).join("・");
  if (text) {
    const nr = numericFromText(text, true);
    if (r.building_age == null && nr.updates.building_age == null) {
      for (const seg of text.split(/[・、,\n。]/).map((x) => x.trim()).filter(Boolean)) if (AGE_WORD_RE.test(seg) && !AGE_RELAXED_RE.test(seg) && !/^(エリア|間取り)の元の言い方/.test(seg)) push("age", seg);
    }
    if (r.floor_area_min == null) for (const p of nr.pending) if (p.kind === "size_jo" || p.kind === "size_vague") push("size", p.quote);
  }
  // 間取り: 記号にそろえられない文
  const fp = normalizeFloorPlanColumn(r.floor_plan);
  if (fp.kind === "no_symbol" || fp.kind === "unsure") push("floor_plan", fp.original);
  // 入居時期: 期日にも「急がない言い方」にも読めない
  const mv = nf(r.move_in_time);
  if (mv && !resolveMoveInWindow(mv, nowIso) && !DEADLINE_SOFT_RE.test(mv)) push("move_in", mv);
  return out;
}

/** 人数の多い順に上位 n（同じ人は1回） */
export function unreadTop(rows: ReadonlyArray<Unread[]>, n = 10): Array<{ kind: UnreadKind; key: string; people: number }> {
  const m = new Map<string, { kind: UnreadKind; key: string; people: number }>();
  for (const us of rows) for (const u of us) { const k = `${u.kind}|${u.key}`; const c = m.get(k) ?? { kind: u.kind, key: u.key, people: 0 }; c.people++; m.set(k, c); }
  return [...m.values()].sort((a, b) => b.people - a.people || a.key.localeCompare(b.key)).slice(0, n);
}

/** 毎朝の1行 */
export function condUnreadLine(top: ReturnType<typeof unreadTop>, people: number, scanned: number, days: number): string {
  if (!scanned) return `- 条件の読み残し（${days}日）: 読む行なし`;
  return `- 条件の読み残しの言い方（${days}日・${scanned}人中 ${people}人）上位: ${top.length ? top.map((t) => `${UNREAD_KIND_JA[t.kind]}「${t.key}」${t.people}人`).join("・") : "なし"}（読みの表に足す候補・cond-unread）`;
}
