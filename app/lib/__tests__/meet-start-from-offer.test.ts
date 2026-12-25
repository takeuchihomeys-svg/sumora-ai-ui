// 2026-12-10 作業員L2代目（KB 944f1baa→34c4e0e6・統括役の直しの3）: 待ち合わせの開始時刻を、直前に出した同じ日の枠から読む（meet-start-from-offer.ts）
// 12:28 の番は時刻の言い方と枠だけを使う（お名前・物件名は入れない）
// 実行: npx tsx app/lib/__tests__/meet-start-from-offer.test.ts
import { parseOfferedSlots, readMeetStart, meetStartFromTurn, meetStartMark, explicitStartsOf, timeWordsOf } from "../meet-start-from-offer";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.error("✕", name, extra !== undefined ? JSON.stringify(extra) : ""); } };

const at = (iso: string) => Date.parse(iso); // +09:00 で書く
const STAFF_AT = at("2026-12-10T12:27:00+09:00");
const CUST_AT = at("2026-12-10T12:28:00+09:00");
// 12:27 のこちらの文（全角の括弧・全角の波線のまま）
const staff1227 = "ご査収頂きありがとうございます！！\nお送り頂きました4件ご内覧可能ですので\nご都合よろしいお日にちお部屋ご案内させていただきます！！\n\n直近ですと\n明日(11日）13:00～15:00\n12日 15:00～17:00\nご案内可能です！！\nお気軽にお申し付けください😌！！";

// ── 枠の読み ──
const off = parseOfferedSlots(staff1227, STAFF_AT);
ok("12:27 の枠: 12/11 13:00〜15:00 と 12/12 15:00〜17:00", JSON.stringify(off) === JSON.stringify([
  { ymd: "2026-12-11", start: "13:00", end: "15:00" },
  { ymd: "2026-12-12", start: "15:00", end: "17:00" },
]), off);
ok("M/D(曜) の形", JSON.stringify(parseOfferedSlots("12/11(木) 10:30〜11:30 17:00〜18:30", STAFF_AT)) === JSON.stringify([
  { ymd: "2026-12-11", start: "10:30", end: "11:30" },
  { ymd: "2026-12-11", start: "17:00", end: "18:30" },
]));
ok("「明日(13日)」の食い違いはその日の枠を捨てる", parseOfferedSlots("明日(13日) 13:00〜15:00", STAFF_AT).length === 0);
ok("日の印より前の幅は捨てる", parseOfferedSlots("13:00〜15:00 ご案内可能です", STAFF_AT).length === 0);
ok("月なしの日が今日より前なら来月", parseOfferedSlots("3日 13:00〜15:00", STAFF_AT)[0]?.ymd === "2027-01-03");
ok("本日", parseOfferedSlots("本日 17:30〜18:30 ご案内可能です", STAFF_AT)[0]?.ymd === "2026-12-10");

// ── 12:28 の実物 ──
const r1228 = meetStartFromTurn({ staffText: staff1227, staffAtMs: STAFF_AT, customerText: "明日のお昼行けますよ\nこの4つもこんな感じの行けるんですか？", customerAtMs: CUST_AT });
ok("12:28「明日のお昼行けますよ」→ 12/11 13:00", r1228.reason === "ok" && r1228.ymd === "2026-12-11" && r1228.start === "13:00" && r1228.timeHow === "word" && r1228.dayHow === "said", r1228);
ok("印 ok:12-11T13:00/word.said", meetStartMark(r1228) === "ok:12-11T13:00/word.said", meetStartMark(r1228));

const R = (customerText: string) => readMeetStart({ customerText, customerAtMs: CUST_AT, offered: off });
// ── 〇時から・〇時〜 ──
ok("明日13時からで", R("明日13時からでお願いします").start === "13:00");
ok("明日の14時〜 は枠の中なので 14:00", R("明日の14時〜行けます").start === "14:00");
ok("明日 1時から は 13:00（1〜8時は午後）", R("明日1時から行けます").start === "13:00");
ok("明日13時半 → 13:30", R("明日13時半でお願いします").start === "13:30");
ok("12日の15:00で", R("12日の15:00でお願いします").start === "15:00" && R("12日の15:00でお願いします").ymd === "2026-12-12");
ok("13時〜15時 の幅は始まりだけ", explicitStartsOf("13時〜15時").join(",") === String(13 * 60));
ok("明日16時 は枠の外", R("明日16時なら行けます").reason === "outside_slot");
// ── 時間帯の言葉 ──
ok("12日の夕方 → 15:00（開始 15:00 が夕方の幅 16〜19 の外）は決めない", R("12日の夕方いけます").reason === "outside_slot");
ok("12日の午後 → 15:00", R("12日の午後なら大丈夫です").start === "15:00");
ok("明日の午後 → 13:00", R("明日の午後でお願いします").start === "13:00");
ok("お昼と午後の両方は割れる", R("明日のお昼か午後で").reason === "split_time");
ok("時刻が2つは割れる", R("明日13時か14時で").reason === "split_time");
// ── 決めない形 ──
ok("日が2つ（明日と12日）は決めない", R("明日か12日のお昼で").reason === "split_day");
ok("出した日と違う日（13日）は決めない", R("13日のお昼はどうですか").reason === "day_mismatch");
ok("日を言わず枠が2日は決めない", R("お昼行けます").reason === "no_day");
ok("時刻の言い方が無い", R("明日行けます").reason === "no_time");
ok("断りの文の日は読まない（明日は厳しい→12日の午後）", R("明日は厳しいので12日の午後でお願いします").start === "15:00");
ok("枠が無い", readMeetStart({ customerText: "明日のお昼行けます", customerAtMs: CUST_AT, offered: [] }).reason === "no_offer");
// ── 枠が1日だけの時は日を言わなくても当てる（印で分ける） ──
const one = parseOfferedSlots("明日(11日) 13:00〜15:00 ご案内可能です", STAFF_AT);
const r1 = readMeetStart({ customerText: "お昼行けます", customerAtMs: CUST_AT, offered: one });
ok("枠が1日だけ＋お昼 → 13:00（only_offer）", r1.start === "13:00" && r1.dayHow === "only_offer", r1);
// ── 時刻の言葉の取りこぼし・誤読 ──
ok("「お昼」「昼から」は noon", timeWordsOf("お昼").join() === "noon" && timeWordsOf("昼からいけます").join() === "noon");
ok("「21.55㎡」「12/11」は時刻にしない", explicitStartsOf("21.55㎡の12/11").length === 0);
ok("「2時間」は時刻にしない", explicitStartsOf("2時間くらい").length === 0);

console.log(`meet-start-from-offer: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
