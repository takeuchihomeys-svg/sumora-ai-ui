// scripts/lib/__tests__/miss-cover-run.test.ts — 外れの問題集の読み書き（2027-01-02 統括役・KB b3532808）。LLM 0・DB は偽物・置き場は一時の入れ物
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { autoAddedPath, coverFileOf, coverQdRowsOf, latestCover, linkBaseOf, mergeAdded, runMissCover, watchOfSource, type CoverMissIn } from "../miss-cover-run";
import type { NightCell } from "../miss-cover";

let n = 0, bad = 0;
const ok = (name: string, c: boolean, extra = "") => { n++; if (!c) { bad++; console.error(`✗ ${name} ${extra}`); } };

// ─── 名簿の足し合わせ ───
const has = (id: string) => ["q1", "q2", "q3"].includes(id);
const m = mergeAdded({ ids: { q1: "git" }, meta: { q1: { watch: 1, scene: "a", ai: [], staff: [] } } }, { ids: { q1: "auto", q2: "auto", q9: "auto" }, meta: { q1: { watch: 9, scene: "x", ai: [], staff: [] }, q2: { watch: 2, scene: "b", ai: [], staff: [] }, q9: { watch: 3, scene: "c", ai: [], staff: [] } } }, has);
ok("同じ問題は git の名簿が勝つ", m.ids?.q1 === "git" && m.meta?.q1.watch === 1);
ok("自動の控えの問題が足される", m.ids?.q2 === "auto" && m.meta?.q2.watch === 2);
ok("spec に無い問題は落とす（名簿の読み手が止まるため）", !m.ids?.q9 && !m.meta?.q9);
ok("控えが無い日は git の名簿だけ", JSON.stringify(mergeAdded({ ids: { q1: "git" } }, null, has).ids) === JSON.stringify({ q1: "git" }) && Object.keys(mergeAdded(null, null, has).ids ?? {}).length === 0);

// ─── 出所の字の番 ───
ok("出所の字から番を読む", watchOfSource("見張り #22715（12/11）") === 22715 && watchOfSource("本番の見張り 5605 から") === 5605 && watchOfSource("見張り#6462") === 6462 && watchOfSource("見張りの番 8873（外れ") === 8873);
ok("番でない字は読まない", watchOfSource("見張り 12") === null && watchOfSource("") === null && watchOfSource(undefined) === null && watchOfSource("見張り #12345678") === null);

// ─── 置き場（一時） ───
const root = mkdtempSync(join(tmpdir(), "misscover-")), cache = join(root, "cache"), dir = join(root, "scripts", "brain-exam");
mkdirSync(dir, { recursive: true }); mkdirSync(cache, { recursive: true });
const AT = "2026-12-20T03:00:00.000Z", CONV = "conv-a", CONV2 = "conv-b", CONV3 = "conv-c";
writeFileSync(join(dir, "spec.json"), JSON.stringify([
  { id: "q1", conv: CONV, at: AT, accept: ["返信"] },
  { id: "q2", conv: CONV2, at: AT, accept: ["返信"] },
  { id: "q3", conv: "conv-z", at: AT, accept: ["返信"], source: "見張り #33333（12/20）" },
]));
writeFileSync(join(dir, "realmiss-table.json"), JSON.stringify({ windows: { w: { rows: [{ id: "q2", watch: 20002 }] } } }));
writeFileSync(join(dir, "realmiss-added.json"), JSON.stringify({ ids: {}, meta: {} }));
const base = linkBaseOf(root, cache);
ok("表の番・出所の番が問題に付く", base.spec.find((s) => s.id === "q2")?.watch === 20002 && base.spec.find((s) => s.id === "q3")?.watch === 33333 && base.spec.find((s) => s.id === "q1")?.watch === null);
ok("毎晩の組＝表の行と名簿（結んでいない q1 は居ない）", base.nightly.has("q2") && !base.nightly.has("q1"));

// ─── 偽の DB ───
type Row = Record<string, unknown>;
const turnRow = (id: number, conv: string, over: Row = {}): Row => ({ id, conversation_id: conv, customer_turn_at: AT, customer_last_at: AT, conv_status: "proposing", verdict: "different", brain_reply_mode: "aix", brain_action: "property_check_result", scene_key: "返信:質問", draft_last: null,
  verdict_detail: { path: "AIX", reason: "aix_but_text", staff_writer: "takeuchi", staff_aix_state: "none", brain_aix: "property_check_result", staff_aix: [] }, staff_texts: [{ at: "2026-12-20T03:10:00.000Z", text: "はい！！可能となります！！", burst: true }], staff_aix: [], ...over });
