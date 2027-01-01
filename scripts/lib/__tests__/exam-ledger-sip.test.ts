// 送った資料の読みの写しの選び方・除き方（scripts/lib/exam-ledger-sip.ts）
// 実行: npx tsx scripts/lib/__tests__/exam-ledger-sip.test.ts（全 PASS で exit 0）
import { examSipImageUrl, filterSipRows, pickSipRowsDesc, pickSipRowsAsOfDesc, sipAsOfLeaks, sipBaseExcludeOf, sipExcludePrefixes, sipSourceExcluded } from "../exam-ledger-sip";

let pass = 0, fail = 0;
const ok = (name: string, c: boolean, d: unknown = "") => { if (c) pass++; else { fail++; console.error(`✗ ${name}`, d); } };

ok("頭の読み", JSON.stringify(sipExcludePrefixes(" aix_log, x ")) === JSON.stringify(["aix_log", "x"]) && sipExcludePrefixes(undefined).length === 0);
ok("aix_log の頭に当たる", sipSourceExcluded("aix_log:property_check_result", ["aix_log"]) && sipSourceExcluded("aix_log", ["aix_log"]));
ok("似た名前・他の source・空は当たらない", !sipSourceExcluded("aix_logger", ["aix_log"]) && !sipSourceExcluded("reading", ["aix_log"]) && !sipSourceExcluded(null, ["aix_log"]) && !sipSourceExcluded("aix_log:x", []));
const rows = [{ ago: 1, row: { source: "aix_log:estimate_sheet" } }, { ago: 2, row: { source: "reading" } }, { ago: 3, row: { source: null } }];
const f = filterSipRows(rows, ["aix_log"]);
ok("入れる前に除く", f.dropped === 1 && f.kept.length === 2 && f.kept[0].ago === 2);
ok("除きが無ければそのまま", filterSipRows(rows, []).kept.length === 3);

// 新しい順。他の行 5（上限 3）＋足した行 2（1つは範囲の中・1つは範囲より古い）
const t = (m: number) => new Date(Date.UTC(2026, 9, 1, 0, m)).toISOString();
const desc = [
  { id: "o1", source: "reading", created_at: t(50) },
  { id: "g1", source: "aix_log:property_recommendation", created_at: t(45) },
  { id: "o2", source: "reading", created_at: t(40) },
  { id: "o3", source: null, created_at: t(30) },
  { id: "o4", source: "reading", created_at: t(20) },
  { id: "g2", source: "aix_log:estimate_sheet", created_at: t(10) },
  { id: "o5", source: "reading", created_at: t(5) },
];
const ids = (xs: Array<{ id: string }>) => xs.map((x) => x.id).join(",");
ok("他の行は上限まで・足した行は範囲の中だけ", ids(pickSipRowsDesc(desc, 3, ["aix_log"])) === "o1,g1,o2,o3", ids(pickSipRowsDesc(desc, 3, ["aix_log"])));
ok("足した行を除くと、前の写し（上限3）と同じ他の行", ids(pickSipRowsDesc(desc, 3, ["aix_log"]).filter((r) => !sipSourceExcluded(r.source, ["aix_log"]))) === ids(desc.filter((r) => !String(r.source ?? "").startsWith("aix_log")).slice(0, 3)));
ok("他の行が上限に届かない時は足した行を全部", ids(pickSipRowsDesc(desc, 10, ["aix_log"])) === ids(desc));
ok("頭が無ければ今まで通り上限まで", ids(pickSipRowsDesc(desc, 3, [])) === "o1,g1,o2");
ok("前だけの除き", sipBaseExcludeOf({ EXAM_LEDGER_SIP_BASE_EXCLUDE: "aix_log" }) === "aix_log" && sipBaseExcludeOf({}) === null);

