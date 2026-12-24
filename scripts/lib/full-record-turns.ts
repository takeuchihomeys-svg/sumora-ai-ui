// scripts/lib/full-record-turns.ts — 全部の記録の物差し 段1（台帳 #1682・KB b8746c44）の純な部品（LLM 0・本文は返さない＝種類の名前と数だけ）
// 2026-12-25 作業員W2（統括役 12/24 夜・竹内さん「返信の質って、ここの4週間とかじゃなくて、もっと前のやつも見たらわかるやん…なんでここ4週間っていう縛りが毎回出てくるんかな。ここがボトルネックやん」）:
//   竹内さんの全部の番（5/30〜12/20・送った文・押した AIX・直した下書き）を1番ずつ並べ、①お客様の発言の合図 ②その時の駅（apply-route-map）③竹内さんの一手
//   ④次の番までの間 ⑤結末 と、その時の材料を作り直せるか（穴）を出す。W1 の #1681（作戦の表）がこの出力を読む（読み出しを2回しない・統括役）
//   番の決め（guide-measure.guideTurnsOf と違う所）: お客様の束の後の竹内さんの最初の通が AIX でも番にする。guideTurnsOf は最初の通が AIX の番を飛ばす
//   （最初の通の is_aix_generated で外し、次の手打ちの通は「前の通がこちら」で外す）＝地図の監査（audit-route-progress-takeuchi）はその番を数えていない
import { closeKindOf, handInviteOf, HAND_INVITE_AFTER_AIX_MS } from "./guide-measure";
import { isAddonAfterAix } from "../../app/lib/closing-chance";

export type FMsg = { sender: string; text: string | null; created_at: string; staff_writer?: string | null; staff_writer_source?: string | null; is_aix_generated?: boolean | null; image_url?: string | null; image_expires_at?: string | null };
export type FAix = { aix_type: string | null; sent_at: string | null; created_at: string };
export type FTurn = {
  /** 番の最初のこちらの通の位置（古い順の messages の添字） */ i: number;
  at: string; endAt: string | null; firstIsAix: boolean; writerSrc: string | null;
  /** first＝お客様の束の直後の通から竹内さん／after_other＝ほかのスタッフが先に返し、同じ並びで竹内さんが続けた（竹内さんの通の所から番にする） */ joined: "first" | "after_other";
  act: string; actKind: "aix" | "reply"; handInvite: "invite_viewing" | "invite_apply" | null;
  lastCustAt: string; firstCustAt: string;
  /** お客様の束の文（[画像] で始まる通は外す＝locateAt の turnText と同じ形）。出力には出さない（合図を作るだけ） */ burstText: string;
  /** 束の通が全部画像で、画像の期限が切れている（読みの文も無い） */ burstImageLost: boolean;
  /** 最後のお客様の通から番までの時間（時間） */ quietH: number;
};

const H = 3_600_000;
const r1 = (x: number) => Math.round(x * 10) / 10;

/**
 * 竹内さんの番（古い順の messages と AIX の記録から）。番＝お客様の束の後の、最初のこちらの通（手打ちでも AIX でも）から次のお客様の通まで。
 * 書き手＝番のこちらの通の中で最初に分かった書き手（AIX の通は書き手が空の事がある）。writer の番だけ返す（既定 takeuchi）
 */
