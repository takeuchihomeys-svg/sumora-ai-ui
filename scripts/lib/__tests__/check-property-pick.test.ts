// npx tsx scripts/lib/__tests__/check-property-pick.test.ts
// 2026-12-24 作業員W1（#1627・d2ea9e87）: AIX【物件確認した】の物件の当ての外れの型の自己点検（合成の値だけ）
import {
  classifySend, finalFieldName, fieldTextMismatch, namesDisjoint, genChangeFor, genSessions, sessionUse,
  manualWithoutAix, manualReportKind, prefillFieldOf, SEND_KIND_JA, SESSION_USE_JA,
  type CheckSendRow, type CheckGenRow,
} from "../check-property-pick";

let n = 0;
const t = (name: string, ok: boolean, info?: unknown) => { n++; if (!ok) { console.error("NG:", name, info ?? ""); process.exitCode = 1; } };

const C1 = "00000000-0000-4000-8000-000000000001";
const C2 = "00000000-0000-4000-8000-000000000002";
const A = "サンプルハイツ北堀江";
const B = "モデルコート西長堀";
const rep = (name: string) => `お送り頂きました${name}の募集状況確認させて頂きましたところ、現在募集中のお部屋となっております！！`;
const send = (o: Partial<CheckSendRow>): CheckSendRow => ({ id: "s1", conversation_id: C1, at: "2026-12-01T10:00:00.000Z", check_pattern: "available", property_names: null, prefill: null, text: null, ...o });
const gen = (o: Partial<CheckGenRow>): CheckGenRow => ({ id: "g1", conversation_id: C1, at: "2026-12-01T09:50:00.000Z", check_pattern: "available", names: null, text: null, ...o });
const pre = (value: string, kept: boolean, final?: string, source = "customer_shared") => ({ checkPropNames0: { value, source, kept, ...(final !== undefined ? { final } : {}) } });

// --- 型の名前の表 ---
t("型の日本語の表が全部の型にある", Object.keys(SEND_KIND_JA).length === 10 && Object.values(SEND_KIND_JA).every((s) => s.length > 0));
t("回の使われ方の表が4つ", Object.keys(SESSION_USE_JA).length === 4);

// --- 先入れの欄 ---
t("物件名の欄でない先入れ（sendMode）は見ない", prefillFieldOf({ sendMode: { value: "now", source: "brain", kept: true } }) === null);
t("空の値の先入れは見ない", prefillFieldOf({ checkPropNames0: { value: " ", source: "customer_shared", kept: true } }) === null);
t("物件なかった の欄も見る", prefillFieldOf({ checkUnavailablePropName: { value: A, source: "customer_shared", kept: true } })?.field === "checkUnavailablePropName");

// --- A 先入れあり ---
t("A1 そのまま", classifySend(send({ prefill: pre(`${A} 101号室`, true) })).kind === "A1_kept");
t("A2 表記だけ（号室の書き方）", classifySend(send({ prefill: pre(`${A}101`, false, `${A} 101号室`) })).kind === "A2_format_only", classifySend(send({ prefill: pre(`${A}101`, false, `${A} 101号室`) })));
t("A3 号室を足した", classifySend(send({ prefill: pre(A, false, `${A} 101号室`) })).kind === "A3_room_added_or_removed");
t("A4 同じ建物の別の号室", classifySend(send({ prefill: pre(`${A} 101号室`, false, `${A} 202号室`) })).kind === "A4_other_room");
t("A5 別の物件に選び直した", classifySend(send({ prefill: pre(`${A} 101号室`, false, `${B} 202号室`) })).kind === "A5_other_property");
t("A6 消して空で送った", classifySend(send({ prefill: pre(`${A} 101号室`, false, "") })).kind === "A6_cleared");
t("A の出所を返す", classifySend(send({ prefill: pre(A, true, undefined, "conversation") })).source === "conversation");

// --- B 先入れなし ---
t("B1 人が入れた", classifySend(send({ property_names: [`${B} 202号室`] })).kind === "B1_staff_filled");
t("B2a 空のまま・本文に物件名", classifySend(send({ text: rep(`${A} 101号室`) })).kind === "B2a_empty_text_has_name", classifySend(send({ text: rep(`${A} 101号室`) })));
t("B2b 空のまま・本文にも無い（お送り頂きました物件）", classifySend(send({ text: "お送り頂きました物件につきまして募集状況確認させて頂きましたところ、現在募集中となっております！！" })).kind === "B2b_empty_no_name");
t("B2c 空で送った→サーバーが埋めた（記録の名前があっても人が入れた扱いにしない）",
  classifySend(send({ property_names: [A], prefill: { check_name_fill: { value: A, source: "customer_shared", kept: true } } })).kind === "B2c_empty_server_filled");

