// 台本の申込の門（scripts/lib/script-deepseek-gate.ts）と見張り (o) の許可の一覧の単体テスト（DB も LLM も使わない）
// 実行: npx tsx scripts/lib/__tests__/script-deepseek-gate.test.ts（全 PASS で exit 0）
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { imagesInBody, gateVerdict, urlVerdictOf, type UrlVerdict } from "../script-deepseek-gate";
import { deepseekWithoutCutoff, DS_GATE_ALLOW } from "../hazard-audit-core";

let fail = 0, pass = 0;
function ok(name: string, cond: boolean, detail = "") { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } }

// 実物の形: property-image-read の本文（OpenAI 互換・image_url.url に会話の画像の URL）。線の向きは本番（post-apply の isAfterCutoff）と同じ
const during = "https://example.supabase.co/storage/v1/object/public/line-images/c1/during-apply.jpg";
const after = "https://example.supabase.co/storage/v1/object/public/line-images/c1/after-switch.jpg";
const pickup = "https://example.supabase.co/storage/v1/object/public/pickups/p1.png";
const body = (u: string) => JSON.stringify({ model: "deepseek-v4-pro", messages: [{ role: "user", content: [{ type: "text", text: "資料を読んで" }, { type: "image_url", image_url: { url: u } }] }] });
const cut = "2026-10-20T00:00:00Z"; // 申込から切り替えた線（ここから後は渡してよい）
const cutOf = (c: string) => (c === "c1" ? cut : c === "c2" ? null : undefined);
ok("線より前（申込の間）の画像は block", urlVerdictOf([{ conversation_id: "c1", created_at: "2026-10-10T00:00:00Z" }], cutOf) === "block");
ok("線より後（切り替えた後）の画像は ok", urlVerdictOf([{ conversation_id: "c1", created_at: "2026-10-25T00:00:00Z" }], cutOf) === "ok");
ok("申込中（線なし＝null）は block", urlVerdictOf([{ conversation_id: "c2", created_at: "2026-10-25T00:00:00Z" }], cutOf) === "block");
ok("会話のメッセージに無い画像（物件ピックアップ）は ok", urlVerdictOf([], cutOf) === "ok");
const vs = new Map<string, UrlVerdict>([[during, "block"], [after, "ok"], [pickup, "ok"]]);
ok("本文の画像の URL を拾う", imagesInBody(body(after)).urls.join() === after);
ok("申込の間の画像は止める・後の画像と資料は通す", !gateVerdict(body(during), vs, false).ok && gateVerdict(body(after), vs, false).ok && gateVerdict(body(pickup), vs, false).ok);
ok("線が読めない画像は止める（安全側）", !gateVerdict(body("https://x/unknown.jpg"), vs, false).ok);
ok("画像の無い本文は通す", gateVerdict(JSON.stringify({ messages: [{ role: "user", content: "文だけ" }] }), new Map(), false).ok);
const b64 = JSON.stringify({ messages: [{ role: "user", content: [{ type: "image_url", image_url: { url: "data:image/jpeg;base64,AAAA" } }] }] });
ok("base64 は既定で止める・許可で通す", !gateVerdict(b64, vs, false).ok && gateVerdict(b64, vs, true).ok);
const anth = JSON.stringify({ messages: [{ role: "user", content: [{ type: "image", source: { type: "url", url: during } }] }] });
ok("Anthropic の形（source.url）も拾う", !gateVerdict(anth, vs, false).ok);

// 見張り (o): 門を import した台本と許可の一覧（理由つき・12/25 で7本）で 0 本
const flagged: string[] = [];
const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) { if (!/node_modules|__tests__/.test(f)) walk(p); } else if (/\.ts$/.test(f)) { const rel = p.replace(/\\/g, "/"); if (deepseekWithoutCutoff(readFileSync(p, "utf8"), rel)) flagged.push(rel); } } };
walk("scripts");
ok("見張り (o): 門を通さない台本 0", flagged.length === 0, flagged.join(", "));
ok("許可の一覧は理由つき", Object.values(DS_GATE_ALLOW).every((r) => r.length >= 10));
// 2026-12-25 W1: 許可の一覧も古くなる（台本を消したのに許可が残る）＝一覧の台本は全部ある
ok("許可の一覧の台本は全部ある", Object.keys(DS_GATE_ALLOW).every((f) => existsSync(f)), Object.keys(DS_GATE_ALLOW).filter((f) => !existsSync(f)).join(", "));
ok("スタブの fetch でも URL があれば見つける（許可に無い台本）", deepseekWithoutCutoff('const u = "https://api.deepseek.com/v1/chat/completions"; await stub(u, {});', "scripts/new-stub.ts"));
ok("門の import が無い会話の画像の台本は今まで通り見つける", deepseekWithoutCutoff('import { readPropertyImage } from "../app/lib/property-image-read";\nawait readPropertyImage(u);', "scripts/new-one.ts"));
// 2027-01-01 作業員W2（台帳 #1639・統括役 01/01 5時台）: 第2の竹内の関所の呼び出し gateSt2Job( を守りと読む（hazard-audit-core の DS_GUARD_RE の注）
ok("第2の竹内の関所を import するだけで呼ばない台本は止める", deepseekWithoutCutoff('import { gateSt2Job } from "./st2-send-gate";\nconst out = await callDeepSeekRead(s, u, o, p);', "scripts/lib/st2-new.ts"));
ok("第2の竹内の関所を呼ぶ台本は通す", !deepseekWithoutCutoff('import { gateSt2Job } from "./st2-send-gate";\nconst g = gateSt2Job(job, to, mask);\nconst out = await callDeepSeekRead(s, u, o, p);', "scripts/lib/st2-new.ts"));
ok("関所の呼び出しが注記の行だけなら守りにならない", deepseekWithoutCutoff('// gateSt2Job(job, to, mask) を通す\n/* gateSt2Job(job) */\nconst out = await callDeepSeekRead(s, u, o, p);', "scripts/lib/st2-new.ts"));
ok("第2の竹内の共通の口（st2-llm.ts）は関所を呼ぶので止めない・許可の一覧には入れない", !deepseekWithoutCutoff(readFileSync("scripts/lib/st2-llm.ts", "utf8"), "scripts/lib/st2-llm.ts") && !DS_GATE_ALLOW["scripts/lib/st2-llm.ts"] && /\bgateSt2Job\(job, to, o\.mask\)/.test(readFileSync("scripts/lib/st2-llm.ts", "utf8")));

console.log(`${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
