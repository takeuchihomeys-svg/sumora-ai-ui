// scripts/lib/check-property-pick.ts — AIX【物件確認した】の「どの物件の確認か」の外れの型を分ける（純関数・DB/LLM なし）
//
// 2026-12-24 作業員W1（#1627・竹内さんの決め d2ea9e87「AIXの物件確認したの物件判断する部分かなり弱いので強化する」・提案タブ 0af039d7）
//   d2ea9e87「直す前に本番で外れの型を数える（スタッフが物件を選び直した・名前を直した・生成を使わなかった番を、型ごとに）。それから直す」。
//   数えるのは scripts/audit-aix-check-property-pick.ts（夜だけ）。ここは型の決め方だけ（試験 scripts/lib/__tests__/check-property-pick.test.ts）。
// 元の記録（どれも本番の記録・物件名の正＝スタッフが送った時の欄の値）:
//   送った AIX（aix_usage_logs）: prefill＝開いた時に自動で入れた欄と、そのまま使ったか（AixModal collectPrefillUse → aix-prefill summarizePrefillUse）。
//     property_names＝送った時の物件名（画面の欄。本文の名前に合わせる直し AIX_NAMES_FROM_TEXT の後・空ならサーバーの埋め CHECK_NAME_FILL）。
//     prefill.check_name_fill＝空で送った物件名をサーバーが埋めた印（スタッフは空のまま送った）
//   生成（aix_generate_log）: conditions_snapshot.property_names＝生成した時の画面の物件名・generated_text＝生成の文
// 型:
//   A 先入れあり（物件名の欄に自動で入れた）: A1 そのまま／A2 表記だけ直した（同じ号室）／A3 号室を足した・外した（同じ建物）／
//     A4 同じ建物の別の号室に選び直した／A5 別の物件に選び直した／A6 消して空で送った
//   B 先入れなし: B1 人が入れた／B2a 空のまま送った・本文に物件名あり／B2b 空のまま送った・本文にも無い／B2c 空のまま送った→サーバーが埋めた
//   欄と文: 欄の物件が送った文の物件名のどれとも違う（文が別の物件の話をしている）
//   生成の後: 生成し直しで物件を変えた／最後の生成と送った欄の物件が違う／最後の生成の文と送った文で物件名が違う（文で直した）
//   生成を使わなかった: 生成の回（60分以内に続いた生成）の後 120分に 物件確認した の送信が無い → 手打ちで報告／別の AIX／何も送らない
// 記録の限界（数える時に読み違えない）:
//   ・先入れの記録は1件目の欄（checkPropNames0）だけ。物件が2件以上の送信の2件目からは先入れが記録されない → 1件目だけで型を決める
//   ・先入れが無い番の記録の物件名は、本文の名前に合わせる直し（AIX_NAMES_FROM_TEXT）の後＝欄と文の食い違いが記録から消えている事がある（B1 の欄と文は控えめに出る）
//   ・生成の記録（aix_generate_log）の物件名は生成した時の画面の欄。生成の記録が書けなかった番（after の失敗）は「生成の記録なし」に入る
import { matchLoose, type LooseMatch } from "../../app/lib/property-name-loose";
import { reportNamesFromText } from "../../app/lib/aix-sent-names";

export type PrefillUseLike = { value: string; source: string; kept: boolean; final?: string };
export type CheckSendRow = {
  id: string; conversation_id: string; at: string; check_pattern: string | null;
  property_names: string[] | null; prefill: Record<string, PrefillUseLike> | null;
  /** 送った文（aix_usage_logs.generated_text＝送った文） */
  text: string | null;
};
export type CheckGenRow = { id: string; conversation_id: string; at: string; check_pattern: string | null; names: string[] | null; text: string | null };
export type TimedRow = { conversation_id: string; at: string };

/** 物件確認した の物件名の欄（AixModal の collectPrefillUse と同じ鍵・上から見る） */
export const CHECK_NAME_FIELDS = [
  "checkPropNames0", "checkUnavailablePropName", "interiorPropertyName", "exclusivePropName",
  "otherRoomPropertyName", "moveInPropName", "mgmtGuarantorPropertyName", "aboutPropName",
] as const;

export type SendKind =
  | "A1_kept" | "A2_format_only" | "A3_room_added_or_removed" | "A4_other_room" | "A5_other_property" | "A6_cleared"
  | "B1_staff_filled" | "B2a_empty_text_has_name" | "B2b_empty_no_name" | "B2c_empty_server_filled";

