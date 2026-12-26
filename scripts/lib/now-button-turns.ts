// scripts/lib/now-button-turns.ts — 「今のボタンで読む」印（台帳 #1826）の夜の台本 scripts/now-button-label.ts の純な部品（DB/LLM なし）
// 2026-12-26 作業員W2: 番の切り方は全部の記録の物差し（full-record-turns.fullTurnsOf）と同じ正本 turn-segments.turnSegmentsOf を使う
//   ＝#1682 の turns.jsonl の番と1つずつ同じ番になる（会話の頭8字＋番の最初の通の時刻で突き合わせる）。
//   番の中の押した AIX も fullTurnsOf と同じ取り方（番の最初の通の1秒前から番の終わりまでの最初の押下・押下の記録が無く AIX の通だけある時は unknown）。
//   手打ちの文は takeuchi_records（伏せ済み・竹内さんの sure の送信だけ）から取る＝本文を messages から読まない。記録の無い手打ち（従業員・書き手が文の癖だけ・
//   申込の書類で入れなかった送信）は数えるだけ。
import { turnSegmentsOf, FOLLOWUP_GAP_MS } from "./turn-segments";
import { PICK_REPLY, type TurnInput } from "../../app/lib/now-button";

export type NbMsg = { id: string; sender: string; created_at: string; staff_writer: string | null; is_aix_generated: boolean | null };
export type NbAix = { aix_type: string | null; check_pattern: string | null; created_at: string; sent_at: string | null };
/** takeuchi_records の1行（読むのは伏せた quote と context だけ） */
export type NbRec = { id: number; origin_ref: string; kind: string; said_at: string; conversation_id: string | null; scene_raw: string | null; quote: string; context: string | null; also_in: string[] | null; axis_values: Record<string, unknown> | null };

export type NbTurn = {
  conv8: string; at: string; endAt: string | null; joined: string;
  input: TurnInput;
  /** 手打ちの通のうち takeuchi_records の行がある物（origin_ref）・無い数 */
  typedRefs: string[]; typedNoRec: number;
  /** 番の AIX の通の記録（origin_ref・押した番での当たりを番の範囲で数える時に使う） */
  aixRefs: string[];
  /** 番の前のお客様の文（伏せ済み・最初の手打ちの行の context）。DeepSeek に渡すのはこれと手打ちの文だけ */
  customerContext: string | null;
};

/** 通の id → 記録（origin_ref が msg:<id>、または AIX の行の also_in に msg:<id>） */
export function recordByMessageId(recs: ReadonlyArray<NbRec>): Map<string, NbRec> {
  const m = new Map<string, NbRec>();
  for (const r of recs) {
    if (r.origin_ref.startsWith("msg:")) { const id = r.origin_ref.slice(4); if (!m.has(id)) m.set(id, r); }
  }
  for (const r of recs) {
    for (const a of r.also_in ?? []) if (a.startsWith("msg:")) { const id = a.slice(4); if (!m.has(id)) m.set(id, r); }
  }
  return m;
}

/** 1会話の竹内さんの番（古い順の通・押下の記録・通 id → 記録） */
export function nowButtonTurnsOf(convId: string, msgsIn: ReadonlyArray<NbMsg>, aix: ReadonlyArray<NbAix>, recByMsg: ReadonlyMap<string, NbRec>, o: { gapMs?: number } = {}): NbTurn[] {
  const ms = [...msgsIn].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const out: NbTurn[] = [];
  for (const sg of turnSegmentsOf(ms, { writer: "takeuchi", gapMs: o.gapMs ?? FOLLOWUP_GAP_MS })) {
    const ours = ms.slice(sg.start, sg.to);
    const m0 = ours[0];
    const endAt = sg.endAt;
    const inTurn = (a: NbAix) => { const at = a.sent_at ?? a.created_at; return Date.parse(at) >= Date.parse(m0.created_at) - 1000 && (!endAt || at < endAt); };
    const aixHere = [...aix].filter(inTurn).sort((a, b) => (a.sent_at ?? a.created_at).localeCompare(b.sent_at ?? b.created_at))[0];
    const aixMsg = ours.find((x) => x.is_aix_generated);
    const pressed: TurnInput["pressed"] = aixHere?.aix_type
      ? { aixType: aixHere.aix_type, checkPattern: aixHere.check_pattern }
      : aixMsg ? { aixType: "unknown", text: recByMsg.get(aixMsg.id)?.quote ?? null } : null;
    const typed: Array<{ text: string | null; at: string }> = [];
    const typedRefs: string[] = [];
    let typedNoRec = 0;
    let customerContext: string | null = null;
    const aixRefs = [...new Set(ours.filter((x) => x.is_aix_generated).map((x) => recByMsg.get(x.id)?.origin_ref).filter((x): x is string => !!x))];
    for (const x of ours) {
      if (x.is_aix_generated || x.staff_writer !== "takeuchi") continue;
      const r = recByMsg.get(x.id);
      if (!r || r.kind !== "sent_line") { typedNoRec++; continue; }
      typed.push({ text: r.quote, at: x.created_at });
      typedRefs.push(r.origin_ref);
      if (customerContext === null && r.context) customerContext = r.context;
    }
    out.push({ conv8: convId.slice(0, 8), at: m0.created_at, endAt, joined: sg.joined, input: { at: m0.created_at, pressed, typed }, typedRefs, typedNoRec, aixRefs, customerContext });
  }
  return out;
}

