// scripts/lib/shared-property-read-path.ts の試験（2026-12-25 作業員W1・台帳 #1671）＋台帳の作りと揃っているかを文字で読む（DB なし・値は作った値）
// 実行: npx tsx scripts/lib/__tests__/shared-property-read-path.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readPathOf, sharedReadsOf, sendKindOf, windowShares, ledgerImageNameOk, LEDGER_IMAGE_NAME_BAD_RE, LEDGER_NAMED_PATHS, READ_PATHS, READ_PATH_JA, SEND_KINDS, SEND_KIND_JA, type ShareMsg, type ShareRead, type PortalRead } from "../shared-property-read-path";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, d?: unknown) => { if (ok) pass++; else { fail++; console.log("  NG  " + name + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };
const M = (id: string, text: string, at = "2026-12-20T03:00:00Z", sender = "customer"): ShareMsg => ({ id, sender, text, created_at: at });
const URL_G = "https://suumo.jp/chintai/jnc_000099999999/?bc=100";
const portal: PortalRead[] = [{ url: URL_G, message_id: "g", property_name: "サンプル荘", status: "ok" }];
const P = (m: ShareMsg, p: ReadonlyArray<PortalRead> = portal) => readPathOf(m, p);

// ── 1通の道 ──
t("画像の書き起こしの1行目の名前＋号室 → image_named（台帳に入る）", (() => { const r = P(M("a", "[画像] 【物件の画面（ポータル）】\nテストハイツ北堀江 0507 6.4万円（省なし）\n1K 25.1㎡")); return r?.path === "image_named" && r.ledgerNames.join() === "テストハイツ北堀江 507号室"; })());
t("画像の「物件名：」「号室：」→ image_named", P(M("b", "[画像] 【物件の資料】\n物件名：サンプルコート南船場\n号室：1202"))?.ledgerNames.join() === "サンプルコート南船場 1202号室");
t("名前の無い物件の画面（地名・間取り・㎡だけ）→ image_nameless", P(M("c", "[画像] 【物件の画面（ポータル）】\n大阪市西区 1LDK 3階(1LDK/3階/40.21㎡)\n賃料 9.8万円"))?.path === "image_nameless");
t("書き起こしの無い画像 → image_untranscribed", P(M("d", "[画像]"))?.path === "image_untranscribed" && P(M("d2", "[画像] 【物件の資料】"))?.path === "image_untranscribed");
t("物件以外の画像は持ち込みでない（null）", P(M("e", "[画像] 【物件以外：ペットの写真】\n犬")) === null);
t("見積書の画像の物件名も持ち込み（台帳の画像の枝と同じ）", P(M("e2", "[画像] 【見積書・初期費用の明細】\n物件名：テストコーポ\n号室：203"))?.ledgerNames.join() === "テストコーポ 203号室");
t("名前の形でも台帳の線で落ちる → image_named_dropped（数える名前は残す）", (() => { const a = P(M("x1", "[画像] 【物件の資料】\n物件名：テスト荘でございます")), b = P(M("x2", "[画像] テスト荘は空いておりますか 101")); return a?.path === "image_named_dropped" && a.droppedName === "テスト荘でございます" && a.ledgerNames.length === 0 && b?.path === "image_named_dropped"; })());
t("SUUMO の共有文（名前 / URL / by SUUMO）→ share_text", (() => { const r = P(M("f", "テストハイツ北堀江\nhttps://suumo.jp/chintai/jnc_000012345678/?bc=100\nby SUUMO")); return r?.path === "share_text" && r.ledgerNames.join() === "テストハイツ北堀江"; })());
t("SUUMO の URL だけ → suumo_url_bare・ページの読みの名前（通の id で結ぶ）", (() => { const r = P(M("g", URL_G)); return r?.path === "suumo_url_bare" && r.portalRows === 1 && r.portalNames.join() === "サンプル荘" && r.ledgerNames.length === 0; })());
t("SUUMO の URL だけ・通の id が違っても URL で結ぶ・失敗の行は名前に数えない", (() => { const r = P(M("g9", `見てください ${URL_G}`), [{ url: URL_G, message_id: null, property_name: "サンプル荘", status: "ok" }, { url: URL_G, message_id: "zz", property_name: "ダミー荘", status: "failed" }]); return r?.path === "suumo_url_bare" && r.portalRows === 2 && r.portalNames.join() === "サンプル荘"; })());
t("SUUMO の URL だけ・URL の形が違っても通の id で結ぶ", (() => { const r = P(M("g3", URL_G), [{ url: "https://suumo.jp/chintai/jnc_000099999999/?bc=200", message_id: "g3", property_name: "サンプル荘", status: "ok" }]); return r?.portalRows === 1 && r.portalNames.join() === "サンプル荘"; })() && P(M("g4", URL_G), [{ url: "https://suumo.jp/chintai/jnc_000099999999/?bc=200", message_id: "zz", property_name: "サンプル荘", status: "ok" }])?.portalRows === 0);
t("SUUMO の URL だけ・ページの読みが無い → 名前なし", (() => { const r = P(M("g2", "https://suumo.jp/chintai/jnc_000011111111/"), []); return r?.path === "suumo_url_bare" && r.portalRows === 0 && r.portalNames.length === 0; })());
t("SUUMO 以外の URL だけ → other_url_bare", P(M("h", "https://www.homes.co.jp/chintai/room/abcdef0123/"))?.path === "other_url_bare");
t("持ち込みでない文・スタッフの通は null", P(M("i", "こんにちは、よろしくお願いします")) === null && P(M("s", URL_G, "2026-12-20T03:00:00Z", "staff")) === null && P(M("s2", "[画像] 【物件の資料】\n物件名：テスト荘", "2026-12-20T03:00:00Z", "staff")) === null);
t("ポータルでない URL は持ち込みでない", P(M("u", "https://example.com/news/123")) === null);
t("台帳の画像の線: 40字まで・文の形でない", ledgerImageNameOk("テスト荘") && !ledgerImageNameOk("テスト荘です") && !ledgerImageNameOk("あ".repeat(41)) && ledgerImageNameOk("あ".repeat(40)));

