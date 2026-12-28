// 駅の学びの読む窓（scripts/lib/station-learn-window.ts）と、台本 scripts/station-miss-learn.ts がそれを使う形
// 2026-12-28 作業員W2（台帳 #2022 ⑦ の 9/28 からの数え直し・統括役 12/28「22時より後に読むだけ（LLM 0・書かない）で回してください」）
// 実行: npx tsx scripts/lib/__tests__/station-learn-window.test.ts（LLM 0・DB 0・全 OK で exit 0）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  stationLearnWindowOf, stationLearnWideReadOk, stationLearnJstHour, STATION_LEARN_WINDOW_DAYS, STATION_LEARN_DEFAULT_LABEL, type StationLearnWindow,
} from "../station-learn-window";

let pass = 0, fail = 0;
const ok = (name: string, c: boolean, d?: unknown) => { if (c) pass++; else { fail++; console.log(`  NG  ${name}${d !== undefined ? `  ${JSON.stringify(d)}` : ""}`); } };
const jst = (s: string) => Date.parse(`${s}+09:00`);
const DAY = 86_400_000;
const NIGHT = jst("2026-12-28T23:00:00"), DAYTIME = jst("2026-12-28T17:00:00");
const R = { writeAsked: false };
const err = (w: StationLearnWindow) => (w.ok ? "" : w.error);

// ── 既定（--since 無し）は今まで通り: 今から30日・札「30日」。昼も・書く引数と一緒も可（毎朝の鎖 --apply-sure は窓を変えない） ──
for (const v of [undefined, null, "", "   "]) for (const now of [NIGHT, DAYTIME]) for (const writeAsked of [false, true]) {
  const w = stationLearnWindowOf(v, now, { writeAsked });
  ok(`既定 ${JSON.stringify(v)}・${now === NIGHT ? "夜" : "昼"}・書く ${writeAsked}`, w.ok && w.iso === new Date(now - 30 * DAY).toISOString() && w.label === "30日" && w.since === null, w);
}
ok("既定の日数と札は30日（台本の前の since30 と同じ）", STATION_LEARN_WINDOW_DAYS === 30 && STATION_LEARN_DEFAULT_LABEL === "30日");

// ── --since=YYYY-MM-DD は、その日の JST 0時から・札「M/Dから」 ──
const w928 = stationLearnWindowOf("2026-09-28", NIGHT, R);
ok("9/28 は JST 0時（UTC の前日 15時）から・札 9/28から", w928.ok && w928.iso === "2026-09-27T15:00:00.000Z" && w928.label === "9/28から" && w928.since === "2026-09-28", w928);
const wTrim = stationLearnWindowOf("  2026-09-28  ", NIGHT, R);
ok("前後の空白は読む", wTrim.ok && wTrim.iso === "2026-09-27T15:00:00.000Z" && wTrim.since === "2026-09-28", wTrim);
const wToday = stationLearnWindowOf("2026-12-28", NIGHT, R);
ok("今日（JST 0時は今より前）は読める", wToday.ok && wToday.iso === "2026-12-27T15:00:00.000Z" && wToday.label === "12/28から", wToday);
const w0101 = stationLearnWindowOf("2026-01-01", NIGHT, R);
ok("月と日の頭の0は札に付けない（1/1から）", w0101.ok && w0101.label === "1/1から", w0101);
ok("閏年の 2/29 は読める（2024）", stationLearnWindowOf("2024-02-29", NIGHT, R).ok);

