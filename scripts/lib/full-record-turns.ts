// scripts/lib/full-record-turns.ts — 全部の記録の物差し 段1（台帳 #1682・KB b8746c44）の純な部品（LLM 0・本文は返さない＝種類の名前と数だけ）
// 2026-12-25 作業員W2（統括役 12/24 夜・竹内さん「返信の質って、ここの4週間とかじゃなくて、もっと前のやつも見たらわかるやん…なんでここ4週間っていう縛りが毎回出てくるんかな。ここがボトルネックやん」）:
//   竹内さんの全部の番（5/30〜12/20・送った文・押した AIX・直した下書き）を1番ずつ並べ、①お客様の発言の合図 ②その時の駅（apply-route-map）③竹内さんの一手
//   ④次の番までの間 ⑤結末 と、その時の材料を作り直せるか（穴）を出す。W1 の #1681（作戦の表）がこの出力を読む（読み出しを2回しない・統括役）
//   番の決め（guide-measure.guideTurnsOf と違う所）: お客様の束の後の竹内さんの最初の通が AIX でも番にする。guideTurnsOf は最初の通が AIX の番を飛ばす
//   （最初の通の is_aix_generated で外し、次の手打ちの通は「前の通がこちら」で外す）＝地図の監査（audit-route-progress-takeuchi）はその番を数えていない
//   2026-12-25 1時 W2（統括役の点検 7つ・DB で1つずつ確かめた）: ①押した AIX の二重を落とす（dedupePressedAix）②追客の番（こちらの通の後 24時間以上お客様の返事が無く続けた送信）を
//   前の番に混ぜずに番にする・吹き出し／番／会話の3つで数える ③番の場面は答え（押した AIX の種類）から作らずお客様の束の文から（turnSceneOf）
//   ④地図に当てる材料から今の値（会話の状態・ブレインの段階 等）を外す（preTurnStateInput）⑤主の物差し（Wilson の幅）と台帳の見込みの欄・前と後の番ごとの答え合わせ
//   2026-12-25 5時 W2（W1 の頼み3・作戦の表 #1681 が番の型と内覧までの日で引く）: 番ごとに2つ足す（どちらも地図に当てない番＝対象外・穴は null）
//   ・routeType＝その番のお客様の発言の型（app/lib/brain-route-type.routeTypeOf。locateAt が地図に当てる時と同じ入力＝束の文・前のこちらの通・受けだけか＝本番 brain-core と同じ形）。拾えない番は null
//   ・daysToViewing＝その番の時刻から見た、これからの内覧の日までの日数（今日=0・明日=1）。番の時刻＝地図に当てた時刻 T（お客様の最後の通の1秒後・追客の番はこちらの通の1秒前）の JST の日。
//     これからの内覧＝customer-state の upcomingViewing（済み・取りやめでない今日以降の一番早い予定）。過ぎた予定は null（upcomingViewing は今日より前の予定を持たない＝負の数は出ない・
//     daysToViewingOf も負なら null）。今日の予定は時刻が過ぎていても 0（日で見る）。内覧が無い・日が分からない（待ち合わせの文で日付が読めない）番も null
import { closeKindOf, handInviteOf, HAND_INVITE_AFTER_AIX_MS } from "./guide-measure";
// 2026-12-25 W2（統括役の決め1「guideTurnsOf を fullTurnsOf に揃える」）: 番の切り方は turn-segments（地図の監査 guideTurnsOf の fullTurns と同じ正本）
import { turnSegmentsOf, FOLLOWUP_GAP_MS } from "./turn-segments";
import { isAddonAfterAix } from "../../app/lib/closing-chance";
import type { CustomerStateInput } from "../../app/lib/customer-state";
import { wilson } from "./prod-yardstick";
// 2026-12-25 5時 W2（#1682 決め2）: 押した AIX の1回＝1行の線の正本（取り込みも同じ線で1回の押しを1行にする・ここの dedupePressedAix は前に入った行を落とす読み手の関所）
import { PRESS_DUP_MS, BUBBLE_GAP_MS, isUnknownPress, pressGroupsOf, type PressRowLite } from "../../app/lib/takeuchi-press-once";
// #1966 ⓪-4（2026-12-28 作業員W2）: 作り手の門は表の作り手と同じ関数を呼ぶ（ここに書き直さない＝正本 conductor-turn-vectors）
import { applyDocsGateOf, applyDocsPrevOf, prevOutsideTurnWindowOf, writerLabelOf, type WriterLabel } from "../../app/lib/conductor-turn-vectors";