// ── 持ち込みの後の名前だけ ──
const conv = [M("g", URL_G, "2026-12-20T03:00:00Z"), M("k", "サンプル荘です", "2026-12-20T03:05:00Z"), M("m", "よろしくお願いします", "2026-12-20T03:06:00Z")];
const sr = sharedReadsOf(conv, portal);
t("持ち込みの後の名前だけの通は持ち込みの通に結ぶ（通そのものは持ち込みでない）", sr.length === 1 && sr[0].msgId === "g" && sr[0].afterNames.join() === "サンプル荘", sr);
t("持ち込みの後の名前は CUSTOMER_NAME_AFTER_SHARE=off で結ばない", sharedReadsOf(conv, portal, { CUSTOMER_NAME_AFTER_SHARE: "off" })[0].afterNames.length === 0);
t("持ち込みが2つ → 後の名前はその直前の持ち込みにだけ結ぶ", (() => { const r = sharedReadsOf([...conv, M("g5", "https://suumo.jp/chintai/jnc_000088888888/?bc=100", "2026-12-20T04:00:00Z"), M("k5", "テスト荘です", "2026-12-20T04:05:00Z")], portal); return r.length === 2 && r[0].afterNames.join() === "サンプル荘" && r[1].msgId === "g5" && r[1].afterNames.join() === "テスト荘"; })());

