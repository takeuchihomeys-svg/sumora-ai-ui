// app/lib/doc-dates.ts — 物件の資料に書いてある期間・時期・日時を、種類ごとに決まった手で読む（台帳 #2222・純関数・DB/LLM なし）
//
// 2027-01-01 作業員W2（竹内さん 01/01 14時台「資料についてはさ…期間とか時期とか日時とかっていうのさ、なんか決まってるのがあるんやったらさ、そこもちゃんと把握するように土台って作ってるんかな。
//   それとように足りてない部分記録するところがないとかやったらさ、そういったところの土台も連動して作るように…プレインと連携して、記録のメモとかと連携して」・KB ee5156c5・c3be4761）
// 理解の書面（CLAUDE.md 8）:
//   ① 形: 順に行う手に、種類ごとの分かれ道。書き写し（#2223 の正本＝AIX の台帳の transcript）→ 種類ごとに読む → 物件ごとに持つ → 時間の地図・ブレインの材料・記録のメモへ。
//      分かれ道は種類ごとに「読めた（read）／日付でない値（not_date: 即入・相談・建築中 等）／書いていない（absent）／同じ順位の欄が食い違う（conflict＝出さない）」。
//      2部屋以上の一覧は決めない（multi_room・sheet-vacancy と同じ）。
//   ② 前提: 入口は書き写し1枚と資料の日（台帳を読んだ時刻）。年の無い日付は資料の日から決める（資料の月より4か月以上前の月は翌年・1〜2月の資料の11〜12月は去年）。
//      過ぎた日付もそのまま返す（過ぎたかは使う側が今日と比べる）。
//      申込以降・物件でない資料は呼ぶ側が渡さない。
//   ③ 入れ物: 読む手は半分ある＝sheet-vacancy（現況・退去予定日・入居可能日・内覧可能日を欄で）と listing-terms（フリーレントの月数）。
//      ここで足すのは 竣工予定・フリーレントの期間（いつまで）・募集や特典の期限・賃料発生日／契約開始 の4つと、日付の形（年月日・旬）をそろえる所。
//      置き場は統括役の決め（01/01・ア）: DDL なし・台帳の jsonb の中のキー dates（列が要るのは時間の地図の夜の数えが重くなった時）。
//   ④ 竹内さんの言葉の言い直し: 資料に決まった期間・時期・日時があるなら、物件ごとに把握できる土台を作る。記録する所が無い種類は、その土台も一緒に作る。
//      書いていない種類は「分からない」として残し、ブレインの材料と記録のメモに載せるまで（AIX の物件確認へ自動ではつながない・確認するかはブレインが決める・KB 66603d39）。
// 戻す: DOC_DATES（段で読む・既定 off。この純関数は呼ぶ側のスイッチで使う）。試験: app/lib/__tests__/doc-dates.test.ts
import { readSheetVacancy, seirekiText, SHEET_DATE_SRC } from "@/app/lib/sheet-vacancy";
import { parseListingTerms } from "@/app/lib/listing-terms";
import { stagedOn, STAGE_OFF } from "@/app/lib/switch-stage";

type Env = Record<string, string | undefined>;
export const docDatesOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("DOC_DATES", env, STAGE_OFF);

export const DOC_DATE_KINDS = ["move_in", "vacate", "viewing_from", "completion", "free_rent", "deadline", "rent_start"] as const;
export type DocDateKind = (typeof DOC_DATE_KINDS)[number];
export const DOC_DATE_KIND_JA: Readonly<Record<DocDateKind, string>> = {
  move_in: "入居可能日", vacate: "退去予定日", viewing_from: "内覧できる日", completion: "竣工予定",
  free_rent: "フリーレントの期間", deadline: "募集・特典の期限", rent_start: "賃料発生日・契約開始",
};
export type DocDateState = "read" | "not_date" | "absent" | "conflict" | "multi_room";
export type DatePart = "日" | "上旬" | "中旬" | "下旬" | "末" | "月";
export type DocDate = {
  kind: DocDateKind;
  state: DocDateState;
  /** 資料の字（空白を詰めた物・長さ 40 まで）。absent は null */
  raw: string | null;
  /** 'YYYY-MM-DD'（旬・末・月だけの時はその始まりの日＝上旬 01・中旬 11・下旬 21・末 は月の末日・月 01） */
  ymd: string | null;
  part: DatePart | null;
  /** フリーレントの月数（書いてある時だけ） */
  months?: number | null;
};

const nf = (s: string) => String(s ?? "").normalize("NFKC");
const squash = (s: string) => nf(s).replace(/\s+/g, "").slice(0, 40);
const DATE_RE = new RegExp(SHEET_DATE_SRC);
const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/**
 * 日付の字を 'YYYY-MM-DD' と形に（純関数）。年が無い時は資料の日（JST）から: 資料の月より 3か月以上前の月は翌年。読めなければ null
 */