export const SEND_KIND_JA: Record<SendKind, string> = {
  A1_kept: "先入れ→そのまま",
  A2_format_only: "先入れ→表記だけ直した（同じ号室）",
  A3_room_added_or_removed: "先入れ→号室を足した・外した（同じ建物）",
  A4_other_room: "先入れ→同じ建物の別の号室に選び直した",
  A5_other_property: "先入れ→別の物件に選び直した",
  A6_cleared: "先入れ→消して空で送った",
  B1_staff_filled: "先入れなし→人が入れた",
  B2a_empty_text_has_name: "先入れなし→空のまま送った（本文に物件名あり）",
  B2b_empty_no_name: "先入れなし→空のまま送った（本文にも物件名なし）",
  B2c_empty_server_filled: "先入れなし→空のまま送った（サーバーが埋めた）",
};

const clean = (s: string | null | undefined) => String(s ?? "").trim();
/** 同じ物件と見るか（号室が両方にあって違う・別の建物は違う） */
export const samePlace = (m: LooseMatch) => m === "same_room" || m === "same_building";

/** 物件名の欄の先入れ（無ければ null） */
export function prefillFieldOf(prefill: Record<string, PrefillUseLike> | null | undefined): { field: string; use: PrefillUseLike } | null {
  if (!prefill) return null;
  for (const f of CHECK_NAME_FIELDS) {
    const u = prefill[f];
    if (u && typeof u.value === "string" && clean(u.value)) return { field: f, use: u };
  }
  return null;
}

export type SendVerdict = {
  kind: SendKind; field: string | null; source: string | null;
  preValue: string | null; finalValue: string | null; match: LooseMatch | null;
};

/** 送った AIX【物件確認した】1通の型 */
export function classifySend(r: CheckSendRow): SendVerdict {
  const p = prefillFieldOf(r.prefill);
  if (p) {
    const u = p.use;
    const base = { field: p.field, source: u.source, preValue: u.value };
    if (u.kept) return { ...base, kind: "A1_kept", finalValue: u.value, match: "same_room" };
    const fin = clean(u.final);
    if (!fin) return { ...base, kind: "A6_cleared", finalValue: null, match: null };
    const m = matchLoose(u.value, fin);
    const kind: SendKind = m === "same_room" ? "A2_format_only" : m === "same_building" ? "A3_room_added_or_removed" : m === "different_room" ? "A4_other_room" : "A5_other_property";
    return { ...base, kind, finalValue: fin, match: m };
  }
  const names = (r.property_names ?? []).map(clean).filter(Boolean);
  const none = { field: null, source: null, preValue: null, match: null };
  if (r.prefill?.check_name_fill) return { ...none, kind: "B2c_empty_server_filled", finalValue: names[0] ?? null };
  if (names.length) return { ...none, kind: "B1_staff_filled", finalValue: names[0] };
  return { ...none, kind: reportNamesFromText(r.text).length ? "B2a_empty_text_has_name" : "B2b_empty_no_name", finalValue: null };
}

/** 送った時の欄の物件名（先入れを直した時は直した値・先入れが無ければ記録の1件目） */
export function finalFieldName(r: CheckSendRow): string | null {
  const p = prefillFieldOf(r.prefill);
  if (p) return clean(p.use.kept ? p.use.value : p.use.final) || null;
  if (r.prefill?.check_name_fill) return null;
  return clean(r.property_names?.[0]) || null;
}

/** 欄の物件が、送った文の物件名のどれとも違うか（比べられない時は null） */
export function fieldTextMismatch(r: CheckSendRow): boolean | null {
  const f = finalFieldName(r);
  const tn = reportNamesFromText(r.text);
  if (!f || !tn.length) return null;
  return !tn.some((t) => samePlace(matchLoose(f, t)));
}

/** 2つの名前の並びに同じ物件が1つも無いか（どちらかが空なら null） */
export function namesDisjoint(a: ReadonlyArray<string>, b: ReadonlyArray<string>): boolean | null {
  const x = a.map(clean).filter(Boolean), y = b.map(clean).filter(Boolean);
  if (!x.length || !y.length) return null;
  return !x.some((p) => y.some((q) => samePlace(matchLoose(p, q))));
}

const ms = (s: string) => Date.parse(s);

export type GenChange = {
  /** 送る前の生成の数（同じ会話・前の 物件確認した の送信より後・送る 60分前から） */
  gens: number;
  /** 生成し直しで物件を変えた（生成どうしで1件目の物件名が違う） */
  regenOtherProperty: boolean;
  /** 最後の生成の欄と送った欄の物件が違う */
  lastGenFieldDiffers: boolean | null;
  /** 最後の生成の文と送った文で物件名が違う（文で直した） */
  textNameChanged: boolean | null;
};

