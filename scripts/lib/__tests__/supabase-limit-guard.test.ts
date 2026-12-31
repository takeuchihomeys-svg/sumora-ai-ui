/**
 * 1,000行切れの関所の試験（2026-12-24 作業員W1・KB 4dfe36db）
 *   npx tsx scripts/lib/__tests__/supabase-limit-guard.test.ts
 * ① 見つけ方（数の字・名・既定・複数行・コメントと文字は数えない・.range の数の字）
 * ② 名簿との比べ（名簿の外・数が増えた→落とす／減ったのに名簿を下げていない→落とす（12/24 統括役）・--tighten の後は通る・下げる時は上げない）
 * ③ 今の倉庫が名簿を超えていない（新しく .limit(1000超) を書いたらここで落ちる）
 * ④ 頁なし（12/24 統括役「関所を正本に」・大きな10表の limit も range も無い select）: コメント・文字・定数・分けた書き方・括弧の外の .range・名簿の鍵
 * ⑤ 1000ちょうど（2026-12-25 W2・統括役の決め「.limit(1000) ちょうども数える」）: 種類 limit1000・鍵「ファイル|表|1000ちょうど」・1000超と打ち消さない・今の倉庫の数と名簿が同じ
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { findOverLimitReads, findNoLimitReads, ratchetOf, guardVerdictOf, tightenAllow, countByKey, scanRepo, chainRootOf, skeletonOf, siteKeyOf, readAllowList, kindCountsOf, limitGuardCheck, NOLIMIT_KEY, NOLIMIT_TABLES, LIMIT1000_KEY, type AllowList, type LimitSite } from "../supabase-limit-scan";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, info = "") => { if (ok) pass++; else { fail++; console.log(`✗ ${name}${info ? ` ${info}` : ""}`); } };
const sites = (src: string) => findOverLimitReads(src, "x.ts");
const one = (src: string) => { const s = sites(src); return s.length === 1 ? s[0] : null; };

// ① 見つけ方
{
  const s = one(`const { data } = await sb.from("work_items").select("id").limit(5000);`);
  t("1行の .limit(5000) を表つきで見つける", s?.table === "work_items" && s.n === 5000 && s.line === 1, JSON.stringify(s));
  // 2026-12-25 W2（統括役の決め）: .limit(1000) ちょうどは1000超ではなく「1000ちょうど」の種類で数える（前は数えなかった）
  const at = one(`await sb.from("a").select("id").limit(1000);`);
  t(".limit(1000) は1000ちょうどの種類（1000超ではない）", at?.kind === "limit1000" && at.n === 1000 && at.table === "a", JSON.stringify(at));
  t(".limit(999) は数えない", sites(`await sb.from("a").select("id").limit(999);`).length === 0);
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

// ④ 頁なし（findNoLimitReads）
{
  const nl = (src: string) => findNoLimitReads(src, "x.ts");
  const a = nl(`const { data } = await sb.from("messages").select("id").gte("created_at", since);`);
  t("頁なし: limit も range も無い select を表つきで見つける", a.length === 1 && a[0].table === "messages" && a[0].kind === "nolimit" && a[0].line === 1, JSON.stringify(a));
  for (const [name, src] of [
    [".limit(50)", `await sb.from("messages").select("id").limit(50);`],
    [".range(0, 999)", `await sb.from("messages").select("id").range(0, 999);`],
    [".single()", `await sb.from("conversations").select("id").eq("line_user_id", u).single();`],
    [".maybeSingle()", `await sb.from("conversations").select("id").eq("x", u).maybeSingle();`],
    ["head: true", `await sb.from("messages").select("id", { count: "exact", head: true }).gte("t", x);`],
    ['.eq("conversation_id")', `await sb.from("messages").select("id").eq("conversation_id", c);`],
    ['.in("id")', `await sb.from("conversations").select("id").in("id", ids);`],
  ] as const) t(`頁なし: ${name} は頁あり`, nl(src).length === 0, JSON.stringify(nl(src)));
  t("頁なし: 大きな10表の外は数えない（まずは10表）", nl(`await sb.from("work_items").select("id");`).length === 0 && NOLIMIT_TABLES.length === 10);
  t("頁なし: 書き込み（insert/update/upsert/delete の後の select）は数えない", nl(`await sb.from("messages").insert(row).select("id");
await sb.from("messages").update({ a: 1 }).eq("x", 1).select("id");
await sb.from("messages").delete().eq("x", 1);`).length === 0);
  t("頁なし: コメントの中の読みは数えない", nl(`// await sb.from("messages").select("id")
/* sb.from("conversations").select("*") */
const x = 1;`).length === 0);
  t("頁なし: 文字の中の読みは数えない", nl(`const s = "sb.from('messages').select('id')"; const u = \`\${a} sb.from("messages").select("id")\`;`).length === 0);
  t("頁なし: コメントの .limit(5000) は頁にならない（数える）", nl(`await sb.from("messages").select("id").gte("a", b) /* 前は .limit(5000) */;`).length === 1);
  const fixed = `const { data } = await fetchAllRowsResult((f, t) => sb.from("line_watch_turns").select("x").gte("a", b).order("id").range(f, t) /* 2026-11-29: 前は .limit(5000) */);`;
  t("頁なし: 直した読みのコメント（前は .limit(5000)）は頁なしにも1000超にも数えない（hazard (b) の誤り4か所の形）", nl(fixed).length === 0 && findOverLimitReads(fixed, "x.ts").length === 0);
  t("頁なし: 定数の小さい limit（const N = 500）は頁あり", nl(`const N = 500;
await sb.from("messages").select("id").limit(N);`).length === 0);
  const big = `const N = 5000;
await sb.from("messages").select("id").limit(N);`;
  t("頁なし: 定数の大きい limit（5000）は1000超の方だけ（二重に数えない）", nl(big).length === 0 && findOverLimitReads(big, "x.ts").length === 1);
  t("分けた書き方: let q = …; q = q.eq(..); await q.range(..) は頁あり", nl(`let q = sb.from("messages").select("id");
if (a) q = q.eq("x", 1);
const { data } = await q.range(0, 999);`).length === 0);
  const deferredNo = nl(`let q = sb.from("messages").select("id");
if (a) q = q.eq("x", 1);
const { data } = await q;`);
  t("分けた書き方: 後で頁を付けずに await q は頁なし（行は .from の行）", deferredNo.length === 1 && deferredNo[0].line === 1, JSON.stringify(deferredNo));
  t("分けた書き方: const base = () => sb.from(..) と base().range(f, t) は頁あり", nl(`const base = () => sb.from("messages").select("id");
const rows = await fetchAllRows((f, t) => base().range(f, t));`).length === 0);
  t("分けた書き方: readRowsUpTo の (p ? q.order(..) : q).range(a, b) は頁あり", nl(`readRowsUpTo((a, b, p) => { const q = sb.from("messages").select("id"); return (p ? q.order("id", { ascending: true }) : q).range(a, b); }, 5000);`).length === 0);
  t("分けた書き方: 別の関数の q.range は数えない（同じ塊の中だけ）", nl(`function a() { const q = sb.from("messages").select("id"); return q; }
function b(q: Q) { return q.range(0, 9); }`).length === 1);
  t("括弧の外: (c ? sb.from(..) : sb.from(..)).order(..).limit(1) は頁あり", nl(`await (x ? sb.from("llm_usage_logs").select("a").eq("env", e)
  : sb.from("llm_usage_logs").select("a"))
  .order("created_at").limit(1).maybeSingle();`).length === 0);
  t("括弧の外: filter(sb.from(..)).order(..).range(..) は頁あり", nl(`r = await filter(sb.from("line_watch_turns").select(C)).order("id").range(i, i + 999);`).length === 0);
  const arr2 = nl(`await Promise.all([sb.from("messages").select("a").gte("t", x), sb.from("messages").select("b").limit(5)]);`);
  t("配列の中: 頁なしの1本だけ数える（隣の .limit を借りない）", arr2.length === 1, JSON.stringify(arr2));
  const asi = nl(["const { data } = await sb", "  .from(\"messages\")", "  .select(\"id\")", "const x = await other.select(\"y\").limit(10)"].join("\r\n"));
  t("; の無い書き方（CRLF）: 次の文の .limit を借りない・行は .from の行", asi.length === 1 && asi[0].line === 2, JSON.stringify(asi));
  // 12/24 W1: 三項の枝に入れて後で頁を付ける形（prefix-warm-server の lastRealQ・関所の誤り）
  const warm = `async function f() {
  const lastRealQ = t.anyRealKey
    ? supabase.from("llm_usage_logs").select("created_at, duration_ms").in("action", t.realActions).eq("env", "production")
    : (() => {
      const q = supabase.from("llm_usage_logs").select("created_at, duration_ms").in("action", t.realActions).eq("sys_key_full", t.key);
      const realEnv = warmRealCallEnv();
      return realEnv ? q.like("model", "claude%").eq("env", realEnv) : q;
    })();
  const [lastReal] = await Promise.all([
    lastRealQ.order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
}`;
  t("三項の枝: prefix-warm-server の形（両方の枝・すぐ呼ぶ関数が返す q）は後の .limit(1) で頁あり", nl(warm).length === 0, JSON.stringify(nl(warm)));
  const warmNo = nl(warm.replace(`.order("created_at", { ascending: false }).limit(1).maybeSingle()`, `.order("created_at", { ascending: false })`));
  t("三項の枝: 後で頁を付けなければ両方の枝とも頁なし（壊して落ちる）", warmNo.length === 2 && warmNo[0].line === 3 && warmNo[1].line === 5, JSON.stringify(warmNo));
  t("三項の枝: const X = c ? sb.from(..) : sb.from(..); 後で X.range(..) は頁あり", nl(`const q = c ? sb.from("messages").select("a").eq("x", 1) : sb.from("messages").select("a");
const { data } = await q.order("id").range(0, 999);`).length === 0);
  t("すぐ呼ぶ関数: q を返さない（別の名を返す）なら頁なし", nl(`const X = (() => { const q = sb.from("messages").select("a"); const r = other(); return r; })();
await X.limit(1);`).length === 1);
  t("すぐ呼ぶ関数: 括弧で包んでも呼ばない（(() => { … return q; })）なら、その名に頁が付いても頁なし", nl(`const X = (() => { const q = sb.from("messages").select("a"); return q; });
await X.limit(1);`).length === 1);
  t("三項の条件に = を含む（a === b ? …）は読まない＝頁なしのまま（控えめに）", nl(`const q = a === b ? sb.from("messages").select("a") : null;
await q.limit(1);`).length === 1);
  t("kb-retire の形（s = id ? s.eq('id') : s.eq('title')）は頁なしのまま（title は行を絞る保証が無い）", nl(`let s = sb.from("system_design_thinking").select("id").eq("is_current", true);
s = id ? s.eq("id", id) : s.eq("title", title);
const { data } = await s;`).length === 1);
  // 名簿の鍵: 1000超と頁なしは別の鍵（片方が増えて片方が減っても打ち消さない）
  const l1: LimitSite = { file: "f.ts", line: 1, table: "messages", n: 5000, kind: "limit" };
  const n1: LimitSite = { file: "f.ts", line: 2, table: "messages", n: 0, kind: "nolimit" };
  t("名簿の鍵: 頁なしは「ファイル|表|頁なし」・1000超は今まで通り", siteKeyOf(n1) === `f.ts|messages|${NOLIMIT_KEY}` && siteKeyOf(l1) === "f.ts|messages");
  const allow2 = countByKey([l1, n1]);
  const swapped = guardVerdictOf([{ ...n1 }, { ...n1, line: 3 }], allow2);
  t("名簿: 1000超が1つ減って頁なしが1つ増えた→両方出して落とす", !swapped.ok && swapped.grew === 1 && swapped.shrank === 1 && swapped.lines.some((l) => l.includes(`|${NOLIMIT_KEY}`)), JSON.stringify(swapped));
}

