// npx tsx app/lib/__tests__/rollout-cold-empty-served.test.ts
// 2026-12-25 作業員W2（台帳 #1487 の続き・記録だけ・答えは変えない）: 2回とも落ちた冷えた写しの空の控えで番の読みが答えた回数を数える
//   ① 印は readFailed の冷えた道だけで置き、読めたら消す（鍵が無い時の空・本当に空の表・温まった写しの落ちは印を置かない）
//   ② 番の入口（loadOverridesSafe）・stageOnNow・入れ物の外（noCtxTable）が空の控えで答えた時だけ数える（行のある表・本当に空の表は数えない）
//   ③ 答えは今と同じ（空＝env だけ・fellBack の印も今と同じ）④ 本番だけ・1分に1回まで1行 ⑤ 口に呼び出しがある（源の文を行で読む）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  __setRolloutTableReadForTest, __setRolloutCacheForTest, loadRolloutOverrides, stageOnNow, stageOn, lastKnownOverrides,
  rolloutColdEmptyNow, noteColdEmptyServed, coldEmptyServedLine, rolloutColdEmptyServedCounts, rolloutReadErrorCounts, COLD_RETRY_MS,
  type RolloutOverride,
} from "../rollout";
import { loadOverridesSafe, stagedOn, STAGED_SWITCHES } from "../switch-stage";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, detail?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, detail ?? ""); } };
const ROWS = [{ switch_name: "X_TABLE_ALL", stage: "all" }];
const FETCH_FAILED = { message: "TypeError: fetch failed" };
type Step = { data?: unknown; error?: { message?: string } | null };
function reader(steps: Step[]) {
  let calls = 0;
  const read = async () => { const s = steps[Math.min(calls, steps.length - 1)]; calls++; return { data: s.data ?? null, error: s.error ?? null }; };
  return { read, calls: () => calls };
}
const delta = (a: { ctx: number; now: number; noctx: number }, b: { ctx: number; now: number; noctx: number }) => ({ ctx: b.ctx - a.ctx, now: b.now - a.now, noctx: b.noctx - a.noctx });
/** 2回とも fetch failed で落とし、冷えた写しの空の控えにする（本物の 150ms の待ち） */
async function coldEmpty(nowMs = Date.now()): Promise<RolloutOverride[]> {
  __setRolloutCacheForTest(null);
  __setRolloutTableReadForTest(reader([{ error: FETCH_FAILED }]).read);
  return loadRolloutOverrides(nowMs);
}
const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));

