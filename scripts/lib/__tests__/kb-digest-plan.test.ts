// 2026-12-25 作業員W1（台帳 #1701）: 分野のまとめを memory/rules_digest_<分野>.md に写す時の決め（scripts/lib/kb-digest-plan.ts）
// 実行: npx tsx scripts/lib/__tests__/kb-digest-plan.test.ts（自己完結・LLM も DB も使わない・題と id は作り物）
// 2026-12-25 (i) 統括役 10:07: どの分野にも当たらない P1（横断の決まり）は P0 と同じく全部の分野に出す・数えも「入るはずの物」に（前は数だけで、どのファイルにも入らなかった）
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AREA_FILE, digestFileName, pickDigestRows, pendingForArea, pendingBlock, digestFileContent, writeDigestFilesWith, readDigestRows, readPendingRules,
  kbDigestFactsOf, kbDigestFacts, kbDigestVerdict, KB_DIGEST_STALE_DAYS, PENDING_START, PENDING_END, PENDING_READ_MAX, DIGEST_READ_MAX,
  type DigestRow, type PendingRule,
} from "../kb-digest-plan";
import { buildDigest, digestLine, AREAS, areasOf, isCrossRule, CROSS_HEADING, type KbRow } from "../../../app/lib/design-knowledge-curation";

let passed = 0, failed = 0;
const t = (name: string, c: boolean, d?: unknown) => { if (c) passed++; else { failed++; console.log("  NG  " + name + (d !== undefined ? "  " + JSON.stringify(d).slice(0, 600) : "")); } };

// ─── 本番の形の作り物（12/25 の design_rules_digest の17行と同じ形・中身は作り物） ───
const GEN = "2026-12-20T19:43:00.000Z";
const OLD = "2026-11-13T15:50:00.000Z";
const JP = ["返信", "AIX", "ブレイン", "物件検索", "拡張", "見積書", "内覧", "費用", "要確認"];
const EN = ["aix", "brain", "cost", "estimate", "extension", "reply", "search", "viewing"];
const jpRow = (area: string, gen: string | null = GEN): DigestRow => ({ area, generated_at: gen, markdown: `# 今の決まり — ${area}（設計知見から自動で作成・2026-12-20）\n\n> この分野の現行 12行。\n\n## 今の決まり（P1・新しい順）\n- 作り物の決まり ［2026-12-19・aaaaaaaa］\n` });
const enRow = (area: string, gen: string | null = OLD): DigestRow => ({ area, generated_at: gen, markdown: `# 今の決まり — ${area}（設計知見から自動で作成・2026-11-13）\n\n> この分野の現行 0行。手で直さない。\n` });
const JP_ROWS = JP.map((a) => jpRow(a));
const EN_ROWS = EN.map((a) => enRow(a));

