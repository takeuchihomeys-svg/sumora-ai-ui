// app/lib/aix-prefill.ts
// AIX を開いた時に「確認が要る所以外」を先に入れる値を決める（純関数・DB も fetch も持たない）。
//
// 2026-10-01 竹内「AIX 開いたら、確認した要件以外は全てセットされていて、スタッフは確認したことだけ入れたら良いようにするのが理想の形。
//   物件名等はセットされていて、スタッフは確認事項だけ入れていく形」（memory project_aix_prefill_direction）。
//
// 決まり（設計知見）:
//   ・値は必ず「出所」と組で返す（売上サポ・お客様が送った物件・送った資料・会話・登録の条件・AIX の記録）。画面は出所を見せ、スタッフが直せる
//   ・推測で埋めない（候補が2つ以上で決まらない時は null＝今までどおり候補ボタン）。可否・入居可能日・番地など資料や会話に無い事実はここで決めない
//   ・どの物件かは決定論で決める（設計知見「お客様の反応は物件ごと…物件の決定を LLM に任せると取り違える」）
//   ・線は実データで測った物だけ（下の各関数のコメントに数字。監査 scripts/audit-aix-prefill.ts）
//
// 記録: 画面は送る時に「自動で入れた値・出所・そのまま使ったか」を aix_usage_logs.prefill に残す（summarizePrefillUse）。
//   見張りで欄ごとの当たり率を数え、当たりの低い欄から直す。
import { withLatinHead } from "./latin-name-head";

export type PrefillSource = "pickup" | "customer_shared" | "staff_sent" | "conversation" | "conditions" | "aix_history" | "material" | "brain" | "viewing_record" | "sent_ledger";

export const PREFILL_SOURCE_LABEL: Record<PrefillSource, string> = {
  pickup: "売上サポ",
  customer_shared: "お客様が送った物件",
  staff_sent: "送った資料",
  conversation: "会話",
  conditions: "登録の条件",
  aix_history: "これまでの送付",
  material: "物件の資料",   // 2026-10-06 保証会社について: 資料の「保証会社」の見出しから（guarantor-material.ts）
  brain: "ブレインの読み",  // 2026-12-10 作業員D: 対象の物件（aix-target-property.ts・NEXT_PUBLIC_AIX_TARGET_PROPERTY）
  viewing_record: "内覧の記録",   // 2026-12-10 作業員D: 欄の先入れ（aix-field-prefill.ts・NEXT_PUBLIC_AIX_FIELD_PREFILL）
  sent_ledger: "送った物件の台帳", // 同上（家賃×月数の報酬）
};

export type Prefilled<T> = { value: T; source: PrefillSource; reason: string };

/** 画面の欄の横に出す文字（AixModal の既存「（会話から自動・違えば選び直し）」と同じ形） */
export function prefillNote(p: { source: PrefillSource } | null | undefined): string {
  return p ? `（${PREFILL_SOURCE_LABEL[p.source]}から自動・違えば直す）` : "";
}

// ─── 物件を送った種類（物件ピックアップした send_mode／物件オススメ pickup_type）────────────────
/**
 * 「前に物件を送ったか」の区切り。直前の1時間の送付は同じ回（物件ピックアップ→物件オススメの2連・送り直し）なので数えない。
 * 実測（2026-10-01・180日・YUMA 除く）: 物件ピックアップ 363件で 初回／新着の当たり 278件（77%）。外れは「条件広げ」52件（会話からは決められない）。
 *   物件オススメ（9/27〜の記録）21件で 17件（81%）。
 *   ⚠ 送付の表（sent_properties）で数えると新着の半分が「前の送付なし」になる（表に抜けが多い）→ AIX の記録で数える。
 */
export const PRIOR_SEND_GAP_MS = 60 * 60_000;
const PROPERTY_SEND_AIX = new Set(["property_send", "property_recommendation"]);

export type AixHistoryRow = { aix_type: string | null; created_at: string | null };

/** 1時間より前に物件（ピックアップ・オススメ）を送った回数 */
export function priorPropertySendCount(history: ReadonlyArray<AixHistoryRow>, nowMs: number): number {
  let n = 0;
  for (const h of history) {
    if (!h.aix_type || !PROPERTY_SEND_AIX.has(h.aix_type) || !h.created_at) continue;
    const t = Date.parse(h.created_at);
    if (Number.isFinite(t) && t < nowMs - PRIOR_SEND_GAP_MS) n++;
  }
  return n;
}

