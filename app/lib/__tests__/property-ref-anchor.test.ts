// 探す話の中の「この部屋みたいに」の指し先（PROPERTY_REF_ANCHOR_HINT・既定 off）のテスト（自己完結ハーネス）
// 2026-12-09 作業員F。文は試験 q034（会話 58ae93f3）の実物のお客様の文。物件名は台帳の実物の形（最初に送った物件・後で確かめた持ち込みの物件）。
// 実行: npx tsx app/lib/__tests__/property-ref-anchor.test.ts
process.env.PROPERTY_REFERENT_FALLBACK = "on";
import { isAnchorRefSearchTurn, anchorRefLines, isHiddenSubjectTurn } from "../turn-referent";
import { resolvePropertyThreads, buildPropertyThreadNote, type PtMsg, type PtAix } from "../property-thread";

let passed = 0, failed = 0; let current = "";
function describe(name: string, fn: () => void) { current = name; fn(); }
function it(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${current} › ${name}`); }
  catch (e) { failed++; console.log(`  ✗ ${current} › ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
const eq = (a: unknown, b: unknown) => { if (a !== b) throw new Error(`expected ${JSON.stringify(b)} but got ${JSON.stringify(a)}`); };
const truthy = (a: unknown, m = "") => { if (!a) throw new Error(`expected truthy ${m}`); };

const Q034 = "5帖の部屋にエアコンないのが気になって、\nこの部屋みたいに、２つの部屋ができるだけくっついていなくて、北は中崎町〜南は恵比須町くらいまでで10万円くらいの1LDKあったりしますか？？\nエアコンつけられない部屋はみなさん物置にされてるんですかね？";

describe("番の形", () => {
  it("q034 は探す話の中の強い指し示し（主語の抜けではない）", () => {
    eq(isHiddenSubjectTurn(Q034), false);
    eq(isAnchorRefSearchTurn(Q034), true);
  });
  it("指し示しの無い探す話・名指し・複数は外す", () => {
    eq(isAnchorRefSearchTurn("北は中崎町〜南は恵比須町くらいまでで10万円くらいの1LDKあったりしますか？"), false);
    eq(isAnchorRefSearchTurn("プレサンスロジェ本町の部屋みたいに、他の部屋ありませんか？"), false);
    eq(isAnchorRefSearchTurn("この部屋みたいなの、301号室以外で探してほしいです"), false);
    eq(isAnchorRefSearchTurn("どっちもこの部屋みたいな感じで他にもありませんか"), false);
  });
  it("探す話でない問い（この部屋空いてますか）は外す（今までの ▶ の道のまま）", () => {
    eq(isAnchorRefSearchTurn("この部屋まだ空いてますか？"), false);
  });
  it("決まらない・無い時は1行も出さない", () => {
    eq(anchorRefLines(null, Q034).length, 0);
    eq(anchorRefLines({ kind: "many", candidates: [], step: "ours_last_many", why: "x" }, Q034).length, 0);
  });
});

describe("台帳（property-thread）につなぐ（q034 の形）", () => {
  const img = (lmid: string, at: string, url: string): PtMsg => ({ sender: "staff", text: "[画像]", created_at: at, line_message_id: lmid, image_url: url, is_aix_generated: true });
  const messages: PtMsg[] = [
    { sender: "customer", text: "お願いします", created_at: "2026-09-20T05:00:00Z" },
    img("s1", "2026-09-20T05:30:00Z", "u1"),
    { sender: "customer", text: "ここ空いてるか確認してもらえますか", created_at: "2026-09-21T10:00:00Z" },
    { sender: "staff", text: "確認したところ空いておりました", created_at: "2026-09-21T11:00:00Z", is_aix_generated: true },
    { sender: "customer", text: Q034, created_at: "2026-09-21T23:28:04Z" },
  ];
  const aix: PtAix[] = [
    { created_at: "2026-09-20T05:30:02Z", aix_type: "property_send", property_names: ["プレジオ本町 1005号室"] },
    { created_at: "2026-09-21T11:00:01Z", aix_type: "property_check_result", property_names: ["アモーレ本町ウエスト 702号室"], prop_statuses: ["available"] },
  ];
  const run = () => buildPropertyThreadNote(resolvePropertyThreads({ messages, imageLabels: new Map([["u1", "プレジオ本町 1005号室"]]), aix }));
  it("off（既定）は台帳の文に比べの元の行が出ない", () => {
    delete process.env.PROPERTY_REF_ANCHOR_HINT;
    const n = run();
    eq(/比べの元/.test(n), false);
  });
  it("on は直前に確かめた物件（アモーレ本町ウエスト 702号室）を比べの元に・▶ は付けない", () => {
    process.env.PROPERTY_REF_ANCHOR_HINT = "on";
    try {
      const n = run();
      truthy(/【比べの元の物件】お客様の「この部屋」.*＝アモーレ本町ウエスト 702号室/.test(n), n);
      eq(/▶/.test(n), false);
      eq(/プレジオ/.test(n), false);
    } finally { delete process.env.PROPERTY_REF_ANCHOR_HINT; }
  });
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
