// npx tsx app/lib/__tests__/application-reach-empty-cache.test.ts
// 2026-12-25 作業員W2（台帳 #1487 の続き・記録だけ・答えは変えない・統括役 12/25 19時「application-reach の空の10分の控えは数えるだけ」）:
//   注記の表（brain_action_reach_stats）が読めない時・0行の時の空の10分の控えで番が答えた数を数える
//   ① 空の控えを置いた番（fill_err・fill_empty）と、控えのまま答えた番（err・empty）を分けて数える
//   ② 行のある読みで印を消す・行のある控えの番・場面か段階が無い番・投げた番は数えない
//   ③ 答えは今と同じ（空は ""・行があれば buildReachNote と同じ文・列 won が無い時の読み直しも今と同じ）
//   ④ 本番（VERCEL）だけ・1分に1回まで1行 ⑤ 口（brain-core）と作り直し（refreshReachStats の cache = null）は今のまま（源の文を行で読む）
//   偽の DB を opts.db で渡す（本物の宛先には行かない・宛先は localhost:1 のダミー）
import { readFileSync } from "node:fs";
import { join } from "node:path";

process.env.NEXT_PUBLIC_SUPABASE_URL = "http://localhost:1";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "dummy";
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
const savedVercel = process.env.VERCEL;
delete process.env.VERCEL;

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, detail?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, detail ?? ""); } };

type Step = { data?: unknown; error?: { message: string } | null; throws?: boolean };
/** 偽の DB（from().select().limit() の順に steps を1つずつ返す・最後の物を繰り返す） */
function fakeDb(steps: Step[]) {
  let calls = 0;
  const db = {
    from: (_t: string) => ({
      select: (_c: string) => ({
        limit: async (_n: number) => {
          const s = steps[Math.min(calls, steps.length - 1)]; calls++;
          if (s.throws) throw new Error("boom");
          return { data: s.data ?? null, error: s.error ?? null };
        },
      }),
    }),
  };
  return { db: db as never, calls: () => calls };
}
const ERR = { message: "TypeError: fetch failed" };
const SCENE = "s_test";
const ROWS = [
  { scene_key: SCENE, stage_bucket: "pre_viewing", action: "reply", n: 100, reached: 90, rate: 0.9, won: 3, computed_at: "2026-12-25T00:30:45.727Z" },
  { scene_key: SCENE, stage_bucket: "pre_viewing", action: "viewing_invite", n: 100, reached: 10, rate: 0.1, won: 0, computed_at: "2026-12-25T00:30:45.727Z" },
];
const CACHE_MS = 10 * 60_000;