export function fullTurnsOf(msgs: ReadonlyArray<FMsg>, aix: ReadonlyArray<FAix>, o: { writer?: string | null; nowMs?: number } = {}): FTurn[] {
  // writer: null の時は書き手が1通も分からない番（AIX だけの番など）を返す（数えるため）
  const writer = o.writer === undefined ? "takeuchi" : o.writer;
  const now = o.nowMs ?? Date.now();
  const ms = [...msgs].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const out: FTurn[] = [];
  for (let i = 1; i < ms.length; i++) {
    if (ms[i].sender === "customer" || ms[i - 1].sender !== "customer") continue;
    let k = i; while (k < ms.length && ms[k].sender !== "customer") k++;
    const run = ms.slice(i, k);
    const w = run.find((x) => x.staff_writer)?.staff_writer ?? null;
    // 2026-12-25 W2: 従業員が先に一言返し、同じ並び（次のお客様の通の前）で竹内さんが AIX・文を続けた番も、竹内さんの通の所から竹内さんの番にする（22b2511e の試しで 30行中 29行がこの形）
    let off = 0;
    if (writer === null) { if (w !== null) continue; }
    else if (w !== writer) { off = run.findIndex((x) => x.staff_writer === writer); if (off < 0) continue; }
    const ours = run.slice(off);
    const joined: FTurn["joined"] = off > 0 ? "after_other" : "first";
    const endAt = k < ms.length ? ms[k].created_at : null;
    let j = i - 1; while (j > 0 && ms[j - 1].sender === "customer") j--;
    const burst = ms.slice(j, i);
    const lastCust = burst[burst.length - 1];
    const m = ours[0];
    const inTurn = (a: FAix) => { const at = a.sent_at ?? a.created_at; return Date.parse(at) >= Date.parse(m.created_at) - 1000 && (!endAt || at < endAt); };
    const aixHere = [...aix].filter(inTurn).sort((a, b) => (a.sent_at ?? a.created_at).localeCompare(b.sent_at ?? b.created_at))[0];
    const typed = ours.filter((x) => !x.is_aix_generated);
    const anyAixMsg = ours.some((x) => x.is_aix_generated);
    const act = aixHere?.aix_type ? `aix:${aixHere.aix_type}` : anyAixMsg ? "aix:unknown" : `reply:${closeKindOf(typed.map((x) => String(x.text ?? "")).join("\n"))}`;
    let handInvite: FTurn["handInvite"] = null;
    if (act.startsWith("aix:")) {
      const a0 = aixHere ? Date.parse(aixHere.sent_at ?? aixHere.created_at) : Date.parse(m.created_at);
      const aixMsgs = ours.filter((x) => x.is_aix_generated).map((x) => ({ at: Date.parse(x.created_at), writer: x.staff_writer ?? null, aix: true }));
      handInvite = handInviteOf(typed.filter((x) => Date.parse(x.created_at) >= a0 && Date.parse(x.created_at) - a0 <= HAND_INVITE_AFTER_AIX_MS)
        .map((x) => ({ text: String(x.text ?? ""), afterAix10: isAddonAfterAix({ at: Date.parse(x.created_at), writer: x.staff_writer ?? null, aix: false }, aixMsgs) }))) ?? null;
    }
    const texts = burst.filter((x) => !/^\[画像\]/.test(String(x.text ?? "").trim())).map((x) => String(x.text ?? "").trim()).filter(Boolean);
    const imgOnly = burst.every((x) => { const t = String(x.text ?? "").trim(); return !t || t === "[画像]"; });
    const lost = imgOnly && burst.every((x) => !x.image_url || (x.image_expires_at != null && Date.parse(x.image_expires_at) < now));
    out.push({
      i: i + off, at: m.created_at, endAt, firstIsAix: !!m.is_aix_generated, writerSrc: ours.find((x) => x.staff_writer_source)?.staff_writer_source ?? null, joined,
      act, actKind: act.startsWith("aix:") ? "aix" : "reply", handInvite, lastCustAt: lastCust.created_at, firstCustAt: burst[0].created_at,
      burstText: texts.join("\n"), burstImageLost: lost, quietH: r1((Date.parse(m.created_at) - Date.parse(lastCust.created_at)) / H),
    });
  }
  return out;
}