{ // ① 書く先のファイルごとに一番新しい行だけ
  const picks = pickDigestRows([...JP_ROWS, ...EN_ROWS]);
  t("ファイルは9つ（日本語の分野の数・英語の名は同じファイルに当たる）", picks.length === 9, picks.map((p) => p.file));
  t("どのファイルも日本語の分野の行（12/20）を使う", picks.every((p) => JP.includes(p.area) && p.generatedAt === GEN), picks.map((p) => `${p.file}:${p.area}`));
  t("英語の8行は全部「使わない古い行」に1回ずつ", picks.flatMap((p) => p.ignored.map((g) => g.area)).sort().join(",") === [...EN].sort().join(","));
  const cost = picks.find((p) => p.file === "rules_digest_cost.md");
  t("費用のファイルは 12/20 の版（11/13 の空の版でない）", !!cost && cost.area === "費用" && !cost.markdown.includes("現行 0行"), cost);
  t("ファイルの名は AREA_FILE の通り", picks.every((p) => p.file === digestFileName(p.area) && p.file === `rules_digest_${AREA_FILE[p.area]}.md`));
}
{ // 読みの並びに依らない（並びで勝ちが決まっていたのが #1701 の根）
  const orders: DigestRow[][] = [[...JP_ROWS, ...EN_ROWS], [...EN_ROWS, ...JP_ROWS], JP_ROWS.flatMap((r, i) => (EN_ROWS[i] ? [EN_ROWS[i], r] : [r])), [...JP_ROWS, ...EN_ROWS].reverse()];
  const outs = orders.map((o) => JSON.stringify(pickDigestRows(o)));
  t("4つの並びで同じ答え", outs.every((o) => o === outs[0]));
  // 自己点検: 作り物が本当に前の不具合を再現しているか（前の書き方＝読んだ順に同じファイルへ上書き＝後の行が勝つ）
  const oldWinner = (rows: DigestRow[]) => { const m = new Map<string, string>(); for (const r of rows) m.set(digestFileName(r.area), r.area); return m; };
  const lost = [...oldWinner([...JP_ROWS, ...EN_ROWS]).entries()].filter(([, a]) => EN.includes(a)).map(([f]) => f);
  t("自己点検: 前の書き方だと英語の後の並びで8ファイルが空の版に負ける（作り物が不具合を再現する）", lost.length === 8, lost);
  t("自己点検: 前の書き方は並びで答えが変わる（英語が先なら負けない）", [...oldWinner([...EN_ROWS, ...JP_ROWS]).values()].every((a) => JP.includes(a)));
}
{ // 時刻の比べ・同じ時刻・作った日の無い行
  const newerEn = pickDigestRows([jpRow("費用"), enRow("cost", "2026-12-21T00:00:00.000Z")]);
  t("英語の行の方が新しければそちらを使う（一番新しい行の決まりのまま）", newerEn[0].area === "cost" && newerEn[0].ignored[0].area === "費用");
  const tie1 = pickDigestRows([jpRow("内覧", GEN), enRow("viewing", GEN)]);
  const tie2 = pickDigestRows([enRow("viewing", GEN), jpRow("内覧", GEN)]);
  t("同じ時刻は日本語の分野を先（どちらの並びでも）", tie1[0].area === "内覧" && tie2[0].area === "内覧");
  const badJp = pickDigestRows([jpRow("拡張", null), enRow("extension")]);
  t("作った日の無い行は日の有る行に負ける", badJp[0].area === "extension" && badJp[0].ignored[0].generatedAt === null);
  const bothBad = pickDigestRows([enRow("extension", "x"), jpRow("拡張", null)]);
  t("どちらも作った日が無ければ日本語の分野・generatedAt は null", bothBad[0].area === "拡張" && bothBad[0].generatedAt === null);
  const odd = pickDigestRows([{ area: "", generated_at: GEN, markdown: "x" }, null as unknown as DigestRow, { area: "foo", generated_at: GEN, markdown: "# foo" }]);
  t("名の無い行は飛ばす・AREA_FILE に無い名はその名のファイル（今まで通り）", odd.length === 1 && odd[0].file === "rules_digest_foo.md", odd);
}