// ── 送った物件名がどの道で読めたか（上から決める）──
const R = (o: Partial<ShareRead>): ShareRead => ({ msgId: "x", at: "2026-12-20T03:00:00Z", path: "share_text", ledgerNames: [], droppedName: null, portalNames: [], portalRows: 0, afterNames: [], ...o });
t("窓に持ち込みが無い → no_share", sendKindOf(["テスト荘"], []) === "no_share");
t("台帳の名前で当たる（号室違いでも同じ建物）→ ledger_hit", sendKindOf(["テスト荘 101号室"], [R({ ledgerNames: ["テスト荘"] })]) === "ledger_hit");
t("台帳の名前が先入れの線（cleanBroughtName）で消える → clean_dropped", sendKindOf(["テスト荘"], [R({ ledgerNames: ["テスト荘。"] })]) === "clean_dropped");
t("持ち込みの後の名前で当たる → after_name_hit", sendKindOf(["サンプル荘 201号室"], sr) === "after_name_hit");
t("台帳に無い・ページの読みで当たる → portal_fixable", sendKindOf(["サンプル荘"], [R({ path: "suumo_url_bare", portalNames: ["サンプル荘"], portalRows: 1 })]) === "portal_fixable");
t("台帳に無い・線で落ちた画像の名前で当たる → dropped_fixable", sendKindOf(["テスト荘"], [R({ path: "image_named_dropped", droppedName: "テスト荘。" })]) === "dropped_fixable" && sendKindOf(["テスト荘"], [R({ path: "image_named_dropped", droppedName: "テスト荘でございます" })]) === "nameless_image");
t("名前はあるが送った物件と違う → ledger_other", sendKindOf(["別の荘"], [R({ ledgerNames: ["テスト荘"] })]) === "ledger_other" && sendKindOf(["別の荘"], sr) === "ledger_other");
t("SUUMO の URL だけ・読みが無いか違う → suumo_unread（SUUMO 以外より先）", sendKindOf(["別の荘"], [R({ path: "suumo_url_bare" }), R({ path: "other_url_bare" })]) === "suumo_unread" && sendKindOf(["別の荘"], [R({ path: "suumo_url_bare", portalNames: ["サンプル荘"] })]) === "suumo_unread");
t("SUUMO 以外の URL だけ → other_url・名前の無い画像 → nameless_image・書き起こしなし → untranscribed", sendKindOf(["a"], [R({ path: "other_url_bare" })]) === "other_url" && sendKindOf(["a"], [R({ path: "image_nameless" })]) === "nameless_image" && sendKindOf(["a"], [R({ path: "image_untranscribed" })]) === "untranscribed");
t("送った物件名が空なら当たりにしない", sendKindOf([""], [R({ ledgerNames: ["テスト荘"] })]) === "ledger_other" && sendKindOf([], [R({ path: "image_untranscribed" })]) === "untranscribed");

// ── 窓（台帳の先入れと同じ区切り）──
const W = (id: string, at: string) => R({ msgId: id, at });
const ws = [W("w1", "2026-12-15T00:00:00Z"), W("w2", "2026-12-18T00:00:00Z"), W("w3", "2026-12-20T00:00:00Z"), W("w4", "2026-12-21T00:00:00Z")];
t("窓: 前の確認より後・送信まで・一番新しい持ち込みから72時間", windowShares(ws, "2026-12-20T12:00:00Z", null).map((s) => s.msgId).join() === "w2,w3", windowShares(ws, "2026-12-20T12:00:00Z", null).map((s) => s.msgId));
t("窓: 前の確認の時刻ちょうどの持ち込みは入れない（台帳は e.at > lastCheckAt）", windowShares(ws, "2026-12-20T12:00:00Z", "2026-12-18T00:00:00Z").map((s) => s.msgId).join() === "w3");
t("窓: 持ち込みが無ければ空・送信より後は入れない", windowShares(ws, "2026-12-14T00:00:00Z", null).length === 0 && !windowShares(ws, "2026-12-20T12:00:00Z", null).some((s) => s.msgId === "w4"));

// ── 名簿 ──
t("道と型の名簿にすべて日本語の札", READ_PATHS.every((p) => !!READ_PATH_JA[p]) && SEND_KINDS.every((k) => !!SEND_KIND_JA[k]));
t("台帳に名前が入る道は共有文と画像の名前だけ", [...LEDGER_NAMED_PATHS].sort().join() === "image_named,share_text");
t("自己点検: 型はいつも名簿の中", [[], [R({})], sr, [R({ path: "image_nameless" })]].every((x) => (SEND_KINDS as readonly string[]).includes(sendKindOf(["テスト荘"], x))));