ok("借りた会話の image_url に印・二重に付けない・外すと元", examSipImageUrl("https://x/a.png", "d040f80a-4fae") === "https://x/a.png#exam-d040f80a" && examSipImageUrl("https://x/a.png#exam-d040f80a", "f7deb105-xx") === "https://x/a.png#exam-f7deb105" && String(examSipImageUrl("https://x/a.png", "d040f80a-4fae")).replace(/#exam-[\w-]+$/, "") === "https://x/a.png" && examSipImageUrl(null, "x") === null);
// ── その番の時点の写し（2027-01-02 W1・#2256 の子）: 作った行で。番 10:00・正解 10:30 ──
const AT = "2026-11-10T10:00:00.000Z", GOLD = "2026-11-10T10:30:00.000Z";
const iso = (h: number, m = 0) => new Date(Date.UTC(2026, 10, 10, h, m)).toISOString();
const sip = [
  { image_url: "u1", source: "aix", created_at: iso(9), facts: { k: 1 }, facts_read_at: iso(9, 5) },             // 番の前に読めた
  { image_url: "u2", source: "vision", created_at: iso(9, 10), facts: { k: 2 }, facts_read_at: iso(10, 20) },    // 番の後・正解の前に読めた
  { image_url: "u3", source: "vision", created_at: iso(9, 20), facts: { k: 3 }, facts_read_at: iso(12) },        // 正解の後に読んだ＝中身は空
  { image_url: "u4", source: "backfill", created_at: iso(8), facts: { k: 4 }, facts_read_at: "2026-11-20T00:00:00.000Z" }, // 後で埋めた・まだ無い
  { image_url: "u5", source: "backfill_vision", created_at: iso(7), facts: { k: 5 }, facts_read_at: iso(8) },   // 後で埋めた・もう読めていた
  { image_url: "u6", source: "aix_log:property_check_result", created_at: iso(9, 30), facts: { k: 6 }, facts_read_at: iso(9, 31) }, // 後から足した
  { image_url: "u7", source: "aix", created_at: iso(10, 10), facts: { k: 7 }, facts_read_at: iso(10, 11) },     // 番の後に送った
  { image_url: "u8", source: "staff_image", created_at: iso(9, 40), facts: { k: 8 }, facts_read_at: null },     // 読みの時刻が無い＝空
];
const asof = pickSipRowsAsOfDesc(sip, { at: AT, goldAt: GOLD, limit: 40 });
const urls = (xs: ReadonlyArray<Record<string, unknown>>) => xs.map((x) => x.image_url).join(",");
ok("時点の写し: 新しい順・番の後／後から足した／後で埋めてまだ無い行は入れない", urls(asof.rows) === "u8,u3,u2,u1,u5", urls(asof.rows));
ok("時点の写し: 正解より後・時刻の無い読みは中身を空に・前に読めた物は残す", asof.rows.find((r) => r.image_url === "u3")!.facts === null && asof.rows.find((r) => r.image_url === "u8")!.facts === null && !!asof.rows.find((r) => r.image_url === "u2")!.facts && !!asof.rows.find((r) => r.image_url === "u5")!.facts);
ok("時点の写し: 数え", JSON.stringify(asof.stats) === JSON.stringify({ seen: 8, afterAt: 1, excluded: 1, lateNotYet: 1, overLimit: 0, factsHidden: 2 }), asof.stats);
ok("時点の写し: 元の行は変えない", sip[2].facts !== null && (sip[2].facts as { k: number }).k === 3);
ok("時点の写し: 正解の時刻が無い時は番の時刻（番の後に読んだ物も空）", pickSipRowsAsOfDesc(sip, { at: AT, limit: 40 }).rows.find((r) => r.image_url === "u2")!.facts === null);
ok("時点の写し: 上限は新しい方から", urls(pickSipRowsAsOfDesc(sip, { at: AT, goldAt: GOLD, limit: 2 }).rows) === "u8,u3");
ok("自己点検: 時点の写しは漏れ 0", sipAsOfLeaks(sip, asof.rows, AT, GOLD).length === 0);
// 前の選び方（pickSipRowsDesc）は正解の後に読んだ中身を残す＝自己点検が必ず止める
const old = pickSipRowsDesc(sip.filter((r) => Date.parse(r.created_at) <= Date.parse(AT)).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)), 40, ["aix_log"]);
ok("自己点検: 前の選び方の漏れ（正解の後の読み・まだ無い後で埋めた行・時刻の無い読み）を全部見つける", sipAsOfLeaks(sip, old, AT, GOLD).sort().join(",") === "u3,u4,u8", sipAsOfLeaks(sip, old, AT, GOLD));
ok("自己点検: 元に無い行の中身も漏れ", sipAsOfLeaks(sip, [{ image_url: "zz", facts: { k: 0 } }], AT, GOLD).join() === "zz");

console.log(`exam-ledger-sip: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