export type FMsg = { sender: string; text: string | null; created_at: string; staff_writer?: string | null; staff_writer_confidence?: string | null; staff_writer_source?: string | null; is_aix_generated?: boolean | null; image_url?: string | null; image_expires_at?: string | null };
export type FAix = { aix_type: string | null; sent_at: string | null; created_at: string };
export type FTurn = {
  /** 番の最初のこちらの通の位置（古い順の messages の添字） */ i: number;
  at: string; endAt: string | null; firstIsAix: boolean; writerSrc: string | null;
  /** first＝お客様の束の直後の通から竹内さん／after_other＝ほかのスタッフが先に返し、同じ並びで竹内さんが続けた（竹内さんの通の所から番にする）
   *  ／followup＝こちらの通の後 FOLLOWUP_GAP_MS 以上お客様の返事が無く、竹内さんが続けて送った（追客の番・12/25 W2） */ joined: "first" | "after_other" | "followup";
  act: string; actKind: "aix" | "reply"; handInvite: "invite_viewing" | "invite_apply" | null;
  lastCustAt: string; firstCustAt: string;
  /** お客様の束の文（[画像] で始まる通は外す＝locateAt の turnText と同じ形）。出力には出さない（合図を作るだけ） */ burstText: string;
  /** お客様の束の通（[画像] の通も入れる・新しい6通まで・古い順）＝番の場面の読み（second-takeuchi-records.customerTurnBefore と同じ形）。出力には出さない */ burstRaw: string;
  /** 束の通が全部画像で、画像の期限が切れている（読みの文も無い） */ burstImageLost: boolean;
  /** 最後のお客様の通から番までの時間（時間）＝こちらの返しの遅れ（番の時に分かる） */ quietH: number;
  /** 追客の番だけ: こちらの前の通からの時間（お客様の返事が無い時間・時間）。ほかは null */ silentH: number | null;
  /** 追客の番だけ: こちらの前の通の時刻（locateAt の lastStaffAt＝本番 brain-core の lastStaffAtIfStaffLast と同じ形）。ほかは null */ prevOursAt: string | null;
};

const H = 3_600_000;
const r1 = (x: number) => Math.round(x * 10) / 10;
/**
 * 2026-12-25 W2（統括役の点検 2「番の単位」）: こちらの並びの中で、前のこちらの通から FOLLOWUP_GAP_MS 以上空いた通は追客の番にする。
 *   12/25 本番: 竹内さんの送信で、前の通もこちら・24時間以上空いた物 167通（6時間以上 211・1時間以上 275）。段1 はこれを前の番に混ぜていた
 *   ＝「返事が止まった」（合図の8つの1つ・待つ作戦 KB f94d233b）の番が表に無く、地図の分かれ道「音信不通」（apply-route-map・SILENT_DAYS）も当てていなかった
 *   2026-12-25 2時（決め1）: 線の正本は turn-segments.ts（ここは読む側のために同じ名前で出す）
 */
export { FOLLOWUP_GAP_MS };

/**
 * 竹内さんの番（古い順の messages と AIX の記録から）。番＝お客様の束の後の、最初のこちらの通（手打ちでも AIX でも）から次のお客様の通まで。
 * こちらの並びは FOLLOWUP_GAP_MS 以上の間で切る（後ろの切れ＝追客の番）。
 * 書き手＝番のこちらの通の中で最初に分かった書き手（AIX の通は書き手が空の事がある）。writer の番だけ返す（既定 takeuchi）
 */
