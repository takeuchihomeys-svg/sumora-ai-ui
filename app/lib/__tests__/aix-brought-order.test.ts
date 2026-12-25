// app/lib/__tests__/aix-brought-order.test.ts — 物件確認した の先入れの並べ方（#1662・実行: npx tsx app/lib/__tests__/aix-brought-order.test.ts）
//   名前は架空の物件（本番の物件名は使わない）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { orderBroughtForPrefill, turnRoomKeys, roomChecked, broughtOrderOpts, withNameFill } from "../aix-brought-order";
import { STAGED_SWITCHES } from "../switch-stage";
import { broughtForCheck } from "../aix-brought-prefill";
import type { PropertyThreadState } from "../property-thread";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG  ${name}${info !== undefined ? ` → ${JSON.stringify(info)}` : ""}`); } };

type Ev = { at: string; kind: string; text?: string };
const room = (display: string, events: Ev[], origin: "ours" | "customer" = "customer") =>
  ({ key: display, ref: { display } as never, names: [display], events: events.map((e) => ({ by: "named", ...e })) as never, sentByUs: origin === "ours", origin });
const st = (rooms: ReturnType<typeof room>[], extra: Partial<PropertyThreadState> = {}): PropertyThreadState => ({ rooms: rooms as never, turnTargets: [], ...extra });
const tt = (roomKey: string, by: "quote" | "named" | "inferred") => ({ roomKey, display: roomKey, topic: "vacancy" as const, by, customerText: "", at: "2026-12-20T10:05:00Z" });

const A = "サンプルハイツ北堀江 101号室", B = "モデルコート西長堀 202号室", C = "テストレジデンス南堀江 303号室", O = "サンプルテラス新町 404号室";
const base = () => st([
  room(A, [{ at: "2026-12-20T09:00:00Z", kind: "customer_shared" }]),
  room(B, [{ at: "2026-12-20T09:30:00Z", kind: "customer_shared" }]),
  room(C, [{ at: "2026-12-20T10:00:00Z", kind: "customer_shared" }]),
]);
const names = (r: { rooms: Array<{ name: string | null }> }) => r.rooms.map((x) => x.name).join(",");

// 入れ物: broughtForCheck が部屋の鍵を返す（並べ直しが出来事を引く用）
{
  const b = broughtForCheck(base());
  t("鍵が付く", b.rooms.every((x) => typeof x.key === "string" && x.key.length > 0), b.rooms);
  t("送ってきた順（今まで通り）", names(b) === [A, B, C].join(","), names(b));
}

// 何も入れなければ今まで通り
{
  const s = base(); const b = broughtForCheck(s);
  const o = orderBroughtForPrefill(b, s);
  t("既定は並びも件数も同じ", names(o) === names(b) && o.count === b.count && o.via === "as_is" && o.dropped === 0 && o.ours === null, o);
  t("台帳が無い時もそのまま", orderBroughtForPrefill(b, null, { turnFirst: true, dropChecked: "any", oursWhenEmpty: true }).rooms.length === 3);
}

// 1: ▶ を先頭へ
{
  const s = { ...base(), turnTargets: [tt(B, "quote")] } as PropertyThreadState; const b = broughtForCheck(s);
  const o = orderBroughtForPrefill(b, s, { turnFirst: true });
  t("▶（引用）が先頭・ほかは今の並び", names(o) === [B, A, C].join(",") && o.via === "turn_target" && o.count === 3, names(o));
  const s2 = { ...base(), turnTargets: [tt(C, "inferred")] } as PropertyThreadState;
  t("推定の ▶ は使わない", orderBroughtForPrefill(broughtForCheck(s2), s2, { turnFirst: true }).via === "as_is");
  const s3 = { ...base(), turnTargets: [tt("どこにも無い部屋 999号室", "named")] } as PropertyThreadState;
  const o3 = orderBroughtForPrefill(broughtForCheck(s3), s3, { turnFirst: true });
  t("▶ が持ち込みの外なら今の並び", names(o3) === [A, B, C].join(",") && o3.via === "as_is", o3.via);
  const s4 = { ...base(), turnReferent: { kind: "one", roomKey: C, display: C, step: "customer_last", at: "2026-12-20T10:05:00Z", why: "" } } as PropertyThreadState;
  t("主語の抜けた番の1件の指し先も ▶", names(orderBroughtForPrefill(broughtForCheck(s4), s4, { turnFirst: true })).startsWith(C));
  t("turnRoomKeys は引用・名指し・指し先だけ", JSON.stringify(turnRoomKeys({ ...base(), turnTargets: [tt(A, "named"), tt(B, "inferred"), tt(A, "quote")] } as PropertyThreadState)) === JSON.stringify([A]));
}

// newestFirst（測る用）: ▶ が無い時だけ
{
  const s = base(); const b = broughtForCheck(s);
  const o = orderBroughtForPrefill(b, s, { newestFirst: true });
  t("一番新しい持ち込みが先頭", names(o) === [C, A, B].join(",") && o.via === "newest", names(o));
  const s2 = { ...base(), turnTargets: [tt(A, "named")] } as PropertyThreadState;
  t("▶ があれば ▶ が勝つ", orderBroughtForPrefill(broughtForCheck(s2), s2, { turnFirst: true, newestFirst: true }).via === "turn_target");
}

// 2: 確かめ済みを外す
{
  const s = st([
    room(A, [{ at: "2026-12-18T09:00:00Z", kind: "check_available" }, { at: "2026-12-20T09:00:00Z", kind: "customer_shared" }]),
    room(B, [{ at: "2026-12-20T09:30:00Z", kind: "customer_shared" }, { at: "2026-12-20T09:40:00Z", kind: "staff_result" }]),
    room(C, [{ at: "2026-12-20T10:00:00Z", kind: "customer_shared" }]),
  ]);
  const b = broughtForCheck(s);
  t("持ち込みの時は3件（確認の後にまた持ち込み・手打ちの報告は区切りにならない）", b.count === 3, names(b));
  const any = orderBroughtForPrefill(b, s, { dropChecked: "any" });
  t("any: 確認の印のある2件を外す", names(any) === C && any.count === 1 && any.dropped === 2, any);
  const after = orderBroughtForPrefill(b, s, { dropChecked: "after_share" });
  t("after_share: 持ち込みの後に報告した部屋だけ外す", names(after) === [A, C].join(",") && after.dropped === 1, names(after));
  t("roomChecked の after_share は持ち込みより前の確認を数えない", !roomChecked(s.rooms[0], "after_share", "2026-12-20T09:00:00Z") && roomChecked(s.rooms[0], "any"));
}

// 3: 持ち込みが無い時は ▶ のこちらの物件
{
  const s = st([room(O, [{ at: "2026-12-19T09:00:00Z", kind: "sent" }], "ours")], { turnTargets: [tt(O, "quote")] });
  const b = broughtForCheck(s);
  t("持ち込みは0件", b.count === 0);
  const o = orderBroughtForPrefill(b, s, { oursWhenEmpty: true, turnFirst: true });
  t("▶ のこちらの物件が候補・件数は0のまま", o.ours?.name === O && o.count === 0 && o.rooms.length === 0, o);
  t("入れない時は null", orderBroughtForPrefill(b, s, {}).ours === null);
  const s2 = st([room(O, [{ at: "2026-12-19T09:00:00Z", kind: "sent" }], "ours")]);
  t("▶ が無ければ null", orderBroughtForPrefill(broughtForCheck(s2), s2, { oursWhenEmpty: true }).ours === null);
  const s3 = st([room(A, [{ at: "2026-12-20T09:00:00Z", kind: "customer_shared" }]), room(O, [{ at: "2026-12-19T09:00:00Z", kind: "sent" }], "ours")], { turnTargets: [tt(O, "named")] });
  t("持ち込みがあれば ours は使わない", orderBroughtForPrefill(broughtForCheck(s3), s3, { oursWhenEmpty: true }).ours === null);
  const junk = "物件①";
  const s4 = st([room(junk, [{ at: "2026-12-19T09:00:00Z", kind: "sent" }], "ours")], { turnTargets: [tt(junk, "named")] });
  t("名前が読めない物は入れない", orderBroughtForPrefill(broughtForCheck(s4), s4, { oursWhenEmpty: true }).ours === null);
  const s5 = st([room(O, [{ at: "2026-12-19T09:00:00Z", kind: "customer_ask" }])], { turnTargets: [tt(O, "named")] });
  t("お客様の物件（持ち込みの印なし）は ours にしない", orderBroughtForPrefill(broughtForCheck(s5), s5, { oursWhenEmpty: true }).ours === null);
}

// 鍵の無い持ち込み（古い形の入力）は触らない
{
  const s = { ...base(), turnTargets: [tt(B, "quote")] } as PropertyThreadState;
  const b = broughtForCheck(s);
  const nokey = { ...b, rooms: b.rooms.map(({ key: _k, ...r }) => r) };
  const o = orderBroughtForPrefill(nokey, s, { turnFirst: true, dropChecked: "any" });
  t("鍵が無ければ並べ直さない", names(o) === [A, B, C].join(",") && o.via === "as_is", names(o));
}

// スイッチ（2026-12-25: 本番の記録の前後で 1＝既定 off・3＝既定 on）。段の口が無い所（テスト）は env だけで決まる
{
  const d = broughtOrderOpts({});
  t("既定: ▶ を先頭は off・持ち込みが無い時の ▶ のこちらは on", d.turnFirst === false && d.oursWhenEmpty === true, d);
  t("=on で ▶ を先頭", broughtOrderOpts({ AIX_BROUGHT_TURN_FIRST: "on" }).turnFirst === true);
  t("=off で ▶ のこちらを止める", broughtOrderOpts({ AIX_BROUGHT_OURS_EMPTY: "off" }).oursWhenEmpty === false);
  t("確かめ済みを外す・一番新しいはスイッチにしない（opts に出さない）", !("dropChecked" in d) && !("newestFirst" in d), d);
  const roster = new Map(STAGED_SWITCHES.map((x) => [x.name, x.defaultStage.kind] as const));
  t("名簿に既定どおり（off・all）", roster.get("AIX_BROUGHT_TURN_FIRST") === "off" && roster.get("AIX_BROUGHT_OURS_EMPTY") === "all", [roster.get("AIX_BROUGHT_TURN_FIRST"), roster.get("AIX_BROUGHT_OURS_EMPTY")]);
  const s = { ...base(), turnTargets: [tt(B, "quote")] };
  const bb = broughtForCheck(s), od = orderBroughtForPrefill(bb, s, d);
  t("既定のスイッチ: 持ち込みがある時は ▶ があっても並びも件数も今まで通り（AIX の文の材料が変わらない）", names(od) === names(bb) && od.count === bb.count && od.via === "as_is" && od.ours === null, names(od));
}

// 名前の埋めは並べ直しの後（埋めが入れば ours は使わない・名前のある部屋があれば埋めない＝今までの形）
{
  const s = st([room(O, [{ at: "2026-12-19T09:00:00Z", kind: "sent" }], "ours")], { turnTargets: [tt(O, "quote")] });
  const o = orderBroughtForPrefill(broughtForCheck(s), s, { oursWhenEmpty: true });
  const fill = { name: "モデルハイツ本町 505号室", source: "check_name_fill:customer_text", at: "2026-12-20T10:00:00Z" };
  const f = withNameFill(o, fill);
  t("持ち込み0件＋埋め: 埋めの1件・件数1・ours は消す", f.rooms.length === 1 && f.rooms[0].name === fill.name && f.count === 1 && f.ours === null, f);
  t("埋めが無ければそのまま（ours が残る）", withNameFill(o, null).ours?.name === O);
  const b2 = broughtForCheck(base());
  const named = orderBroughtForPrefill(b2, base(), {});
  t("名前のある部屋があれば埋めない", withNameFill(named, fill).rooms.map((r) => r.name).join(",") === [A, B, C].join(","));
  const blank = { ...named, rooms: named.rooms.map((r) => ({ ...r, name: null })) };
  const g = withNameFill(blank, fill);
  t("名前の無い部屋だけ: 1件目に埋め・件数はそのまま", g.rooms[0].name === fill.name && g.rooms[0].key === blank.rooms[0].key && g.count === 3 && g.rooms.length === 3, g.rooms);
  t("空の埋めは入れない", withNameFill(o, { ...fill, name: " " }).ours?.name === O);
}

// 構造の点検（文の有無でなく順番と枝の中身を見る）
function serverOrderOk(src: string): boolean {
  const iOrder = src.indexOf("orderBroughtForPrefill(p0"), iFill = src.indexOf("cf.loadCheckNameFill("), iWith = src.indexOf("withNameFill(p,");
  return iOrder >= 0 && iFill > iOrder && iWith > iFill;
}
function oursBranchOk(modalText: string): boolean {
  const m = modalText.replace(/\r\n/g, "\n");
  const a = m.indexOf("if (!d.count) {"), z = a >= 0 ? m.indexOf("\n          return;\n        }", a) : -1;
  if (a < 0 || z <= a) return false;
  const b = m.slice(a, z);
  return b.includes("d.ours?.name") && b.includes("source: \"brain\"") && !/setSentPropertyCount|setCheckPropertyCount|setSentCountAuto/.test(b) && m.indexOf("setSentPropertyCount((prev)", a) > z;
}

// 構造: サーバーは 並べ直し → 埋め の順・画面の ours は件数を動かさない・画面は switch-stage と node: を読まない
{
  const root = join(__dirname, "..", "..", "..");
  const srv = readFileSync(join(root, "app", "lib", "aix-brought-prefill-server.ts"), "utf8");
  t("サーバー: 並べ直しの後に埋め（埋めは withNameFill を通す）", serverOrderOk(srv));
  t("自己点検: 埋めが先のサーバーは止める", !serverOrderOk("cf.loadCheckNameFill(x);\norderBroughtForPrefill(p0, s, o);\nwithNameFill(p, f);"));
  t("サーバー: スイッチはこの会話の段で読む", /withConversationStage\(conversationId, \(\) => broughtOrderOpts\(\)\)/.test(srv));
  const modal = readFileSync(join(root, "app", "components", "AixModal.tsx"), "utf8");
  t("画面: ours の道は物件名だけ（件数を動かさない・件数の決めより前で抜ける）", oursBranchOk(modal));
  const goodM = ["        if (!d.count) {", "          const own = (d.ours?.name ?? \"\").trim();", "          setPrefilled((prev) => ({ ...prev, checkPropNames0: { value: own, source: \"brain\", reason: why } }));", "          return;", "        }", "        setSentPropertyCount((prev) => prev);"];
  t("自己点検: 形の良い見本は通す（CRLF でも）", oursBranchOk(goodM.join("\r\n")));
  t("自己点検: ours の道で件数を動かす画面は止める", !oursBranchOk([...goodM.slice(0, 2), "          setSentPropertyCount(1);", ...goodM.slice(2)].join("\n")));
  t("画面: switch-stage と node: を読まない", !/from "[^"]*switch-stage"|from "node:/.test(modal));
  const libs = ["aix-brought-order.ts", "aix-brought-prefill.ts"].map((f) => readFileSync(join(root, "app", "lib", f), "utf8"));
  t("画面からも読まれる部品（aix-brought-prefill・aix-brought-order）は switch-stage と node: を読まない", libs.every((x) => !/from "[^"]*switch-stage"|from "node:/.test(x)) && /from "\.\/staged-global"/.test(libs[0]));
}

console.log(`aix-brought-order: ${pass} ok / ${fail} NG`);
if (fail) process.exit(1);