// ── 台帳の作りと揃っているか（app の文字を読む・台帳が変わったらここで止まる＝分けを直す）──
const root = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(root, p), "utf8");
const pt = src("app/lib/property-thread.ts"), bp = src("app/lib/aix-brought-prefill.ts"), csp = src("app/lib/customer-sent-property-server.ts"), tsp = src("app/lib/turn-shared-property.ts");
t("台帳の画像の枝の線が同じ（40字・文の形）", pt.includes("sp.name.length <= 40 && !/[。！!？?]|ません|おります|ございます|です|ます$/.test(sp.name)") && LEDGER_IMAGE_NAME_BAD_RE.source === "[。！!？?]|ません|おります|ございます|です|ます$");
t("台帳の URL の枝は1通の共有文の名前（customerSharedPropertyNames・5件まで）", pt.includes(`customerSharedPropertyNames([{ sender: "customer", text, createdAt: m.created_at }], { limit: 5 })`));
t("台帳はページの読み（customer_portal_reads）を読まない＝SUUMO の URL だけの名前は台帳に入らない", !/customer_portal_reads|portal-read-store|portal-page-read|portalPage/.test(pt));
t("ページの読みを読むのは 🌟 の物件検索（customer-sent-property-server）", csp.includes(`import("./portal-read-store")`));
t("名前の無い画像を指紋で当てる部品は env だけの既定 off", tsp.includes(`(e.TURN_SHARED_PROPERTY_TARGET ?? "").trim().toLowerCase() === "on"`));
t("先入れの窓（72時間・一番新しい持ち込みから）と名前の線が同じ", bp.includes("const win = (opts.windowHours ?? 72) * 3600_000;") && bp.includes("Date.parse(newest) - Date.parse(x.at) <= win") && bp.includes(`cleanBroughtName(String(r.ref?.display ?? r.names?.[0] ?? ""))`) && bp.includes("(!lastCheckAt || e.at > lastCheckAt)"));

// ── 台本の形（scripts/audit-shared-property-read-path.ts を文字で読む）──
const as = src("scripts/audit-shared-property-read-path.ts");
t("台本: DB に書かない", !/\.(insert|upsert|update|delete)\(/.test(as));
t("台本: 昼は読まない（--force-day だけ）", /if \(h >= 8 && h < 22 && !has\("force-day"\)\)/.test(as));
t("台本: 読みは全部 頁読み", (as.match(/sb\.from\(/g) ?? []).length === (as.match(/fetchAllRowsResult</g) ?? []).length && (as.match(/sb\.from\(/g) ?? []).length === 3);
t("台本: AIX は送った物件名だけ（送った文・先入れは読まない）・お客様の通だけ・ページの読みは名前と URL と通の id", as.includes(`select("id, conversation_id, created_at, sent_at, property_names")`) && as.includes(`select("id, sender, text, created_at")`) && as.includes(`.eq("sender", "customer")`) && as.includes(`select("conversation_id, url, message_id, property_name, status")`) && !/generated_text|prefill/.test(as.replace(/\/\/[^\n]*/g, "")));
t("台本: 物件名・文を出さない（出す行に名前の欄が無い・写しの行は鍵の名簿）", as.split("\n").filter((l) => l.includes("console.log")).every((l) => !/(ledgerNames|portalNames|afterNames|droppedName|property_names|\.text\b)(?!\.length)/.test(l)) && /rows\.push\(\{ id8: String\(s\.id\)\.slice\(0, 8\), conv8: s\.conversation_id\.slice\(0, 8\), at: s\.at, kind, paths: win\.map\(\(w\) => w\.path\), portalRows: /.test(as));
t("台本: 試しの会話を数えない・送信より前の通だけで道を決める", as.includes("const notTest = (c: string | null | undefined) => !!c && !isTestConversation(c) && !isNoLineTestConversation(c);") && as.includes(".filter((m) => Date.parse(m.created_at) <= Date.parse(s.at));") && as.includes("windowShares(sharedReadsOf(msgs, portalOf.get(s.conversation_id) ?? []), s.at, prev)"));
t("台本: 点検に問題があれば終わりの番号 1・読めない時は 止めた:", as.includes("if (bad.length) process.exit(1);") && (as.match(/return fail\(/g) ?? []).length >= 4);

console.log(`shared-property-read-path: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