/** 画像・動画・ファイルの通（[画像] で始まる）か URL だけの通＝読む文が無い */
export function isMediaOnlyQuote(q: string | null | undefined): boolean {
  const s = String(q ?? "").trim();
  return !s || /^\[(?:画像|動画|ファイル|スタンプ|音声)\]/.test(s) || /^(?:https?:\/\/\S+\s*)+$/.test(s);
}
/** 押した番の AIX の通の文（画像・URL だけの通は外す・古い順） */
export function pressedTextsOf(turn: Pick<NbTurn, "aixRefs">, recByRef: ReadonlyMap<string, NbRec>): string[] {
  return turn.aixRefs.map((ref) => recByRef.get(ref)?.quote ?? "").filter((q) => !isMediaOnlyQuote(q));
}

/** 番の突き合わせの鍵（会話の頭8字＋番の最初の通の時刻をミリ秒に） */
export const turnKeyOf = (conv8: string, at: string): string => `${conv8}@${Date.parse(at)}`;

/**
 * 鍵の順に依らない JSON（同じ印をもう一度書かないための比べ）。jsonb は鍵の順を並べ替えて返す＝そのままの JSON.stringify では同じ物も違って見える。
 *   値が undefined の鍵は落とす（JSON.stringify と同じ）
 */
export function stableJsonOf(x: unknown): string {
  if (x === null || x === undefined || typeof x !== "object") return JSON.stringify(x ?? null);
  if (Array.isArray(x)) return `[${x.map((v) => stableJsonOf(v)).join(",")}]`;
  const o = x as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stableJsonOf(o[k])}`).join(",")}}`;
}

// ─── 夜の DeepSeek（迷う番だけ・伏せた文だけ） ────────────────────────────────────────────

export type PickCandidate = { key: string; button: string; picker: string | null; staffOnly: string; when: string };
const cut = (s: string, n: number) => (Array.from(s).length <= n ? s : `${Array.from(s).slice(0, n - 1).join("")}…`);

export const PICK_SYSTEM = [
  "あなたは不動産の仲介の LINE 対応の記録を分ける係です。",
  "スタッフが手で打って送った文が、今ある AIX のボタン（スタッフだけが知る情報＝管理会社に確かめた結果・募集状況・見積の金額・内覧の日時の確定・探した結果 等を、決まった形で送るボタン）のどれで送る物かを、候補の中から1つ選びます。",
  "どのボタンの中身でもなく、会話や物件の資料だけで書ける普通の返信なら reply を選びます。確かめる・探すという約束だけの文（まだ結果を言っていない）も reply です。",
  "答えは JSON だけ: {\"pick\": \"<候補の鍵 か reply>\", \"why\": \"<30字以内>\"}",
].join("\n");

/** 迷う番の問い（伏せた文だけ・候補はカタログの言葉） */
export function pickPromptOf(o: { typed: ReadonlyArray<string>; customerContext: string | null; candidates: ReadonlyArray<PickCandidate> }): string {
  const sent = o.typed.map((x, i) => `（${i + 1}）${cut(x.replace(/\s+\n/g, "\n").trim(), 600)}`).join("\n");
  const ctx = o.customerContext ? `\n\n直前のお客様の文（伏せ済み・参考）:\n${cut(o.customerContext.trim(), 300)}` : "";
  const cands = o.candidates.map((c) => `- ${c.key}: 【${c.button}】${c.picker ? `→${c.picker}` : ""}／送る中身: ${cut(c.staffOnly || "（定型の資料・フォーム）", 90)}／使う時: ${cut(c.when, 90)}`).join("\n");
  return `スタッフが手で打って送った文（伏せ済み）:\n${sent}${ctx}\n\n候補:\n${cands}\n- ${PICK_REPLY}: どのボタンでもない普通の返信`;
}

/** 答えの読み: 候補の鍵か reply だけを採る（それ以外は null） */
export function pickOf(j: Record<string, unknown> | null | undefined, keys: ReadonlyArray<string>): string | null {
  const p = typeof j?.pick === "string" ? j.pick.trim() : "";
  if (p === PICK_REPLY) return PICK_REPLY;
  return keys.includes(p) ? p : null;
}

/**
 * 夜の答えのファイル（now-button-llm.json・番の鍵と答えの鍵だけ・本文なし）。--llm の回が書き、--apply の回が読んで同じ答えで書く
 *   （答えを見てから表に書ける・DeepSeek を2度呼ばない）。2026-12-26 W2
 */
export type LlmPicksFile = { at: string; version: string; checkN: number; checkAgree: number; applied: boolean; picks: Record<string, string> };
/** 夜の答えのファイルを読む。版が違う・maxAgeH 時間より古い・形が崩れた時は null（使わない） */
export function parseLlmPicksFile(text: string | null | undefined, version: string, nowMs: number, maxAgeH = 24): LlmPicksFile | null {
  try {
    const o = JSON.parse(String(text ?? "")) as Partial<LlmPicksFile>;
    const atMs = Date.parse(String(o?.at ?? ""));
    if (!Number.isFinite(atMs) || nowMs - atMs > maxAgeH * 3_600_000 || nowMs < atMs - 60_000) return null;
    if (o.version !== version || typeof o.applied !== "boolean" || typeof o.checkN !== "number" || typeof o.checkAgree !== "number") return null;
    if (!o.picks || typeof o.picks !== "object" || Array.isArray(o.picks) || !Object.values(o.picks).every((v) => typeof v === "string")) return null;
    return { at: String(o.at), version: o.version, checkN: o.checkN, checkAgree: o.checkAgree, applied: o.applied, picks: o.picks as Record<string, string> };
  } catch { return null; }
}
