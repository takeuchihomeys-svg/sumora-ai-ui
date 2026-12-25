// npx tsx scripts/lib/__tests__/limit-near-cap.test.ts
// 2026-12-25 作業員W2: 名簿に残る 1,000超の読みの表で表の行が 1,000 に近い物（危ない所の見張り (b2)）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { allowTablesOf, nearCapOf, nearCapCheck, NEAR_CAP } from "../limit-near-cap";
import { readAllowList } from "../supabase-limit-scan";

let n = 0;
const ok = (what: string, cond: boolean) => { assert.ok(cond, what); n++; };

// 名簿を表ごとに（頁なし・名前の分からない表・0・形の崩れた鍵は除く）
const allow = {
  "scripts/a.ts|owner_pointers": 1, "scripts/b.ts|owner_pointers": 5, "app/lib/c.ts|owner_pointers": 1,
  "scripts/a.ts|messages": 3, "scripts/a.ts|messages|頁なし": 2, "scripts/d.ts|?table": 1, "scripts/e.ts|station_map": 0, "bad": 1,
  "scripts/f.ts|t699": 1, "scripts/f.ts|t700": 1, "scripts/f.ts|t999": 1, "scripts/f.ts|t1000": 1, "scripts/f.ts|t1499": 1, "scripts/f.ts|t1500": 1, "scripts/f.ts|unknown_t": 1,
};
const tabs = allowTablesOf(allow);
ok("表ごとに場所の数とファイル", tabs.get("owner_pointers")?.sites === 7 && tabs.get("owner_pointers")?.files.length === 3);
ok("頁なしは 1,000超の数に入れない", tabs.get("messages")?.sites === 3);
ok("名前の分からない表・0・形の崩れた鍵は除く", !tabs.has("?table") && !tabs.has("station_map") && ![...tabs.keys()].some((k) => k === "" || k === "bad"));
ok("名簿が無い時は空", allowTablesOf(null).size === 0);

// 帯（既定 700〜1,499）
ok("帯の既定", NEAR_CAP.lo === 700 && NEAR_CAP.cap === 1000 && NEAR_CAP.hi === 1500);
const rows = { owner_pointers: 816, messages: 37997, t699: 699, t700: 700, t999: 999, t1000: 1000, t1499: 1499, t1500: 1500, unknown_t: null };
const r = nearCapOf(allow, rows);
ok("帯の中だけ（699・1,500 は出さない）", JSON.stringify(r.hits.map((h) => h.table)) === JSON.stringify(["t1499", "t1000", "t999", "owner_pointers", "t700"]));
ok("1,000 からは超えた・下は近い", r.hits.find((h) => h.table === "t1000")?.state === "over" && r.hits.find((h) => h.table === "t999")?.state === "near");
ok("読めない表（null・無い）は分けて数える", JSON.stringify(r.unread) === JSON.stringify(["unknown_t"]) && r.tables === 9);
ok("ファイルは並べて持つ", JSON.stringify(r.hits.find((h) => h.table === "owner_pointers")?.files) === JSON.stringify(["app/lib/c.ts", "scripts/a.ts", "scripts/b.ts"]));
ok("帯は変えられる", nearCapOf(allow, rows, { lo: 800, hi: 1001 }).hits.map((h) => h.table).join(",") === "t1000,t999,owner_pointers");

