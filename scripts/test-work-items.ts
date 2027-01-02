// scripts/work-items.ts の純関数のテスト（DB なし）。実行: npx tsx scripts/test-work-items.ts
import { stageMoveNeedsNote, doneCheckOf, isStage } from "./work-items";
let bad = 0;
const ok = (n: string, c: boolean) => { console.log(`${c ? "  ✓" : "  ✗"} ${n}`); if (!c) bad++; };
ok("段の名前", isStage("built_off") && !isStage("finished"));
ok("順に進むのは理由なしでよい", !stageMoveNeedsNote("built_off", "testing") && !stageMoveNeedsNote("testing", "passed"));
ok("戻る・止まる・やめるは理由が要る", stageMoveNeedsNote("passed", "building") && stageMoveNeedsNote("testing", "blocked") && stageMoveNeedsNote("todo", "dropped"));
ok("飛ばすのは理由が要る", stageMoveNeedsNote("todo", "on"));
const now = Date.parse("2026-11-18T12:00:00Z");
ok("off のまま7日", /7日/.test(doneCheckOf({ id: 1, title: "x", stage: "built_off", updated_at: "2026-11-11T12:00:00Z" }, now) ?? ""));
ok("off 3日は黙る", doneCheckOf({ id: 1, title: "x", stage: "built_off", updated_at: "2026-11-15T12:00:00Z" }, now) === null);
ok("on なのにコミット無し", /コミット/.test(doneCheckOf({ id: 1, title: "x", stage: "on", updated_at: "2026-11-18T11:00:00Z", commits: [] }, now) ?? ""));
ok("passed のまま3日", /悪化0/.test(doneCheckOf({ id: 1, title: "x", stage: "passed", updated_at: "2026-11-15T00:00:00Z" }, now) ?? ""));
console.log(bad ? `${bad} failed` : "all ok"); if (bad) process.exit(1);
import { cut, wellFormed } from "./unfinished-inventory";
{
  const ok2 = (n: string, c: boolean) => { console.log(`${c ? "  ✓" : "  ✗"} ${n}`); if (!c) process.exitCode = 1; };
  const s = "絵文字＝😊😌🌟";
  ok2("cut は絵文字を割らない", cut(s, 5) === "絵文字＝😊" && JSON.stringify(cut(s, 5)).includes("😊"));
  ok2("片割れを落とす", wellFormed(s.slice(0, 5)) === "絵文字＝" && wellFormed("a\uD83Db") === "ab" && wellFormed("😊") === "😊");
}