export function sendModePrefill(history: ReadonlyArray<AixHistoryRow>, nowMs: number): Prefilled<"normal" | "new_arrival"> {
  const n = priorPropertySendCount(history, nowMs);
  return n > 0
    ? { value: "new_arrival", source: "aix_history", reason: `前に物件を送った記録 ${n}回 → 新着` }
    : { value: "normal", source: "aix_history", reason: "物件を送った記録なし → 初回" };
}

export function pickupTypePrefill(history: ReadonlyArray<AixHistoryRow>, nowMs: number): Prefilled<"新規ピックアップ" | "新着1件"> {
  const n = priorPropertySendCount(history, nowMs);
  return n > 0
    ? { value: "新着1件", source: "aix_history", reason: `前に物件を送った記録 ${n}回 → 新着1件` }
    : { value: "新規ピックアップ", source: "aix_history", reason: "物件を送った記録なし → 初回" };
}

// ─── 物件名 ─────────────────────────────────────────────────────────────
/** 比べるための建物名（号室・階・空白を外す） */
export function propertyBaseName(s: string | null | undefined): string {
  return (s ?? "")
    .replace(/[　\s]+/g, " ")
    .replace(/\s*[0-9０-９A-Za-z\-ー－]{1,6}\s*号室\s*$/, "")
    .replace(/\s*[0-9０-９]{1,3}\s*階\s*$/, "")
    .replace(/\s+/g, "")
    .trim();
}

export type PropertyNameInput = {
  /** 売上サポで選んで渡された物件（「物件名 号室」・選んだ並び） */
  pickupNames?: ReadonlyArray<string>;
  /** お客様が今回の連投（こちらの最後の発言より後）で送ってきた物件名（customerSharedPropertyNames の name） */
  customerSharedThisTurn?: ReadonlyArray<string>;
  /** こちらが送った物件（「🌟〇〇 305号室」「【〇〇 305号室】」・新しい順） */
  staffSent?: ReadonlyArray<string>;
  /** お客様の今回の連投の文（改行でつないだ物） */
  customerTurnText?: string | null;
};

const uniqByBase = (xs: ReadonlyArray<string>): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of xs) {
    const b = propertyBaseName(x);
    if (!b || seen.has(b)) continue;
    seen.add(b);
    out.push(x.trim());
  }
  return out;
};

/**
 * 物件名の欄に先に入れる名前。決まらない時は null（今まで通り候補ボタン）。
 *   ①売上サポで選んだ物件（1件目）
 *   ②こちらが送った物件のうち、お客様が今回の発言で名前を出した物がちょうど1件
 *
 * ⚠ 監査（scripts/audit-aix-prefill.ts・物件確認した でスタッフが入れた物件名 73件）で外した決め方（2026-10-01）:
 *   ・「こちらが送った物件が1件だけ」→ 当たり1・外れ13（お客様は前に送った物件ではなく、自分で見つけた物件＝画像・URL を聞くことが多い）
 *   ・「お客様が今回送ってきた物件（共有文）が1件」→ 当たり2・外れ4（共有文の物件と、確かめた物件が別）
 *   入れて外れると取り違え（別の物件名で文が出来る）になるので、当たる形だけ残した。customerSharedThisTurn・staffSent の単独では決めない
 */
export function propertyNamePrefill(o: PropertyNameInput): Prefilled<string> | null {
  const pickup = uniqByBase(o.pickupNames ?? []);
  if (pickup.length) return { value: pickup[0], source: "pickup", reason: pickup.length > 1 ? `売上サポで選んだ ${pickup.length}件の1件目` : "売上サポで選んだ物件" };
  const sent = uniqByBase(o.staffSent ?? []);
  const turn = (o.customerTurnText ?? "").replace(/[　\s]+/g, "");
  if (!turn) return null;
  const named = sent.filter((s) => {
    const b = propertyBaseName(s);
    return b.length >= 3 && turn.includes(b);
  });
  return named.length === 1 ? { value: named[0], source: "conversation", reason: "お客様が名前を出した、送った物件" } : null;
}

