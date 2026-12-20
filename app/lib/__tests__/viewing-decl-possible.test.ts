// 2026-12-13 作業員W2（統括役・根本点検 A2b・VIEWING_DECL_POSSIBLE_REASON 既定 off）
// 実物の文（本番の実送信・名前は伏せた）。実行: npx tsx app/lib/__tests__/viewing-decl-possible.test.ts
import { findStaffViewingDeclaration } from "../viewing-premature";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.error("✕", name, extra !== undefined ? JSON.stringify(extra) : ""); } };
const withSw = <T>(v: "on" | "off", f: () => T): T => { const p = process.env.VIEWING_DECL_POSSIBLE_REASON; process.env.VIEWING_DECL_POSSIBLE_REASON = v; try { return f(); } finally { if (p === undefined) delete process.env.VIEWING_DECL_POSSIBLE_REASON; else process.env.VIEWING_DECL_POSSIBLE_REASON = p; } };
const both = (text: string, iso: string) => ({ off: withSw("off", () => findStaffViewingDeclaration(text, Date.parse(iso))), on: withSw("on", () => findStaffViewingDeclaration(text, Date.parse(iso))) });

// ── 直る（60日の実送信で読みが変わる2通・どちらも後に待ち合わせ場所／当日の挨拶が続いた本物の確定） ──
{
  // cc5c9d1e 12/12 10:37 → お客様「お伺いしてもよいご住所を…」→ 10:41 AIX【待ち合わせ場所】12/18 16:00
  const r = both("ハイツウエストン 302号室の最大限割引させていただいたお見積書お送りさせていただきました\n\nかしこまりました！！\n12/18日16:00よりお部屋ご案内可能ですので2部屋ご案内させていただきます😊！！", "2026-12-12T01:37:47Z");
  ok("cc5c9d1e off は読まない", r.off === null, r);
  ok("cc5c9d1e on は 12/18 の確定", r.on === "12/18", r);
}
{
  // 043502cc 11/18 11:39（お客様「こちらも土曜に内見することは可能でしょうか？」の返事）→ お客様「よろしくお願いします」→ 11/21 当日の挨拶
  const r = both("かしこまりました！！\nご案内可能ですので11/21日にご一緒にお部屋ご案内させていただきます！！", "2026-11-18T02:39:00Z");
  ok("043502cc off は読まない", r.off === null, r);
  ok("043502cc on は 11/21 の確定", r.on === "11/21", r);
}

// ── 守り: 打診のままの形は on でも確定にしない ──
const notDecl: Array<[string, string]> = [
  ["幅の打診（実物の形）", "15日は13:00〜17:00でご案内可能です！！\nご都合よろしいお時間お送りください😊！！"],
  ["可能ですので＋ご都合", "12/18日16:00よりお部屋ご案内可能ですので、ご都合いかがでしょうか😊！！"],
  ["可能ですので＋仮定（でしたら）", "明日でしたらご案内可能ですのでご案内させていただきます！！"],
  ["可能ですので＋仮定（れば）", "12/18日ご都合よろしければご案内可能ですので2部屋ご案内させていただきます！！"],
  ["可能ですので で行が終わる", "12/18日16:00よりご案内可能ですので！！\nご希望のお時間お送りください！！"],
  ["言い切りが「可能ですので」より前だけ", "12/18日お部屋ご案内させていただきます、ほかのお部屋もご案内可能ですので"],
];
for (const [name, text] of notDecl) {
  const r = both(text, "2026-12-12T01:00:00Z");
  ok(`守り: ${name} は on でも確定にしない`, r.on === null && r.off === null, r);
}

// ── 今までの確定の読みは on でも変わらない ──
{
  const r = both("かしこまりました！！\n7月2日（木）14:30よりプレサンス心斎橋レヨン 601号室ご案内させていただきます😊！！", "2026-06-28T03:00:00Z");
  ok("595b1cd4 の宣言は off／on とも 7/2", r.off === "7/2" && r.on === "7/2", r);
}

console.log(`viewing-decl-possible: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