// ⑤ 1000ちょうど
{
  t("名の数（const PAGE = 1000）も1000ちょうど", one(`const PAGE = 1000;\nawait sb.from("b").select("id").limit(PAGE);`)?.kind === "limit1000");
  t("?? の既定 1000 も1000ちょうど", one(`await sb.from("b").select("id").limit(opts.n ?? 1000);`)?.kind === "limit1000");
  t(".limit(1001) は1000超", one(`await sb.from("b").select("id").limit(1001);`)?.kind === "limit");
  t("コメントの .limit(1000) は数えない", sites(`// 前は .limit(1000) で切れていた\nconst x = 1;`).length === 0);
  const k1: LimitSite = { file: "f.ts", line: 1, table: "messages", n: 1000, kind: "limit1000" };
  const l1: LimitSite = { file: "f.ts", line: 2, table: "messages", n: 5000, kind: "limit" };
  t("名簿の鍵: 1000ちょうどは「ファイル|表|1000ちょうど」", siteKeyOf(k1) === `f.ts|messages|${LIMIT1000_KEY}` && LIMIT1000_KEY === "1000ちょうど");
  const allow = countByKey([k1, l1]);
  t("名簿: 同じファイル・同じ表に .limit(1000) を1つ書き足すと落ちる", !guardVerdictOf([k1, l1, { ...k1, line: 9 }], allow).ok && ratchetOf([k1, l1, { ...k1, line: 9 }], allow).grew[0]?.key === siteKeyOf(k1));
  const sw = guardVerdictOf([k1, { ...k1, line: 3 }], allow);
  t("名簿: 1000超が1つ減って1000ちょうどが1つ増えた→打ち消さず両方出して落とす", !sw.ok && sw.grew === 1 && sw.shrank === 1, JSON.stringify(sw));
  t("種類ごとの数", JSON.stringify(kindCountsOf([k1, l1, { ...l1, kind: "nolimit", n: 0 }])) === JSON.stringify({ over: 1, nolimit: 1, at1000: 1 }));
  t("hazard-audit (b) の1行に1000ちょうどの数", limitGuardCheck([k1, l1], allow).line.includes("1000超 1・頁なし 0・1000ちょうど 1"), limitGuardCheck([k1, l1], allow).line);
}