// 見張りの1行（控えが無い初回＝全部が新しい）
const c = nearCapCheck(r);
ok("控えが無い初回は帯の表が全部新しい＝×", c.ok === false);
ok("1行: 数・新しい数・見た表・上位5つ（新の印・超えた印・場所の数）・読めない数", c.line === "名簿の読みが残る表で行が 1,000 に近い 5表（新+5・8表を見た）: 新 t1499 1,499（超えた）・1か所／新 t1000 1,000（超えた）・1か所／新 t999 999・1か所／新 owner_pointers 816・7か所／新 t700 700・1か所・読めない 1表");
ok("詳しい所: 表ごとのファイルと確かめ方・直し方・読めない表", c.detail.length === 6 && c.detail[3].startsWith("新 owner_pointers 816・7か所: app/lib/c.ts・scripts/a.ts・scripts/b.ts → 場所の条件で 1,000 を超えるかを確かめ") && c.detail[3].includes("fetchAllRows") && c.detail[5] === "読めない表: unknown_t");
// 次の晩: 控えにある表は × にしない（表の行は上限の見積り＝場所の条件で狭める読みは切れていないことがある）・新しく帯に入った表だけ ×
const same = nearCapCheck(r, ["t1499", "t1000", "t999", "owner_pointers", "t700"]);
ok("控えと同じ表だけなら ○（帯の表は1行に残す）", same.ok === true && same.line.startsWith("名簿の読みが残る表で行が 1,000 に近い 5表（新+0・8表を見た）: t1499 1,499（超えた）"));
const oneNew = nearCapCheck(r, ["t1499", "t1000", "t999", "t700"]);
ok("新しく帯に入った表があれば ×・新しい表を先に", oneNew.ok === false && oneNew.line.includes("（新+1・8表を見た）: 新 owner_pointers 816・7か所／t1499"));
ok("控えから出た表は数えない（帯の外へ出た）", nearCapCheck(nearCapOf(allow, { ...rows, t700: 10 }), ["t700", "t999", "t1000", "t1499", "owner_pointers"]).ok === true);
const many = nearCapOf(Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`s.ts|x${i}`, 1])), Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`x${i}`, 800 + i])));
ok("6表より多ければ「ほか」", /ほか 2表$/.test(nearCapCheck(many).line));
const clean = nearCapCheck(nearCapOf(allow, { ...rows, owner_pointers: 300, t700: 10, t999: 5000, t1000: 1, t1499: 2 }));
ok("近い表が無ければ ○（見た表の数を出す）", clean.ok === true && clean.line === "名簿の読みが残る表で行が 1,000 に近い表 0（8表を見た）・読めない 1表");
ok("全部読めなければ ?", nearCapCheck(nearCapOf(allow, {})).ok === null && /9表とも読めない/.test(nearCapCheck(nearCapOf(allow, {})).line));
ok("名簿が無ければ ?", nearCapCheck(nearCapOf(null, rows)).ok === null);
// 12/25 15時の形（d37da9440 の前）: 帳面 816行・名簿に 4ファイル 8か所 → 新しく近いとして × で出る（この見張りがあれば前もって気づけた）
const before = { "scripts/self-improve.ts|owner_pointers": 1, "app/lib/owner-pointers-server.ts|owner_pointers": 1, "scripts/owner-pointers.ts|owner_pointers": 5, "scripts/owner-feedback-check.ts|owner_pointers": 1 };
const b1215 = nearCapCheck(nearCapOf(before, { owner_pointers: 816 }), []);
ok("12/25 15時の帳面は新しく近いとして × で出る", b1215.ok === false && b1215.line.includes("新 owner_pointers 816・8か所"));

// 配線: hazard-audit の (b2)（行の数だけ・行は読まない・--no-db で見ない）
const root = join(__dirname, "..", "..", "..");
const ha = readFileSync(join(root, "scripts/hazard-audit.ts"), "utf8").split(/\r?\n/);
ok("hazard-audit が limit-near-cap を読む", ha.some((l) => l.includes('from "./lib/limit-near-cap"')));
ok("(b2) は count=estimated の head（行は読まない）", ha.some((l) => l.includes('count: "estimated", head: true')));
ok("(b2) の3つの形（--no-db・結果・読めない）", ha.filter((l) => l.includes('key: "b2"')).length === 3);
ok("(b2) は (b) の後", ha.findIndex((l) => l.includes('key: "b2"')) > ha.findIndex((l) => l.includes('{ key: "b", ...limitGuardCheck')));
ok("(b2) は前の晩の控えで新しい表を分ける", ha.some((l) => l.includes("nearCapCheck(nc, prev.nearCap ?? null)")));
ok("控えに今日の表を残す（読めない晩は前の控え）", ha.some((l) => l.includes("const nearCapSave = nearCapNow ?? prev.nearCap;")) && ha.some((l) => l.includes("nearCap: nearCapSave")));
// 今の名簿: 表ごとに読める・owner_pointers は d37da9440 で外した
const real = allowTablesOf(readAllowList(root));
ok("今の名簿の表（50表より多い）", real.size > 50);
ok("今の名簿に owner_pointers は無い（d37da9440 で全部読みに直した）", !real.has("owner_pointers"));
console.log(`limit-near-cap: ok ${n}`);