async function main() {
  const m = await import("../application-reach-server");
  const ar = await import("../application-reach");
  const { loadReachNote, reachEmptyServedCounts, reachEmptyServedLine, __setReachCacheForTest } = m;
  const labels = { viewing_invite: "内覧の誘い" };
  const expected = ar.buildReachNote(ROWS.map((r) => ({ ...r, stage_bucket: r.stage_bucket as "pre_viewing" })), SCENE, "pre_viewing", {
    minN: ar.reachMinN(process.env), computedAt: ROWS[0].computed_at, labels, winWeight: ar.confirmedWinWeight(process.env), strict: ar.reachStrictEnabled(process.env),
  });
  t("前提: 試験の行で注記が出る（空でない）", expected.length > 0, expected);
  const snap = () => reachEmptyServedCounts();
  const delta = (a: ReturnType<typeof snap>, b: ReturnType<typeof snap>) => ({ err: b.err - a.err, empty: b.empty - a.empty, fill_err: b.fill_err - a.fill_err, fill_empty: b.fill_empty - a.fill_empty });
  const same = (d: ReturnType<typeof delta>, e: Partial<ReturnType<typeof delta>>) => d.err === (e.err ?? 0) && d.empty === (e.empty ?? 0) && d.fill_err === (e.fill_err ?? 0) && d.fill_empty === (e.fill_empty ?? 0);
  const age = () => __setReachCacheForTest({ at: Date.now() - CACHE_MS - 1, rows: [], computedAt: null });

  // ① 読めない（2回とも error）→ 空の控え・10分は読み直さない
  {
    __setReachCacheForTest(null);
    const f = fakeDb([{ error: ERR }]);
    const s0 = snap();
    const a = await loadReachNote(SCENE, "pre_viewing", { labels, db: f.db });
    t("①読めない: 答えは \"\"（今と同じ）", a === "", a);
    t("①読めない: 2回読んだ（won ありと won なし・今と同じ）", f.calls() === 2, f.calls());
    t("①読めない: fill_err が1つ", same(delta(s0, snap()), { fill_err: 1 }), delta(s0, snap()));
    t("①読めない: 1行は kind=err・since_ms は数", /kind=err since_ms=\d+ /.test(reachEmptyServedLine()), reachEmptyServedLine());
    const s1 = snap();
    const b = await loadReachNote(SCENE, "pre_viewing", { labels, db: f.db });
    const c = await loadReachNote(SCENE, "post_viewing", { labels, db: f.db });
    t("①控えのまま: 答えは \"\"・読み直さない", b === "" && c === "" && f.calls() === 2, { b, c, calls: f.calls() });
    t("①控えのまま: err が2つ（fill は増えない）", same(delta(s1, snap()), { err: 2 }), delta(s1, snap()));
  }
  // ② 場面か段階が無い番は控えを読まないので数えない
  {
    const s0 = snap();
    const a = await loadReachNote(null, "pre_viewing", { labels });
    const b = await loadReachNote(SCENE, null, { labels });
    t("②場面・段階なし: \"\" で数えない", a === "" && b === "" && same(delta(s0, snap()), {}), delta(s0, snap()));
  }
  // ③ 10分を過ぎて読み直し→行がある→注記は今と同じ文・印を消す・その後の番は数えない
  {
    age();
    const f = fakeDb([{ data: ROWS }]);
    const s0 = snap();
    const a = await loadReachNote(SCENE, "pre_viewing", { labels, db: f.db });
    t("③行のある読み: 注記は buildReachNote と同じ", a === expected, a);
    t("③行のある読み: 読み直しの番は数えない", same(delta(s0, snap()), {}), delta(s0, snap()));
    t("③行のある読み: 印が消える（kind=none・since_ms=none）", /kind=none since_ms=none /.test(reachEmptyServedLine()), reachEmptyServedLine());
    const b = await loadReachNote(SCENE, "pre_viewing", { labels, db: f.db });
    t("③行のある控え: 同じ文・読み直さない・数えない", b === expected && f.calls() === 1 && same(delta(s0, snap()), {}), { calls: f.calls(), d: delta(s0, snap()) });
  }
  // ④ 列 won が無い環境（1回目だけ error・2回目に行）→ 注記は今と同じ・数えない
  {
    __setReachCacheForTest(null);
    const f = fakeDb([{ error: { message: "column brain_action_reach_stats.won does not exist" } }, { data: ROWS.map(({ won: _w, ...r }) => { void _w; return r; }) }]);
    const s0 = snap();
    const a = await loadReachNote(SCENE, "pre_viewing", { labels, db: f.db });
    const exp2 = ar.buildReachNote(ROWS.map(({ won: _w, ...r }) => { void _w; return { ...r, won: 0, stage_bucket: r.stage_bucket as "pre_viewing" }; }), SCENE, "pre_viewing", {
      minN: ar.reachMinN(process.env), computedAt: ROWS[0].computed_at, labels, winWeight: ar.confirmedWinWeight(process.env), strict: ar.reachStrictEnabled(process.env),
    });
    t("④won なしの読み直し: 2回読んで注記は今と同じ・数えない", f.calls() === 2 && a === exp2 && a.length > 0 && same(delta(s0, snap()), {}), { calls: f.calls(), a });
  }
  // ⑤ 0行（毎日の作り直しの消して入れ直す間・入れ直しが落ちた時）→ 空の控え・empty で数える
  {
    __setReachCacheForTest(null);
    const f = fakeDb([{ data: [] }]);
    const s0 = snap();
    const a = await loadReachNote(SCENE, "pre_viewing", { labels, db: f.db });
    t("⑤0行: 答えは \"\"・1回だけ読んだ", a === "" && f.calls() === 1, { a, calls: f.calls() });
    t("⑤0行: fill_empty が1つ・kind=empty", same(delta(s0, snap()), { fill_empty: 1 }) && /kind=empty /.test(reachEmptyServedLine()), { d: delta(s0, snap()), line: reachEmptyServedLine() });
    const s1 = snap();
    await loadReachNote(SCENE, "pre_viewing", { labels, db: f.db });
    t("⑤控えのまま: empty が1つ・読み直さない", same(delta(s1, snap()), { empty: 1 }) && f.calls() === 1, delta(s1, snap()));
  }
  // ⑥ 空のまま続く（読めない→10分後に0行）: since_ms は最初の空から（行のある読みが無い間は置き直さない）
  {
    __setReachCacheForTest(null);
    const f1 = fakeDb([{ error: ERR }]);
    await loadReachNote(SCENE, "pre_viewing", { labels, db: f1.db });
    const since0 = Number(/since_ms=(\d+)/.exec(reachEmptyServedLine())?.[1] ?? NaN);
    await new Promise((r) => setTimeout(r, 30));
    age();
    const f2 = fakeDb([{ data: [] }]);
    const s0 = snap();
    await loadReachNote(SCENE, "pre_viewing", { labels, db: f2.db });
    const since1 = Number(/since_ms=(\d+)/.exec(reachEmptyServedLine())?.[1] ?? NaN);
    t("⑥続く空: fill_empty が1つ（読み直しの番は err に数えない）", same(delta(s0, snap()), { fill_empty: 1 }), delta(s0, snap()));
    t("⑥続く空: since_ms は最初の空から（30ms 以上伸びた）", Number.isFinite(since0) && since1 >= since0 + 25, { since0, since1 });
  }
  // ⑦ 投げた番は控えを置かない（次の番で読み直す）＝数えない・答えは ""
  {
    __setReachCacheForTest(null);
    const f = fakeDb([{ throws: true }, { data: ROWS }]);
    const s0 = snap();
    const a = await loadReachNote(SCENE, "pre_viewing", { labels, db: f.db });
    t("⑦投げた: \"\" で数えない", a === "" && same(delta(s0, snap()), {}), { a, d: delta(s0, snap()) });
    const b = await loadReachNote(SCENE, "pre_viewing", { labels, db: f.db });
    t("⑦投げた次の番: 読み直して注記（今と同じ）", b === expected && f.calls() === 2, { calls: f.calls() });
  }
  // ⑧ 1行は本番（VERCEL）だけ・1分に1回まで
  {
    const warns: string[] = [];
    const realWarn = console.warn;
    console.warn = (...a: unknown[]) => { warns.push(a.map(String).join(" ")); };
    const realNow = Date.now;
    try {
      __setReachCacheForTest(null);
      await loadReachNote(SCENE, "pre_viewing", { labels, db: fakeDb([{ error: ERR }]).db });
      await loadReachNote(SCENE, "pre_viewing", { labels });
      t("⑧本番でない: 1行を出さない", warns.length === 0, warns);
      process.env.VERCEL = "1";
      __setReachCacheForTest(null);
      await loadReachNote(SCENE, "pre_viewing", { labels, db: fakeDb([{ error: ERR }]).db });
      t("⑧本番: 空の控えを置いた番で1行（控えのまま答える番が無くても出る）", warns.length === 1, warns);
      await loadReachNote(SCENE, "pre_viewing", { labels });
      await loadReachNote(SCENE, "pre_viewing", { labels });
      t("⑧本番: 空の控えの番が続いても1分に1行", warns.length === 1, warns);
      t("⑧1行の形", /^\[application-reach\] empty-cache-served err=\d+ empty=\d+ fill_err=\d+ fill_empty=\d+ kind=err since_ms=\d+ copy=[0-9a-z]{1,4}$/.test(warns[0] ?? ""), warns[0]);
      const base = realNow();
      Date.now = () => base + 61_000;
      await loadReachNote(SCENE, "pre_viewing", { labels });
      t("⑧1分の後: もう1行", warns.length === 2, warns);
      const f8 = fakeDb([{ data: ROWS }]);
      const s8 = snap();
      const a8 = await loadReachNote(SCENE, "pre_viewing", { labels, db: f8.db });
      t("⑧61秒は控えの中: 読み直さない・\"\"・err が1つ・1分の間は1行を出さない", f8.calls() === 0 && a8 === "" && same(delta(s8, snap()), { err: 1 }) && warns.length === 2, { calls: f8.calls(), warns });
      __setReachCacheForTest(null);
      const a = await loadReachNote(SCENE, "pre_viewing", { labels, db: fakeDb([{ data: ROWS }]).db });
      t("⑧行のある読みは1行を出さない・答えは今と同じ", warns.length === 2 && a === expected, { warns, a });
    } finally {
      Date.now = realNow;
      console.warn = realWarn;
      if (savedVercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = savedVercel;
    }
  }
  // ⑨ 源の文を行で読む: 口（brain-core）は labels だけ渡す（db を渡さない）・作り直しは cache = null のまま・空の控えの2か所に印
  {
    const src = readFileSync(join(__dirname, "..", "application-reach-server.ts"), "utf8").split(/\r?\n/);
    const core = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").split(/\r?\n/);
    t("⑨口: brain-core は loadReachNote に labels だけ（db を渡さない）", core.some((l) => /loadReachNote\(resolveReplyScene\(.*\{ labels: AIX_LABEL_JP \}\)/.test(l)) && !core.some((l) => /loadReachNote\(.*\bdb:/.test(l)));
    t("⑨作り直し: refreshReachStats は cache = null のまま", src.filter((l) => /^\s*cache = null;$/.test(l)).length === 1);
    t("⑨読めない道: 空の控えの後に markReachEmptyFill(\"err\") と return \"\"", src.some((l) => /if \(error\) \{ cache = \{ at: Date\.now\(\), rows: \[\], computedAt: null \}; markReachEmptyFill\("err"\); return ""; \}/.test(l)));
    t("⑨0行の道: markReachEmptyFill(rows.length ? null : \"empty\")", src.some((l) => /^\s*markReachEmptyFill\(rows\.length \? null : "empty"\);$/.test(l)));
    t("⑨控えのまま: } else noteReachEmptyServed();", src.some((l) => /^\s*\} else noteReachEmptyServed\(\);$/.test(l)));
  }

  console.log(`\n${pass} OK / ${fail} NG`);
  if (fail) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