/**
 * お客様の直近の連投（古い順のメッセージを受ける）。スタッフが一言返した後に AIX を開くこともあるので、
 * 末尾のこちらの発言は飛ばし、その前のお客様の発言の続きを返す
 */
export function customerTurnOf<M extends { sender?: string | null }>(messagesOldestFirst: ReadonlyArray<M>): M[] {
  const out: M[] = [];
  let i = messagesOldestFirst.length - 1;
  while (i >= 0 && messagesOldestFirst[i].sender !== "customer") i--;
  for (; i >= 0 && messagesOldestFirst[i].sender === "customer"; i--) out.unshift(messagesOldestFirst[i]);
  return out;
}

// ─── エリア ─────────────────────────────────────────────────────────────
/** 登録の条件の文（「エリア: 天王寺区、阿倍野区」「エリア：…」）からエリアを読む。無ければ null */
export function areaFromConditions(conditions: string | null | undefined): Prefilled<string> | null {
  const m = (conditions ?? "").match(/(?:^|[\n／|])\s*(?:希望)?エリア\s*[:：]\s*([^\n／|]+)/);
  const v = m?.[1]?.trim();
  if (!v || /^(?:なし|未定|不明|-|ー)$/.test(v)) return null;
  return { value: v.slice(0, 80), source: "conditions", reason: "お客様の登録の条件" };
}

// ─── 記録 ──────────────────────────────────────────────────────────────
export type PrefillUse = { value: string; source: PrefillSource; kept: boolean; final?: string };

/**
 * 送る時の記録（aix_usage_logs.prefill）。自動で入れた欄ごとに、そのまま使ったか（kept）と、直した時の最後の値。
 * 欄の名前は画面の state の名前（例: interiorPropertyName・sendMode）。比べる時は空白の違いを無視する。
 */
export function summarizePrefillUse(
  entries: ReadonlyArray<{ field: string; prefilled: Prefilled<string> | null | undefined; final: string | null | undefined }>,
): Record<string, PrefillUse> | null {
  const out: Record<string, PrefillUse> = {};
  const norm = (s: string | null | undefined) => (s ?? "").replace(/[　\s]+/g, "").trim();
  for (const e of entries) {
    if (!e.prefilled) continue;
    const kept = norm(e.prefilled.value) === norm(e.final);
    out[e.field] = { value: e.prefilled.value.slice(0, 80), source: e.prefilled.source, kept, ...(kept ? {} : { final: (e.final ?? "").slice(0, 80) }) };
  }
  return Object.keys(out).length ? out : null;
}

/** 記録に来た prefill を整える（知らない出所・壊れた形は落とす） */
export function sanitizePrefill(raw: unknown): Record<string, PrefillUse> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out: Record<string, PrefillUse> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,40}$/.test(k) || !v || typeof v !== "object") continue;
    const r = v as Record<string, unknown>;
    if (typeof r.value !== "string" || typeof r.kept !== "boolean" || typeof r.source !== "string" || !(r.source in PREFILL_SOURCE_LABEL)) continue;
    out[k] = { value: r.value.slice(0, 80), source: r.source as PrefillSource, kept: r.kept, ...(typeof r.final === "string" ? { final: r.final.slice(0, 80) } : {}) };
    if (Object.keys(out).length >= 20) break;
  }
  return Object.keys(out).length ? out : null;
}