// 2026-12-24 作業員W1（統括役の頼み）: 台帳が1,000行を超えても後ろの行が見え、取り込みで同じ行を二重に入れない（DB なし・1回1,000行で切れる表の写し）
import { readAllWorkItems, planImport, importKeyOf } from "./work-items";
{
  const ok3 = (n: string, c: boolean) => { console.log(`${c ? "  ✓" : "  ✗"} ${n}`); if (!c) process.exitCode = 1; };
  type R = { id: number; stage: string; switch_name: string | null; work_log_task: string | null; title: string };
  const ledger: R[] = Array.from({ length: 1404 }, (_, i) => ({ id: i + 1, stage: i % 3 === 0 ? "built_off" : "done", switch_name: `SW_${i + 1}`, work_log_task: null, title: `t${i + 1}` }));
  const calls: Array<[number, number]> = [];
  const mk = (filters: Array<(r: R) => boolean>) => ({
    eq: (c: keyof R, v: string) => mk([...filters, (r) => String(r[c]) === v]),
    not: (c: keyof R, _op: string, v: string) => { const set = v.replace(/[()]/g, "").split(","); return mk([...filters, (r) => !set.includes(String(r[c]))]); },
    order: () => mk(filters),
    range: (from: number, to: number) => { calls.push([from, to]); const all = ledger.filter((r) => filters.every((f) => f(r))).sort((a, b) => a.id - b.id); return Promise.resolve({ data: all.slice(from, Math.min(to + 1, from + 1000)), error: null }); },
    // 今までの読み（.limit）の形: サーバーは1回 1,000行で切る
    limit: (n: number) => Promise.resolve({ data: ledger.filter((r) => filters.every((f) => f(r))).slice(0, Math.min(n, 1000)), error: null }),
  });
  const db = { from: (_t: string) => ({ select: (_c: string) => mk([]) }) };
  (async () => {
    const all = await readAllWorkItems<R>(db as never, "id,stage,switch_name,work_log_task,title");
    ok3("1,404行の台帳を全部読む（1,000行で切れない）", all.length === 1404 && calls.length === 2);
    ok3("後ろの行（#1350・#1404）が見える", all.some((r) => r.id === 1350) && all[all.length - 1].id === 1404);
    ok3("頁の境で重ならず抜けない", new Set(all.map((r) => r.id)).size === 1404 && all[999].id === 1000 && all[1000].id === 1001);
    const legacy = (await mk([]).limit(5000)).data;
    ok3("（前の形）.limit(5000) は 1,000行で切れていた", legacy.length === 1000 && !legacy.some((r) => r.id === 1350));
    const p = planImport([{ switch_name: "SW_1350", stage: "built_off", kb_ids: ["9775539f"] }], all);
    ok3("後ろの行と同じ鍵は更新（新しく入れない）", p.actions.length === 1 && p.actions[0].kind === "update" && (p.actions[0] as { id: number }).id === 1350);
    const pLegacy = planImport([{ switch_name: "SW_1350", stage: "built_off" }], legacy as R[]);
    ok3("（前の形の読みでは）同じ行を足そうとしていた＝穴の再現", pLegacy.actions[0].kind === "insert");
    const p2 = planImport([{ switch_name: "NEW_A", stage: "todo", title: "a" }, { switch_name: "NEW_A", stage: "todo", title: "a2" }, { title: "only title", stage: "todo" }], all);
    ok3("同じ束の中で同じ鍵が2回＝1回だけ足して2回目はその行を更新", p2.actions.map((x) => x.kind).join(",") === "insert,update_new,insert" && (p2.actions[1] as { firstIndex: number }).firstIndex === 0);
    const p3 = planImport([{ switch_name: "SW_2", stage: "todo" }], [...all, { id: 5000, stage: "todo", switch_name: "SW_2", work_log_task: null, title: "dup" }]);
    ok3("台帳に同じ鍵が2行ある時は小さい id を更新し、知らせる", (p3.actions[0] as { id: number }).id === 2 && p3.dupExisting.includes("sw:SW_2"));
    ok3("鍵は switch_name → work_log_task → title の順", importKeyOf({ switch_name: "X", work_log_task: "w", title: "t" }) === "sw:X" && importKeyOf({ work_log_task: "w", title: "t" }) === "wl:w" && importKeyOf({ title: "t" }) === "t:t");
    calls.length = 0;
    const open = await readAllWorkItems<R>(db as never, "id,stage", (q) => (q as unknown as ReturnType<typeof mk>).not("stage", "in", "(done,dropped)") as never);
    ok3("絞り（done・dropped を除く）を付けても全部の頁を読む", open.length === 468 && open.every((r) => r.stage === "built_off"));
    const byStage = await readAllWorkItems<R>(db as never, "id,stage", (q) => (q as unknown as ReturnType<typeof mk>).eq("stage", "done") as never);
    ok3("--list の絞り（段）でも1,000行を超えて読む", byStage.length === 936);
    console.log(process.exitCode ? "work-items ledger FAILED" : "work-items ledger ok 11");
  })();
}