// --- 欄と文 ---
t("欄の名前: 直した値", finalFieldName(send({ prefill: pre(A, false, B) })) === B);
t("欄の名前: サーバーの埋めは欄ではない", finalFieldName(send({ property_names: [A], prefill: { check_name_fill: { value: A, source: "customer_shared", kept: true } } })) === null);
t("欄と文が同じ物件", fieldTextMismatch(send({ prefill: pre(`${A} 101号室`, true), text: rep(`${A} 101号室`) })) === false);
t("欄と文が別の物件", fieldTextMismatch(send({ prefill: pre(`${A} 101号室`, true), text: rep(`${B} 202号室`) })) === true);
t("文に名前が無い時は比べない", fieldTextMismatch(send({ prefill: pre(A, true), text: "現在募集中となっております" })) === null);
t("並びの比べ: 同じ物件が1つでもあれば違わない", namesDisjoint([A, B], [`${B} 202号室`]) === false && namesDisjoint([A], [B]) === true && namesDisjoint([], [A]) === null);

// --- 生成の後 ---
const s0 = send({ at: "2026-12-01T10:00:00.000Z", prefill: pre(`${B} 202号室`, true), text: rep(`${B} 202号室`) });
t("生成なし", genChangeFor(s0, [], null).gens === 0);
const g1 = gen({ id: "g1", at: "2026-12-01T09:40:00.000Z", names: [`${A} 101号室`], text: rep(`${A} 101号室`) });
const g2 = gen({ id: "g2", at: "2026-12-01T09:55:00.000Z", names: [`${B} 202号室`], text: rep(`${B} 202号室`) });
const ch = genChangeFor(s0, [g1, g2], null);
t("生成し直しで物件を変えた", ch.gens === 2 && ch.regenOtherProperty === true && ch.lastGenFieldDiffers === false && ch.textNameChanged === false, ch);
const ch2 = genChangeFor(send({ prefill: pre(`${B} 202号室`, true), text: rep(`${B} 202号室`) }), [g1], null);
t("最後の生成と欄が違う・文で直した", ch2.lastGenFieldDiffers === true && ch2.textNameChanged === true && ch2.regenOtherProperty === false, ch2);
t("前の送信より前の生成は数えない", genChangeFor(s0, [g1, g2], "2026-12-01T09:50:00.000Z").gens === 1);
t("60分より前の生成は数えない", genChangeFor(s0, [gen({ at: "2026-12-01T08:30:00.000Z", names: [A] })], null).gens === 0);
t("別の会話の生成は数えない", genChangeFor(s0, [gen({ conversation_id: C2, names: [A] })], null).gens === 0);

// --- 生成の回・使われたか ---
const gs = genSessions([
  gen({ id: "a", at: "2026-12-01T09:00:00.000Z" }), gen({ id: "b", at: "2026-12-01T09:50:00.000Z" }),
  gen({ id: "c", at: "2026-12-01T12:00:00.000Z" }), gen({ id: "d", conversation_id: C2, at: "2026-12-01T09:10:00.000Z" }),
]);
t("回に束ねる（60分以内は同じ回・会話ごと）", gs.length === 3 && gs[0].gens.length === 2 && gs[0].end === "2026-12-01T09:50:00.000Z", gs.map((s) => [s.conversation_id.slice(-1), s.gens.length]));
const sess = gs[0];
t("使われた", sessionUse(sess, { checkSends: [{ conversation_id: C1, at: "2026-12-01T10:05:00.000Z" }], manualReports: [], otherAix: [] }) === "used");
t("使わず手打ち", sessionUse(sess, { checkSends: [], manualReports: [{ conversation_id: C1, at: "2026-12-01T10:30:00.000Z" }], otherAix: [] }) === "unused_manual_report");
t("使わず別の AIX", sessionUse(sess, { checkSends: [], manualReports: [], otherAix: [{ conversation_id: C1, at: "2026-12-01T10:30:00.000Z" }] }) === "unused_other_aix");
t("120分を過ぎた送信は使われた扱いにしない", sessionUse(sess, { checkSends: [{ conversation_id: C1, at: "2026-12-01T12:10:00.000Z" }], manualReports: [], otherAix: [] }) === "unused_nothing");
t("別の会話の送信は見ない", sessionUse(sess, { checkSends: [{ conversation_id: C2, at: "2026-12-01T10:05:00.000Z" }], manualReports: [], otherAix: [] }) === "unused_nothing");

// --- 手打ち ---
t("AIX を開かず手打ち", manualWithoutAix({ conversation_id: C1, at: "2026-12-01T15:00:00.000Z" }, [{ conversation_id: C1, at: "2026-12-01T09:00:00.000Z" }], []) === true);
t("前に生成があれば手打ちだけには数えない", manualWithoutAix({ conversation_id: C1, at: "2026-12-01T10:00:00.000Z" }, [{ conversation_id: C1, at: "2026-12-01T09:30:00.000Z" }], []) === false);
t("AIX の送信の直後の通は数えない", manualWithoutAix({ conversation_id: C1, at: "2026-12-01T10:02:00.000Z" }, [], [{ conversation_id: C1, at: "2026-12-01T10:00:00.000Z" }]) === false);
t("募集状況とそれ以外", manualReportKind("現在募集に出ていないお部屋となっております") === "availability" && manualReportKind("管理会社に確認させて頂きましたところ、ペット飼育可能との事です") === "other");

console.log(process.exitCode ? `NG（${n}件中に失敗あり）` : `ok ${n}件`);
