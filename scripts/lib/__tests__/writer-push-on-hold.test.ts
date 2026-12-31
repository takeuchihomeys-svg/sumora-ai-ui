// scripts/lib/writer-push-on-hold.ts の試験（2026-12-25 作業員W1・台帳 #1706 ①）＋書き手の CTA の塊・番の契約の記録・写しの形と揃っているかを文字で読む（DB なし・値は作った値）
// 実行: npx tsx scripts/lib/__tests__/writer-push-on-hold.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  brainChoiceOf, freshOf, ctaOf, closeKindOfText, isPush, staffMoveOf, nearestGate, holdRowOf, tallyHold, checkHold, holdLines, cellKey, ctaGroupOf,
  BRAIN_CHOICES, BRAIN_CHOICE_JA, HOLD_CHOICES, WRITER_CHOICES, CTA_KINDS, CTA_JA, PUSH_CLOSES, GATE_MATCH_MS, type HoldInput, type HoldRow, type Gate,
} from "../writer-push-on-hold";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, d?: unknown) => { if (ok) pass++; else { fail++; console.log("  NG  " + name + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };
const G = (o: Partial<Gate> = {}): Gate => ({ tier: "T1", cached: false, stance: null, ...o });

// ── ブレインの選び（上から）──
t("AIX を選んだ（digest.aix・返信の道 aix）→ aix", brainChoiceOf("1:r1p0a0n0", "estimate_sheet") === "aix" && brainChoiceOf("1:r1p0a0n0", null, "aix") === "aix");
t("押し引き wait（写し）→ stance_wait（契約より先）", brainChoiceOf("1:r1p0a0n0", null, "reply", G({ stance: "wait" })) === "stance_wait");
t("契約 :w → wait_line・:o → receive_only（締めだけ :c と一緒でも）", brainChoiceOf("1:r0p0a0n1:c:w", null) === "wait_line" && brainChoiceOf("1:r1p0a0n0:c:o", null) === "receive_only" && brainChoiceOf("1:r1p0a0n1:w", null) === "wait_line");
t("契約 :c だけ → close_only", brainChoiceOf("1:r0p0a0n1:c", null) === "close_only");
t("契約に AIX の問い → aix・約束 → promise・それ以外 → answer_only", brainChoiceOf("1:r0p0a1n0", null) === "aix" && brainChoiceOf("2:r1p1a0n0", null) === "promise" && brainChoiceOf("1:r1p0a0n0", null) === "answer_only" && brainChoiceOf("2:r2p0a0n0", null) === "answer_only");
t("契約の記録が無い・形が違う → unknown（推測で埋めない）", brainChoiceOf(null, null) === "unknown" && brainChoiceOf("r1p0a0n0", null) === "unknown" && brainChoiceOf("1:r1p0a0n0:x", null) === "unknown");
t("押し引き push は契約で決める", brainChoiceOf("1:r1p0a0n0:c", null, null, G({ stance: "push" })) === "close_only");

// ── 新しさ（detectBrainTier と同じ 5秒の線）──
t("見た時刻が最後の通の5秒前まで → 新しい・6秒前 → 古い", freshOf("2026-12-20T03:00:00Z", "2026-12-20T03:00:05Z") && !freshOf("2026-12-20T03:00:00Z", "2026-12-20T03:00:06Z"));
t("見た時刻が無い → 古い・最後の通が無い → 新しい", !freshOf(null, "2026-12-20T03:00:00Z") && freshOf("2026-12-20T03:00:00Z", null));

// ── 書き手の CTA の行（generate-reply の門の順）──
t("写しあり: T1・写しの再利用でない・wait → gated（シグナルがあっても）", ctaOf("peak", true, G({ stance: "wait" })).cta === "gated" && ctaOf("peak", true, G({ stance: "wait" })).exact);
t("写しあり: T1・push か無し → シグナルの行（peak・strong・soft）", ctaOf("peak", false, G()).cta === "peak" && ctaOf("STRONG", false, G({ stance: "push" })).cta === "strong" && ctaOf("soft", true, G()).cta === "soft");
t("写しあり: T2 か写しの再利用 → 古い判断の参考の行（CTA なし）・wait でも門は効かない", ctaOf("strong", true, G({ tier: "T2" })).cta === "stale" && ctaOf("strong", true, G({ cached: true })).cta === "stale" && ctaOf("strong", true, G({ tier: "T2", stance: "wait" })).cta === "stale");
t("写しあり: シグナルなし → none", ctaOf("none", true, G()).cta === "none" && ctaOf(null, true, G()).cta === "none");
t("写しなし: 新しさだけで決める（上限・exact=false）", (() => { const a = ctaOf("strong", true, null), b = ctaOf("strong", false, null), c = ctaOf("none", true, null); return a.cta === "strong" && !a.exact && b.cta === "stale" && c.cta === "none"; })());
t("写しに tier が無い → 写しなしと同じ扱い", ctaOf("peak", true, G({ tier: null })).exact === false);

// ── 締めの型 ──
t("下書きの締めの型（申込・内覧・見積・日の問い＝押す）", closeKindOfText("お申込み頂ければお部屋を抑えさせて頂きます！！") === "invite_apply" && closeKindOfText("ご内覧も可能です！！") === "invite_viewing" && closeKindOfText("御見積書を作成しお送りさせて頂きます！！") === "invite_estimate" && closeKindOfText("ご都合の良いお日にちはございますか") === "ask_schedule");
t("押さない締め（約束・答え・待つ）と空", closeKindOfText("確認させて頂きます！！") === "promise" && closeKindOfText("駐車場ございます！！") === "answer" && closeKindOfText("ごゆっくりご検討くださいませ") === "wait" && closeKindOfText("  ") === null);
t("押す型の名簿", [...PUSH_CLOSES].sort().join() === "ask_schedule,invite_apply,invite_estimate,invite_viewing" && isPush("invite_viewing") && !isPush("promise") && !isPush(null));

// ── スタッフの最初の手 ──
const tx = (text: string, at = "2026-12-20T03:01:00Z", burst = true) => ({ at, burst, text });
t("文だけ → reply・締めの型（まとまりの文をつないで）", (() => { const s = staffMoveOf([tx("駐車場ございます！！"), tx("ご内覧も可能です！！", "2026-12-20T03:01:10Z")], []); return s.route === "reply" && s.close === "invite_viewing"; })());
t("AIX が文より先 → aix（種類）", (() => { const s = staffMoveOf([tx("よろしくお願い致します", "2026-12-20T03:02:00Z")], [{ at: "2026-12-20T03:01:00Z", burst: true, aix_type: "estimate_sheet" }]); return s.route === "aix" && s.aixType === "estimate_sheet"; })());
t("文が先・AIX が後 → reply", staffMoveOf([tx("駐車場ございます！！", "2026-12-20T03:01:00Z")], [{ at: "2026-12-20T03:05:00Z", burst: true, aix_type: "estimate_sheet" }]).route === "reply");
t("まとまりの外（burst=false）は見ない・何も無い → none", staffMoveOf([tx("ご内覧も可能です！！", "2026-12-20T03:01:00Z", false)], [{ at: "2026-12-20T03:00:00Z", burst: false, aix_type: "x" }]).route === "none" && staffMoveOf(null, null).route === "none");

// ── 写しを番に結ぶ ──
t("写し: 前後3分の内の一番近い物・外は結ばない", (() => { const c = [{ sentAt: "2026-12-20T03:01:30Z", k: "a" }, { sentAt: "2026-12-20T03:00:50Z", k: "b" }, { sentAt: "2026-12-20T03:10:00Z", k: "c" }]; return nearestGate(c, "2026-12-20T03:01:00Z")?.k === "b" && nearestGate(c, "2026-12-20T03:20:00Z") === null && nearestGate([], "2026-12-20T03:01:00Z") === null && nearestGate(c, null) === null && GATE_MATCH_MS === 180_000; })());

// ── 1番 ──
const I = (o: Partial<HoldInput>): HoldInput => ({ id: 1, at: "2026-12-20T03:00:00Z", writer: "takeuchi", verdict: "partial", tc: "1:r1p0a0n0:c:w", aix: null, replyMode: "reply", sig: "strong", analyzedTs: "2026-12-20T03:00:00Z", lastCustomerAt: "2026-12-20T03:00:00Z", gate: G(), draft: "ご内覧も可能です！！", staffTexts: [tx("駐車場ございます！！")], staffAix: [], ...o });
t("待つの行を選んだのに STRONG の行が入り下書きだけ押した（押しの強制の番）", (() => { const r = holdRowOf(I({})); return r.choice === "wait_line" && r.hold && r.cta === "strong" && r.exact && r.draftPush && !r.staffPush && r.pushedAlone && r.takeuchi; })());
t("竹内さんも押した → 下書きだけではない", holdRowOf(I({ staffTexts: [tx("ご内覧も可能です！！")] })).pushedAlone === false);
t("スタッフが AIX → 文の締めを比べない（下書きだけ押した に数えない）", holdRowOf(I({ staffAix: [{ at: "2026-12-20T03:00:30Z", burst: true, aix_type: "viewing_invite" }] })).pushedAlone === false);
t("スタッフの番（竹内さんでない）", holdRowOf(I({ writer: "staff" })).takeuchi === false);

// ── 数え ──
const rows: HoldRow[] = [
  holdRowOf(I({ id: 1 })),                                                                  // 待つの行×STRONG・下書きだけ押した・外れ
  holdRowOf(I({ id: 2, staffTexts: [tx("ご内覧も可能です！！")], verdict: "same" })),          // 待つの行×STRONG・両方押した
  holdRowOf(I({ id: 3, tc: "1:r1p0a0n0", sig: "soft", draft: "駐車場ございます！！" })),        // 答えるだけ×SOFT・押さない
  holdRowOf(I({ id: 4, tc: "2:r1p1a0n0", sig: "peak", draft: "確認させて頂きます！！" })),      // 約束×PEAK
  holdRowOf(I({ id: 5, gate: G({ stance: "wait" }) })),                                     // 押し引き wait×門
  holdRowOf(I({ id: 6, aix: "estimate_sheet" })),                                           // AIX（区分の外）
  holdRowOf(I({ id: 7, tc: null, gate: null })),                                             // 分からない（区分の外）
];
const tl = tallyHold(rows);
t("選びの数", tl.byChoice.get("wait_line") === 2 && tl.byChoice.get("answer_only") === 1 && tl.byChoice.get("promise") === 1 && tl.byChoice.get("stance_wait") === 1 && tl.byChoice.get("aix") === 1 && tl.byChoice.get("unknown") === 1);
t("待つ／答えるだけ×PEAK・STRONG: 番2・下書き押した2・送った文 1・下書きだけ1・外れ1", (() => { const c = tl.hold.get("peak_strong"); return !!c && c.n === 2 && c.replyBoth === 2 && c.draftPush === 2 && c.staffPush === 1 && c.pushedAlone === 1 && c.miss === 1 && c.exact === 2; })(), tl.hold.get("peak_strong"));
t("待つ／答えるだけ×CTA なし に wait の門の番（gated）が入る", tl.hold.get("no_cta")?.n === 1 && tl.ctaKinds.get("gated") === 1);
t("約束×PEAK は待つの合計に入らず、選びごとに残る", tl.cells.get(cellKey("promise", "peak_strong"))?.n === 1 && [...tl.hold.values()].reduce((a, c) => a + c.n, 0) === 4);
t("AIX・分からないは区分の外（CTA の数にも入らない）", [...tl.ctaKinds.values()].reduce((a, n) => a + n, 0) === 5);
t("点検: 正しい数は問題なし", checkHold(tl).length === 0, checkHold(tl));
t("スタッフが AIX を先に押した番は数えるが、文どうしの比べに入れない", (() => { const c = tallyHold([holdRowOf(I({ id: 8, staffAix: [{ at: "2026-12-20T03:00:30Z", burst: true, aix_type: "viewing_invite" }] }))]).hold.get("peak_strong"); return !!c && c.n === 1 && c.replyBoth === 0 && c.draftPush === 0 && c.miss === 1; })());
t("点検（自己点検）: 区分を1つ消すと合計の食い違いで止まる", (() => { const b = tallyHold(rows); b.cells.delete(cellKey("promise", "peak_strong")); return checkHold(b).some((x) => x.includes("区分の合計")); })());
t("点検（自己点検）: 押した数が比べた数を超えると止まる", (() => { const b = tallyHold(rows); const c = b.hold.get("peak_strong")!; c.draftPush = c.replyBoth + 1; return checkHold(b).some((x) => x.includes("押した数")); })());
t("点検（自己点検）: 選びの数を1つ増やすと番と食い違う", (() => { const b = tallyHold(rows); b.byChoice.set("aix", 5); return checkHold(b).some((x) => x.includes("選びの合計")); })());
t("CTA の区分", ctaGroupOf("peak") === "peak_strong" && ctaGroupOf("strong") === "peak_strong" && ctaGroupOf("soft") === "soft" && ctaGroupOf("gated") === "no_cta" && ctaGroupOf("stale") === "no_cta" && ctaGroupOf("none") === "no_cta");
t("出す行: 本文を持たない（締めの型の名前と数だけ）・待つの合計の行がある", (() => { const L = holdLines(tl, "竹内さんの番").join("\n"); return L.includes("待つ／答えるだけを選んだ番（合計）") && L.includes("下書きだけ押した 1（50%）") && !L.includes("ご内覧") && !L.includes("駐車場"); })());
t("名簿: 選び・CTA の名前がそろう・待つの選びは書き手の道", BRAIN_CHOICES.every((c) => !!BRAIN_CHOICE_JA[c]) && CTA_KINDS.every((k) => !!CTA_JA[k]) && [...HOLD_CHOICES].every((c) => WRITER_CHOICES.includes(c)) && !WRITER_CHOICES.includes("aix") && !WRITER_CHOICES.includes("unknown"));

// ── 正本と揃っているか（文字で読む・変わったらここで止まる＝この lib も直す）──
const root = join(__dirname, "..", "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const gr = read("app/api/generate-reply/route.ts");
t("書き手の CTA の門: closingGatedByStance・signalLevel・brainLocalFresh の式が同じ",
  gr.includes(`const closingGatedByStance = brainFreshForMessage && !isCachedMeta && brainMeta.engagement_stance === "wait";`) &&
  gr.includes("const signalLevel = brainLocalFresh ? brainMeta.purchase_signal_level : null;") &&
  gr.includes("const brainLocalFresh = brainFreshForMessage && !isCachedMeta;"));
t("書き手の CTA の塊の順: wait の門 → peak → strong → 古い判断の参考 → soft", (() => {
  const i = [`if (closingGatedByStance) {`, `} else if (signalLevel === "peak") {`, `} else if (signalLevel === "strong") {`, `} else if (!brainLocalFresh && ["peak", "strong", "soft"].includes(brainMeta.purchase_signal_level ?? "")) {`, `} else if (signalLevel === "soft") {`].map((s) => gr.indexOf(s));
  return i.every((x) => x > 0) && i.every((x, k) => k === 0 || x > i[k - 1]) && i[4] - i[0] < 8000;
})());
t("写し（tpo_debug）に tier・isCachedMeta・押し引きが残る", gr.includes("tier: tierResult.tier,") && /rawAction, effectiveAction, isCachedMeta,/.test(gr) && gr.includes("brainStrategy: brainStrategy ? { engagement_stance: brainStrategy.engagement_stance,"));
t("写しは reply_context_snapshot の上の段に広げて残る（save-reply-example）", read("app/api/save-reply-example/route.ts").includes("const base0: Record<string, unknown> | null = tpoDebugBody ? { ...tpoDebugBody,"));
const bl = read("app/lib/brain-layers.ts");
t("番の契約の記録の形（digest.tc）と購買シグナル（digest.sig）",
  bl.includes('return `${c.asks.length}:r${n("reply")}p${n("promise")}a${n("aix")}n${n("none")}${c.close_only ? ":c" : ""}${af === "wait_line" ? ":w" : af === "receive_only" ? ":o" : ""}`;') &&
  bl.includes("sig: str(meta.purchase_signal_level, 10),"));
const bf = read("app/lib/brain-fetch-spec.ts");
t("新しさの線（detectBrainTier）: 5秒の許容・最後の通が無ければ新しい", bf.includes("const FRESHNESS_TOLERANCE_MS = BRAIN_FRESHNESS_TOLERANCE_MS;") && bf.includes("if (staleAgeMs <= FRESHNESS_TOLERANCE_MS) {") && /if \(!lastCustomerMsgAt\) \{[\s\S]{0,200}brainFreshForMessage: true/.test(bf));

// ── 台本の形 ──
const as = read("scripts/audit-writer-push-on-hold.ts");
t("台本: DB に書かない・夜だけ・LLM なし", !/\.(insert|upsert|update|delete)\(/.test(as) && /h >= 8 && h < 22/.test(as) && /force-day/.test(as) && !/llm|openai|deepseek|anthropic/i.test(as.replace(/LLM 0|LLM なし/g, "")));
t("台本: 見張り・判断の記録・写しを頁読みで読む", /fetchAllRowsResult/.test(as) && /from\("line_watch_turns"\)/.test(as) && /from\("brain_decision_logs"\)/.test(as) && /from\("ai_reply_examples"\)/.test(as));
t("台本: 判断の記録は sig・tc・aix だけ（本文の欄を読まない）", /sig:digest->>sig, tc:digest->>tc, aix:digest->>aix/.test(as) && !/digest->>(cs|dir|st|mm)\b/.test(as));
t("台本: 写しは門の4つだけ（下書きの頭・本文を読まない）", /tier:reply_context_snapshot->>tier, cached:reply_context_snapshot->>isCachedMeta, stance:reply_context_snapshot->brainStrategy->>engagement_stance/.test(as) && !/draftHead|sent_reply|ai_draft\b|customer_message/.test(as));
t("台本: 出す行に本文の欄が無い（写しの行は鍵の名簿）", as.split("\n").filter((l) => l.includes("console.log")).every((l) => !/(draft_last|staff_texts|\.text\b|draft\b)(?!\w)/.test(l)) && /rows\.push\(\{ id: r\.id, conv8: /.test(as));
t("台本: 試験の会話を除く・判定あり・判断の id ありの番だけ・点検の問題で 1 で終わる", /const watch = wData\.filter\(\(w\) => notTest\(w\.conversation_id\)\);/.test(as) && /\.not\("verdict", "is", null\)\.not\("decision_id", "is", null\)/.test(as) && /if \(bad\.length\) process\.exit\(1\);/.test(as));
t("台本: 写しは番の会話の物を一番近い時刻で結ぶ・竹内さんの番を28日でも数える", /nearestGate\(exOf\.get\(w\.conversation_id\), w\.staff_first_at\)/.test(as) && /rowsAll\.filter\(\(r\) => r\.takeuchi\)/.test(as) && /28 \* D/.test(as));

console.log(`writer-push-on-hold: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