export function fullTurnsOf(msgs: ReadonlyArray<FMsg>, aix: ReadonlyArray<FAix>, o: { writer?: string | null; nowMs?: number; followupGapMs?: number } = {}): FTurn[] {
  // writer: null の時は書き手が1通も分からない番（AIX だけの番など）を返す（数えるため）
  const writer = o.writer === undefined ? "takeuchi" : o.writer;
  const now = o.nowMs ?? Date.now();
  const ms = [...msgs].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const out: FTurn[] = [];
  // 2026-12-25 2時 W2（決め1）: 番の切り方（束・こちらの並びの切れ・書き手・従業員の後に続けた番・追客の番）は turn-segments の正本（地図の監査と同じ）
  for (const sg of turnSegmentsOf(ms, { writer, gapMs: o.followupGapMs ?? FOLLOWUP_GAP_MS })) {
    const burst = ms.slice(sg.burstFrom, sg.burstTo);
    const lastCust = burst[burst.length - 1];
    const texts = burst.filter((x) => !/^\[画像\]/.test(String(x.text ?? "").trim())).map((x) => String(x.text ?? "").trim()).filter(Boolean);
    const rawTexts: string[] = [];
    for (let q = burst.length - 1; q >= 0 && rawTexts.length < 6; q--) { const tx = String(burst[q].text ?? "").trim(); if (tx) rawTexts.push(tx); }
    const imgOnly = burst.every((x) => { const t = String(x.text ?? "").trim(); return !t || t === "[画像]"; });
    const lost = imgOnly && burst.every((x) => !x.image_url || (x.image_expires_at != null && Date.parse(x.image_expires_at) < now));
    // 2026-12-25 W2: 従業員が先に一言返し、同じ並び（次のお客様の通の前）で竹内さんが AIX・文を続けた番も、竹内さんの通の所から竹内さんの番にする（22b2511e の試しで 30行中 29行がこの形）
    const ours = ms.slice(sg.start, sg.to);
    const joined: FTurn["joined"] = sg.joined;
    const endAt = sg.endAt;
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
    const prevOursAt = sg.prevOursAt;
    out.push({
      i: sg.start, at: m.created_at, endAt, firstIsAix: !!m.is_aix_generated, writerSrc: ours.find((x) => x.staff_writer_source)?.staff_writer_source ?? null, joined,
      act, actKind: act.startsWith("aix:") ? "aix" : "reply", handInvite, lastCustAt: lastCust.created_at, firstCustAt: burst[0].created_at,
      burstText: texts.join("\n"), burstRaw: rawTexts.reverse().join("\n"), burstImageLost: lost, quietH: r1((Date.parse(m.created_at) - Date.parse(lastCust.created_at)) / H),
      silentH: prevOursAt ? r1((Date.parse(ms[sg.from].created_at) - Date.parse(prevOursAt)) / H) : null, prevOursAt,
    });
  }
  return out;
}

/** ① お客様の発言の合図（統括役 12/25 の8つ・語の決まりで分ける・LLM 0）と申込の意思・入居の月の先。
 *  2026-12-25 作業員W2（統括役の決め 12/25 (a)・統括の判断書 v1）: 中身は app/lib/turn-situation.ts に移した（本番の判断書が同じ関数で読む・中身は変えていない）。ここは同じ名前で読み直すだけ */
export { SIGNALS, QUIET_SIGNAL_H, applyIntentOf, monthsAheadOf, customerSignalsOf, holdIntentOf } from "../../app/lib/turn-situation";
export type { Signal } from "../../app/lib/turn-situation";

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

/** 番の時刻 atMs（JST の日）から内覧の日 ymd（YYYY-MM-DD）までの日数。今日=0・明日=1。ymd が無い・読めない・過ぎた（負）は null（頭の注の daysToViewing） */
export function daysToViewingOf(ymd: string | null | undefined, atMs: number): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd ?? ""));
  if (!m || !Number.isFinite(atMs)) return null;
  const v = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (!Number.isFinite(v)) return null;
  const today = Math.floor((atMs + 9 * H) / 86_400_000) * 86_400_000;
  const d = Math.round((v - today) / 86_400_000);
  return d >= 0 ? d : null;
}
/** daysToViewing の数えの箱（summary 用） */
export function daysToViewingBucket(d: number | null): string { return d == null ? "（なし）" : d === 0 ? "当日" : d === 1 ? "翌日" : d <= 3 ? "2〜3日" : d <= 7 ? "4〜7日" : "8日以上"; }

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

// ─── 2026-12-25 1時 作業員W2（#1682 段1・統括役の点検 7つ・使う前に DB で1つずつ確かめた）────────────────────────────────

/**
 * 点検 1: 押した AIX の二重を落とす。取り込み（app/lib/second-takeuchi-records.sendRecord）は AIX の送信の通ごとに1行を作り、AIX の記録（aix_usage_logs）は
 *   1通目にだけ当てる（取り込みの usedAix）＝2通目以降は messages 由来の aix_unknown の行になる。12/25 本番: messages 由来 2,151 のうち 2,150 が同じ会話の ±10分に
 *   種類つきの行（aix_usage_logs 由来 1,054）を持つ＝1回の押しが「1＋通の数」で数わっていた（番ごとの moves.pressed_aix・記録の数・場面の多数決）。
 *   同じ会話の ±PRESS_DUP_MS に種類つきの行がある aix_unknown を落とし、残った aix_unknown は BUBBLE_GAP_MS 以内の続きを1回にまとめる
 *   2026-12-25 5時 W2（#1682 決め2）: 線は app/lib/takeuchi-press-once.pressGroupsOf（取り込みと同じ線）。名前・引数・結果は前のまま（前の形と同じか試験で見る）。
 *   取り込みが1回の押しを1行にした後も、前に入った行（消さない）はここで落とす＝読み手の関所（takeuchi-press-readers）は残す
 */
