/**
 * 1,000行切れの関所の試験（2026-12-24 作業員W1・KB 4dfe36db）
 *   npx tsx scripts/lib/__tests__/supabase-limit-guard.test.ts
 * ① 見つけ方（数の字・名・既定・複数行・コメントと文字は数えない・.range の数の字）
 * ② 名簿との比べ（名簿の外・数が増えた→落とす／減ったのに名簿を下げていない→落とす（12/24 統括役）・--tighten の後は通る・下げる時は上げない）
 * ③ 今の倉庫が名簿を超えていない（新しく .limit(1000超) を書いたらここで落ちる）
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { findOverLimitReads, ratchetOf, guardVerdictOf, tightenAllow, countByKey, scanRepo, chainRootOf, skeletonOf, type AllowList } from "../supabase-limit-scan";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, info = "") => { if (ok) pass++; else { fail++; console.log(`✗ ${name}${info ? ` ${info}` : ""}`); } };
const sites = (src: string) => findOverLimitReads(src, "x.ts");
const one = (src: string) => { const s = sites(src); return s.length === 1 ? s[0] : null; };

// ① 見つけ方
{
  const s = one(`const { data } = await sb.from("work_items").select("id").limit(5000);`);
  t("1行の .limit(5000) を表つきで見つける", s?.table === "work_items" && s.n === 5000 && s.line === 1, JSON.stringify(s));
  t(".limit(1000) は数えない（ちょうど上限）", sites(`await sb.from("a").select("id").limit(1000);`).length === 0);
  t(".limit(20) は数えない", sites(`await sb.from("a").select("id").limit(20);`).length === 0);
  t("数の区切り 20_000 も読む", one(`await sb.from("a").select("id").limit(20_000);`)?.n === 20000);
  const multi = one([`const { data } = await sb`, `  .from("work_item_events")`, `  .select("item_id,at")`, `  .in("item_id", ids)`, `  .limit(10000);`].join("\r\n"));
  t("複数行の鎖（CRLF）も読む・行は .limit の行", multi?.table === "work_item_events" && multi.line === 5, JSON.stringify(multi));
  t("コメントの .limit(5000) は数えない", sites(`// .limit(5000) は 1,000行で切れる\n/* sb.from("a").select().limit(3000) */\nconst x = 1;`).length === 0);
  t("文字の中の .limit(5000) は数えない", sites(`const s = "sb.from('a').select().limit(5000)"; const u = \`…\${n}… .limit(3000)\`;`).length === 0);
  t("正規表現の中の // で読み違えない", one(`const re = /\\/\\/.limit\\(5000\\)/g;\nconst r = await sb.from("b").select("id").limit(2000);`)?.table === "b");
  t("名の数（const LIMIT = 3000）", one(`const LIMIT = 3000;\nawait sb.from("c").select("id").limit(LIMIT);`)?.n === 3000);
  t("名の既定（Number(arg(\"max\", \"2000\")) || 2000）", one(`const max = Number(arg("max", "2000")) || 2000;\nawait sb.from("c").select("id").limit(max);`)?.n === 2000);
  t("Math.min の上限（Math.min(…, 5000)）", one(`const lim = Math.min(Number(q.get("n") ?? 200), 5000);\nawait sb.from("c").select("id").limit(lim);`)?.n === 5000);
  t("?? の既定（opts.limit ?? 5000）", one(`await sb.from("d").select("id").limit(opts.limit ?? 5000);`)?.n === 5000);
  t("三項の大きい方（a ? 2000 : 500）", one(`await sb.from("d").select("id").limit(a ? 2000 : 500);`)?.n === 2000);
  t("計算（N * 3）は読まない", sites(`const N = 2000;\nawait sb.from("d").select("id").limit(N * 3);`).length === 0);
  t("小さい名（const n = 200）は数えない", sites(`const n = 200;\nawait sb.from("d").select("id").limit(n);`).length === 0);
  const r = one(`await sb.from("e").select("id").range(0, 2999);`);
  t(".range(0, 2999) は 3000行＝数える", r?.kind === "range" && r.n === 3000 && r.table === "e", JSON.stringify(r));
  t(".range(0, 999) と .range(a, b) は数えない", sites(`await sb.from("e").select("id").range(0, 999);\nawait sb.from("e").select("id").order("id").range(a, b);`).length === 0);
  const v = one([`let q = sb.from("owner_pointers").select("id").neq("state", "closed");`, `if (x) q = q.eq("id", x);`, `const { data } = await q.limit(3000);`].join("\n"));
  t("let q = sb.from(..) の後の q.limit(3000) は宣言から表を読む", v?.table === "owner_pointers" && v.line === 3, JSON.stringify(v));
  const p = sites([`const q = () => sb.from("quality_daily").select("day");`, `const [a, b] = await Promise.all([`, `  q().like("metric", "x").limit(50),`, `  q().like("metric", "y").limit(3000),`, `]);`].join("\n"));
  t("q().limit(3000) は q の宣言から表・50 は数えない", p.length === 1 && p[0].table === "quality_daily" && p[0].line === 4, JSON.stringify(p));
  const arr = sites(`await Promise.all([sb.from("a").select("id").limit(10), sb.from("b").select("id").limit(5000)]);`);
  t("同じ行の2つ目の鎖は近い方の .from", arr.length === 1 && arr[0].table === "b");
  t("表が名（.from(table)）なら ?table", one(`await sb.from(table).select("id").limit(5000);`)?.table === "?table");
  t("鎖の根の名（base.not(..).limit）", chainRootOf(skeletonOf(`base.not("a", "is", null).limit(3000)`).skel, `base.not("a", "is", null)`.length) === "base");
  t("骨は長さと改行を保つ", (() => { const src = `a // x\r\n"b;c" /* d\n e */ f`; const k = skeletonOf(src); return k.skel.length === src.length && k.code.length === src.length && k.skel.split("\n").length === src.split("\n").length; })());
}

