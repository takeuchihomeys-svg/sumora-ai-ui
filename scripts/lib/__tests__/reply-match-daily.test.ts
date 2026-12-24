// 2026-12-03 作業員L 2代目（返信の一致の毎日の物差し・竹内さん 12/03「つくる」）
// 実行: npx tsx scripts/lib/__tests__/reply-match-daily.test.ts
import assert from "node:assert/strict";
import { laterAixAfterSameText, classifyTurn, tallyReplyMatch, replyMatchRows, replyMatchMorningLine, pairKindOf, replyMatchMeasuresOn, replyMatchMeasureInfo, withReplyMatchMeasures, REPLY_MATCH_MEASURES, REPLY_MATCH_DEFAULT_ALL, REPLY_MATCH_MEASURE_VERSION, type WatchTurn } from "../reply-match-daily";
let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
const now = Date.parse("2026-12-03T12:00:00Z");
const at = (d: number) => new Date(now - d * 86_400_000).toISOString();
const tk = (o: Partial<WatchTurn> & { vd?: Record<string, unknown> }): WatchTurn => ({ conversation_id: o.conversation_id ?? "c0000001-x", customer_turn_at: o.customer_turn_at ?? at(1), conv_status: o.conv_status ?? "proposing", verdict: o.verdict ?? "same", verdict_detail: { staff_writer: "takeuchi", path: "返信", ...(o.vd ?? {}) }, brain_reply_mode: o.brain_reply_mode ?? "auto_reply", brain_action: o.brain_action ?? null, scene_key: o.scene_key ?? null, draft_last: o.draft_last ?? "物件をお送り致します", staff_texts: o.staff_texts ?? [{ text: "物件をお送り致します" }], staff_aix: o.staff_aix ?? [] });
const same = classifyTurn(tk({}));
t("そのまま一致", same.judgeMatch === true && same.content === "match" && same.edit === "asis" && same.cause === null);
t("従業員の番は数えない", tallyReplyMatch([{ ...tk({}), verdict_detail: { staff_writer: "employee" } }], 30, now).scope === 0);
t("申込以降は外す", classifyTurn(tk({ conv_status: "screening" })).skip === "post_apply");
t("対象外の理由は外す", classifyTurn(tk({ vd: { reason: "promise_fulfilment_only" } })).skip === "promise_fulfilment_only");
const aixAsReply = classifyTurn(tk({ vd: { staff_aix: ["viewing_arrange"] }, staff_texts: [] }));
t("竹内さんは AIX・AI は返信＝AIX の番を返信にした", aixAsReply.judgeMatch === false && aixAsReply.cause === "aix_as_reply");
t("約束の返信→その AIX を直接は一致", classifyTurn(tk({ vd: { staff_aix: ["property_send"], reason: "two_stage_fulfilled" }, staff_texts: [] })).judgeMatch === true);
t("AI は AIX・竹内さんは返信＝場面", classifyTurn(tk({ brain_reply_mode: "aix" })).cause === "scene");
t("食い違う事実＝材料", classifyTurn(tk({ verdict: "different", vd: { facts: { conflict: ["money"], staffOnly: [], draftOnly: [] } } })).cause === "material");
t("名前だけの事実は材料にしない（見張りと同じ）", classifyTurn(tk({ verdict: "partial", vd: { facts: { conflict: [], staffOnly: ["name"], draftOnly: [] }, missing_acts: ["pickup_promise"] } })).cause === "scene");
t("AI だけの事実・聞き返しの違い＝場面", classifyTurn(tk({ verdict: "partial", vd: { facts: { conflict: [], staffOnly: [], draftOnly: ["money"] } } })).cause === "scene" && classifyTurn(tk({ verdict: "partial", vd: { ask: [false, true] } })).cause === "scene");
t("分けられない物は未分類", classifyTurn(tk({ verdict: "partial", vd: { reason: "wording_far" } })).cause === "unclassified");
t("使わなかった（書き直し）", classifyTurn(tk({ verdict: "different", draft_last: "内覧のご都合いかがでしょうか", staff_texts: [{ text: "承知致しました。明日ご連絡致します" }] })).edit === "unused");
const tally = tallyReplyMatch([tk({}), tk({ brain_reply_mode: "aix" }), tk({ vd: { staff_aix: ["viewing_arrange"] }, staff_texts: [] }), tk({ customer_turn_at: at(40) })], 30, now);
t("30日の窓", tally.scope === 3 && tally.replyTurns === 2 && tally.replyMatch === 1 && tally.replyRate === 50 && tally.judgeRate === 33.3);
const rows = replyMatchRows([tally], "2026-12-03");
t("quality_daily の行は scope=all・名前に窓", rows.every((r) => r.scope === "all" && /_30d$/.test(r.metric)) && rows.some((r) => r.metric === "reply_turn:match_30d" && r.value === 50));
t("毎朝の1行", /^- 返信の一致（竹内さんの返信の番・30日）: 50%（1\/2番・目標100%）/.test(replyMatchMorningLine(tally)));
// 2026-12-03 統括役の頼み: 外れを場面の組と粗い型で並べる
const sc1 = classifyTurn(tk({ brain_reply_mode: "aix", brain_action: "property_send", scene_key: "返信:条件提示" }));
t("組: 場面｜AI AIX:種類 → 竹内さん 返信", sc1.pair === "返信:条件提示｜AI AIX:property_send → 竹内さん 返信" && sc1.pairKind === "AI は AIX:property_send → 竹内さんは返信");
const sc2 = classifyTurn(tk({ verdict: "partial", scene_key: "返信:質問", vd: { facts: { conflict: [], staffOnly: [], draftOnly: ["money", "name"] }, draft_acts: ["check_promise"], staff_acts: ["check_promise"] } }));
t("組: AI だけの事実（名前は除く）", sc2.pair === "返信:質問｜AI 返信（check_promise）＋事実:money → 竹内さん 返信（check_promise）" && sc2.pairKind === "AI だけが書いた事実:money");
t("型: 聞き返し・言った事の違い", pairKindOf({ ask: [false, true] }, "reply", "reply") === "竹内さんだけ聞き返した" && pairKindOf({ missing_acts: ["pickup_promise"], extra_acts: ["estimate_promise"] }, "reply", "reply") === "言った事の違い（足りない pickup_promise・余分 estimate_promise）");
const tp = tallyReplyMatch([tk({ brain_reply_mode: "aix", brain_action: "property_send" }), tk({ brain_reply_mode: "aix", brain_action: "property_send", customer_turn_at: at(2) }), tk({})], 30, now);
t("型は多い順で数える", tp.pairKinds.scene?.[0]?.pair === "AI は AIX:property_send → 竹内さんは返信" && tp.pairKinds.scene?.[0]?.n === 2 && tp.pairs.scene?.length === 1);
t("一致の番には組を付けない", classifyTurn(tk({})).pair === null);
console.log(`reply-match-daily ok ${n}`);