// ─── ② まだ週のまとめに入っていない新しい決まり ───
const ids = { p0: "0a0a0a0a-1", aix: "1b1b1b1b-1", reply: "2c2c2c2c-1", none: "3d3d3d3d-1", old: "4e4e4e4e-1", eq: "5f5f5f5f-1", p2: "6a6a6a6a-1", ret: "7b7b7b7b-1", nul: "8c8c8c8c-1", txt: "9d9d9d9d-1" };
const PEND: PendingRule[] = [
  { id: ids.p0, title: "【絶対・最優先】作り物の P0", tags: ["絶対・最優先"], priority: 0, created_at: "2026-12-24T03:00:00.000Z", is_current: true },
  { id: ids.aix, title: "【決定】作り物の AIX の決め", tags: ["AIX"], priority: 1, created_at: "2026-12-25T00:10:00.000Z", is_current: true },
  { id: ids.reply, title: "【決定】作り物の返信の決め", tags: ["line-reply"], priority: 1, created_at: "2026-12-23T00:00:00.000Z", is_current: true },
  { id: ids.none, title: "【決定】どの分野にも当たらない作り物", tags: ["作り物"], priority: 1, created_at: "2026-12-24T00:00:00.000Z", is_current: true },
  { id: ids.old, title: "【決定】まとめより前の作り物", tags: ["AIX"], priority: 1, created_at: "2026-12-19T00:00:00.000Z", is_current: true },
  { id: ids.eq, title: "【決定】まとめと同じ時刻の作り物", tags: ["AIX"], priority: 1, created_at: GEN, is_current: true },
  { id: ids.p2, title: "作り物の P2", tags: ["AIX"], priority: 2, created_at: "2026-12-24T00:00:00.000Z", is_current: true },
  { id: ids.ret, title: "【決定】退役した作り物", tags: ["AIX"], priority: 1, created_at: "2026-12-24T00:00:00.000Z", is_current: false },
  { id: ids.nul, title: "【決定】段の無い作り物", tags: ["AIX"], priority: null, created_at: "2026-12-24T00:00:00.000Z", is_current: true },
  { id: ids.txt, title: "AIX【物件確認した】の作り物（札なし・題で当たる）", tags: [], priority: 1, created_at: "2026-12-24T12:00:00.000Z", is_current: true },
];
const byId = (id: string) => PEND.find((r) => r.id === id)!;
const kbOf = (r: PendingRule): KbRow => ({ id: r.id, title: r.title, tags: r.tags ?? [], insight: "", is_current: r.is_current !== false, created_at: r.created_at, priority: r.priority ?? null });
{
  const aix = pendingForArea("AIX", GEN, PEND)!;
  t("AIX: P0 は全部の分野（札が AIX でなくても）", aix.p0.map((r) => r.id).join(",") === ids.p0);
  t("AIX: P1 は分野に当たる物だけ・新しい順（札で・題で）", aix.p1.map((r) => r.id).join(",") === [ids.aix, ids.txt].join(","), aix.p1.map((r) => r.id));
  const rep = pendingForArea("返信", GEN, PEND)!;
  t("返信: P0 と返信の P1 だけ", rep.p0.length === 1 && rep.p1.map((r) => r.id).join(",") === ids.reply);
  const per = AREAS.map((a) => ({ area: a.area, ...pendingForArea(a.area, GEN, PEND)! }));
  const all = per.flatMap((x) => [...x.p0, ...x.cross, ...x.p1]).map((r) => r.id);
  t("まとめより前・同じ時刻・P2・退役・段なしはどの分野にも出ない", ![ids.old, ids.eq, ids.p2, ids.ret, ids.nul].some((id) => all.includes(id)), all);
  // #1701 (i): どの分野にも当たらない P1 は「横断の決まり」として全部の分野に（P0 の★と同じ扱い・AREAS に分野は足さない）
  t("横断: 分野に当たらない P1 は全部の分野の cross に・どの分野の p1 にも出ない", per.every((x) => x.cross.map((r) => r.id).join(",") === ids.none) && !per.some((x) => x.p1.some((r) => r.id === ids.none)), per.map((x) => `${x.area}:${x.cross.map((r) => r.id)}`));
  t("横断: cross に入るのは isCrossRule の行だけ（P0・分野に当たる P1 は入らない）", per.every((x) => x.cross.every((r) => isCrossRule(kbOf(r)))) && !isCrossRule(kbOf(byId(ids.p0))) && !isCrossRule(kbOf(byId(ids.aix))) && !isCrossRule(kbOf(byId(ids.txt))));
  t("自己点検: 作り物の横断の行は本当にどの分野にも当たらない（前の分け方＝areasOf が当たる分野だけ、ではどのファイルにも入らない）", areasOf(kbOf(byId(ids.none))).length === 0 && areasOf(kbOf(byId(ids.aix))).includes("AIX") && areasOf(kbOf(byId(ids.txt))).includes("AIX"));
  t("分野の外（要確認・英語の名）は null＝塊を足さない", pendingForArea("要確認", GEN, PEND) === null && pendingForArea("cost", GEN, PEND) === null);
  t("作った日が無い時は数えない（空）", JSON.stringify(pendingForArea("AIX", null, PEND)) === JSON.stringify({ p0: [], cross: [], p1: [] }));
}
{ // 塊の形（構造で見る）
  const NOW_ISO = "2026-12-25T01:00:00.000Z";
  const b = pendingBlock("AIX", GEN, PEND, NOW_ISO);
  const L = b.split("\n");
  t("塊は印で始まり印で終わる・終わりは改行", L[0] === PENDING_START && b.endsWith(`${PENDING_END}\n`));
  t("見出しにまとめを作った時刻（JST）", L[1].startsWith("## まだ週のまとめに入っていない新しい決まり（P0/P1") && L[1].includes("2026-12-21 04:43 JST"), L[1]);
  const p0At = L.indexOf("### ★ 絶対・最優先（P0・全部の分野で先に守る）"), crossAt = L.indexOf(`#${CROSS_HEADING}`), p1At = L.indexOf("### 今の決まり（P1・新しい順）");
  t("節の並びは週のまとめと同じ ★P0 → 横断 → P1", p0At > 0 && crossAt > p0At && p1At > crossAt, [p0At, crossAt, p1At]);
  t("横断の見出しは週のまとめの見出しを1段下げた同じ文字", L[crossAt] === "### 横断の決まり（どの分野にも当たらない P1）" && CROSS_HEADING === "## 横断の決まり（どの分野にも当たらない P1）", L[crossAt]);
  t("節の間は空行1つ", L[crossAt - 1] === "" && L[p1At - 1] === "" && L[crossAt - 2] !== "" && L[p1At - 2] !== "", L.slice(p0At, p1At + 1));
  const items = L.filter((x) => x.startsWith("- "));
  t("行はまとめと同じ digestLine の形・並びは P0 → 横断 → P1 の新しい順", JSON.stringify(items) === JSON.stringify([digestLine(byId(ids.p0)), digestLine(byId(ids.none)), digestLine(byId(ids.aix)), digestLine(byId(ids.txt))]), items);
  t("どの行も「題 ［日付・id8］」", items.every((x) => /^- .+ ［\d{4}-\d{2}-\d{2}・[0-9a-f]{8}］$/.test(x)), items);
  t("当たらない行の id は出ない", ![ids.reply, ids.old, ids.eq, ids.p2, ids.ret, ids.nul].some((id) => b.includes(id.slice(0, 8))));
  const est = pendingBlock("見積書", GEN, PEND, NOW_ISO).split("\n");
  t("横断は分野の P1 が無い分野にも出る（見積書: ★P0 と横断の2節・P1 の節なし）", est.includes(`#${CROSS_HEADING}`) && est.includes(digestLine(byId(ids.none))) && !est.includes("### 今の決まり（P1・新しい順）") && est.indexOf(`#${CROSS_HEADING}`) > est.indexOf("### ★ 絶対・最優先（P0・全部の分野で先に守る）"), est);
  const crossOnly = pendingBlock("内覧", GEN, [byId(ids.none)], NOW_ISO).split("\n");
  t("横断だけの時は横断の節だけ（「（なし）」にしない）", crossOnly.includes(`#${CROSS_HEADING}`) && !crossOnly.includes("- （なし）") && crossOnly.filter((x) => x.startsWith("### ")).length === 1, crossOnly);
  t("無い時は「（なし）」の1行", pendingBlock("見積書", GEN, PEND.filter((r) => r.priority === 1 && r.tags?.includes("AIX")), NOW_ISO).includes("\n- （なし）\n"));
  t("作った日が無い時は「数えていない」", pendingBlock("AIX", null, PEND, NOW_ISO).includes("数えていない"));
  t("読みの上限で切った時はその1行", pendingBlock("AIX", GEN, PEND, NOW_ISO, { truncated: true }).includes("読みの上限で切った"));
  t("分野の外は空の文字", pendingBlock("要確認", GEN, PEND, NOW_ISO) === "" && pendingBlock("viewing", OLD, PEND, NOW_ISO) === "");
  // まとめの1行の形が buildDigest と同じ（12/25 に buildDigest の中から外に出した）
  const kb: KbRow = { id: "abcdef12-0000", title: "【決定】作り物の AIX の決め  2つの空白", insight: "x", tags: ["AIX"], is_current: true, created_at: "2026-12-10T00:00:00.000Z", priority: 1 };
  t("digestLine は buildDigest の行と同じ文字", buildDigest([kb], "AIX", NOW_ISO).markdown.split("\n").includes(digestLine(kb)), digestLine(kb));
  const long: KbRow = { ...kb, id: "fedcba98-0000", title: "あ".repeat(200) };
  t("長い題は buildDigest と同じく 140 字で切る", digestLine(long) === `- ${"あ".repeat(140)}… ［2026-12-10・fedcba98］` && buildDigest([long], "AIX", NOW_ISO).markdown.includes(digestLine(long)));
}
{ // ファイルの中身・書き出し
  const NOW_ISO = "2026-12-25T01:00:00.000Z";
  const picks = pickDigestRows([...EN_ROWS, ...JP_ROWS]);
  const aix = picks.find((p) => p.area === "AIX")!;
  const c1 = digestFileContent(aix, PEND, NOW_ISO);
  t("中身＝まとめ＋空行＋塊（塊は1回）", c1.startsWith(aix.markdown) && c1.split(PENDING_START).length === 2 && c1.includes(`\n\n${PENDING_START}`) && c1.endsWith("\n"));
  t("同じ入力なら同じ中身", digestFileContent(aix, PEND, NOW_ISO) === c1);
  const rev = picks.find((p) => p.area === "要確認")!;
  t("要確認はまとめだけ（塊なし）", digestFileContent(rev, PEND, NOW_ISO) === rev.markdown);
  const dir = mkdtempSync(join(tmpdir(), "kb-digest-plan-"));
  try {
    writeFileSync(join(dir, "rules_digest_review.md"), "# 古い要確認\n\n<!-- kb-priority:start -->\n- 段の要確認の作り物\n<!-- kb-priority:end -->\n");
    const files = writeDigestFilesWith(dir, picks, PEND, NOW_ISO);
    t("9ファイルを書く", files.length === 9 && files.every((f) => existsSync(f)));
    const cost = readFileSync(join(dir, "rules_digest_cost.md"), "utf8");
    t("費用のファイル: 12/20 の版＋新しい決まりの塊（★P0 と横断・空の版でない）", cost.startsWith("# 今の決まり — 費用") && !cost.includes("現行 0行") && cost.includes(PENDING_START) && cost.includes(digestLine(byId(ids.p0))) && cost.includes(digestLine(byId(ids.none))));
    const review = readFileSync(join(dir, "rules_digest_review.md"), "utf8");
    t("要確認: 塊を足さず・kb-priority の塊は残す", !review.includes(PENDING_START) && review.includes("<!-- kb-priority:start -->") && review.startsWith("# 今の決まり — 要確認"));
    const first = files.map((f) => readFileSync(f, "utf8"));
    writeDigestFilesWith(dir, picks, PEND, NOW_ISO);
    t("2回書いても同じ（塊が重ならない）", files.every((f, i) => readFileSync(f, "utf8") === first[i]));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// ─── ③ 流れの点検の1行 ───
{
  const f = kbDigestFactsOf([...JP_ROWS, ...EN_ROWS], PEND);
  t("事実: ファイル9・古い行8・無い分野0・作った日の無い分野0", f.files.length === 9 && f.ignored === 8 && !f.missingAreas.length && !f.badGeneratedAt.length, f);
  t("事実: 入る物 5本（P0 1・横断 1・AIX 2・返信 1）", f.pending === 5 && f.pendingP0 === 1 && f.crossP1 === 1, f);
  t("事実: 一番古いのは入る物の中で（返信 12/23）", f.oldestPendingAt === "2026-12-23T00:00:00.000Z", f.oldestPendingAt);
  const ok = kbDigestVerdict(f, Date.parse("2026-12-25T01:00:00.000Z"));
  t("緑: 本数（P0・横断）・一番古い日・まとめの日・古い行の数", ok.state === "ok" && ok.why.includes("5本（P0 1・横断 1）") && ok.why.includes("一番古い 12/23（2.0日）") && ok.why.includes("まとめ 12/21") && !ok.why.includes("分野に当たらない") && ok.why.includes("同じファイルの古い行 8"), ok);
  const at = (days: number) => Date.parse("2026-12-23T00:00:00.000Z") + days * 86_400_000;
  t(`赤の線: ${KB_DIGEST_STALE_DAYS}日ちょうどは緑・超えたら赤（週の整理が1回抜けた）`, kbDigestVerdict(f, at(KB_DIGEST_STALE_DAYS)).state === "ok" && kbDigestVerdict(f, at(7.9)).state === "ok" && kbDigestVerdict(f, at(8.1)).state === "bad" && kbDigestVerdict(f, at(8.1)).why.includes("週の整理"));
  // #1701 (i): 横断の P1 は週の整理の buildDigest も全部の分野に出す＝P0 と同じく「入るはずの物」（前は入らないので数だけ・赤にしなかった）
  const onlyCross = kbDigestFactsOf(JP_ROWS, [{ ...byId(ids.none), created_at: "2026-12-21T00:00:00.000Z" }]);
  t("横断の P1 も入る物に数える・古ければ赤（週の整理が抜けた）", onlyCross.pending === 1 && onlyCross.crossP1 === 1 && onlyCross.pendingP0 === 0 && kbDigestVerdict(onlyCross, Date.parse("2026-12-25T01:00:00.000Z")).state === "ok" && kbDigestVerdict(onlyCross, Date.parse("2027-01-30T00:00:00.000Z")).state === "bad", onlyCross);
  // 入るはずの分野のまとめがもうその行より新しければ数えない（前は「どれかの分野のまとめより新しい」で見て、別の分野の古さで「当たらない」に数えていた）
  const aixNewer = [...JP_ROWS.filter((r) => r.area !== "AIX"), jpRow("AIX", "2026-12-24T06:00:00.000Z")];
  const aixRule = { ...byId(ids.aix), created_at: "2026-12-23T12:00:00.000Z" };
  const f2 = kbDigestFactsOf(aixNewer, [aixRule]);
  t("分野の P1: その分野のまとめが新しければ、ほかの分野が古くても数えない（横断にも数えない）", f2.pending === 0 && f2.crossP1 === 0, f2);
  const f3 = kbDigestFactsOf(aixNewer, [{ ...aixRule, id: "cccccccc-2", created_at: "2026-12-24T12:00:00.000Z" }]);
  t("分野の P1: その分野のまとめより新しければ数える", f3.pending === 1 && f3.crossP1 === 0, f3);
  const f4 = kbDigestFactsOf(aixNewer, [{ ...byId(ids.none), created_at: "2026-12-23T12:00:00.000Z" }, { ...byId(ids.p0), created_at: "2026-12-23T12:00:00.000Z" }]);
  t("横断・P0: どれか1つの分野のまとめが古ければ数える（その分野のファイルにまだ無い）", f4.pending === 2 && f4.crossP1 === 1 && f4.pendingP0 === 1, f4);
  const allNewer = JP_ROWS.map((r) => jpRow(r.area, "2026-12-24T06:00:00.000Z"));
  const f5 = kbDigestFactsOf(allNewer, [{ ...byId(ids.none), created_at: "2026-12-23T12:00:00.000Z" }, { ...byId(ids.p0), created_at: "2026-12-23T12:00:00.000Z" }]);
  t("横断・P0: 全部の分野のまとめが新しければ数えない", f5.pending === 0 && f5.oldestPendingAt === null, f5);
  const missing = kbDigestFactsOf([...JP_ROWS.filter((r) => r.area !== "費用"), ...EN_ROWS], PEND);
  t("赤: 分野のまとめの行が無い（英語の cost は費用の代わりにならない）", missing.missingAreas.join(",") === "費用" && kbDigestVerdict(missing, Date.parse("2026-12-25T01:00:00.000Z")).state === "bad");
  const noGen = kbDigestFactsOf([...JP_ROWS.filter((r) => r.area !== "内覧"), jpRow("内覧", null)], PEND);
  t("赤: 作った日の無い分野", noGen.badGeneratedAt.join(",") === "内覧" && kbDigestVerdict(noGen, Date.parse("2026-12-25T01:00:00.000Z")).why.includes("作った日が無い分野: 内覧"));
  t("？: 読んでいない・読めない", kbDigestVerdict(undefined, 0).state === "unknown" && kbDigestVerdict(null, 0).state === "unknown");
  const dup = kbDigestFactsOf(JP_ROWS, [...PEND, byId(ids.p0)]);
  t("同じ行が2回来ても1本", dup.pending === 5);
}

// ─── 読み（作り物の sb） ───
type Call = { table: string; select?: string; eq: Array<[string, unknown]>; lte: Array<[string, unknown]>; gt: Array<[string, unknown]>; order?: [string, unknown]; limit?: number };
const fakeSb = (o: { digest?: DigestRow[]; pending?: PendingRule[]; err?: "digest" | "pending" }) => {
  const calls: Call[] = [];
  const sb = {
    from(table: string) {
      const c: Call = { table, eq: [], lte: [], gt: [] };
      calls.push(c);
      const q = {
        select: (s: string) => { c.select = s; return q; },
        eq: (k: string, v: unknown) => { c.eq.push([k, v]); return q; },
        lte: (k: string, v: unknown) => { c.lte.push([k, v]); return q; },
        gt: (k: string, v: unknown) => { c.gt.push([k, v]); return q; },
        order: (k: string, v: unknown) => { c.order = [k, v]; return q; },
        limit: (n: number) => {
          c.limit = n;
          const isDigest = table === "design_rules_digest";
          if (o.err === (isDigest ? "digest" : "pending")) return Promise.resolve({ data: null, error: { message: "boom" } });
          return Promise.resolve({ data: isDigest ? (o.digest ?? []) : (o.pending ?? []), error: null });
        },
      };
      return q;
    },
  };
  return { sb, calls };
};
(async () => {
  { const { sb, calls } = fakeSb({ digest: [...JP_ROWS, ...EN_ROWS] });
    const rows = await readDigestRows(sb, false);
    t("読み: まとめは作った日だけ（中身は読まない）・上限つき", rows.length === 17 && calls[0].table === "design_rules_digest" && calls[0].select === "area, generated_at" && calls[0].limit === DIGEST_READ_MAX, calls);
    await readDigestRows(sb, true);
    t("読み: 書く時は中身も", calls[1].select === "area, markdown, generated_at"); }
  { const { sb } = fakeSb({ err: "digest" });
    let msg = ""; try { await readDigestRows(sb, false); } catch (e) { msg = String(e); }
    t("読み: まとめが読めなければ投げる（数を作らない）", msg.includes("design_rules_digest: boom"), msg); }
  { const { sb, calls } = fakeSb({ pending: PEND });
    const picks = pickDigestRows([...JP_ROWS, ...EN_ROWS, enRow("foo", "2026-10-01T00:00:00.000Z"), jpRow("要確認", "2026-10-01T00:00:00.000Z")]);
    const r = await readPendingRules(sb, picks);
    const c = calls[0];
    t("読み: 新しい決まりは is_current・priority<=1・分野の一番古いまとめより後・新しい順・上限つき",
      c.table === "system_design_thinking" && c.select === "id, title, tags, priority, created_at, is_current" && JSON.stringify(c.eq) === JSON.stringify([["is_current", true]])
      && JSON.stringify(c.lte) === JSON.stringify([["priority", 1]]) && JSON.stringify(c.gt) === JSON.stringify([["created_at", GEN]]) && JSON.stringify(c.order) === JSON.stringify(["created_at", { ascending: false }]) && c.limit === PENDING_READ_MAX, c);
    t("読み: 分野の外（要確認・英語の名）の古い日は「より後」の起点にしない", r.since === GEN && !r.truncated && r.rows.length === PEND.length, r.since); }
  { const { sb, calls } = fakeSb({});
    const r = await readPendingRules(sb, [{ area: "AIX", generatedAt: null }, { area: "要確認", generatedAt: GEN }]);
    t("読み: 分野のまとめに作った日が1つも無ければ読まない", calls.length === 0 && r.rows.length === 0 && r.since === null); }
  { const many = Array.from({ length: PENDING_READ_MAX }, (_, i) => ({ ...byId(ids.aix), id: `${String(i).padStart(8, "0")}-x` }));
    const { sb } = fakeSb({ pending: many });
    const r = await readPendingRules(sb, pickDigestRows(JP_ROWS));
    t("読み: 上限まで来たら切ったと印", r.truncated === true); }
  { const { sb } = fakeSb({ err: "pending" });
    let msg = ""; try { await readPendingRules(sb, pickDigestRows(JP_ROWS)); } catch (e) { msg = String(e); }
    t("読み: 新しい決まりが読めなければ投げる", msg.includes("system_design_thinking: boom"), msg); }
  { const { sb, calls } = fakeSb({ digest: [...JP_ROWS, ...EN_ROWS], pending: PEND });
    const f = await kbDigestFacts(sb);
    t("流れの点検の読み: 2回（まとめの作った日・新しい決まり）で事実", calls.length === 2 && calls[0].select === "area, generated_at" && f.pending === 5 && f.ignored === 8, { calls: calls.map((c) => c.table), f }); }

  // 書き手（scripts/kb-digest.ts）が新しい決めを通るか（読むと DB の鍵を作るので文字で見る）
  const src = readFileSync(join(__dirname, "..", "..", "kb-digest.ts"), "utf8");
  t("kb-digest.ts: ファイルごとの1行（pickDigestRows）と塊（writeDigestFilesWith）を通る", /pickDigestRows\(await readDigestRows\(sb, true\)\)/.test(src) && /writeDigestFilesWith\(/.test(src) && /readPendingRules\(sb, picks\)/.test(src));
  t("kb-digest.ts: 前の「読んだ行を全部そのまま書く」loop が残っていない", !/for \(const d of \(data/.test(src) && !/writeFileSync\(f, keepPriorityBlock\(f, d\.markdown/.test(src));
  t("kb-digest.ts: AREA_FILE と keepPriorityBlock を出し直す（kb-curate.ts が読む）", /export \{ AREA_FILE, keepPriorityBlock \}/.test(src) && /import \{ keepPriorityBlock, writeDigestFiles \} from "\.\/kb-digest"/.test(readFileSync(join(__dirname, "..", "..", "kb-curate.ts"), "utf8")));
  console.log(`kb-digest-plan: ${passed} OK / ${failed} NG`);
  if (failed) process.exit(1);
})();