const tables = (): Record<string, Row[]> => ({
  line_watch_turns: [turnRow(20001, CONV), turnRow(20002, CONV2), turnRow(20003, CONV3)],
  work_items: [{ id: 501, stage: "on", title: "直し", progress_at: "2027-01-01T00:00:00Z", updated_at: "2027-01-01T00:00:00Z", root_keys: ["turn:20002"], blocker: null, next_step: "【線】2晩当たる\n前の記録", switch_name: null }],
  work_item_events: [{ item_id: 501, at: "2026-12-30T00:00:00Z", to_stage: "on" }],
  owner_questions: [{ ref_watch_turn_id: 20003, status: "open" }],
});
function fakeDb(t: Record<string, Row[]>) {
  const writes: Array<{ table: string; op: string; row: Row; where: Row }> = [];
  let next = 900;
  const from = (table: string) => {
    let rows = [...(t[table] ?? [])], op = "select", payload: Row = {}, one = false;
    const where: Row = {};
    const run = () => {
      if (op === "insert") { const row = { id: next++, ...payload }; t[table] = [...(t[table] ?? []), row]; writes.push({ table, op, row, where }); return { data: one ? row : [row], error: null }; }
      if (op === "update") { writes.push({ table, op, row: payload, where }); for (const r of rows) Object.assign(r, payload); return { data: null, error: null }; }
      return { data: one ? rows[0] ?? null : rows, error: null };
    };
    const q: Record<string, unknown> = {};
    const chain = (f: (...a: never[]) => void) => (...a: never[]) => { f(...a); return q; };
    Object.assign(q, {
      select: chain(() => {}), order: chain(() => {}), limit: chain(() => {}), range: chain(() => {}),
      eq: chain(((k: string, v: unknown) => { where[k] = v; rows = rows.filter((r) => r[k] === v); }) as never),
      in: chain(((k: string, v: unknown[]) => { rows = rows.filter((r) => v.includes(r[k])); }) as never),
      not: chain(((k: string, _o: string, v: string) => { const out = v.replace(/[()]/g, "").split(","); rows = rows.filter((r) => !out.includes(String(r[k]))); }) as never),
      overlaps: chain(((k: string, v: string[]) => { rows = rows.filter((r) => ((r[k] as string[]) ?? []).some((x) => v.includes(x))); }) as never),
      insert: chain(((row: Row) => { op = "insert"; payload = row; }) as never), update: chain(((row: Row) => { op = "update"; payload = row; }) as never),
      single: () => { one = true; return Promise.resolve(run()); }, maybeSingle: () => { one = true; return Promise.resolve(run()); },
      then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve().then(run).then(res, rej),
    });
    return q;
  };
  return { sb: { from } as never, writes };
}
const night = (d: string, main: boolean | null, on: boolean | null = null): NightCell => ({ night: d, main, on, at: `${d}T16:45:00Z` });
const cellsOf = (p: string): NightCell[] => (p === "q2" ? [night("2026-12-30", false), night("2026-12-31", false), night("2027-01-01", false)] : []);
const misses: CoverMissIn[] = [{ id: 20001, layer: "tree" }, { id: 20002, layer: "tree" }, { id: 20003, layer: "station" }];
const runOnce = async (write: boolean) => {
  const t = tables(), db = fakeDb(t), lines: string[] = [];
  const r = await runMissCover(db.sb, { root, cacheRoot: cache, night: "2027-01-02", misses, cellsOf, nowMs: Date.parse("2027-01-02T13:00:00Z"), write, say: (s) => lines.push(s), isTest: () => false, builds: new Map([[20003, "電話の結果の欄を足す"]]) });
  return { r, t, writes: db.writes, lines };
};