// 2026-12-21 W2（REPLY_MATCH_LATER_AIX）: 同じ中身の文を送った後に次の手の AIX（実物 58ae93f3@12-10・abf339a5@12-19 の形）
{
  const later = tk({ brain_reply_mode: "auto_reply", verdict: "same_meaning", vd: { reason: "acts_equal_close", staff_aix: ["property_check_result"] }, draft_last: "募集状況確認させて頂きます！！", staff_texts: [{ text: "募集状況確認させて頂きます！！" }] });
  const prevL = process.env.REPLY_MATCH_LATER_AIX;
  delete process.env.REPLY_MATCH_LATER_AIX;
  t("LATER_AIX off: 今まで通り外れ", classifyTurn(later).judgeMatch === false);
  process.env.REPLY_MATCH_LATER_AIX = "on";
  t("LATER_AIX on: 一致", classifyTurn(later).judgeMatch === true && classifyTurn(later).cause === null);
  t("LATER_AIX on: 文が違えば外れのまま", classifyTurn({ ...later, verdict: "partial", verdict_detail: { ...later.verdict_detail, reason: "acts_missing" } }).judgeMatch === false);
  t("LATER_AIX on: 見張りが AIX の理由（text_but_aix）は外れのまま", classifyTurn({ ...later, verdict: "same_meaning", verdict_detail: { ...later.verdict_detail, reason: "text_but_aix" } }).judgeMatch === false);
  t("LATER_AIX: AI が AIX の番には効かない", !laterAixAfterSameText({ aiRoute: "aix", staffRoute: "aix", verdict: "same", reason: "exact" }));
  if (prevL === undefined) delete process.env.REPLY_MATCH_LATER_AIX; else process.env.REPLY_MATCH_LATER_AIX = prevL;
  console.log("reply-match-daily LATER_AIX ok");
}

