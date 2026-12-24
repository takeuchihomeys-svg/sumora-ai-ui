// app/lib/__tests__/writer-mark.test.ts — 書き手・2通目・出口の段の記録だけの印（2026-12-01 作業員A・統括役の決め①・中身は変えない）
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { noteWriterMark } from "../writer-mark";
import { withWriterMarks, writerMarksNow, enterWriterMarks, ensureWriterMarks, snapWithWriterMarks } from "../writer-mark-server";
import { SWITCH_WRITER_MARK } from "../../../scripts/lib/writer-marks-table";
import { closingNote } from "../compose-value-slots";
import { composeDropsDuplicate } from "../compose-blueprint";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const read = (p: string) => readFileSync(join(__dirname, "..", "..", "..", p), "utf8").replace(/\r\n/g, "\n");

(async () => {
  noteWriterMark("x"); // 器の外: 何もしない
  t("器の外は null", writerMarksNow() === null);
  const r = await withWriterMarks(async () => { noteWriterMark("a"); await new Promise((res) => setTimeout(res, 3)); noteWriterMark("a", 2); noteWriterMark("b", 0); return writerMarksNow(); });
  t("器の中で数える・0 は数えない", r?.a === 3 && r.b === undefined, r);
  const [x, y] = await Promise.all([
    withWriterMarks(async () => { noteWriterMark("p"); await new Promise((res) => setTimeout(res, 2)); return writerMarksNow(); }),
    withWriterMarks(async () => { noteWriterMark("q"); return writerMarksNow(); }),
  ]);
  t("並んだ器は混ざらない", x?.p === 1 && !x.q && y?.q === 1 && !y.p, { x, y });
  const e = await (async () => { enterWriterMarks(); noteWriterMark("e"); const a = writerMarksNow(); enterWriterMarks(); return [a, writerMarksNow()]; })();
  t("enterWriterMarks で1問ごとに器を入れ替える", e[0]?.e === 1 && e[1] === null, e);

  // 本物の関数で（スイッチ off は印なし・on は印あり・答えは同じ）
  const d = { invite: "viewing", sign: "nanisotsu", why: ["x"] } as never;
  const off = await withWriterMarks(async () => { const s = closingNote(d, {}); return { s, m: writerMarksNow() }; });
  const on = await withWriterMarks(async () => { const s = closingNote(d, { COMPOSE_CLOSING_TABLE: "on" }); return { s, m: writerMarksNow() }; });
  t("締めの表: off は印なし・on は印", off.s === "" && off.m === null && on.s.startsWith("- 締め:") && on.m?.compose_closing === 1, { off, on });
  const dd = await withWriterMarks(async () => { const k = composeDropsDuplicate("x" as never, true, { BRAIN_COMPOSE_BLUEPRINT: "on", COMPOSE_DROP_DUPLICATES: "on", COMPOSE_BLUEPRINT: "on" }); return { k, m: writerMarksNow() }; });
  t("重ねて言う注記を外した時だけ印", (dd.k === true && dd.m?.compose_drop_dup === 1) || (dd.k === false && dd.m === null), dd);

  // 配線（各所・on の枝の中だけ）
  const wires: Array<[string, RegExp]> = [
    ["app/lib/compose-blueprint.ts", /if \(keep\.has\(k\)\) return false;\n\s*noteWriterMark\("compose_drop_dup"\)/],
    ["app/api/generate-reply/route.ts", /if \(need\.score > 0\) \{\n\s*noteWriterMark\("compose_rewrite"\)/],
    ["app/api/generate-reply/route.ts", /if \(sk\.writer\.rules\.length\) noteWriterMark\("scene_skills"/],
    ["app/lib/compose-sentence-plan.ts", /out\.src\.leadTo = "material"; noteWriterMark\("compose_lead_judge"\)/],
    ["app/lib/compose-sentence-plan.ts", /if \(fromBrain\) noteWriterMark\("compose_dest_brain"\)/],
    ["app/lib/reply-context.ts", /if \(ex !== ex0\) noteWriterMark\("closer_first_only"\)/],
    ["app/lib/reply-context.ts", /if \(ruleCloser === "commit_until_found"\) noteWriterMark\("closer_first_only"\)/],
    ["app/lib/compose-decided.ts", /if \(mixed && o\.mixedNeedsCheck === undefined && checkS\.length && nowS\.length\) noteWriterMark\("ask_parts_mixed"\)/],
    ["app/lib/compose-brief-roles.ts", /case "carry_asks": \{ if \(o\) noteWriterMark\("brief_carry"\)/],
    ["app/api/generate-reply/route.ts", /if \(r\.all\) noteWriterMark\("pending_answered_guard"\)/],
    ["app/lib/shared-property-ref.ts", /count\+\+;\n\s*noteWriterMark\("shared_ref_guard"\)/],
    ["app/api/aix-template-generate/route.ts", /aixSecondLeanOn\(\) && \(noteWriterMark\("second_lean"\), true\)\) \? "" : knowledgeSection/],
    ["app/api/aix-template-generate/route.ts", /noteWriterMark\("second_knowledge"\)/],
    ["app/api/aix-template-generate/route.ts", /if \(secondGapLine\) noteWriterMark\("second_link"\)/],
    ["app/api/aix-template-generate/route.ts", /if \(rr\.reread\) noteWriterMark\("second_reread"\)/],
    ["app/api/aix-template-generate/route.ts", /if \(card\) \{ noteWriterMark\("aix_read_card"\)/],
    ["app/api/aix/action/route.ts", /if \(!aixCardFirstMarked\) \{[\s\S]{0,80}noteWriterMark\("aix_read_card_first"\)/], // 12/16 W1: 札が書き手の材料に入った所で付ける
    ["app/api/aix/action/route.ts", /noteWriterMark\("aix_card_first_aims_live"\)/],
    ["app/lib/second-message-scene.ts", /if \(ng\.length && recommendSecondWishNgEnabled\(\)\) noteWriterMark\("second_wish_ng"\)/],
    ["app/lib/two-message-plan.ts", /if \(shape\) noteWriterMark\("two_msg_tpl"\)/],
    ["app/lib/recommend-appeal-points-server.ts", /if \(note\) noteWriterMark\("appeal_points"\)/],
  ];
  for (const [f, re] of wires) t(`配線 ${f} ${re.source.slice(0, 40)}`, re.test(read(f)));
  // 表と配線がそろう（表の印は全部どこかで付く）
  // 2026-12-25 統括役（合流の対の試験で main でも落ちていた）: 手で並べた一覧が 12/24 の app/lib/fc-verify-keep-others.ts（FC_VERIFY_KEEP_OTHERS の印）を落とし、
  //   付いているのに「付く所が無い」と止めていた。印を付ける所は app の下を全部読んで探す（新しいファイルで一覧が古くならない）
  const walkApp = (d: string): string[] => readdirSync(join(__dirname, "..", "..", "..", d), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name === "__tests__" || e.name === "node_modules" ? [] : walkApp(`${d}/${e.name}`)) : /\.tsx?$/.test(e.name) ? [`${d}/${e.name}`] : []);
  const markFiles = walkApp("app").filter((f) => read(f).includes("noteWriterMark("));
  t("印を付けるファイルを app の下で見つける（前の一覧の18本より少なくない）", markFiles.length >= 18, markFiles.length);
  const all = markFiles.map(read).join("\n");
  for (const [sw, v] of Object.entries(SWITCH_WRITER_MARK)) t(`表の印 ${sw}=${v.mark} が付く所がある`, all.includes(`noteWriterMark("${v.mark}"`));
  // 試験の側
  t("brain-exam は書き手の印を全部残す", /const wm = prm\.writerMarksNow\(\); if \(wm\) row\.writerMarks = \{ \.\.\.\(row\.writerMarks \?\? \{\}\), \.\.\.wm \};/.test(read("scripts/brain-exam.ts")));
  t("exam-aix-text は1問ごとに器を入れ替えて行に残す", /wmS\.enterWriterMarks\(\)/.test(read("scripts/exam-aix-text.ts")) && /const wm = wmS\.writerMarksNow\(\); if \(wm\)/.test(read("scripts/exam-aix-text.ts")));
  t("書き手の印の口は node の部品を使わない（画面からも読める）", !/node:/.test(read("app/lib/writer-mark.ts")));
  // 2026-12-10 作業員C（#1074）: 本番の AIX の送った記録に印を残す
  await withWriterMarks(async () => { const st = ensureWriterMarks(); noteWriterMark("size_judge"); t("ensure は既にある器をそのまま返す（試験の器を壊さない）", st === ensureWriterMarks() && st.size_judge === 1); });
  t("印が無ければ記録はそのまま（1字も変わらない）", JSON.stringify(snapWithWriterMarks({ a: 1 }, {})) === JSON.stringify({ a: 1 }) && JSON.stringify(snapWithWriterMarks({ a: 1 }, null)) === JSON.stringify({ a: 1 }));
  t("印があれば writer_marks に写す", JSON.stringify(snapWithWriterMarks({ a: 1 }, { check_tiers: 2 })) === JSON.stringify({ a: 1, writer_marks: { check_tiers: 2 } }));
  t("aix/action の送った記録3か所が印を写す", read("app/api/aix/action/route.ts").split("conditions_snapshot: snapWithWriterMarks(conditionsSnapshot, wmStore)").length - 1 === 3);
  t("aix-template-generate の送った記録も印を写す", read("app/api/aix-template-generate/route.ts").includes("...snapWithWriterMarks({}, wmStoreT)"));
  console.log(`writer-mark: ${pass} 通過 / ${fail} 失敗`);
  if (fail) process.exit(1);
})();