// 2026-12-24 作業員W1（統括役の頼み）: 今ある行に work_log の作業名を後からつなぐ（--link）。dry は書かない・二重につながない・段と updated_at は変えない（DB なし・偽の db）
import { planLink, linkWorkLogTask } from "./work-items";
{
  const ok4 = (n: string, c: boolean) => { console.log(`${c ? "  ✓" : "  ✗"} ${n}`); if (!c) process.exitCode = 1; };
  type Item = { id: number; stage: string; work_log_task: string | null; updated_at: string };
  const fake = (items: Item[], logTasks: string[], o: { changeBeforeWrite?: boolean } = {}) => {
    const writes: Array<{ t: string; op: string; v: unknown }> = [];
    const q = (t: string, op: "select" | "update", patch?: Record<string, unknown>) => {
      const fs: Array<(r: Record<string, unknown>) => boolean> = [];
      const rows = () => (t === "work_log" ? logTasks.map((task, i) => ({ id: i + 1, task })) : items as unknown as Record<string, unknown>[]).filter((r) => fs.every((f) => f(r)));
      const run = () => {
        if (op === "select") return { data: rows(), error: null };
        if (o.changeBeforeWrite) for (const it of items) it.work_log_task = "誰かが先につないだ";
        const hit = rows(); for (const r of hit) Object.assign(r, patch); writes.push({ t, op, v: patch });
        return { data: hit.map((r) => ({ id: r.id })), error: null };
      };
      const b: Record<string, unknown> = {
        eq: (c: string, v: unknown) => { fs.push((r) => r[c] === v); return b; },
        is: (c: string, v: unknown) => { fs.push((r) => (r[c] ?? null) === v); return b; },
        limit: () => b, select: () => b,
        maybeSingle: () => Promise.resolve({ data: rows()[0] ?? null, error: null }),
        then: (res: (x: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
      };
      return b;
    };
    const db = { from: (t: string) => ({ select: () => q(t, "select"), update: (patch: Record<string, unknown>) => q(t, "update", patch), insert: (v: unknown) => { writes.push({ t, op: "insert", v }); return Promise.resolve({ error: null }); } }) };
    return { db: db as never, writes };
  };
  const base = (): Item[] => [{ id: 5, stage: "building", work_log_task: null, updated_at: "2026-12-20T00:00:00Z" }, { id: 7, stage: "todo", work_log_task: "別の作業", updated_at: "2026-12-20T00:00:00Z" }];
  (async () => {
    // 純関数
    ok4("つなぐ: 空の行に作業名", planLink({ id: 5, task: "A", item: { id: 5, work_log_task: null }, linkedElsewhere: [], taskSeen: true }).kind === "set");
    ok4("同じ作業名が既に＝何もしない", planLink({ id: 5, task: "A", item: { id: 5, work_log_task: "A" }, linkedElsewhere: [{ id: 5 }], taskSeen: true }).kind === "same");
    ok4("無い行・空の作業名はつながない", planLink({ id: 9, task: "A", item: null, linkedElsewhere: [], taskSeen: true }).kind === "refuse" && planLink({ id: 5, task: "  ", item: { id: 5, work_log_task: null }, linkedElsewhere: [], taskSeen: true }).kind === "refuse");
    // dry と本番
    const f1 = fake(base(), ["作業A"]);
    const d = await linkWorkLogTask(f1.db, { id: 5, task: "作業A", dry: true });
    ok4("dry: 計画だけ（set）で何も書かない", d.plan.kind === "set" && !d.wrote && f1.writes.length === 0);
    const f2 = fake(base(), ["作業A"]);
    const items2 = base(); const f2b = fake(items2, ["作業A"]);
    const w = await linkWorkLogTask(f2b.db, { id: 5, task: "作業A", dry: false, actor: "作業員W1" });
    const ev = f2b.writes.find((x) => x.t === "work_item_events")?.v as Record<string, unknown> | undefined;
    ok4("本番: work_log_task だけを書き、出来事に kind=note の1行", w.wrote && items2[0].work_log_task === "作業A" && JSON.stringify(f2b.writes.find((x) => x.op === "update")?.v) === JSON.stringify({ work_log_task: "作業A" }) && ev?.kind === "note" && ev?.from_stage === "building" && ev?.to_stage === "building" && ev?.actor === "作業員W1");
    ok4("本番: 段と updated_at は変えない（つなぐのは進みではない）", items2[0].stage === "building" && items2[0].updated_at === "2026-12-20T00:00:00Z");
    void f2;
    // 二重につながない
    const f3 = fake(base(), ["別の作業"]);
    const r3 = await linkWorkLogTask(f3.db, { id: 5, task: "別の作業", dry: false });
    ok4("その作業名が別の行（#7）に既につながっていれば書かない", r3.plan.kind === "refuse" && /#7/.test((r3.plan as { why: string }).why) && f3.writes.length === 0);
    const f4 = fake(base(), ["作業B"]);
    const r4 = await linkWorkLogTask(f4.db, { id: 7, task: "作業B", dry: false });
    ok4("行に別の作業名がつながっていれば書かない（--replace が無い）", r4.plan.kind === "refuse" && f4.writes.length === 0);
    const r4b = await linkWorkLogTask(f4.db, { id: 7, task: "作業B", dry: false, replace: true });
    ok4("--replace でも理由（--note）が無ければ書かない", r4b.plan.kind === "refuse" && f4.writes.length === 0);
    const items5 = base(); const f5 = fake(items5, ["作業B"]);
    const r5 = await linkWorkLogTask(f5.db, { id: 7, task: "作業B", dry: false, replace: true, note: "名前を替えた" });
    ok4("--replace --note で替える（前の名を出来事に残す）", r5.wrote && r5.plan.kind === "replace" && items5[1].work_log_task === "作業B" && String((f5.writes.find((x) => x.t === "work_item_events")?.v as Record<string, unknown>)?.note).includes("前: 別の作業"));
    // 打ち間違い・書く間の替わり
    const f6 = fake(base(), ["作業A"]);
    const r6 = await linkWorkLogTask(f6.db, { id: 5, task: "作業Aa", dry: false });
    ok4("work_log に無い作業名は書かない（打ち間違い）", r6.plan.kind === "refuse" && f6.writes.length === 0);
    const items6 = base(); const f6b = fake(items6, []);
    ok4("--force なら work_log に無くても書く", (await linkWorkLogTask(f6b.db, { id: 5, task: "新しい作業", dry: false, force: true })).wrote && items6[0].work_log_task === "新しい作業");
    const items7 = base(); const f7 = fake(items7, ["作業A"], { changeBeforeWrite: true });
    const r7 = await linkWorkLogTask(f7.db, { id: 5, task: "作業A", dry: false });
    ok4("読んだ後に誰かが先につないだら書かない（読んだ時のままを条件に）", !r7.wrote && r7.plan.kind === "refuse" && items7[0].work_log_task === "誰かが先につないだ" && !f7.writes.some((x) => x.t === "work_item_events"));
    console.log(process.exitCode ? "work-items link FAILED" : "work-items link ok 13");
  })();
}

// 2026-12-24 作業員W1（統括役の頼み「スイッチの名前が無い4本は中身を読んで名前を付ける」）: 名前の無い行に後から名前を付ける（--name-switch）
import { planNameSwitch, SWITCH_NAME_FORM } from "./work-items";
import { readFileSync as readFs } from "node:fs";
{
  const ok5 = (n: string, c: boolean) => { console.log(`${c ? "  ✓" : "  ✗"} ${n}`); if (!c) process.exitCode = 1; };
  const it = (switch_name: string | null) => ({ id: 1464, switch_name });
  const P = (o: Partial<Parameters<typeof planNameSwitch>[0]>) => planNameSwitch({ id: 1464, name: "SECOND_RANK_DECLINE_CONTINUE", item: it(null), namedElsewhere: [], inRoster: true, ...o });
  ok5("名前の無い行に付ける", P({}).kind === "set");
  ok5("同じ名前が既に＝何もしない", P({ item: it("SECOND_RANK_DECLINE_CONTINUE"), namedElsewhere: [{ id: 1464 }] }).kind === "same");
  ok5("別の行に同じ名前＝付けない（取り込みの鍵が重なる）", P({ namedElsewhere: [{ id: 9 }] }).kind === "refuse");
  ok5("名簿に無い名前は付けない・--force で通す", P({ inRoster: false }).kind === "refuse" && P({ inRoster: false, force: true }).kind === "set");
  ok5("名前の形でない物は --force でも付けない", P({ name: "second_rank", force: true }).kind === "refuse" && P({ name: "X", force: true }).kind === "refuse" && P({ name: "  " }).kind === "refuse");
  ok5("無い行には付けない", P({ item: null }).kind === "refuse");
  ok5("別の名前が付いている行は --replace と理由の両方が要る", P({ item: it("OLD_NAME") }).kind === "refuse" && P({ item: it("OLD_NAME"), replace: true }).kind === "refuse"
    && (() => { const r = P({ item: it("OLD_NAME"), replace: true, note: "中身を読んだら別のスイッチ" }); return r.kind === "replace" && r.from === "OLD_NAME"; })());
  // 名簿の行の形（cmdNameSwitch は `name: "X"` を名簿の文から探す）: 今朝付けた4本が名簿にその形で在る
  const roster = readFs(new URL("../app/lib/switch-stage.ts", `file://${__filename.replace(/\\/g, "/")}`), "utf8");
  ok5("今朝の4本は名簿に `name: \"X\"` の形で在る", ["VIEWING_CHECK_OTHER_APPLICATION", "STATION_MAP_SERVE_STATIONS_ONLY", "BRAIN_DEMOTE_WORK_SUPPORT", "SECOND_RANK_DECLINE_CONTINUE"].every((n) => SWITCH_NAME_FORM.test(n) && roster.includes(`name: "${n}"`)));
  console.log(process.exitCode ? "work-items name-switch FAILED" : "work-items name-switch ok 8");
}

// 2027-01-02 作業員W1（統括役の決め #2267 決め1・#2249 の子）: 閉じた行の名前を開いた行へ移す（--move-switch）・長い next_step の渡し方（--add-line・--next-file）
import { planMoveSwitch, insertNextLine, addLineRefuse, fileTextOf, MOVE_SWITCH_CLOSED } from "./work-items";
{
  const ok6 = (n: string, c: boolean) => { console.log(`${c ? "  ✓" : "  ✗"} ${n}`); if (!c) process.exitCode = 1; };
  const before = process.exitCode;
  const row = (id: number, stage: string, switch_name: string | null, next_step: string | null = null) => ({ id, stage, switch_name, next_step });
  const M = (o: Partial<Parameters<typeof planMoveSwitch>[0]> = {}) => planMoveSwitch({ name: "SAMPLE_SWITCH_NAME", fromId: 10, toId: 20, why: "題に名前のある開いた部品の行", from: row(10, "dropped", "SAMPLE_SWITCH_NAME", "【線】文の線\n[01/01 10:00 W1] 前の進み"), to: row(20, "testing", null), ...o });
  const m = M();
  ok6("閉じた行（dropped）→ 開いた行に移す", m.kind === "move" && m.from === 10 && m.to === 20 && m.fromStage === "dropped" && m.toStage === "testing");
  ok6("閉じた行の注は【線】の行の後（進みの頭）・前の文は残す", m.kind === "move" && m.fromNext === "【線】文の線\n〔SAMPLE_SWITCH_NAME を移した先 #20・題に名前のある開いた部品の行〕\n[01/01 10:00 W1] 前の進み");
  ok6("出来事は両方の行に（先と元が読める）", m.kind === "move" && m.fromNote.includes("→ #20") && m.toNote.includes("← #10（dropped）"));
  ok6("done の行からも移す・閉じた段は done と dropped（一生の表と同じ）", M({ from: row(10, "done", "SAMPLE_SWITCH_NAME") }).kind === "move" && [...MOVE_SWITCH_CLOSED].sort().join(",") === "done,dropped");
  ok6("開いた行の段は on でも移す（閉じたのは done・dropped だけ）", M({ to: row(20, "on", null) }).kind === "move");
  ok6("断る: --to が閉じている", M({ to: row(20, "done", null) }).kind === "refuse" && M({ to: row(20, "dropped", null) }).kind === "refuse");
  ok6("断る: --to に別の名前が既にある", (() => { const r = M({ to: row(20, "testing", "OTHER_SWITCH") }); return r.kind === "refuse" && r.why.includes("OTHER_SWITCH"); })());
  ok6("断る: --from がその名前を持っていない（名前なし・別の名前）", M({ from: row(10, "dropped", null) }).kind === "refuse" && M({ from: row(10, "dropped", "OTHER_SWITCH") }).kind === "refuse");
  ok6("断る: --from が開いている（開いた行の名前は動かさない）", M({ from: row(10, "testing", "SAMPLE_SWITCH_NAME") }).kind === "refuse");
  ok6("断る: 訳が無い・2行の訳・同じ行・無い行・名前の形でない", M({ why: " " }).kind === "refuse" && M({ why: "a\nb" }).kind === "refuse" && M({ toId: 10 }).kind === "refuse"
    && M({ from: null }).kind === "refuse" && M({ to: null }).kind === "refuse" && M({ name: "lower_case" }).kind === "refuse" && M({ name: "" }).kind === "refuse");
  // 1行足す（【線】の行の後・無ければ頭・空ならその1行）と、ファイルの文
  ok6("1行足す: 【線】の行の後", insertNextLine("【線】x ≧ 1\n古い行", "新しい行") === "【線】x ≧ 1\n新しい行\n古い行");
  ok6("1行足す: 【線】が無ければ頭・空ならその1行", insertNextLine("古い行1\n古い行2", " 新しい行 ") === "新しい行\n古い行1\n古い行2" && insertNextLine(null, "一行") === "一行" && insertNextLine("  ", "一行") === "一行");
  ok6("1行足す: 長い文（2,000字・5行）でも後ろを落とさない", (() => { const long = ["【線】文の線", ...Array.from({ length: 4 }, (_, i) => `[01/0${i + 1} 09:00 W1] ${"進み".repeat(250)}`)].join("\n"); const r = insertNextLine(long, "足した"); return r.length === long.length + "足した".length + 1 && r.endsWith(long.split("\n").slice(-1)[0]) && r.split("\n")[1] === "足した"; })());
  ok6("1行の口は2行を断る・空は足さない", addLineRefuse("a\nb") !== null && addLineRefuse("  ") === null && addLineRefuse("一行") === null);
  ok6("ファイルの文: BOM・CRLF・末尾の改行をそろえる（中の改行は残す）", fileTextOf("\uFEFF1行目\r\n2行目\r\n\r\n") === "1行目\n2行目" && fileTextOf("a\rb") === "a\nb");
  console.log(process.exitCode && process.exitCode !== before ? "work-items move-switch FAILED" : "work-items move-switch ok 15");
}
// 2027-01-02 作業員W1（#2282）: --parent=<id> の断り（純関数）
import { parentRefuseOf } from "./work-items";
{
  const ok7 = (n: string, c: boolean) => { console.log(`${c ? "  ✓" : "  ✗"} ${n}`); if (!c) process.exitCode = 1; };
  const before = process.exitCode;
  const R = (id: number, parent_id: number | null, stage = "building") => ({ id, parent_id, stage });
  ok7("開いた親（柱の下の頼みの行）は付けてよい", parentRefuseOf(2289, 2217, [R(2217, 2190, "built_off"), R(2190, 1778), R(1778, null)]) === null);
  ok7("新しい行（自分の id がまだ無い）も付けてよい", parentRefuseOf(null, 1782, [R(1782, null)]) === null);
  ok7("親が無い（たどれない）は断る", /が無い/.test(parentRefuseOf(2289, 99999, []) ?? ""));
  ok7("閉じた親（done・dropped）は断る", /閉じている（done）/.test(parentRefuseOf(2289, 10, [R(10, null, "done")]) ?? "") && /dropped/.test(parentRefuseOf(2289, 10, [R(10, null, "dropped")]) ?? ""));
  ok7("自分を親には断る", /自分の親/.test(parentRefuseOf(5, 5, [R(5, null)]) ?? ""));
  ok7("自分の子孫を親には断る（輪になる）", /子孫/.test(parentRefuseOf(5, 7, [R(7, 6), R(6, 5), R(5, null)]) ?? ""));
  ok7("形の違う番号は断る", /形が違う/.test(parentRefuseOf(5, Number("abc"), []) ?? "") && /形が違う/.test(parentRefuseOf(5, 0, []) ?? ""));
  console.log(process.exitCode && process.exitCode !== before ? "work-items parent FAILED" : "work-items parent ok 7");
}
