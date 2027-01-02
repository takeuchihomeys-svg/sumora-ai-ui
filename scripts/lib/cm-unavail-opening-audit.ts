// scripts/lib/cm-unavail-opening-audit.ts — AIX【物件確認した】会話を合わせる×物件なかった の、送った通の書き出しの型を数える（純関数・LLM 0・DB 0）
//
// 2027-01-02 作業員W2（台帳 #2218・統括役 01/02「イで進める・晩に読むだけ $0」）:
//   なぜ: AIX_CM_UNAVAIL_NAME_FIRST（書き出しを「お送り頂きました〈物件名〉につきまして」にする・app/lib/check-cm-opening.ts）が pct:50 のまま7日を超えた。
//     返信の一致の見張りでは決められず（AIX の文だけを変える）、試験の問題は3問しかない。正解＝竹内さんが実際に送った通の書き出しを数えて決める材料にする。
//   理解の書面（決まり8）:
//     ①形＝順に行う手（押下 aix_usage_logs → その押下で送った通 messages〔line_message_id〕→ 書き出しの型 → 送った人×12/26 の前後×型で数える）。
//     ②前提: 押下＝aix_type=property_check_result・check_pattern=unavailable・conversation_match=true。送った通＝押下の line_message_id の messages の行。
//       通が見つからない押下は、直さずに送った（was_edited=false）時だけ生成の文（generated_text）を送った文とみなす（ほかは「読めない」）。
//       書き出し＝挨拶（お世話になっております）・宛名（〇〇さん／〇〇様）・前置き（お待たせ致しました・ありがとうございます）を外した最初の行。
//       送った人＝messages.staff_writer（竹内さん＝takeuchi かつ確かさ sure）。
//       12/26（JST）から pct:50＝後の通は on の生成がそのまま出ただけの事がある＝前の通を正解の主にする（統括役の決め）。生成の型と送った型の同じ／違い・直した数・前置きのある数も数える。
//       例外: 書き出しが物件なかったの文でない（募集・につきまして・お部屋・物件 のどれも無い）＝「読めない」で数える。
//     ③入れ物: 数だけ（型の名・送った人・前後）。本文・物件名・名前は出さない（会話は id の頭8字だけ）。
//     ④言い直し（私の要約）: 「竹内さんが 12/26 より前に送った通の書き出しが、名前から始まる形（お送り頂きました〈名前〉につきまして）かを数える。違えば何から始まるかの型を数える。」
//   01/02 夜 作業員W2 の直し（実際の物件なかったの通は「〇〇さん」の宛名と「お待たせ致しました！！」の前置きの行から始まる事が多い・repo の試験の例の形）:
//     前は宛名ごと名前に読み「名前（お送り頂きました無し）」・前置きの行で「その他」に落ちた。「申し訳ございません、…につきまして」も名前に読んだ。
//     → 宛名・前置きを外してから型を見る・お詫びと確認を名前の形より先に見る・お送り頂きましたの無い形の名前は句読点をまたがない。
// 試験: scripts/lib/__tests__/cm-unavail-opening-audit.test.ts（作った文だけ）・読む台本: scripts/audit-cm-unavail-opening.ts

export type OpeningType = "名前" | "件数" | "物件（名前なし）" | "名前（お送り頂きました無し）" | "お詫びから" | "確認の結果から" | "その他" | "読めない";
export const OPENING_TYPES: readonly OpeningType[] = ["名前", "件数", "物件（名前なし）", "名前（お送り頂きました無し）", "お詫びから", "確認の結果から", "その他", "読めない"];
const NUM = "[0-9０-９一二三四五六七八九十]+";
const COUNT_RE = new RegExp(`^(?:物件\\s*${NUM}\\s*件(?:とも|全て|すべて)?|${NUM}\\s*件(?:とも|全て|すべて)?の(?:物件|お部屋))$`);
const NO_NAME_RE = /^(?:こちらの|ご紹介(?:頂|いただ)いた|先程の|先ほどの|頂いた|いただいた|お送り頂いた)?(?:物件|お部屋)(?:様)?$/;
const GREET_RE = /お世話になっております|お世話になります/;
const stripGreet = (l: string) => l.replace(/^.*?お世話にな(?:っております|ります)[！!。、]*/, "").trim();
/** 行の頭の宛名（〇〇さん・〇〇様）。後ろが書き出しの語か行の終わりの時だけ（「物件につきまして」のような頭は外さない） */
const ADDRESS_RE = /^[^、。！!？?\n]{1,20}?(?:さん|様)[、,\s！!。]*(?=$|お送り|お世話|お待たせ|ご連絡|ご返信|ご紹介|ご確認|確認|募集|大変|申し訳|先程|先ほど|こちら|頂いた|いただいた|ありがとう)/;
/** 行の頭の前置き（お待たせ致しました・ありがとうございます） */
const PREFACE_RE = /^(?:大変)?お待たせ(?:致し|いたし|し)ました|^(?:ご連絡|ご返信|ご確認)?(?:頂き|いただき)?ありがとうございます/;
const LEAD_PUNCT_RE = /^[\s！!。、,.？?〜～]+/;

