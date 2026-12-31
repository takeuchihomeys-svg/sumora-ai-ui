// app/lib/__tests__/cron-over-line-logged.test.ts — cron がお金の線で見送る道は、記録（cron_run_logs）を始めてから返す（台帳 #1888）
//   実行: npx tsx app/lib/__tests__/cron-over-line-logged.test.ts
//
// 2026-12-27 統括役（台帳 #1888 の止まりの型「見張りの誤った赤」・流れの点検 ⑧ の赤「止まっている 1（keep-warm 最後 12-27 12:50）」）:
//   本番の DB: keep-warm の cron_run_logs は 12/27 12:50 が最後。Vercel のログでは 12:50 の後も10分ごとに動き、込む時間（busy:true）だった。
//   12/27 の今月の使用（quality_daily の budget:month_sums）は Claude $190.06＝線を越え、本番の呼び出しは 12:50 を境に Claude 36回→2回
//   （OpenAI に回った・#1679 の決めどおり）。keep-warm は線を越えた時に overLineWarmSkipNow で見送るが、その return が startCronLog の前に
//   あったので、動いているのに記録が空になり、流れの点検が「止まっている」と赤にした（いつ線を越えるかは日の途中で変わる＝時刻の見方でも
//   既定オフの名簿でも扱えない）。同じ見送りを持つ brain-sweep は記録を始めた後で見送るので記録が残っていた。
//   ここでは app/api/cron/*/route.ts の入口（export の GET・POST）の中で、お金の線の見送り（…SkipNow(）を読む前に startCronLog があり、
//   その見送りの return の前に finishCronLog があることを確かめる。
//   ・disabled・not_busy・営業時間の見送りは前から決まった形（scripts/lib/stale-runs.ts の既定オフ・stall-detectors の同じ時刻の見方）なので見ない
//     → 2026-12-29 統括役（台帳 #2086・流れの点検 ⑧ の赤「keep-warm 最後 12-29 19:20」）: keep-warm の not_busy（busyNow）は見る。
//       込む時間は直近7日の書き手（Sonnet）の呼び出しの数で決まり、12/27 に書き手が OpenAI に替わってから日ごとに狭くなる
//       （12/28 は 20時台まで・12/29 は 19:20 まで）＝同じ時刻の見方では「止まった」に見えるので、見送りも記録の後にした
//   ・入口の外の関数（brain-sweep の温めの関数等）は、入口が記録を始めた後で呼ぶ形なので見ない
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

/** お金の線で見送るかを今読む関数（名前が …SkipNow で終わる物。12/27 は overLineWarmSkipNow だけ） */
const SKIP_CALL = /\b[A-Za-z]+SkipNow\(/;
/** 込まない時間で見送るかを今読む関数（keep-warm の busyNow・2026-12-29 から記録の後） */
const BUSY_CALL = /\bbusyNow\(/;

type Bad = { route: string; why: string };

/** 入口（export の GET・POST）の本文。無ければ空 */
function handlerBodies(src: string): string[] {
  const sf = ts.createSourceFile("route.ts", src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const out: string[] = [];
  const exported = (n: ts.Node) => !!(ts.canHaveModifiers(n) && ts.getModifiers(n)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st) && st.body && exported(st) && (st.name?.text === "GET" || st.name?.text === "POST")) out.push(st.body.getText(sf));
    if (ts.isVariableStatement(st) && exported(st)) {
      for (const d of st.declarationList.declarations) {
        if (!ts.isIdentifier(d.name) || (d.name.text !== "GET" && d.name.text !== "POST") || !d.initializer) continue;
        if (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer)) out.push(d.initializer.body.getText(sf));
      }
    }
  }
  return out;
}