// ② 名簿との比べ（壊して落ちる）
{
  const base = sites(`await sb.from("a").select("id").limit(5000);\nawait sb.from("a").select("id").limit(3000);\nawait sb.from("b").select("id").limit(2000);`).map((s) => ({ ...s, file: "f.ts" }));
  const allow: AllowList = countByKey(base);
  t("名簿どおり＝増えた0・減った0", ratchetOf(base, allow).grew.length === 0 && ratchetOf(base, allow).shrank.length === 0);
  const added = [...base, { file: "f.ts", line: 9, table: "b", n: 5000, kind: "limit" as const }];
  const g1 = ratchetOf(added, allow).grew;
  t("同じファイル・同じ表で1つ増えた→落とす", g1.length === 1 && g1[0].key === "f.ts|b" && g1[0].allowed === 1 && g1[0].actual === 2);
  const g2 = ratchetOf([...base, { file: "new.ts", line: 3, table: "work_items", n: 5000, kind: "limit" as const }], allow).grew;
  t("名簿の外のファイルで新しく書いた→落とす（行の番号も出す）", g2.length === 1 && g2[0].key === "new.ts|work_items" && g2[0].allowed === 0 && g2[0].lines[0] === 3);
  const g3 = ratchetOf([...base, { file: "f.ts", line: 9, table: "c", n: 5000, kind: "limit" as const }], allow).grew;
  t("同じファイルでも別の表なら名簿の外→落とす", g3.length === 1 && g3[0].key === "f.ts|c");
  const fewer = base.filter((s) => s.n !== 3000);
  const r = ratchetOf(fewer, allow);
  t("減ったのを数える（f.ts|a 2→1）", r.grew.length === 0 && r.shrank.length === 1 && r.shrank[0].key === "f.ts|a" && r.shrank[0].actual === 1);
  const vf = guardVerdictOf(fewer, allow);
  t("減ったのに名簿を下げていない→落とす（--tighten と出す）", !vf.ok && vf.shrank === 1 && vf.lines.some((l) => l.includes("f.ts|a") && l.includes("--tighten")), JSON.stringify(vf));
  const tight = tightenAllow(fewer, allow);
  t("--tighten の後は通る", guardVerdictOf(fewer, tight).ok);
  t("下げた後に同じ所へ書き戻す→落とす", (() => { const v = guardVerdictOf(base, tight); return !v.ok && v.grew === 1 && v.lines[0].includes("f.ts|a"); })());
  t("名簿どおり→通す", guardVerdictOf(base, allow).ok && guardVerdictOf(base, allow).lines.length === 0);
  t("増えた→落とす（guardVerdictOf）", !guardVerdictOf(added, allow).ok);
  t("下げる: 減った所だけ下げる", tight["f.ts|a"] === 1 && tight["f.ts|b"] === 1);
  t("下げる: 増えた所は上げない・名簿の外は足さない", (() => { const x = tightenAllow(added.concat([{ file: "new.ts", line: 1, table: "z", n: 5000, kind: "limit" }]), allow); return x["f.ts|b"] === 1 && !("new.ts|z" in x); })());
  t("下げる: 0 になった行は名簿から消す", !("f.ts|b" in tightenAllow(base.filter((s) => s.table !== "b"), allow)));
}

// ③ 今の倉庫と名簿
{
  const ROOT = join(__dirname, "..", "..", "..");
  const allow = (JSON.parse(readFileSync(join(__dirname, "..", "supabase-limit-allow.json"), "utf8")) as { sites: AllowList }).sites;
  const now = scanRepo(ROOT);
  const v = guardVerdictOf(now, allow);
  t("今の倉庫は名簿どおり（増えた＝.range に直す／減った＝--tighten で名簿を下げる）", v.ok, v.lines.slice(0, 10).join("\n  "));
  // 名簿から1行消す＝その場所は名簿の外になる（落ちる）
  const k = Object.keys(allow)[0];
  const cut = { ...allow }; delete cut[k];
  t("名簿から1行消すと落ちる（壊して落ちる）", ratchetOf(now, cut).grew.some((g) => g.key === k));
  // 関所の自分のファイルは数えない（コメントと正規表現の中だけ）
  for (const f of ["scripts/lib/supabase-limit-scan.ts", "scripts/supabase-limit-guard.ts", "scripts/lib/fetch-all-rows.ts", "app/lib/read-all-rows.ts"]) {
    t(`${f} は 0か所（説明のコメントを数えない）`, findOverLimitReads(readFileSync(join(ROOT, f), "utf8"), f).length === 0);
  }
  // 12/24 に直した見張りの読み（台帳）は名簿に無い
  for (const f of ["scripts/lib/system-check.ts", "scripts/lib/brain-reach.ts", "scripts/lib/auto-forecast.ts", "scripts/lib/found-gap-ledger.ts", "scripts/lib/ledger-lag-load.ts", "scripts/lib/metric-map-server.ts", "app/lib/owner-pointers-server.ts"]) {
    t(`${f} の台帳の読みは名簿に無い`, !Object.keys(allow).some((x) => x.startsWith(`${f}|work_item`)) && !now.some((s) => s.file === f && s.table.startsWith("work_item")));
  }
}

console.log(`supabase-limit-guard: ${pass} ok / ${fail} NG`);
if (fail) process.exit(1);