// ─── 待ち合わせ（AIX【待ち合わせ】）の物件 ─────────────────────────────────
// 2026-10-02 竹内「おって連絡とかじゃあなくて内覧日決まったら 1件目の内覧場所を集合場所とする そこから物件内覧する」:
//   待ち合わせ＝その日に内覧する1件目の物件の現地（住所は番地まで資料から・feedback_meeting_address_full）。
//   1件目の決め方（実送信の形）: ①「〇〇から先にご案内」と書いた物件 ②時刻つきで並べた時は一番早い時刻の物件 ③並べた順の1件目。
//   材料はこちらの直近の内覧のご案内の文（新しい順に見て、物件名＋号室がある最初の1通）。決まらない時は null（今まで通りの候補）
// 内覧のご案内の文: 「ご案内させて頂きます／ご案内可能」＋日付か時刻。物件のオススメの文（🌟・「お送りさせて頂きましたお部屋の中でも」）は外す
//   （本番の AIX【待ち合わせ】68件に当てて、オススメの文の物件を拾った外れ 3件から・scripts/audit-meeting-prefill.ts）
const VIEWING_TEXT_RE = /(?:ご案内|ご内覧)(?:させて|可能|出来|でき|致し|いたし)/;
const VIEWING_WHEN_RE = /[0-9０-９]{1,2}\s*[\/月:：時]|本日|明日/;
const NOT_VIEWING_RE = /🌟|お送りさせて(?:頂|いただ)きましたお部屋の中でも|オススメ|おすすめ|ご査収/;
const FIRST_ORDER_RE = /([^\s／/、。！!「」・]{2,30}?)\s*(?:[0-9０-９]{2,4}\s*号室)?\s*(?:から|より)(?:先に|まず)?\s*(?:ご案内|ご内覧|内覧)/;
const TIME_IN_LINE_RE = /([0-9０-９]{1,2})\s*[:：時]\s*([0-9０-９]{0,2})/;
const toHalfNum = (s: string) => Number(s.replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0)) || "0");
/** 内覧のご案内の文の「物件名 ＋ 号室」（並んだ順）。🌟・【】が無い文の形（「安立荘(アンリュウソウ) 203号室、お部屋ご案内」「13:00〜アーバネックス堺筋本町 502号室」） */
export function viewingPropertyLabels(text: string): string[] {
  const out: string[] = [];
  const src = String(text ?? "");
  for (const m of src.matchAll(/([^\s／/、。！!「」・〜~～:：\n]{2,30}?)\s*([0-9０-９]{2,4})\s*号室/g)) {
    // 2026-10-15 英字の語が空白で並ぶ名前（「GRAN TOYONAKA 102号室」）の頭を戻す（latin-name-head.ts・LATIN_NAME_HEAD=off）
    const name = withLatinHead(src, m.index ?? 0, m[1]).replace(/^(?:[0-9０-９]{1,2}[:：][0-9０-９]{2}|🌟|【)+/, "").replace(/^(?:[0-9０-９]{1,2}に)/, "").replace(/^(?:と|や|および|及び)/, "").trim();
    const v = `${name} ${m[2]}号室`;
    if (name.length >= 2 && !out.includes(v)) out.push(v);
  }
  return out;
}
export function meetingPropertyPrefill(staffTextsNewestFirst: ReadonlyArray<string | null | undefined>, labelsOf: (t: string) => string[] = viewingPropertyLabels): Prefilled<string> | null {
  for (const raw of staffTextsNewestFirst) {
    const t = String(raw ?? "");
    if (!VIEWING_TEXT_RE.test(t) || !VIEWING_WHEN_RE.test(t) || NOT_VIEWING_RE.test(t)) continue;
    const labels = labelsOf(t);
    if (!labels.length) continue;
    const first = t.match(FIRST_ORDER_RE)?.[1];
    if (first) {
      const hit = labels.find((l) => propertyBaseName(l).includes(propertyBaseName(first)) || propertyBaseName(first).includes(propertyBaseName(l)));
      if (hit) return { value: hit, source: "conversation", reason: "内覧のご案内で「先にご案内」と書いた物件（待ち合わせ＝1件目の現地）" };
    }
    if (labels.length > 1) {
      const timed = labels.map((l) => {
        const line = t.split("\n").find((x) => x.includes(l.split(" ")[0])) ?? "";
        const m = line.match(TIME_IN_LINE_RE);
        return { l, min: m ? toHalfNum(m[1]) * 60 + toHalfNum(m[2]) : NaN };
      });
      if (timed.every((x) => Number.isFinite(x.min))) {
        const best = [...timed].sort((a, b) => a.min - b.min)[0];
        return { value: best.l, source: "conversation", reason: "内覧のご案内で一番早い時刻の物件（待ち合わせ＝1件目の現地）" };
      }
    }
    return { value: labels[0], source: "conversation", reason: labels.length > 1 ? `内覧のご案内の${labels.length}件の1件目（待ち合わせ＝1件目の現地）` : "内覧のご案内の物件（待ち合わせ＝現地）" };
  }
  return null;
}