(async () => {
  delete process.env.ROLLOUT_STALE_OK;
  delete process.env.VERCEL;
  delete process.env.SWITCH_NO_CTX_TABLE;
  const realWarn = console.warn;
  const warned: string[] = [];
  console.warn = (...a: unknown[]) => { warned.push(a.map(String).join(" ")); };
  try {
    // ── ① 印 ──
    __setRolloutCacheForTest(null);
    t("① 控えが無い時は印なし", !rolloutColdEmptyNow());
    {
      const cold0 = rolloutReadErrorCounts().cold_error;
      const rows = await coldEmpty();
      t("① 2回とも落ちた冷えた写し: 空の表（今と同じ）・印あり・cold_error +1", rows.length === 0 && rolloutColdEmptyNow() && rolloutReadErrorCounts().cold_error === cold0 + 1, { rows, cold: rolloutColdEmptyNow() });
    }
    {
      const now = Date.now();
      await coldEmpty(now);
      const r = reader([{ data: ROWS }]); __setRolloutTableReadForTest(r.read);
      const rows = await loadRolloutOverrides(now + COLD_RETRY_MS + 1000); // 5秒の後の読み直しで読めた
      t("① 読めたら印を消す（表の段が効く）", rows.length === 1 && !rolloutColdEmptyNow() && r.calls() === 1, { rows, calls: r.calls() });
    }
    {
      __setRolloutCacheForTest(null);
      __setRolloutTableReadForTest(reader([{ data: [] }]).read);
      const rows = await loadRolloutOverrides();
      t("① 本当に空の表（読めて0行）は印を置かない", rows.length === 0 && !rolloutColdEmptyNow());
    }
    {
      const now = Date.now();
      await coldEmpty(now);
      __setRolloutTableReadForTest(reader([{ data: [] }]).read);
      const rows = await loadRolloutOverrides(now + COLD_RETRY_MS + 1000);
      t("① 空の控えの後に読めた表が本当に空（0行）なら印を消す（空の控えと数えない）", rows.length === 0 && !rolloutColdEmptyNow(), { rows });
    }
    {
      const now = Date.now();
      __setRolloutCacheForTest({ at: now - 61_000, rows: ROWS as never });
      __setRolloutTableReadForTest(reader([{ error: FETCH_FAILED }]).read);
      const rows = await loadRolloutOverrides(now);
      t("① 温まった写しの落ち（前の行あり）は印を置かない（前の行で答える＝今と同じ）", rows.length === 1 && !rolloutColdEmptyNow(), { rows });
    }
    {
      __setRolloutCacheForTest(null);
      __setRolloutTableReadForTest(null);
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
      delete process.env.NEXT_PUBLIC_SUPABASE_URL; delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      const rows = await loadRolloutOverrides();
      t("① 鍵が無い時の空（env だけ）は印を置かない", rows.length === 0 && !rolloutColdEmptyNow());
      if (url !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = url;
      if (key !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = key;
    }

    // ── ② 数える所・数えない所（部品） ──
    {
      await coldEmpty();
      const c0 = rolloutColdEmptyServedCounts();
      noteColdEmptyServed("ctx", []); noteColdEmptyServed("now", []); noteColdEmptyServed("noctx", []);
      noteColdEmptyServed("ctx", ROWS); noteColdEmptyServed("ctx", null); noteColdEmptyServed("now", undefined);
      const d = delta(c0, rolloutColdEmptyServedCounts());
      t("② 空の控えの時の空の表だけ数える（行のある表・null は数えない）", d.ctx === 1 && d.now === 1 && d.noctx === 1, d);
      __setRolloutCacheForTest({ at: Date.now(), rows: ROWS as never });
      const c1 = rolloutColdEmptyServedCounts();
      noteColdEmptyServed("ctx", []);
      t("② 印が無い時は空の表でも数えない", JSON.stringify(delta(c1, rolloutColdEmptyServedCounts())) === JSON.stringify({ ctx: 0, now: 0, noctx: 0 }));
    }

    // ── ② ③ 番の入口（loadOverridesSafe）: 答えは今と同じ ──
    {
      await coldEmpty();
      const c0 = rolloutColdEmptyServedCounts();
      const got = await loadOverridesSafe(() => loadRolloutOverrides(), 300, () => null, () => false);
      const d = delta(c0, rolloutColdEmptyServedCounts());
      t("②③ 番の入口: 5秒の控えの空で答える（rows 0・fellBack false＝今と同じ）・ctx +1", got.rows.length === 0 && got.fellBack === false && d.ctx === 1 && d.now === 0, { got, d });
    }
    {
      await coldEmpty();
      const c0 = rolloutColdEmptyServedCounts();
      const got = await loadOverridesSafe(() => Promise.reject(new Error("boom")), 300, () => null, () => false);
      const d = delta(c0, rolloutColdEmptyServedCounts());
      t("②③ 番の入口の倒れ（読みの失敗）: 空で答える（fellBack true＝今と同じ）・ctx +1", got.rows.length === 0 && got.fellBack === true && d.ctx === 1, { got, d });
    }
    {
      // STALE_OK: 5秒の後も、前に読めた行（＝空の控え・5分）をすぐ返して裏で読み直す＝その番も空で答える
      process.env.ROLLOUT_STALE_OK = "on";
      const now = Date.now();
      await coldEmpty(now);
      const c0 = rolloutColdEmptyServedCounts();
      const t0 = Date.now();
      const got = await loadOverridesSafe(() => loadRolloutOverrides(now + COLD_RETRY_MS + 1000), 300, () => lastKnownOverrides(), () => false);
      const ms = Date.now() - t0;
      const d = delta(c0, rolloutColdEmptyServedCounts());
      t("②③ STALE_OK: 5秒の後も前の行（空の控え）をすぐ返す（待たない＝今と同じ）・ctx +1", got.rows.length === 0 && got.fellBack === false && ms < 100 && (lastKnownOverrides()?.length ?? -1) === 0 && d.ctx === 1, { got, d, ms });
      await sleep(400); // 裏の読み直し（落ちる読み）を終わらせてから次へ
      delete process.env.ROLLOUT_STALE_OK;
    }
    {
      __setRolloutCacheForTest({ at: Date.now(), rows: ROWS as never });
      const c0 = rolloutColdEmptyServedCounts();
      const got = await loadOverridesSafe(() => loadRolloutOverrides(), 300, () => null, () => false);
      t("②③ 表が読めている写しは数えない（表の行で答える）", got.rows.length === 1 && JSON.stringify(delta(c0, rolloutColdEmptyServedCounts())) === JSON.stringify({ ctx: 0, now: 0, noctx: 0 }));
    }

    // ── ② ③ stageOnNow・入れ物の外 ──
    {
      await coldEmpty();
      const c0 = rolloutColdEmptyServedCounts();
      const on = await stageOnNow("X_TABLE_ALL", null);
      const d = delta(c0, rolloutColdEmptyServedCounts());
      t("②③ stageOnNow: 空の控えで env だけ（off＝今と同じ）・now +1", on === false && d.now === 1 && d.ctx === 0, { on, d });
      process.env.X_TABLE_ALL = "on";
      t("③ stageOnNow: env の on は今と同じく on", (await stageOnNow("X_TABLE_ALL", null)) === true);
      delete process.env.X_TABLE_ALL;
    }
    {
      const A = STAGED_SWITCHES.find((s) => s.defaultStage.kind === "off" && !s.loadTimeOnly)!.name;
      await coldEmpty();
      const c0 = rolloutColdEmptyServedCounts();
      const on = stagedOn(A, {});
      const d = delta(c0, rolloutColdEmptyServedCounts());
      t("②③ 入れ物の外: 空の控えで env だけ（既定 off は off＝今と同じ）・noctx +1", on === false && d.noctx === 1, { on, d });
      __setRolloutCacheForTest(null);
      __setRolloutTableReadForTest(reader([{ data: ROWS }]).read); // 控え無しの時の裏の温めは読める読みにして、次の試験に残さない
      const c1 = rolloutColdEmptyServedCounts();
      stagedOn(A, {});
      t("② 入れ物の外: 表を一度も読んでいない写し（控え無し）は数えない", delta(c1, rolloutColdEmptyServedCounts()).noctx === 0);
      await sleep(50);
    }

    // ── ④ 1行 ──
    {
      await coldEmpty();
      const line = coldEmptyServedLine();
      t("④ 1行の形（ctx・now・noctx・since_ms・copy）", /^\[switch-stage:no-ctx\] cold-empty-served ctx=\d+ now=\d+ noctx=\d+ since_ms=\d+ copy=[0-9a-z]{1,4}$/.test(line), line);
      __setRolloutCacheForTest(null);
      t("④ 印が無い時の since_ms は none", /since_ms=none /.test(coldEmptyServedLine()));
      await coldEmpty();
      warned.length = 0;
      noteColdEmptyServed("ctx", []);
      t("④ 本番でない時（VERCEL 無し）は出さない", !warned.some((w) => w.includes("cold-empty-served")));
      process.env.VERCEL = "1";
      noteColdEmptyServed("ctx", []); noteColdEmptyServed("now", []);
      const n = warned.filter((w) => w.includes("cold-empty-served")).length;
      t("④ 本番は1分に1回まで（2回数えて1行）", n === 1, warned.filter((w) => w.includes("cold-empty-served")));
      delete process.env.VERCEL;
    }

    // ── ⑤ 口に呼び出しがある（源の文を行で読む） ──
    {
      const ss = readFileSync(join(__dirname, "..", "switch-stage.ts"), "utf8").split(/\r?\n/);
      const ro = readFileSync(join(__dirname, "..", "rollout.ts"), "utf8").split(/\r?\n/);
      const importLine = ss.find((l) => l.startsWith("import {") && l.includes('from "./rollout"')) ?? "";
      t("⑤ switch-stage が noteColdEmptyServed を読み込む", importLine.includes("noteColdEmptyServed"), importLine);
      const safeStart = ss.findIndex((l) => l.startsWith("export async function loadOverridesSafe("));
      const safeEnd = ss.findIndex((l, i) => i > safeStart && l === "}");
      const safeBody = ss.slice(safeStart, safeEnd + 1).join("\n");
      t("⑤ 番の入口の2か所（読めた時・倒れた時）で数える", (safeBody.match(/noteColdEmptyServed\("ctx"/g) ?? []).length === 2, safeStart);
      const noCtxStart = ss.findIndex((l) => l.startsWith("function noCtxTable("));
      const noCtxBody = ss.slice(noCtxStart, ss.findIndex((l, i) => i > noCtxStart && l === "}") + 1).join("\n");
      t("⑤ 入れ物の外の読みで数える", noCtxBody.includes('noteColdEmptyServed("noctx"'), noCtxStart);
      const nowStart = ro.findIndex((l) => l.startsWith("export async function stageOnNow("));
      const nowBody = ro.slice(nowStart, ro.findIndex((l, i) => i > nowStart && l === "}") + 1).join("\n");
      t("⑤ stageOnNow で数える（影の上書きの行の時は数えない）", nowBody.includes('if (!sh) noteColdEmptyServed("now", rows)'), nowStart);
      const failStart = ro.findIndex((l) => l.startsWith("function readFailed("));
      t("⑤ 印は readFailed の冷えた道で置く", (ro[failStart + 1] ?? "").includes("cold_error++") && (ro[failStart + 1] ?? "").includes("coldEmptySince = Date.now()"), ro[failStart + 1]);
      t("③ 答えの式は今と同じ（stageOn に渡す表は読んだ行のまま）", nowBody.includes("return stageOn(name, conversationId, process.env, rows, defaultStage);") && stageOn("X_TABLE_ALL", null, {}, []) === false);
    }
  } finally {
    console.warn = realWarn;
    __setRolloutTableReadForTest(null);
    __setRolloutCacheForTest(null);
  }
  console.log(`rollout-cold-empty-served: ${pass} OK / ${fail} NG`);
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