export { PRESS_DUP_MS, BUBBLE_GAP_MS, isUnknownPress };
export type RecLite = PressRowLite;
export function dedupePressedAix<T extends RecLite>(recs: ReadonlyArray<T>): { kept: T[]; dupTyped: number; sameRun: number } {
  const g = pressGroupsOf(recs);
  return { kept: recs.filter((_, idx) => g[idx].into == null), dupTyped: g.filter((x) => x.why === "typed").length, sameRun: g.filter((x) => x.why === "same_run").length };
}

/** 点検 3: 番の場面は答えから作らない（お客様の束の文だけから読む）。2026-12-25 W2: 中身は app/lib/turn-situation.ts の turnSceneOf に移した（同じ名前で読み直す） */
export { turnSceneOf } from "../../app/lib/turn-situation";

/**
 * 点検 4: 地図に当てる材料は番の時点の物だけ。loadCustomerStateInput の今の値（会話の状態・手で戻した印・ブレインの段階と時刻・状況の文・ブレインの今の物件）は
 *   番の後に書き換わる。cutAt（route-locate-at）は申込以降の状態だけを外す（見送り lost は残る＝昔の番まで「離脱」の段になる）ので、全部の記録では今の値を外す
 *   （12/25 本番の竹内さんの会話は今の状態に lost が無い＝今の数は変わらない・後から入っても漏れない）。申込以降の番は呼ぶ側が deal_outcomes・申込の門で外す
 */
export function preTurnStateInput(input: CustomerStateInput): CustomerStateInput {
  return { ...input, status: null, isPostApply: null, statusManualBackAt: null, brainPhase: null, brainPhaseUpdatedAt: null, brainSituation: null, brainProperty: null };
}

/**
 * 点検 5: 主の物差し＝全部の記録の作り直しの一致（合う側は audit-route-progress-takeuchi と同じ4つ）。幅は Wilson の 95%（prod-yardstick.wilson）。穴の番（null）は n に入れない。
 *   60日の窓は竹内さんの送信が 12/20 で最後なので 2/18 ごろ空になる（12/21〜23 の reply_match takeuchi は n 0）＝窓つきの数は見張りだけにする案（統括役 12/25）
 */
export const AGREE_SIDE: ReadonlyArray<string> = ["aix_match", "promise_match", "reply_match", "reply_invite"];
export type Yard = { k: number; n: number; pct: number | null; lo: number | null; hi: number | null; halfPt: number | null };
export function yardOf(agrees: ReadonlyArray<string | null | undefined>): Yard {
  const xs = agrees.filter((a): a is string => a != null);
  const n = xs.length, k = xs.filter((a) => AGREE_SIDE.includes(a)).length;
  if (!n) return { k, n, pct: null, lo: null, hi: null, halfPt: null };
  const w = wilson(k, n);
  const p1 = (x: number) => Math.round(x * 1000) / 10;
  return { k, n, pct: p1(w.p), lo: p1(w.lo), hi: p1(w.hi), halfPt: Math.round(((w.hi - w.lo) / 2) * 1000) / 10 };
}
/** 台帳の見込みの欄（work_items.forecast_*）に入れる形（#1681・#1682 の forecast_* は 12/25 全部 null）。答え合わせは前と後の番ごとの比べ（pairedAgreeDiff） */
export const FULL_RECORD_METRIC = "full_record:route_agree";
export function forecastFieldsOf(y: Yard, o: { fromDay: string; toDay: string; metric?: string }): Record<string, string | number | null> {
  return {
    forecast_metric: o.metric ?? FULL_RECORD_METRIC, forecast_before: y.pct, forecast_before_n: y.n, forecast_low: y.lo, forecast_high: y.hi, forecast_window_days: null,
    forecast_basis: `全部の記録の作り直し（${o.fromDay}〜${o.toDay}・n ${y.n}・幅は Wilson の 95%）。答え合わせは同じ番の前と後（悪くなった番の数）。窓つきの数は見張りだけ`,
  };
}
/** 前と後の答え合わせ（同じ番＝会話の頭8字＋番の時刻で突き合わせる・試験の「悪くなった問題」と同じ考え）。穴の番は数えない */
export type PairRow = { conv: string; at: string; agree: string | null | undefined };
export function pairedAgreeDiff(before: ReadonlyArray<PairRow>, after: ReadonlyArray<PairRow>): { both: number; better: number; worse: number; onlyBefore: number; onlyAfter: number; worseKeys: string[] } {
  const key = (r: PairRow) => `${r.conv}|${r.at}`;
  const good = (a: string | null | undefined) => a != null && AGREE_SIDE.includes(a);
  const b = new Map(before.filter((r) => r.agree != null).map((r) => [key(r), r] as const));
  const seen = new Set<string>(); const worseKeys: string[] = [];
  let both = 0, better = 0, worse = 0, onlyAfter = 0;
  for (const r of after) {
    if (r.agree == null) continue;
    const k = key(r), p = b.get(k);
    if (!p) { onlyAfter++; continue; }
    seen.add(k); both++;
    if (good(p.agree) && !good(r.agree)) { worse++; worseKeys.push(k); } else if (!good(p.agree) && good(r.agree)) better++;
  }
  return { both, better, worse, onlyBefore: [...b.keys()].filter((k) => !seen.has(k)).length, onlyAfter, worseKeys };
}