/** 送る前の生成と送った物の違い（gens は同じ会話の 物件確認した の生成・prevSendAt は同じ会話の前の 物件確認した の送信） */
export function genChangeFor(send: CheckSendRow, gens: ReadonlyArray<CheckGenRow>, prevSendAt: string | null, windowMin = 60): GenChange {
  const t = ms(send.at);
  const from = Math.max(t - windowMin * 60_000, prevSendAt ? ms(prevSendAt) : -Infinity);
  const mine = gens.filter((g) => g.conversation_id === send.conversation_id && ms(g.at) > from && ms(g.at) <= t).sort((a, b) => ms(a.at) - ms(b.at));
  if (!mine.length) return { gens: 0, regenOtherProperty: false, lastGenFieldDiffers: null, textNameChanged: null };
  const firsts = mine.map((g) => clean(g.names?.[0])).filter(Boolean);
  let regen = false;
  for (let i = 1; i < firsts.length && !regen; i++) if (!samePlace(matchLoose(firsts[i - 1], firsts[i]))) regen = true;
  const last = mine[mine.length - 1];
  const lastName = clean(last.names?.[0]);
  const fin = finalFieldName(send);
  return {
    gens: mine.length,
    regenOtherProperty: regen,
    lastGenFieldDiffers: lastName && fin ? !samePlace(matchLoose(lastName, fin)) : null,
    textNameChanged: namesDisjoint(reportNamesFromText(last.text), reportNamesFromText(send.text)),
  };
}

export type GenSession = { conversation_id: string; start: string; end: string; gens: CheckGenRow[] };

/** 生成を会話ごとの回に束ねる（前の生成から gapMin 分以内は同じ回） */
export function genSessions(gens: ReadonlyArray<CheckGenRow>, gapMin = 60): GenSession[] {
  const byConv = new Map<string, CheckGenRow[]>();
  for (const g of gens) byConv.set(g.conversation_id, [...(byConv.get(g.conversation_id) ?? []), g]);
  const out: GenSession[] = [];
  for (const [cid, list] of byConv) {
    const sorted = [...list].sort((a, b) => ms(a.at) - ms(b.at));
    let cur: GenSession | null = null;
    for (const g of sorted) {
      if (cur && ms(g.at) - ms(cur.end) <= gapMin * 60_000) { cur.gens.push(g); cur.end = g.at; continue; }
      cur = { conversation_id: cid, start: g.at, end: g.at, gens: [g] };
      out.push(cur);
    }
  }
  return out.sort((a, b) => ms(a.start) - ms(b.start));
}

export type SessionUse = "used" | "unused_manual_report" | "unused_other_aix" | "unused_nothing";
export const SESSION_USE_JA: Record<SessionUse, string> = {
  used: "生成→物件確認した を送った",
  unused_manual_report: "生成を使わず→手打ちで確認の結果を送った",
  unused_other_aix: "生成を使わず→別の AIX を送った",
  unused_nothing: "生成を使わず→何も送らなかった",
};

/** 生成の回が使われたか（回の始まりから、終わりの afterMin 分後までに同じ会話で送った物を見る） */
export function sessionUse(
  s: GenSession,
  o: { checkSends: ReadonlyArray<TimedRow>; manualReports: ReadonlyArray<TimedRow>; otherAix: ReadonlyArray<TimedRow> },
  afterMin = 120,
): SessionUse {
  const a = ms(s.start), b = ms(s.end) + afterMin * 60_000;
  const within = (rows: ReadonlyArray<TimedRow>) => rows.some((r) => r.conversation_id === s.conversation_id && ms(r.at) >= a && ms(r.at) <= b);
  if (within(o.checkSends)) return "used";
  if (within(o.manualReports)) return "unused_manual_report";
  if (within(o.otherAix)) return "unused_other_aix";
  return "unused_nothing";
}

/** 手打ちの確認の結果が、AIX を開かずに送られたか（前 beforeMin 分に生成が無く・前後 nearMin 分に 物件確認した の送信も無い） */
export function manualWithoutAix(m: TimedRow, gens: ReadonlyArray<TimedRow>, checkSends: ReadonlyArray<TimedRow>, beforeMin = 120, nearMin = 5): boolean {
  const t = ms(m.at);
  const genBefore = gens.some((g) => g.conversation_id === m.conversation_id && ms(g.at) <= t && t - ms(g.at) <= beforeMin * 60_000);
  const nearSend = checkSends.some((c) => c.conversation_id === m.conversation_id && Math.abs(ms(c.at) - t) <= nearMin * 60_000);
  return !genBefore && !nearSend;
}

/** 手打ちの確認の結果の文を、募集状況（空き・申込・募集終了）とそれ以外（管理会社の条件の確認 等）に分ける */
export function manualReportKind(sentence: string | null | undefined): "availability" | "other" {
  return /募集|空室|空いて|空き|申込|埋ま|入居中|退去|成約/.test(String(sentence ?? "")) ? "availability" : "other";
}
