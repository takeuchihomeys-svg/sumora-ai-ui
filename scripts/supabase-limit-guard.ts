/**
 * supabase の読みの 1,000行切れの関所（名簿との比べ）
 *
 * 2026-12-24 作業員W1（KB 4dfe36db・統括役の頼み「戻らない関所」）:
 *   .limit(N>1000)／.range(0, 1999) は PostgREST の max-rows で 1,000行に静かに切れる。
 *   名簿 scripts/lib/supabase-limit-allow.json（「ファイル|表」ごとの数）の外で増えたら落とす。減らす方向だけ通る。
 *   直し方: scripts は scripts/lib/fetch-all-rows.ts の fetchAllRows／fetchAllRowsResult、app は app/lib/read-all-rows.ts の readRowsUpTo（.order("id").range(a, b)）。
 *
 *   npx tsx scripts/supabase-limit-guard.ts            名簿と比べる（増えたら exit 1）
 *   npx tsx scripts/supabase-limit-guard.ts --list     今の場所を全部出す（--table=work_items で絞る）
 *   npx tsx scripts/supabase-limit-guard.ts --tighten  減った所だけ名簿を下げて書き直す（上げない・足さない）
 *   試験: npx tsx scripts/lib/__tests__/supabase-limit-guard.test.ts
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scanRepo, ratchetOf, tightenAllow, countByKey, type AllowList } from "./lib/supabase-limit-scan";

const ROOT = join(__dirname, "..");
export const ALLOW_PATH = join(__dirname, "lib", "supabase-limit-allow.json");
const argv = process.argv.slice(2);
const has = (k: string) => argv.includes(`--${k}`);
const val = (k: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);

type AllowFile = { _note: string; sites: AllowList };
const readAllow = (): AllowFile => JSON.parse(readFileSync(ALLOW_PATH, "utf8")) as AllowFile;
const writeAllow = (sites: AllowList) => {
  const note = "1,000行切れの名簿（2026-12-24 作業員W1・KB 4dfe36db）。「ファイル|表」ごとの .limit(1000超) の数。減らす方向だけ: 直したら --tighten で下げる・手で上げない／足さない。";
  writeFileSync(ALLOW_PATH, `${JSON.stringify({ _note: note, sites }, null, 1)}\n`);
};

const sites = scanRepo(ROOT);
if (has("init")) {
  if (existsSync(ALLOW_PATH)) { console.error("名簿はもうある（足すのは禁止・下げるのは --tighten）"); process.exit(1); }
  const m = countByKey(sites);
  writeAllow(m);
  console.log(`名簿を作った: ${sites.length}か所・${Object.keys(m).length}行`);
} else if (has("list")) {
  const t = val("table");
  for (const s of sites.filter((x) => !t || x.table === t)) console.log(`${s.file}:${s.line}\t${s.table}\t${s.kind}(${s.n})`);
} else if (has("tighten")) {
  const before = readAllow().sites;
  const after = tightenAllow(sites, before);
  writeAllow(after);
  const sum = (a: AllowList) => Object.values(a).reduce((x, y) => x + y, 0);
  console.log(`名簿を下げた: ${sum(before)} → ${sum(after)}か所`);
} else {
  const { grew, shrank } = ratchetOf(sites, readAllow().sites);
  for (const g of grew) console.log(`✗ 増えた ${g.key}: 名簿 ${g.allowed} → 今 ${g.actual}（行 ${g.lines.join(",")}）→ fetchAllRows／readRowsUpTo で .range に`);
  if (shrank.length) console.log(`○ 減った ${shrank.length}行（--tighten で名簿を下げてよい）: ${shrank.slice(0, 8).map((s) => `${s.key} ${s.allowed}→${s.actual}`).join("・")}`);
  console.log(`今 ${sites.length}か所・増えた ${grew.length}・減った ${shrank.length}`);
  if (grew.length) process.exit(1);
}