/** 1つの route の違反（線の見送りの前に記録が始まっていない・見送りの return の前に記録を閉じない） */
function checkRoute(route: string, src: string, re: RegExp = SKIP_CALL): { usesSkip: boolean; bad: Bad[] } {
  const bad: Bad[] = [];
  let usesSkip = false;
  for (const body of handlerBodies(src)) {
    const m = re.exec(body);
    if (!m) continue;
    usesSkip = true;
    const skipAt = m.index;
    const startAt = body.indexOf("startCronLog(");
    if (startAt < 0 || startAt > skipAt) bad.push({ route, why: `${m[0]} を記録（startCronLog）の前に読んでいる＝見送ると cron_run_logs が空になる` });
    const retAt = body.indexOf("return ", skipAt);
    const seg = retAt < 0 ? body.slice(skipAt) : body.slice(skipAt, retAt);
    if (!seg.includes("finishCronLog(")) bad.push({ route, why: `${m[0]} の見送りの return の前に finishCronLog が無い＝記録が開いたまま・理由が残らない` });
  }
  return { usesSkip, bad };
}

let pass = 0, fail = 0;
function t(name: string, fn: () => void) {
  try { fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
function ok(c: unknown, msg: string) { if (!c) throw new Error(msg); }

const CRON_DIR = join(__dirname, "..", "..", "api", "cron");
const routes = readdirSync(CRON_DIR).filter((d) => existsSync(join(CRON_DIR, d, "route.ts"))).sort();

console.log("cron-over-line-logged: お金の線で見送る道は記録の後");
t(`app/api/cron の route.ts（${routes.length} 本）を読める`, () => ok(routes.length >= 10, `route.ts が ${routes.length} 本しか無い（場所が変わった？）`));

const users: string[] = [];
const allBad: Bad[] = [];
for (const r of routes) {
  const c = checkRoute(r, readFileSync(join(CRON_DIR, r, "route.ts"), "utf8"));
  if (c.usesSkip) users.push(r);
  allBad.push(...c.bad);
}
t("入口で線の見送りを読む route に keep-warm が入っている（空で通らない）", () => ok(users.includes("keep-warm"), `入口で …SkipNow を読む route: ${users.join("・") || "無し"}`));
t("入口で線の見送りを読む route は全部、記録を始めてから読み、見送る時は記録を閉じてから返す", () => {
  ok(allBad.length === 0, allBad.map((b) => `${b.route}: ${b.why}`).join("\n      ") + "\n      → const runLogId = await startCronLog(…) を先に置き、if (x.skip) { await finishCronLog(runLogId, true, { reason, why }); return … } にする");
});
console.log(`    （入口で線の見送りを読む route: ${users.join("・")}）`);

// 2026-12-29 統括役（台帳 #2086）: keep-warm の込まない時間の見送り（busyNow → not_busy）も記録の後（12/27 は見ないとしていた）
const kw = checkRoute("keep-warm", readFileSync(join(CRON_DIR, "keep-warm", "route.ts"), "utf8"), BUSY_CALL);
t("keep-warm の入口で込まない時間の見送り（busyNow）を読んでいる（空で通らない）", () => ok(kw.usesSkip, "keep-warm の入口に busyNow( が無い（名前か場所が変わった？）"));
t("keep-warm の込まない時間の見送りも、記録を始めてから読み、見送る時は記録を閉じてから返す", () => {
  ok(kw.bad.length === 0, kw.bad.map((b) => `${b.route}: ${b.why}`).join("\n      ") + "\n      → const runLogId = await startCronLog(\"keep-warm\") を busyNow の前に置き、if (!busy.busy) { await finishCronLog(runLogId, true, { reason: \"not_busy\" }); return … } にする");
});

// ── 自己点検（止めるべき形を止める・正しい形を通す） ──
const OLD = `export async function GET(req: NextRequest) { const nowMs = 1;
  const ol = await overLineWarmSkipNow(supabase, nowMs).catch(() => ({ skip: false, why: "error" }));
  if (ol.skip) return NextResponse.json({ ok: true, reason: "over_line_openai" });
  const runLogId = await startCronLog("keep-warm"); return NextResponse.json({ ok: true }); }`;
const NEW = `export async function GET(req: NextRequest) { const nowMs = 1;
  const runLogId = await startCronLog("keep-warm");
  const ol = await overLineWarmSkipNow(supabase, nowMs).catch(() => ({ skip: false, why: "error" }));
  if (ol.skip) { await finishCronLog(runLogId, true, { reason: "over_line_openai", why: ol.why }); return NextResponse.json({ ok: true }); }
  return NextResponse.json({ ok: true }); }`;
t("自己点検: 12/27 に赤を出した形（記録の前に見送って返す）は2つとも止める", () => {
  const c = checkRoute("old", OLD);
  ok(c.usesSkip && c.bad.length === 2, `違反 ${c.bad.length}（2 のはず）: ${c.bad.map((b) => b.why).join("／")}`);
});
t("自己点検: 直した形（記録を始めてから読み、閉じてから返す）は通す", () => {
  const c = checkRoute("new", NEW);
  ok(c.usesSkip && c.bad.length === 0, `違反 ${c.bad.length}: ${c.bad.map((b) => b.why).join("／")}`);
});
t("自己点検: 記録は始めたが見送りで閉じない形は止める", () => {
  const src = NEW.replace(`{ await finishCronLog(runLogId, true, { reason: "over_line_openai", why: ol.why }); return NextResponse.json({ ok: true }); }`, `return NextResponse.json({ ok: true });`);
  ok(src !== NEW, "置き換えが効いていない");
  const c = checkRoute("nofinish", src);
  ok(c.bad.length === 1 && /finishCronLog/.test(c.bad[0].why), `違反 ${c.bad.length}: ${c.bad.map((b) => b.why).join("／")}`);
});
t("自己点検: 入口の外の関数で読む形（brain-sweep の温め）は見ない・export const GET の矢印の形も読む", () => {
  const helper = `async function warm() { const ol = await overLineWarmSkipNow(supabase, 1); if (ol.skip) return { warmed: false }; return { warmed: true }; }
export async function GET(req: NextRequest) { const runLogId = await startCronLog("brain-sweep"); await warm(); await finishCronLog(runLogId, true, {}); return NextResponse.json({ ok: true }); }`;
  ok(!checkRoute("helper", helper).usesSkip, "入口の外の関数を入口の中と読んだ");
  const arrow = `export const GET = async (req: NextRequest) => { const ol = await overLineWarmSkipNow(supabase, 1); if (ol.skip) return NextResponse.json({}); return NextResponse.json({}); };`;
  const c = checkRoute("arrow", arrow);
  ok(c.usesSkip && c.bad.length === 2, `矢印の入口: 違反 ${c.bad.length}（2 のはず）`);
});

t("自己点検: 込まない時間の見送りを記録の前に返す形（12/29 の前の keep-warm の形）は2つとも止める", () => {
  const before = `export async function GET(req: NextRequest) { const nowMs = 1;
  if (busyOn) { const busy = await busyNow(nowMs); if (!busy.busy) return NextResponse.json({ ok: true, reason: "not_busy" }); }
  const runLogId = await startCronLog("keep-warm"); return NextResponse.json({ ok: true }); }`;
  const c = checkRoute("before", before, BUSY_CALL);
  ok(c.usesSkip && c.bad.length === 2, `違反 ${c.bad.length}（2 のはず）: ${c.bad.map((b) => b.why).join("／")}`);
});
t("自己点検: 込まない時間の見送りを記録の後に閉じて返す形は通す", () => {
  const after = `export async function GET(req: NextRequest) { const nowMs = 1;
  const runLogId = await startCronLog("keep-warm");
  if (busyOn) { const busy = await busyNow(nowMs); if (!busy.busy) { await finishCronLog(runLogId, true, { reason: "not_busy" }); return NextResponse.json({ ok: true }); } }
  return NextResponse.json({ ok: true }); }`;
  const c = checkRoute("after", after, BUSY_CALL);
  ok(c.usesSkip && c.bad.length === 0, `違反 ${c.bad.length}: ${c.bad.map((b) => b.why).join("／")}`);
});

console.log(`cron-over-line-logged: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