const main = async () => {
  // 見るだけ: 何も書かない（名簿の控え・台帳・晩の控え）
  const look = await runOnce(false);
  ok("見るだけの回は DB に書かない", look.writes.length === 0, JSON.stringify(look.writes));
  ok("見るだけの回は控えを作らない", !existsSync(autoAddedPath(cache)) && !existsSync(coverFileOf(cache, "2027-01-02")) && latestCover(cache) === null);
  ok("もうある問題は結ぶ候補に出る", look.r.linked.join() === "q1", look.r.linked.join());

  const w = await runOnce(true), by = new Map(w.r.rows.map((x) => [x.turn, x]));
  ok("もうある問題が自動で毎晩の組に入る（控えに書く）", w.r.linked.join() === "q1" && JSON.parse(readFileSync(autoAddedPath(cache), "utf8")).meta.q1.watch === 20001);
  ok("次の晩は結んだ物が毎晩の組に居る", linkBaseOf(root, cache).nightly.has("q1") && linkBaseOf(root, cache).spec.find((s) => s.id === "q1")?.watch === 20001);
  ok("結んだ番は「まだ流していない」（今夜流れる）", by.get(20001)?.state === "not_run" && by.get(20001)?.problems.join() === "q1", JSON.stringify(by.get(20001)));
  ok("反映した後の2晩もまだ外れる番は行を開け直す", w.r.reopened.join() === "501" && w.t.work_items.find((x) => x.id === 501)?.stage === "todo", JSON.stringify(w.r.reopened));
  const nx = String(w.t.work_items.find((x) => x.id === 501)?.next_step ?? "");
  ok("開け直しても【線】は1行目のまま・前の記録も残る", nx.startsWith("【線】2晩当たる\n[2027-01-02 外れの問題集]") && nx.includes("前の記録"), nx);
  ok("開け直しの記録が段の記録に残る", w.writes.some((x) => x.table === "work_item_events" && x.row.item_id === 501 && x.row.to_stage === "todo" && x.row.from_stage === "on"));
  ok("竹内さんに聞いた番は答え待ちで、問いも行も重ねて立てない", by.get(20003)?.work === "waiting" && !w.r.asks.some((a) => a.turn === 20003), JSON.stringify(by.get(20003)));
  ok("控えが残り、朝に読める", latestCover(cache)?.n === 3 && latestCover(cache)?.night === "2027-01-02");
  const cf = readFileSync(coverFileOf(cache, "2027-01-02"), "utf8") + readFileSync(autoAddedPath(cache), "utf8");
  ok("控えに会話の id と本文を書かない", ![CONV, CONV2, CONV3, "可能となります"].some((x) => cf.includes(x)));

  // 朝の数: その晩の控えがある時だけ・表の決まり（scope は all）の形で
  const qd = coverQdRowsOf(latestCover(cache), "2027-01-02", { day: "2027-01-03", source: "試し" }), v = (k: string) => qd.find((x) => x.metric === `exit_chain:miss_${k}`);
  ok("朝の数は5行・scope は all・分母は外れの番", qd.length === 5 && qd.every((x) => x.scope === "all" && x.n === 3 && x.day === "2027-01-03"), JSON.stringify(qd));
  ok("開け直した行と結んだ問題が数の控えに残る", v("reopened")?.value === 1 && JSON.stringify(v("reopened")?.detail.linked) === JSON.stringify(["q1"]));
  ok("前の晩の控えで今日の数を書かない", coverQdRowsOf(latestCover(cache), "2027-01-03", { day: "2027-01-04", source: "試し" }).length === 0 && coverQdRowsOf(null, "2027-01-02", { day: "2027-01-03", source: "試し" }).length === 0);

  // 壊れた控えは飛ばす
  writeFileSync(coverFileOf(cache, "2027-01-03"), "{こわれた");
  ok("壊れた控えは飛ばして前の晩を読む", latestCover(cache)?.night === "2027-01-02");

  // 読めない時は黙って空にしない
  let threw = "";
  try { await runMissCover({ from: () => { const q: Record<string, unknown> = {}; for (const k of ["select", "in", "eq", "order", "limit", "overlaps"]) q[k] = () => q; q.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { message: "切れた" } }).then(res); return q; } } as never, { root, cacheRoot: cache, night: "2027-01-02", misses, cellsOf, nowMs: 0, write: true, isTest: () => false }); } catch (e) { threw = String(e); }
  ok("DB が読めない晩は落として知らせる（外れ0と書かない）", threw.includes("読めない") && latestCover(cache)?.n === 3, threw);

  // ─── つなぎ目（構造） ───
  const src = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
  const pick = src("scripts/exam-pick.ts"), table = src("scripts/realmiss-table-run.ts"), chain = src("scripts/lib/exam-night-jobs.ts");
  ok("試験のブレインが落ちても問題集の回は通る", /main\(\)\.catch\([\s\S]{0,160}\)\.finally\(coverPass\)/.test(pick));
  ok("問題集の回は EXAM_PICK=off の出口より前に用意する", pick.indexOf("coverJob = ") > 0 && pick.indexOf("coverJob = ") < pick.indexOf('if (mode === "off")'));
  ok("毎晩の組は git の名簿と自動の控えの両方を読む", table.includes("mergeAdded(") && table.includes("autoAddedPath(") && (table.match(/addedFile\(\)/g) ?? []).length >= 3);
  ok("晩の段に --write 付きで並んでいる", /exam-pick\.ts[^\n]*--write/.test(chain));
  rmSync(root, { recursive: true, force: true });
  console.log(bad ? `NG ${bad}/${n}` : `OK ${n}`);
  if (bad) process.exit(1);
};
main().catch((e) => { console.error(e); process.exit(1); });