/** ① お客様の発言の合図（統括役 12/25 の8つ・語の決まりで分ける・LLM 0）。並びは統括役の並び。当たらなければ ["その他"] */
export const SIGNALS = ["部屋を見たい", "費用を気にする", "遠方", "比べている", "入居が先", "家族と相談", "返事が止まった", "その他"] as const;
export type Signal = (typeof SIGNALS)[number];
export const QUIET_SIGNAL_H = 48;
const PHOTO_VIEW_RE = /(?:写真|画像|図面|間取り図?|動画|資料|URL|リンク)(?:を|も|が|は)?(?:もう少し|もっと|全部)?見(?:たい|せ|れ|ら)/g;
const VIEW_RE = /内覧|内見|見学|見に行|見に来|見たい|見れ(?:ます|る|ません)|見られ(?:ます|る)|実際に見|お部屋を見|部屋を見/;
const COST_RE = /初期費用|費用|お金|安く|安い|お安|値下|値引|交渉|予算|見積|総額|いくら|何円|手数料|敷金|礼金|フリーレント|家賃.{0,6}(?:高|下が|下げ|安)/;
const FAR_RE = /遠方|県外|上京|来阪|地方から|(?:東京|関東|名古屋|愛知|福岡|九州|北海道|東北|四国|広島|岡山|沖縄|海外|実家)(?:から|に住|在住|に居)|現地に行け|行けない|伺えない|来られない|オンライン|ビデオ通話|テレビ電話|動画で(?:見|確認)/;
const COMPARE_RE = /比較|比べ|迷って|迷い|悩んで|悩み中|他の物件|ほかの物件|他にも|他社|別の(?:物件|不動産|会社)|検討中|検討して|どちらが|どっちが|候補/;
const FAMILY_RE = /家族|両親|親と|親に|親が|父|母|妻|夫|旦那|嫁|主人|彼氏|彼女|パートナー|婚約者|同居人|相談して|相談します|相談させ|相談中|話し合/;
const LATER_WORD_RE = /まだ先|再来月|来年|年明け|半年|(?:[2-9]|[二三四五六七八九])\s*[ヶかカケ]月(?:後|先|以上)/;
const MOVE_CTX_RE = /入居|引越|引っ越|住み始|契約|退去|転勤|異動|就職|入学|転職/;
/** 文の中の「N月」のうち、入居・引越の話の行で、通の月から2か月以上先の物があるか（JST の月で数える） */
export function monthsAheadOf(text: string, atMs: number): number | null {
  const base = new Date(atMs + 9 * H).getUTCMonth() + 1;
  let best: number | null = null;
  for (const line of text.split("\n")) {
    if (!MOVE_CTX_RE.test(line)) continue;
    for (const mm of line.matchAll(/(\d{1,2})\s*月/g)) {
      const n = Number(mm[1]); if (!(n >= 1 && n <= 12)) continue;
      const ahead = (n - base + 12) % 12;
      if (best == null || ahead > best) best = ahead;
    }
  }
  return best;
}
export function customerSignalsOf(text: string, o: { atMs: number; quietH: number | null }): Signal[] {
  const t = String(text ?? "").normalize("NFKC");
  const tv = t.replace(PHOTO_VIEW_RE, "");
  const out = new Set<Signal>();
  if (VIEW_RE.test(tv)) out.add("部屋を見たい");
  if (COST_RE.test(t)) out.add("費用を気にする");
  if (FAR_RE.test(t)) out.add("遠方");
  if (COMPARE_RE.test(t)) out.add("比べている");
  const ahead = monthsAheadOf(t, o.atMs);
  if (LATER_WORD_RE.test(t) || (ahead != null && ahead >= 2)) out.add("入居が先");
  if (FAMILY_RE.test(t)) out.add("家族と相談");
  if (o.quietH != null && o.quietH >= QUIET_SIGNAL_H) out.add("返事が止まった");
  if (!out.size) out.add("その他");
  return SIGNALS.filter((s) => out.has(s));
}

/** ③ 一手のめがけた所（統括役の誘いの5つ＝内覧・申込で押さえる・見積・条件を聞く・関係をつなぐ に寄せる。物件を送る・確かめた結果・約束・答えるだけは別に残す） */
const AIX_AIM: ReadonlyArray<[RegExp, string]> = [
  [/^(?:property_send|property_recommendation)/, "物件を送る"],
  [/^(?:property_check_result|acknowledge_check)/, "確かめた結果"],
  [/^(?:estimate_sheet|cost_explain|cost_breakdown)/, "見積"],
  [/^(?:viewing_invite|meeting_place|greeting_viewing)/, "内覧"],
  [/^(?:application_push|guarantor_info)/, "申込で押さえる"],
  [/^condition_hearing/, "条件を聞く"],
  [/^phone_call/, "電話"],
  [/^(?:zenryoku_support|followup_revive)/, "関係をつなぐ"],
  [/^mgmt_/, "確かめた結果"],
];
const REPLY_AIM: Record<string, string> = { invite_apply: "申込で押さえる", invite_viewing: "内覧", invite_estimate: "見積", ask_schedule: "内覧", promise: "確かめる・探す約束", ask: "条件を聞く", wait: "関係をつなぐ", answer: "答えるだけ" };
export function aimOfAct(act: string, handInvite?: string | null): string[] {
  const out: string[] = [];
  if (act.startsWith("aix:")) { const t = act.slice(4); out.push(AIX_AIM.find(([re]) => re.test(t))?.[1] ?? "その他の AIX"); }
  else out.push(REPLY_AIM[act.slice(6)] ?? "答えるだけ");
  if (handInvite === "invite_apply" && !out.includes("申込で押さえる")) out.push("申込で押さえる");
  if (handInvite === "invite_viewing" && !out.includes("内覧")) out.push("内覧");
  return out;
}