// ── 止める（読まない・1行の訳） ──
for (const bad of ["2026/09/28", "20260928", "2026-9-28", "2026-09-28T00:00", "9/28", "abc", "2026-09-28x", "-2026-09-28"]) {
  const w = stationLearnWindowOf(bad, NIGHT, R);
  ok(`形が違う ${bad} は止める`, !w.ok && err(w).includes("形が違う"), w);
}
for (const bad of ["2026-02-30", "2026-13-01", "2026-00-10", "2026-04-31", "2025-02-29", "2026-12-00"]) {
  const w = stationLearnWindowOf(bad, NIGHT, R);
  ok(`無い日 ${bad} は止める`, !w.ok && err(w).includes("日が無い"), w);
}
const wFuture = stationLearnWindowOf("2026-12-29", NIGHT, R);
ok("今より先の日は止める", !wFuture.ok && err(wFuture).includes("今より先"), wFuture);
ok("明日の0時の1分前は、明日はまだ先", !stationLearnWindowOf("2026-12-29", jst("2026-12-28T23:59:00"), R).ok);
ok("明日の0時ちょうどは読める（0時＝今）", stationLearnWindowOf("2026-12-29", jst("2026-12-29T00:00:00"), R).ok);
const wWrite = stationLearnWindowOf("2026-09-28", NIGHT, { writeAsked: true });
ok("書く・戻すの引数と一緒は止める（夜でも）", !wWrite.ok && err(wWrite).includes("読むだけ"), wWrite);
const wBare = stationLearnWindowOf("", NIGHT, { writeAsked: false, bareSince: true });
ok("= の無い --since は止める（日付が黙って読まれず30日になるのを防ぐ）", !wBare.ok && err(wBare).includes("--since=YYYY-MM-DD"), wBare);
ok("= の無い --since は昼も止める", !stationLearnWindowOf(undefined, DAYTIME, { writeAsked: false, bareSince: true }).ok);

// ── 夜だけ（JST 22〜8時）: 境目 ──
const hours: Array<[string, boolean]> = [
  ["2026-12-28T21:59:59", false], ["2026-12-28T22:00:00", true], ["2026-12-29T00:30:00", true],
  ["2026-12-29T08:59:59", true], ["2026-12-29T09:00:00", false], ["2026-12-28T12:00:00", false], ["2026-12-28T17:21:00", false],
];
for (const [t, want] of hours) {
  const w = stationLearnWindowOf("2026-09-28", jst(t), R);
  ok(`${t} JST は${want ? "読める" : "昼で止める"}`, w.ok === want && (want || err(w).includes("夜だけ")), w);
  ok(`${t} JST の夜の判定`, stationLearnWideReadOk(jst(t)) === want);
}
ok("JST の時", stationLearnJstHour(jst("2026-12-28T22:00:00")) === 22 && stationLearnJstHour(jst("2026-12-29T08:59:59")) === 8);

// ── 台本 scripts/station-miss-learn.ts がこの窓を使う形（構造・文言の有無だけにしない） ──
const root = join(__dirname, "..", "..", "..");
const real = readFileSync(join(root, "scripts", "station-miss-learn.ts"), "utf8").replace(/\r\n/g, "\n");
/** 窓を決める呼び出しの字（stationLearnWindowOf( から最初の }); まで） */
const callText = (s: string) => { const i = s.indexOf("stationLearnWindowOf("); if (i < 0) return ""; const j = s.indexOf("});", i); return j < 0 ? "" : s.slice(i, j + 3); };
const CHECKS = {
  /** 窓の関数を読み込む */
  imports: (s: string) => /import \{[^}]*\bstationLearnWindowOf\b[^}]*\} from "\.\/lib\/station-learn-window";/.test(s),
  /** search_audits の下限は窓の1か所だけ（created_at の .gte は1つ・窓の iso） */
  readsWindow: (s: string) => { const m = [...s.matchAll(/\.gte\("created_at", ([A-Za-z0-9_.]+)\)/g)].map((x) => x[1]); return m.length === 1 && m[0] === "sinceIso" && /const sinceIso = win\.iso\b/.test(s); },
  /** 30日の決め打ちが残っていない */
  noFixed30: (s: string) => !/\bsince30\b/.test(s) && !/30 \* DAY/.test(s),
  /** 出力の札は窓から（console.log に「30日」の直書きが無い・窓の札が5か所以上） */
  labelsFromWindow: (s: string) => s.split("\n").filter((l) => l.includes("console.log(") && l.includes("30日")).length === 0 && (s.match(/\$\{winLabel\}/g) ?? []).length >= 5,
  /** 窓は DB に触る前に決め、だめなら止める */
  decidedBeforeDb: (s: string) => { const w = s.indexOf("stationLearnWindowOf("), stop = s.indexOf("if (!win.ok) { console.error(win.error); process.exit(1); }"), db = s.indexOf("createClient(url"); return w > 0 && stop > w && db > stop; },
  /** 書く・戻すの引数は、台本が読む物を全部 writeAsked に入れる（新しい書く引数を足したらここが止める） */
  allWriteFlags: (s: string) => {
    const c = callText(s);
    const flags = new Set([...s.matchAll(/has\("(apply-[a-z-]+)"\)/g)].map((m) => `has("${m[1]}")`));
    for (const m of s.matchAll(/arg\("(revert[a-z-]*)"\)/g)) flags.add(`arg("${m[1]}")`);
    return flags.size >= 5 && [...flags].every((f) => c.includes(f));
  },
  /** = の無い --since を見る */
  bareSince: (s: string) => callText(s).includes(`bareSince: has("since")`),
  /** 既定（--since 無し）の出力に足した物が出ない（読む窓の1行と JSON の window は --since の時だけ） */
  guardedExtras: (s: string) => {
    const lines = s.split("\n").filter((l) => l.includes("読む窓") && l.includes("console.log("));
    return lines.length === 1 && lines.every((l) => l.trim().startsWith("if (win.since) console.log(")) && s.includes("...(win.since ? { window:");
  },
};
for (const [k, f] of Object.entries(CHECKS)) ok(`台本: ${k}`, f(real));
const nj = readFileSync(join(root, "scripts", "lib", "exam-night-jobs.ts"), "utf8");
const smlLines = nj.split(/\r?\n/).filter((l) => l.includes("scripts/station-miss-learn.ts"));
ok("毎朝の鎖（exam-night-jobs）は --since を付けない（書く道は今まで通り30日の窓）", smlLines.length > 0 && smlLines.every((l) => !l.includes("--since")), smlLines.length);

