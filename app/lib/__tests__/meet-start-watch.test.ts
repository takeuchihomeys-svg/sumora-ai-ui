// npx tsx app/lib/__tests__/meet-start-watch.test.ts
// 2026-12-10 作業員L2: 記録の段 MEET_START_RECORD の入口（meetStartWatchOf）。effba46a 12/10 の番の形（名前なし）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { meetStartWatchOf } from "../meet-start-from-offer";

let n = 0; const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };
const offer = "ご査収頂きありがとうございます！！\nご都合よろしいお日にちお部屋ご案内させていただきます！！\n直近ですと\n明日(11日）13:00～15:00\n12日 15:00～17:00\nご案内可能です！！";
const msgs = [
  { sender: "customer", text: "ここの4つ気になってます", createdAt: "2026-12-10T03:14:37Z" },
  { sender: "staff", text: offer, createdAt: "2026-12-10T03:27:27Z" },
  { sender: "staff", text: "[画像]", createdAt: "2026-12-10T03:27:40Z" },
  { sender: "customer", text: "明日のお昼行けますよ", createdAt: "2026-12-10T03:28:00Z" },
];
const w = meetStartWatchOf(msgs);
ok(w && w.mark === "ok:12-11T13:00/word.said", `effba46a の番: ${w?.mark}`);
ok(meetStartWatchOf(msgs.slice(0, 3)) === null, "お客様の発言がまだ無い");
ok(meetStartWatchOf([{ sender: "staff", text: "よろしくお願いします", createdAt: "2026-12-10T03:00:00Z" }, { sender: "customer", text: "はい", createdAt: "2026-12-10T03:01:00Z" }]) === null, "枠が無い番は記録しない");
const nt = meetStartWatchOf([...msgs.slice(0, 3), { sender: "customer", text: "明日行けます", createdAt: "2026-12-10T03:28:00Z" }]);
ok(nt && nt.mark === "no_time", `時刻の言い方が無い: ${nt?.mark}`);
const root = join(__dirname, "..", "..", "..");
ok(readFileSync(join(root, "app/lib/switch-stage.ts"), "utf8").includes('{ name: "MEET_START_RECORD", defaultStage: { kind: "off" } }'), "段の表（既定 off）");
ok(readFileSync(join(root, "app/api/generate-reply/route.ts"), "utf8").includes('noteWatchMaterials(conversationId, "reply", "meet_start"'), "返信の見張りに記録");
console.log(`meet-start-watch: ${n} OK`);