export function docYmdOf(raw: string | null | undefined, docAtMs: number): { ymd: string; part: DatePart } | null {
  const s = nf(seirekiText(String(raw ?? ""))).replace(/\s+/g, "");
  const m = s.match(/(?:(\d{4})[年/.\-])?(\d{1,2})(?:月|[/.\-])(?:(\d{1,2})日?|(上旬|中旬|下旬|末|上|中|下))?/);
  if (!m) return null;
  const mo = Number(m[2]);
  if (!(mo >= 1 && mo <= 12)) return null;
  const doc = new Date(docAtMs + 9 * 3600e3);
  const docY = doc.getUTCFullYear(), docM = doc.getUTCMonth() + 1;
  let y = m[1] ? Number(m[1]) : docY;
  if (!m[1] && mo < docM - 3) y += 1;
  if (!m[1] && mo >= docM + 10) y -= 1;   // 資料の日が年の初め（1〜2月）で「11月・12月」と書いてある＝去年の末の日付（退去済み等）
  if (m[3]) {
    const d = Number(m[3]);
    if (!(d >= 1 && d <= lastDay(y, mo))) return null;
    return { ymd: `${y}-${pad(mo)}-${pad(d)}`, part: "日" };
  }
  const p = m[4] ? (m[4].length === 1 ? (m[4] === "末" ? "末" : (`${m[4]}旬` as DatePart)) : (m[4] as DatePart)) : "月";
  const day = p === "上旬" ? 1 : p === "中旬" ? 11 : p === "下旬" ? 21 : p === "末" ? lastDay(y, mo) : 1;
  return { ymd: `${y}-${pad(mo)}-${pad(day)}`, part: p };
}

/** 日付でない値（分かっている書き方）: 即入・相談・申込から2週間以内・建築中 等 */
const NOT_DATE_RE = /即入|即日|即時|即可|相談|未定|調整|応相談|期日指定|指定|以内|建築中|建設中|未完成|完成済|入居中|居住中/;
function fromRaw(kind: DocDateKind, raw: string | null, docAtMs: number): DocDate {
  if (!raw || !squash(raw)) return { kind, state: "absent", raw: null, ymd: null, part: null };
  const r = squash(raw);
  const d = DATE_RE.test(nf(seirekiText(raw))) ? docYmdOf(raw, docAtMs) : null;
  if (d) return { kind, state: "read", raw: r, ymd: d.ymd, part: d.part };
  return { kind, state: NOT_DATE_RE.test(r) ? "not_date" : "absent", raw: NOT_DATE_RE.test(r) ? r : null, ymd: null, part: null };
}

const D = SHEET_DATE_SRC;
/** 竣工予定（「竣工予定 2027年3月」「2027年3月下旬完成予定」「築年月 2027年3月(予定)」）。字が無く「建築中」「未完成」だけなら日付でない値 */
function completionRaw(text: string): string | null {
  const t = seirekiText(nf(text));
  const a = t.match(new RegExp(`(?:竣工|完成|建物完成|竣工日|完成日|築年月)\\s*(?:予定日?|時期)?\\s*[:：]?\\s*(${D})\\s*(?:[(（]?\\s*予定\\s*[)）]?)`));
  if (a) return a[1];
  const b = t.match(new RegExp(`(?:竣工|完成)\\s*予定日?\\s*[:：]?\\s*(${D})`));
  if (b) return b[1];
  const c = t.match(new RegExp(`(${D})\\s*(?:竣工|完成)\\s*予定`));
  if (c) return c[1];
  const w = t.match(/建築中|建設中|未完成/);
  return w ? w[0] : null;
}
/** フリーレントの終わり（「フリーレント 2027年3月末まで」「FR期間：〜3/31」）。無ければ null */
function freeRentUntilRaw(text: string): string | null {
  const t = seirekiText(nf(text));
  const m = t.match(new RegExp(`(?:フリーレント|FR)[^\\n。]{0,16}?(?:[〜~～]\\s*)?(${D})\\s*(?:まで|迄)`))
    ?? t.match(new RegExp(`(?:フリーレント|FR)\\s*(?:期間)?\\s*[:：]\\s*[^\\n。]{0,10}?[〜~～]\\s*(${D})`));
  return m ? m[1] : null;
}
/** 募集・特典の期限（キャンペーン・特典・期間限定・申込期限・契約期限の字の近くの「〜まで」の日付） */
function deadlineRaw(text: string): string | null {
  const t = seirekiText(nf(text));
  const m = t.match(new RegExp(`(?:キャンペーン|特典|期間限定|申込期限|申込み期限|契約期限|お申込期限)[^\\n。]{0,24}?(?:[〜~～]\\s*)?(${D})\\s*(?:まで|迄|までに|迄に)?`))
    ?? t.match(new RegExp(`(${D})\\s*(?:まで|迄)\\s*(?:に|の)?\\s*(?:お?申込み?|ご?契約|ご?成約)[^\\n。]{0,12}?(?:キャンペーン|特典|限定|無料|割引|プレゼント)`));
  return m ? m[1] : null;
}
/** 賃料発生日・契約開始（「賃料発生日 2027/2/1」「契約開始日：3月1日」「引渡し 2月中旬」）。日付でない書き方（申込から2週間以内 等）は日付でない値 */
function rentStartRaw(text: string): string | null {
  const t = seirekiText(nf(text));
  const m = t.match(new RegExp(`(?:賃料発生日?|家賃発生日?|契約開始日?|契約始期|鍵渡し日?|引渡し?日?|引き渡し日?)\\s*(?:予定)?\\s*[:：]?\\s*(${D})`));
  if (m) return m[1];
  const n = t.match(/(?:賃料発生|家賃発生|契約開始)[^\n。]{0,4}[:：]?\s*(申込[^\n。]{0,12}?以内|相談|未定)/);
  return n ? n[1] : null;
}