// ③ 今の倉庫と名簿
{
  const ROOT = join(__dirname, "..", "..", "..");
  const allow = (JSON.parse(readFileSync(join(__dirname, "..", "supabase-limit-allow.json"), "utf8")) as { sites: AllowList }).sites;
  const now = scanRepo(ROOT);
  const v = guardVerdictOf(now, allow);
  t("今の倉庫は名簿どおり（増えた＝.range に直す／減った＝--tighten で名簿を下げる）", v.ok, v.lines.slice(0, 10).join("\n  "));
  const nlKeys = Object.keys(allow).filter((k) => k.endsWith(`|${NOLIMIT_KEY}`));
  t("名簿に頁なしの行があり、今の頁なしの数と同じ", nlKeys.length > 0 && nlKeys.reduce((a, k) => a + allow[k], 0) === now.filter((s) => s.kind === "nolimit").length);
  const nk = nlKeys[0];
  const cutN = { ...allow }; delete cutN[nk];
  t("名簿から頁なしの1行を消すと落ちる（壊して落ちる）", !guardVerdictOf(now, cutN).ok && ratchetOf(now, cutN).grew.some((g) => g.key === nk));
  const kKeys = Object.keys(allow).filter((k) => k.endsWith(`|${LIMIT1000_KEY}`));
  t("名簿に1000ちょうどの行があり、今の1000ちょうどの数と同じ", kKeys.length > 0 && kKeys.reduce((a, k) => a + allow[k], 0) === now.filter((s) => s.kind === "limit1000").length);
  const cutK = { ...allow }; delete cutK[kKeys[0]];
  t("名簿から1000ちょうどの1行を消すと落ちる（壊して落ちる）", !guardVerdictOf(now, cutK).ok && ratchetOf(now, cutK).grew.some((g) => g.key === kKeys[0]));
  t("名簿の読み口（readAllowList）は試験の読みと同じ", JSON.stringify(readAllowList(ROOT)) === JSON.stringify(allow));
  // 名簿から1行消す＝その場所は名簿の外になる（落ちる）
  const k = Object.keys(allow)[0];
  const cut = { ...allow }; delete cut[k];
  t("名簿から1行消すと落ちる（壊して落ちる）", ratchetOf(now, cut).grew.some((g) => g.key === k));
  // 関所の自分のファイルは数えない（コメントと正規表現の中だけ）
  for (const f of ["scripts/lib/supabase-limit-scan.ts", "scripts/supabase-limit-guard.ts", "scripts/lib/fetch-all-rows.ts", "app/lib/read-all-rows.ts"]) {
    t(`${f} は 0か所（説明のコメントを数えない）`, findOverLimitReads(readFileSync(join(ROOT, f), "utf8"), f).length === 0 && findNoLimitReads(readFileSync(join(ROOT, f), "utf8"), f).length === 0);
  }
  // 12/24 に直した見張りの読み（台帳）は名簿に無い
  for (const f of ["scripts/lib/system-check.ts", "scripts/lib/brain-reach.ts", "scripts/lib/auto-forecast.ts", "scripts/lib/found-gap-ledger.ts", "scripts/lib/ledger-lag-load.ts", "scripts/lib/metric-map-server.ts", "app/lib/owner-pointers-server.ts"]) {
    t(`${f} の台帳の読みは名簿に無い`, !Object.keys(allow).some((x) => x.startsWith(`${f}|work_item`)) && !now.some((s) => s.file === f && s.table.startsWith("work_item")));
  }
}

console.log(`supabase-limit-guard: ${pass} ok / ${fail} NG`);
if (fail) process.exit(1);