/** 1行の頭の宛名・前置き・挨拶を外す（純）。重なる形（宛名→前置き→挨拶）も外す */
function stripHead(line: string): { rest: string; preface: boolean } {
  let s = line.trim(), preface = false;
  for (let i = 0; i < 5; i++) {
    const before = s;
    s = s.replace(ADDRESS_RE, "");
    if (PREFACE_RE.test(s)) { s = s.replace(PREFACE_RE, ""); preface = true; }
    else if (GREET_RE.test(s)) s = stripGreet(s);
    s = s.replace(LEAD_PUNCT_RE, "").trim();
    if (s === before) break;
  }
  return { rest: s, preface };
}

/** 書き出しの行と前置きの有無（純）。挨拶・宛名・前置きを外した最初の行。同じ行に本文が続く時は、その後ろを書き出しにする */
export function openingOf(text: string): { line: string; preface: boolean } {
  const lines = String(text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let preface = false;
  for (const l of lines) {
    const h = stripHead(l);
    if (h.preface) preface = true;
    if (h.rest) return { line: h.rest, preface };
  }
  return { line: "", preface };
}

/** 挨拶・宛名・前置きを外した最初の行（純） */
export function openingLineOf(text: string): string {
  return openingOf(text).line;
}

const clip = (s: string) => s.trim().replace(/^[、,\s]+/, "").replace(/[のに、]$/, "");
/** 書き出しの型（純）。名前＝cmUnavailOpening と同じ形（お送り頂きました〈名前〉につきまして・件数や「物件」だけは名前でない） */
export function openingTypeOf(text: string): { type: OpeningType; name?: string } {
  const all = String(text ?? "");
  if (!/募集|につきまして|お部屋|物件/.test(all)) return { type: "読めない" };
  const line = openingLineOf(all);
  if (!line) return { type: "読めない" };
  const m = /^お送り(?:頂|いただ)きました(.{0,60}?)(?:に)?つきまして/.exec(line);
  if (m) {
    const x = clip(m[1]);
    if (!x || NO_NAME_RE.test(x)) return { type: "物件（名前なし）" };
    if (COUNT_RE.test(x)) return { type: "件数" };
    return { type: "名前", name: x };
  }
  if (/^(?:大変)?申し訳/.test(line)) return { type: "お詫びから" };
  if (/^(?:募集状況|確認|ご確認)/.test(line)) return { type: "確認の結果から" };
  // お送り頂きましたの無い〈名前〉につきまして。名前は句読点をまたがない（「申し訳ございません、…につきまして」を名前にしない）
  const m2 = /^([^。、！!？?]{1,60}?)(?:に)?つきまして/.exec(line);
  if (m2) {
    const x = clip(m2[1]);
    if (!x || NO_NAME_RE.test(x)) return { type: "物件（名前なし）" };
    if (COUNT_RE.test(x)) return { type: "件数" };
    return { type: "名前（お送り頂きました無し）", name: x };
  }
  return { type: "その他" };
}

const norm = (s: string) => String(s ?? "").normalize("NFKC").replace(/[\s・,、。()（）「」『』様]/g, "").toLowerCase();
/** 書き出しの名前が押した物件の名（property_names）のどれかと合うか（純）。名前が無い・押した名が無い時は null */
export function nameMatchOf(name: string | undefined, propertyNames: readonly string[] | null | undefined): boolean | null {
  const n = norm(name ?? "");
  const ps = (propertyNames ?? []).map(norm).filter((p) => p.length >= 2);
  if (!n || !ps.length) return null;
  return ps.some((p) => n.includes(p) || p.includes(n));
}

export type Writer = "takeuchi" | "employee" | "unknown";
/** 送った人（純）: 竹内さん＝staff_writer=takeuchi かつ確かさ sure・ほかの名のある送り手＝employee・名が無い／竹内さんで確かでない＝unknown */
export function writerOf(staffWriter: string | null | undefined, confidence: string | null | undefined): Writer {
  const w = String(staffWriter ?? "").trim();
  if (!w) return "unknown";
  if (w === "takeuchi") return confidence === "sure" ? "takeuchi" : "unknown";
  return "employee";
}

export type UsageRow = { conversation_id: string; created_at: string; line_message_id: string | null; generated_text: string | null; was_edited: boolean | null; property_names: string[] | null };
export type SentMsg = { text: string | null; staff_writer: string | null; staff_writer_confidence: string | null } | null;
export type AuditCase = { conv8: string; at: string; writer: Writer; sentType: OpeningType; sentFrom: "message" | "generated" | "none"; genType: OpeningType | null; nameMatchesPress: boolean | null; wasEdited: boolean | null; preface: boolean };

/** 押下1つと送った通から1件（純）。通が無い時は直さずに送った時だけ生成の文を使う */
export function caseOf(u: UsageRow, msg: SentMsg): AuditCase {
  const genText = u.generated_text?.trim() ? u.generated_text : null;
  const sentText = msg?.text?.trim() ? msg.text : u.was_edited === false && genText ? genText : null;
  const sentFrom: AuditCase["sentFrom"] = msg?.text?.trim() ? "message" : sentText ? "generated" : "none";
  const sent = sentText ? openingTypeOf(sentText) : { type: "読めない" as OpeningType };
  return {
    conv8: String(u.conversation_id ?? "").slice(0, 8), at: u.created_at, writer: writerOf(msg?.staff_writer, msg?.staff_writer_confidence),
    sentType: sent.type, sentFrom, genType: genText ? openingTypeOf(genText).type : null,
    nameMatchesPress: sent.type === "名前" || sent.type === "名前（お送り頂きました無し）" ? nameMatchOf(sent.name, u.property_names) : null,
    wasEdited: u.was_edited ?? null,
    preface: sentText ? openingOf(sentText).preface : false,
  };
}

export type AuditTally = { n: number; byType: Record<OpeningType, number>; sameAsGen: number; withGen: number; nameMatchesPress: number; nameWithPress: number; edited: number; editedKnown: number; fromGenerated: number; preface: number };
const emptyTally = (): AuditTally => ({ n: 0, byType: Object.fromEntries(OPENING_TYPES.map((k) => [k, 0])) as Record<OpeningType, number>, sameAsGen: 0, withGen: 0, nameMatchesPress: 0, nameWithPress: 0, edited: 0, editedKnown: 0, fromGenerated: 0, preface: 0 });
/** 12/26（JST の 0時）＝ pct:50 を始めた日 */
export const CM_UNAVAIL_PCT_START = "2026-12-25T15:00:00.000Z";

/** 送った人×12/26 の前後で数える（純）。鍵は「送った人|前」「送った人|後」 */
export function tallyCases(cases: readonly AuditCase[], splitIso = CM_UNAVAIL_PCT_START): Record<string, AuditTally> {
  const out: Record<string, AuditTally> = {};
  for (const c of cases) {
    const key = `${c.writer}|${Date.parse(c.at) < Date.parse(splitIso) ? "前" : "後"}`;
    const t = (out[key] ??= emptyTally());
    t.n++; t.byType[c.sentType]++;
    if (c.sentFrom === "generated") t.fromGenerated++;
    if (c.genType && c.sentType !== "読めない") { t.withGen++; if (c.genType === c.sentType) t.sameAsGen++; }
    if (c.nameMatchesPress != null) { t.nameWithPress++; if (c.nameMatchesPress) t.nameMatchesPress++; }
    if (c.wasEdited != null) { t.editedKnown++; if (c.wasEdited) t.edited++; }
    if (c.preface) t.preface++;
  }
  return out;
}

/** 判断の材料の1行（純）。竹内さんの前の通で、名前の型が過半数なら「名前から始まる」・名前が無く件数か物件だけなら「名前から始まらない」・ほかは割れ */
export function verdictOfTally(t: Record<string, AuditTally>): { verdict: "名前から始まる" | "名前から始まらない" | "割れ" | "数が足りない"; why: string } {
  const a = t["takeuchi|前"];
  const readable = a ? a.n - a.byType["読めない"] : 0;
  if (!a || readable < 3) return { verdict: "数が足りない", why: `竹内さんの前の通で読める物 ${readable}（3未満）` };
  const name = a.byType["名前"], other = readable - name;
  const why = `竹内さんの前の通 ${readable}: 名前 ${name}・ほか ${other}（${OPENING_TYPES.filter((k) => k !== "名前" && k !== "読めない" && a.byType[k]).map((k) => `${k} ${a.byType[k]}`).join("・") || "なし"}）`;
  if (name * 2 > readable) return { verdict: "名前から始まる", why };
  if (name === 0) return { verdict: "名前から始まらない", why };
  return { verdict: "割れ", why };
}