// 2026-12-24 W1 午後（統括役・KB 31314d83 ②）: AIX_BY_TEXT_KINDS・AIX_SAME_TEXT は既定 all（記録だけ）・ESTIMATE_BY_TEXT と BURST_ROUTE は off のまま。
//   毎日の数字に数え方の版と on の名前・前の数え方の数を残す（文は全部作り物）
{
  const E: Record<string, string | undefined> = {};
  t("既定（env なし）: on は KINDS と SAME_TEXT の2本だけ", replyMatchMeasuresOn(E).join() === "REPLY_MATCH_AIX_BY_TEXT_KINDS,REPLY_MATCH_AIX_SAME_TEXT");
  t("既定 all の名簿は2本・6本の名簿に入っている", REPLY_MATCH_DEFAULT_ALL.join() === "REPLY_MATCH_AIX_BY_TEXT_KINDS,REPLY_MATCH_AIX_SAME_TEXT" && REPLY_MATCH_DEFAULT_ALL.every((k) => REPLY_MATCH_MEASURES.includes(k)) && REPLY_MATCH_MEASURES.length === 6);
  t("env=off で2本とも止まる・ESTIMATE と BURST は env=on の時だけ", replyMatchMeasuresOn({ REPLY_MATCH_AIX_BY_TEXT_KINDS: "off", REPLY_MATCH_AIX_SAME_TEXT: "off" }).length === 0
    && replyMatchMeasuresOn({ REPLY_MATCH_AIX_ESTIMATE_BY_TEXT: "on", REPLY_MATCH_BURST_ROUTE: "on" }).join() === "REPLY_MATCH_BURST_ROUTE,REPLY_MATCH_AIX_BY_TEXT_KINDS,REPLY_MATCH_AIX_SAME_TEXT,REPLY_MATCH_AIX_ESTIMATE_BY_TEXT");
  const info = replyMatchMeasureInfo(E);
  t("数え方の版と前の数え方（既定 all の2本を除く）", info.version === REPLY_MATCH_MEASURE_VERSION && /^\d{4}-\d{2}-\d{2}$/.test(info.version) && info.on.length === 2 && info.prevOn.length === 0);
  t("前の数え方は env で on にした物を残す", replyMatchMeasureInfo({ REPLY_MATCH_LATER_AIX: "on" }).prevOn.join() === "REPLY_MATCH_LATER_AIX");
  // 同じ文の番（AI は AIX・手打ちが下書きと同じ文）: 既定で一致・前の数え方で外れ
  const sameT = tk({ brain_reply_mode: "aix", brain_action: "condition_hearing", verdict: "same", draft_last: "下記にご入力ください！！", vd: { reason: "exact", path: "AIX" }, staff_texts: [{ text: "下記にご入力ください！！" }] });
  const keep = REPLY_MATCH_MEASURES.map((k) => [k, process.env[k]] as const);
  for (const k of REPLY_MATCH_MEASURES) delete process.env[k];
  const cur = tallyReplyMatch([sameT, tk({})], 30, now);
  const prev = withReplyMatchMeasures(replyMatchMeasureInfo().prevOn, () => tallyReplyMatch([sameT, tk({})], 30, now));
  t("既定で同じ文の番は判断の一致・前の数え方は外れ", cur.judgeMatch === 2 && prev.judgeMatch === 1);
  t("withReplyMatchMeasures は呼んだ後に env を戻す", REPLY_MATCH_MEASURES.every((k) => process.env[k] === undefined));
  const rowsM = replyMatchRows([cur], "2026-12-24", undefined, { info: replyMatchMeasureInfo(), prev: [prev] });
  const jm = rowsM.find((r) => r.metric === "reply_turn:judge_30d")!;
  const mm = rowsM.find((r) => r.metric === "reply_turn:match_30d")!;
  t("quality_daily の行: 全部の detail.measure に版と on の名前", rowsM.every((r) => (r.detail.measure as { version?: string; on?: string[] })?.version === REPLY_MATCH_MEASURE_VERSION && (r.detail.measure as { on: string[] }).on.length === 2));
  t("quality_daily の行: judge／match の detail.prev に前の数え方の数", (jm.detail.prev as { value: number; match: number; n: number }).match === 1 && (jm.detail.prev as { n: number }).n === 2 && jm.value === 100 && (mm.detail.prev as { on: string[] }).on.length === 0);
  t("measure を渡さない時は前と同じ detail（measure も prev も無い）", replyMatchRows([cur], "2026-12-24").every((r) => !("measure" in r.detail) && !("prev" in r.detail)));
  const ml = replyMatchMorningLine(cur, null, { info: replyMatchMeasureInfo(), prev30: prev });
  t("毎朝の1行: 末尾に版と on の名前と前の数え方（判断）", ml.includes(`数え方 ${REPLY_MATCH_MEASURE_VERSION} 版（on: AIX_BY_TEXT_KINDS・AIX_SAME_TEXT）`) && ml.includes("前の数え方（AIX_BY_TEXT_KINDS・AIX_SAME_TEXT を off）") && /判断 50%$/.test(ml));
  t("毎朝の1行: measure を渡さない時は前と同じ形", !replyMatchMorningLine(cur).includes("数え方"));
  for (const [k, v] of keep) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  console.log("reply-match-daily 数え方の版 ok");
}