/** 点検 2: 記録の種類ごとの 吹き出し（行）・番・会話 の3つの数。turnKeys は記録ごとの番の鍵（null＝番に入らない） */
export function unitCountsOf(recs: ReadonlyArray<{ kind: string; conversation_id: string | null }>, turnKeys: ReadonlyArray<string | null>): Record<string, { records: number; turns: number; convs: number; outside: number }> {
  const acc: Record<string, { records: number; turns: Set<string>; convs: Set<string>; outside: number }> = {};
  recs.forEach((r, i) => {
    const o = (acc[r.kind] ??= { records: 0, turns: new Set(), convs: new Set(), outside: 0 });
    o.records++; if (r.conversation_id) o.convs.add(r.conversation_id);
    const k = turnKeys[i]; if (k) o.turns.add(k); else o.outside++;
  });
  return Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, { records: v.records, turns: v.turns.size, convs: v.convs.size, outside: v.outside }]));
}

// ─── #1966 ⓪-4 作り手の門の印（2026-12-28 作業員W2・統括役の OK）─────────────────
/**
 * 番の送信（番の最初のこちらの通＝at）が、近い番の表（conductor_turn_vectors）の作り手の門に当たるか:
 *   docsGate＝申込の書類の門（直前12通＋送信の文・作り手と同じ applyDocsPrevOf・applyDocsGateOf）・writerLabel＝送信の書き手の札（writerLabelOf）。
 *   msgs は古い順（読み込みの order("created_at")・並んでいなくても並べ直して見る）。送信の通が無い番（お客様の通の時刻など）は両方 null＝読む側は今まで通り。文は返さない（印だけ）
 */
export function turnGateMarksOf(msgs: ReadonlyArray<FMsg>, at: string): { docsGate: boolean | null; writerLabel: WriterLabel | null } {
  const send = msgs.find((m) => m.created_at === at && m.sender !== "customer");
  if (!send) return { docsGate: null, writerLabel: null };
  const asc = msgs.every((m, i) => i === 0 || msgs[i - 1].created_at <= m.created_at) ? msgs : [...msgs].sort((a, b) => a.created_at.localeCompare(b.created_at));
  return { docsGate: applyDocsGateOf(applyDocsPrevOf(asc, at), send.text), writerLabel: writerLabelOf(send) };
}

// ─── #1975 作り手の窓の印（2026-12-28 作業員W2・統括役の OK 案 A「記録だけにして、流れの物差しで決まりで外すに数える。赤にはしない」）───
/**
 * 番の送信（at）の直前の通（どの送り手でも・作り手と同じ applyDocsPrevOf の最後の1通）が、作り手の読む窓（送信の前 30日・日数は正本 conductor-turn-vectors の定数）より前なら windowOut＝true。
 *   判定は正本 conductor-turn-vectors.prevOutsideTurnWindowOf（作り手も同じ定数を読む）。送信の通が無い時刻は null（読む側は今まで通り）・直前の通が無い番は false。文は返さない（印だけ）
 */
export function turnWindowMarkOf(msgs: ReadonlyArray<FMsg>, at: string): { windowOut: boolean | null } {
  const send = msgs.find((m) => m.created_at === at && m.sender !== "customer");
  if (!send) return { windowOut: null };
  const asc = msgs.every((m, i) => i === 0 || msgs[i - 1].created_at <= m.created_at) ? msgs : [...msgs].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const prev = applyDocsPrevOf(asc, at);
  return { windowOut: prevOutsideTurnWindowOf(prev[prev.length - 1]?.created_at ?? null, at) };
}