/**
 * 書き写し1枚の日付の種類を全部（純関数）。docAtMs＝資料の日（台帳を読んだ時刻）。
 * 2部屋以上の一覧は全部 multi_room（決めない）
 */
export function docDatesOf(transcript: string | null | undefined, docAtMs: number): DocDate[] {
  const text = String(transcript ?? "");
  const v = readSheetVacancy(text);
  if (v.multiRoom) return DOC_DATE_KINDS.map((kind) => ({ kind, state: "multi_room" as const, raw: null, ymd: null, part: null }));
  const conflict = (name: string) => v.conflicts.some((c) => c.startsWith(`${name}:`));
  const out: DocDate[] = [];
  out.push(conflict("moveIn") ? { kind: "move_in", state: "conflict", raw: null, ymd: null, part: null } : fromRaw("move_in", v.moveIn, docAtMs));
  out.push(conflict("vacate") ? { kind: "vacate", state: "conflict", raw: null, ymd: null, part: null } : fromRaw("vacate", v.vacate, docAtMs));
  out.push(fromRaw("viewing_from", v.viewing, docAtMs));
  out.push(fromRaw("completion", completionRaw(text), docAtMs));
  const fr = parseListingTerms(text).freeRent;
  const until = freeRentUntilRaw(text);
  const frd = until ? fromRaw("free_rent", until, docAtMs) : null;
  out.push(frd && frd.state === "read" ? { ...frd, months: fr?.months ?? null }
    : fr ? { kind: "free_rent", state: "not_date", raw: fr.months != null ? `${fr.months}ヶ月` : "フリーレント", ymd: null, part: null, months: fr.months }
    : { kind: "free_rent", state: "absent", raw: null, ymd: null, part: null });
  out.push(fromRaw("deadline", deadlineRaw(text), docAtMs));
  out.push(fromRaw("rent_start", rentStartRaw(text), docAtMs));
  return out;
}

/** 物差しの数（#2222 の線: doc_dates:held／no_home）。held＝書いてあった種類のうち読めた（read・not_date）割合、no_home＝書いてあるのに持つ欄が無かった種類 */
export type DocDateCount = { kinds: number; read: number; notDate: number; absent: number; conflict: number; multiRoom: number };
export function docDateCountOf(dates: readonly DocDate[]): DocDateCount {
  const c: DocDateCount = { kinds: dates.length, read: 0, notDate: 0, absent: 0, conflict: 0, multiRoom: 0 };
  for (const d of dates) {
    if (d.state === "read") c.read++;
    else if (d.state === "not_date") c.notDate++;
    else if (d.state === "absent") c.absent++;
    else if (d.state === "conflict") c.conflict++;
    else c.multiRoom++;
  }
  return c;
}

/** ブレインの材料・記録のメモに載せる1行（読めた物と分からない物。値は資料の字のまま・使う側が伏せの線を守る） */
export function docDatesLine(dates: readonly DocDate[]): string {
  const known = dates.filter((d) => d.state === "read" || d.state === "not_date").map((d) => `${DOC_DATE_KIND_JA[d.kind]} ${d.raw}`);
  const unknown = dates.filter((d) => d.state === "absent" || d.state === "conflict").map((d) => `${DOC_DATE_KIND_JA[d.kind]}${d.state === "conflict" ? "（欄が食い違う）" : ""}`);
  if (!known.length && !unknown.length) return "";
  return `資料の日付: ${known.length ? known.join("・") : "なし"}｜資料で分からない: ${unknown.length ? unknown.join("・") : "なし"}`;
}