// ── 自己点検: わざと壊した台本を上の点検が止める ──
const MUTANTS: Array<[string, keyof typeof CHECKS, (s: string) => string]> = [
  ["書く引数を1つ落とす（--apply-close）", "allWriteFlags", (s) => s.replace(` || has("apply-close") || !!arg("revert")`, ` || !!arg("revert")`)],
  ["戻す引数を落とす（--revert-alias）", "allWriteFlags", (s) => s.replace(` || !!arg("revert-alias")`, "")],
  ["窓を使わず前の since30 に戻す", "readsWindow", (s) => s.replace(`.gte("created_at", sinceIso)`, `.gte("created_at", since30)`)],
  ["窓の後に2つ目の created_at の下限を足す", "readsWindow", (s) => s.replace(`.gte("created_at", sinceIso)`, `.gte("created_at", sinceIso).gte("created_at", other)`)],
  ["30日の決め打ちを戻す", "noFixed30", (s) => s.replace("const sinceIso = win.iso", "const since30 = new Date(Date.now() - 30 * DAY).toISOString(); const sinceIso = win.iso")],
  ["札を30日の直書きに戻す", "labelsFromWindow", (s) => s.replace("（${winLabel}の回で同じサイト", "（30日の回で同じサイト")],
  ["DB の後で窓を決める", "decidedBeforeDb", (s) => s.replace("  const win = stationLearnWindowOf(", "  const sb0 = createClient(url0, key0);\n  const win = stationLearnWindowOf(")],
  ["だめな窓で止めない", "decidedBeforeDb", (s) => s.replace("if (!win.ok) { console.error(win.error); process.exit(1); }", "if (!win.ok) console.error(\"窓\");")],
  ["= の無い --since を見ない", "bareSince", (s) => s.replace(`, bareSince: has("since")`, "")],
  ["読む窓の1行を既定でも出す", "guardedExtras", (s) => s.replace("if (win.since) console.log(`読む窓", "console.log(`読む窓")],
  ["JSON の window を既定でも書く", "guardedExtras", (s) => s.replace("...(win.since ? { window:", "...(true ? { window:")],
];
for (const [name, k, mut] of MUTANTS) {
  const m = mut(real);
  ok(`自己点検: ${name} は ${k} が止める`, m !== real && !CHECKS[k](m), { changed: m !== real });
}

console.log(`\nstation-learn-window: ${pass} OK / ${fail} NG`);
if (fail) process.exit(1);