/** その時の材料の欠け（表ごとの最初の行の時刻より前の番は、その材料が無い＝今のブレインで解かせても同じ材料にならない） */
export function materialGapsAt(atMs: number, firstAt: Readonly<Record<string, string | null>>): string[] {
  return Object.entries(firstAt).filter(([, iso]) => iso && Date.parse(iso) > atMs).map(([name]) => name);
}

/** ⑤ 結末（deal_outcomes のエピソードを合わせた一番先）。台帳に行が無い会話は「止まった（台帳なし）」 */
export type DealLite = { viewing_at?: string | null; viewing_held_at?: string | null; applied_at?: string | null; screening_at?: string | null; won_at?: string | null; lost_at?: string | null; result?: string | null; lost_type?: string | null };
export function convEndOf(deals: ReadonlyArray<DealLite>): { end: "成約" | "申込" | "内覧" | "止まった"; ledger: boolean; lostType: string | null; at: { viewing: string | null; applied: string | null; won: string | null; lost: string | null } } {
  const first = (k: (d: DealLite) => string | null | undefined) => deals.map(k).filter((x): x is string => !!x).sort()[0] ?? null;
  const viewing = first((d) => d.viewing_held_at ?? d.viewing_at), applied = first((d) => d.applied_at ?? d.screening_at), won = first((d) => d.won_at), lost = first((d) => d.lost_at);
  const end = won ? "成約" : applied ? "申込" : viewing ? "内覧" : "止まった";
  return { end, ledger: deals.length > 0, lostType: deals.map((d) => d.lost_type).find((x) => !!x) ?? null, at: { viewing, applied, won, lost } };
}
/** 番の後の最初の節目（内覧・申込・成約）と番からの時間 */
export function nextMilestoneOf(atMs: number, at: { viewing: string | null; applied: string | null; won: string | null }): { kind: "内覧" | "申込" | "成約"; h: number } | null {
  const xs = ([["内覧", at.viewing], ["申込", at.applied], ["成約", at.won]] as const).filter(([, iso]) => iso && Date.parse(iso) >= atMs).map(([k, iso]) => ({ kind: k, ms: Date.parse(iso!) }));
  xs.sort((a, b) => a.ms - b.ms);
  return xs[0] ? { kind: xs[0].kind, h: r1((xs[0].ms - atMs) / H) } : null;
}

/** 竹内さんの記録（takeuchi_records の1行）を番に入れる。窓＝番の最初の通の2分前から、次のお客様の通（無ければ次の番）まで。入らない行は -1 */
export const RECORD_SLACK_MS = 2 * 60_000;
export function assignRecords(turns: ReadonlyArray<Pick<FTurn, "at" | "endAt">>, saidAts: ReadonlyArray<string>): number[] {
  return saidAts.map((s) => {
    const t = Date.parse(s);
    for (let k = turns.length - 1; k >= 0; k--) {
      const a = Date.parse(turns[k].at) - RECORD_SLACK_MS;
      const e = turns[k].endAt ? Date.parse(turns[k].endAt!) : k + 1 < turns.length ? Date.parse(turns[k + 1].at) : Infinity;
      if (t >= a && t < e) return k;
    }
    return -1;
  });
}
/** 続けて同じ物を1つに（会話の一手の並びの1行用） */
export function compressSeq(xs: ReadonlyArray<string>): string[] { const out: string[] = []; for (const x of xs) if (out[out.length - 1] !== x) out.push(x); return out; }
/** 一番多い物（同じ数なら先に出た物） */
export function majorityOf(xs: ReadonlyArray<string | null>): string | null {
  const m = new Map<string, number>(); for (const x of xs) if (x) m.set(x, (m.get(x) ?? 0) + 1);
  let best: string | null = null, n = 0; for (const [k, v] of m) if (v > n) { best = k; n = v; }
  return best;
}
