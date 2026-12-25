// scripts/lib/reply-miss-chain.ts の試験（2026-12-25 作業員W1・台帳 #1722）＋ scripts/reply-miss-chain.ts の形（DB なし・値は作った値）
// 実行: npx tsx scripts/lib/__tests__/reply-miss-chain.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chainOf, chainTally, checkChain, chainLines, fcFocusOf, rankLinks, chainQualityRows, CHAIN_QUALITY_VERSION, CHAIN_LINKS, CHAIN_LABEL, CHAIN_REST, OTHER_DRAFT_KEY, type ChainInput, type ChainOut } from "../reply-miss-chain";
import { FOCUS_KINDS } from "../../../app/lib/conductor-focus";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, d?: unknown) => { if (ok) pass++; else { fail++; console.log("  NG  " + name + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };
const base: ChainInput = { id: 1, at: "2026-12-20T03:00:00Z", hasDecision: true, av: null, fc: null, goldAnatomy: null, goldRule: null, pickerMiss: null, rc: null, hnet: null };
const I = (o: Partial<ChainInput>): ChainInput => ({ ...base, ...o });

// ── 名簿と順（KB f4aa3d24 の順: 材料→読み→統括の重点→ブレインの道→AIX のボタン・ピッカー→書き手→最終の点検・上書きは書き手の前・判断が無いのは一番上）──
t("つなぎの順", CHAIN_LINKS.join(",") === "no_brain,material,read,focus,route,aix,override,gen,final");
t("札の番号がつなぎの順（⓪〜⑧）", CHAIN_LINKS.every((l, k) => CHAIN_LABEL[l].startsWith("⓪①②③④⑤⑥⑦⑧"[k])), CHAIN_LINKS.map((l) => CHAIN_LABEL[l]));
t("切れ目なしの3つ", CHAIN_REST.join(",") === "wording,label,none");
t("重点の種類は conductor-focus の名簿", FOCUS_KINDS.includes("relation") && FOCUS_KINDS.includes("promise_keep"));

// ── digest.fc の読み ──
t("fc: 下の種類と束を外す", fcFocusOf("promise_make:check_estima") === "promise_make" && fcFocusOf("close|束:close(30件・64%)") === "close" && fcFocusOf("answer:fact|束:promise_keep(30件・36%)") === "answer");
t("fc: 種類でない・空は null", fcFocusOf("xyz|束") === null && fcFocusOf(null) === null && fcFocusOf("") === null);

// ── 1番の切れ目 ──
t("判断が無い → ⓪", chainOf(I({ hasDecision: false })).first === "no_brain");
const m1 = chainOf(I({ rc: [{ layer: "gen", key: "gen:dropped_next" }, { layer: "material", key: "material:fact_not_in_material" }, { layer: "read", key: "read:missing_answer" }] }));
t("材料・読み・書き手が切れた番は一番上の材料・broken はつなぎの順", m1.first === "material" && m1.broken.join(",") === "material,read,gen", m1);
t("控えにブレインの方向が無い（古い方針の使い回し）→ ⓪ 届かない", chainOf(I({ rc: [{ layer: "read", key: "read:no_brain_direction:stale" }] })).first === "no_brain");
t("前の写しで控えそのものが無い差だけ → 分からない（none）", chainOf(I({ rc: [{ layer: "read", key: "read:no_brain_direction:no_snapshot" }] })).first === "none");
t("控えが無い差と言い回し → 分からない（言い回しだけにしない）", chainOf(I({ rc: [{ layer: "read", key: "read:no_brain_direction:no_snapshot" }, { layer: "wording", key: "wording:-" }] })).first === "none");
t("直した例の差が言い回しだけ → wording", chainOf(I({ rc: [{ layer: "wording", key: "wording:-" }] })).first === "wording" && chainOf(I({ rc: [] })).first === "wording");
t("直した例も印も無い → none", chainOf(I({})).first === "none");
t("申込の後の番 → 対象外", chainOf(I({ rc: [{ layer: "judge", key: "judge:post_apply" }, { layer: "material", key: "material:x" }] })).first === "out");
t("返信の欄で送った確認の結果（judge）→ ④ 道", chainOf(I({ rc: [{ layer: "judge", key: "judge:aix_not_reply:brain_reply" }] })).first === "route");
t("上書き・最終の層", chainOf(I({ rc: [{ layer: "override", key: "B03" }] })).first === "override" && chainOf(I({ rc: [{ layer: "final", key: "F02" }] })).first === "final");
// 返信の道の文の外れの分け（classifyMiss の名前）: F1〜F4 → ④ 道・C → ① 材料・D → ⑥ 上書き・N → 切れ目なし・要読む → 分からない
t("文の外れの分け F1〜F4 → ④ 道", ["F1", "F2", "F3", "F4"].every((c) => chainOf(I({ mc: c })).first === "route" && chainOf(I({ mc: c })).why.includes(`route:mc:${c}`)));
t("文の外れの分け C → ① 材料・D → ⑥ 上書き", chainOf(I({ mc: "C" })).first === "material" && chainOf(I({ mc: "D" })).first === "override");
t("文の外れの分け N（言い回しだけ）→ wording・直した例が無くても", chainOf(I({ mc: "N" })).first === "wording" && chainOf(I({ mc: "N", rc: [{ layer: "read", key: "read:no_brain_direction:no_snapshot" }] })).first === "wording");
t("文の外れの分け 要読む → 分からない（印にしない）・無い番も前のまま", chainOf(I({ mc: "要読む:A/B" })).first === "none" && chainOf(I({ mc: "要読む:E" })).first === "none" && chainOf(I({ mc: null })).first === "none" && chainOf(I({})).first === "none");
t("文の外れの分け D と直した例の材料 → 上の ① 材料（つなぎの順）", (() => { const o = chainOf(I({ mc: "D", rc: [{ layer: "material", key: "material:x" }] })); return o.first === "material" && o.broken.join(",") === "material,override"; })());
// 次の物差しの other_draft（下書きが写しの生成と別＝✨ 改善・整える の後も写しは前の生成のまま）は切れにしない
t("写しの生成と別の下書きの差だけ → 分からない（none・⑧ にしない）", OTHER_DRAFT_KEY === "final:unknown_exit:other_draft" && chainOf(I({ rc: [{ layer: "final", key: OTHER_DRAFT_KEY }] })).first === "none" && !chainOf(I({ rc: [{ layer: "final", key: OTHER_DRAFT_KEY }] })).broken.includes("final"));
t("写しの生成と別の下書きの差＋材料 → ① 材料（ほかの差は数える）", chainOf(I({ rc: [{ layer: "final", key: OTHER_DRAFT_KEY }, { layer: "material", key: "material:x" }] })).first === "material");
t("ほかの分けの unknown_exit（after_gen・regen）は ⑧ のまま", chainOf(I({ rc: [{ layer: "final", key: "final:unknown_exit:after_gen" }] })).first === "final" && chainOf(I({ rc: [{ layer: "final", key: "final:unknown_exit:regen" }] })).first === "final" && chainOf(I({ rc: [{ layer: "gen", key: "gen:writer_rewrite" }] })).first === "gen");
// AIX の判定
t("ブレインは返信・竹内さんは AIX（unexpected）→ ④ 道", chainOf(I({ av: "unexpected" })).first === "route" && chainOf(I({ av: "not_pressed" })).first === "route");
t("どちらも AIX でボタンが違う（other）→ ⑤", chainOf(I({ av: "other" })).first === "aix");
t("ボタンは合いピッカーが違う → ⑤（分からない時は数えない）", chainOf(I({ av: "same", pickerMiss: true })).first === "aix" && chainOf(I({ av: "same", pickerMiss: null })).first === "none");
// AIX の外れの原因の軸
t("H2 → ①・H3/H4/H5 → ②・H6 → ⑥・H1 → ⑤・H8 → ⓪", chainOf(I({ av: "other", hnet: { cause: "H2" } })).first === "material" && ["H3", "H4", "H5"].every((c) => chainOf(I({ av: "other", hnet: { cause: c } })).first === "read")
  && chainOf(I({ av: "other", hnet: { cause: "H6" } })).first === "aix" && chainOf(I({ hnet: { cause: "H6" } })).first === "override" && chainOf(I({ hnet: { cause: "H1" } })).first === "aix" && chainOf(I({ av: "other", hnet: { cause: "H8" } })).first === "no_brain");
t("H6 と other は上の ⑤ が最初・⑥ も broken に残る", chainOf(I({ av: "other", hnet: { cause: "H6" } })).broken.join(",") === "aix,override");
t("H7（正解の印の揺れ）だけ → label・H7 でも切れがあればそちら", chainOf(I({ hnet: { cause: "H7" } })).first === "label" && chainOf(I({ av: "other", hnet: { cause: "H7" } })).first === "aix");
// 統括の重点（解剖の正解だけで切れに数える）
t("重点が解剖と違う → ③", chainOf(I({ fc: "relation|束:close(30件・47%)", goldAnatomy: "promise_make" })).first === "focus");
t("重点が合う → 切れなし", chainOf(I({ fc: "promise_make:search", goldAnatomy: "promise_make" })).first === "none");
t("人だけが知る事で分かれる組（relation↔promise_keep）は切れにしない", chainOf(I({ fc: "relation", goldAnatomy: "promise_keep" })).first === "none" && chainOf(I({ fc: "promise_keep", goldAnatomy: "relation" })).first === "none");
t("解剖が無ければ重点の切れは数えない（決まった札は参考だけ）", chainOf(I({ fc: "relation", goldRule: "promise_make" })).first === "none" && chainOf(I({ fc: "relation", goldRule: "promise_make" })).focusRef === "miss");
t("参考の合う・人だけ", chainOf(I({ fc: "close", goldRule: "close" })).focusRef === "hit" && chainOf(I({ fc: "relation", goldRule: "promise_keep" })).focusRef === "human" && chainOf(I({ fc: null, goldRule: "close" })).focusRef === null);
t("重点（③）は道（④）より上", chainOf(I({ fc: "relation", goldAnatomy: "close", av: "unexpected" })).first === "focus" && chainOf(I({ fc: "relation", goldAnatomy: "close", av: "unexpected" })).broken.join(",") === "focus,route");
t("読み（②）は重点（③）より上", chainOf(I({ fc: "relation", goldAnatomy: "close", rc: [{ layer: "read", key: "read:missing_next" }] })).first === "read");
t("正解の重点が名簿の外なら数えない", chainOf(I({ fc: "relation", goldAnatomy: "xyz" })).first === "none");
t("印（why）は つなぎ:鍵", m1.why.join(",") === "gen:gen:dropped_next,material:material:fact_not_in_material,read:read:missing_answer", m1.why);

// ── 数えと点検 ──
const outs: ChainOut[] = [
  chainOf(I({ id: 1, av: "other" })), chainOf(I({ id: 2, av: "other", hnet: { cause: "H2" } })), chainOf(I({ id: 3, rc: [{ layer: "gen", key: "gen:dropped_next" }] })),
  chainOf(I({ id: 4, rc: [{ layer: "wording", key: "wording:-" }] })), chainOf(I({ id: 5, hasDecision: false, av: "unexpected" })), chainOf(I({ id: 6, av: "other" })),
];
const tl = chainTally(outs);
t("最初の数: aix 2・material 1・gen 1・wording 1・no_brain 1", tl.first.get("aix") === 2 && tl.first.get("material") === 1 && tl.first.get("gen") === 1 && tl.first.get("wording") === 1 && tl.first.get("no_brain") === 1, [...tl.first]);
t("どこかで切れた番: aix 3（最初でない 2 番の分も）・route 1", tl.any.get("aix") === 3 && tl.any.get("route") === 1, [...tl.any]);
t("例は行 id", JSON.stringify(tl.examples.get("aix")) === "[1,6]");
t("点検: 正しい数えは問題なし", checkChain(outs, tl).length === 0, checkChain(outs, tl));
// 悪い入力の止め（壊れた数え・最初が一番上でない・順が逆）
t("点検: 最初が一番上でない番を止める", checkChain([{ id: 9, at: "", first: "gen", broken: ["material", "gen"], why: [], focusRef: null }], chainTally([{ id: 9, at: "", first: "gen", broken: ["material", "gen"], why: [], focusRef: null }])).some((b) => /一番上の material でない/.test(b)));
t("点検: broken の順が逆を止める", checkChain([{ id: 9, at: "", first: "material", broken: ["gen", "material"], why: [], focusRef: null }], chainTally([{ id: 9, at: "", first: "material", broken: ["gen", "material"], why: [], focusRef: null }])).some((b) => /つなぎの順でない/.test(b)));
t("点検: 切れが無いのにつなぎの印を止める", checkChain([{ id: 9, at: "", first: "aix", broken: [], why: [], focusRef: null }], chainTally([{ id: 9, at: "", first: "aix", broken: [], why: [], focusRef: null }])).some((b) => /切れが無いのに/.test(b)));
t("点検: 和が番の数と違う（数えの取り違え）を止める", checkChain(outs, chainTally(outs.slice(1))).some((b) => /和/.test(b)));
t("点検: 名簿に無い印を止める", checkChain([{ id: 9, at: "", first: "xyz" as never, broken: [], why: [], focusRef: null }], chainTally([{ id: 9, at: "", first: "xyz" as never, broken: [], why: [], focusRef: null }])).some((b) => /名簿に無い/.test(b)));
const lines = chainLines("全部の記録", outs);
t("行: 見出しに番の数・多い順（aix が先頭）", /外れ 6番/.test(lines[0]) && /⑤ AIX のボタン・ピッカー/.test(lines[1]) && /どこかで切れた番 3/.test(lines[1]) && /例 1 6/.test(lines[1]), lines);
t("行: 最初でないが切れていたつなぎ（route）", lines.some((l) => /最初ではないが切れていた: ④ ブレインの道（返信か AIX か） 1/.test(l)), lines);
t("行: 参考の重点（ある時だけ）", !lines.some((l) => /参考: 重点/.test(l)) && chainLines("x", [chainOf(I({ fc: "close", goldRule: "close" }))]).some((l) => /参考: 重点を決まった札.*合う 1/.test(l)));

// ── 判定の迷い（verdict_detail.uncertain）は切れ目を変えず別に数える（#1703）──
const d1 = chainOf(I({ av: "other", judgeDoubt: true }));
t("迷い: 切れ目は変えず印だけ付く・無い番は false", d1.first === "aix" && d1.broken.join(",") === "aix" && d1.doubt === true && chainOf(I({ av: "other" })).doubt === false && chainOf(I({ av: "other", judgeDoubt: null })).doubt === false, d1);
t("迷い: 申込の後の番（対象外）にも印は残る", (() => { const o = chainOf(I({ judgeDoubt: true, rc: [{ layer: "judge", key: "judge:post_apply" }] })); return o.first === "out" && o.doubt === true; })());
const douts: ChainOut[] = [chainOf(I({ id: 11, av: "other", judgeDoubt: true })), chainOf(I({ id: 12, av: "other", judgeDoubt: true })), chainOf(I({ id: 13, rc: [{ layer: "material", key: "material:x" }] })), chainOf(I({ id: 14, judgeDoubt: true }))];
const dt = chainTally(douts);
t("迷い: 最初の印ごとに数える（aix 2・none 1・material 0）", dt.doubt.get("aix") === 2 && dt.doubt.get("none") === 1 && !dt.doubt.has("material") && dt.first.get("aix") === 2, [...dt.doubt]);
t("台帳の順: 件数の多い順（aix 2 → material 1）", rankLinks(dt).map(([l, n]) => `${l}${n}`).join(",") === "aix2,material1", rankLinks(dt));
t("台帳の順: 迷いを除くと aix は 0 で消え material が先頭", rankLinks(dt, true).map(([l, n]) => `${l}${n}`).join(",") === "material1", rankLinks(dt, true));
t("台帳の順: 同じ数はつなぎの順（material → gen）", rankLinks(chainTally([chainOf(I({ id: 1, rc: [{ layer: "gen", key: "gen:x" }] })), chainOf(I({ id: 2, rc: [{ layer: "material", key: "material:x" }] }))])).map(([l]) => l).join(",") === "material,gen");
t("点検: 迷いの数えは正しい形なら問題なし", checkChain(douts, dt).length === 0, checkChain(douts, dt));
t("点検: 迷いが最初の印の番を超える数えを止める", (() => { const tb = chainTally(douts); tb.doubt.set("material", 2); return checkChain(douts, tb).some((b) => /判定の迷い 2 が最初の印の番 1 を超える/.test(b)); })());
const dl = chainLines("全部の記録", douts);
t("行: つなぎの行に うち判定の迷い・まとめの1行（数と割合）", dl.some((l) => /⑤ AIX のボタン・ピッカー.*うち判定の迷い 2/.test(l)) && !dl.some((l) => /① 材料.*うち判定の迷い/.test(l)) && dl.some((l) => /判定の迷い（見張りの判定が言い回しのとても遠い partial）3番（75%）/.test(l)), dl);
t("行: 迷いが無ければまとめの行を出さない", !chainLines("x", outs).some((l) => /判定の迷い（/.test(l)));

// ── 台本の形（scripts/reply-miss-chain.ts を文字で読む）──
const src = readFileSync(join(__dirname, "..", "..", "reply-miss-chain.ts"), "utf8");
t("台本: DB に書くのは --write の quality_daily の upsert 1か所だけ（12/25 #1722 ②・ほかは書かない）", (src.match(/\.(insert|upsert|update|delete)\(/g) ?? []).length === 1 && /sb\.from\("quality_daily"\)\.upsert\(q, \{ onConflict: "day,metric,scope" \}\)/.test(src));
t("台本: 昼は読まない（--force-day だけ）", /if \(h >= 8 && h < 22 && !has\("force-day"\)\)/.test(src));
t("台本: 竹内さんの番・外れだけ", /\.eq\("verdict_detail->>staff_writer", "takeuchi"\)/.test(src) && /\.not\("verdict", "in", "\(na,same,same_meaning\)"\)/.test(src));
t("台本: 読みは全部 頁読み（1回 1,000行で切れない・書く1か所を除く）", (src.match(/sb\.from\(/g) ?? []).length - 1 === (src.match(/fetchAllRowsResult</g) ?? []).length && (src.match(/fetchAllRowsResult</g) ?? []).length === 4);
t("台本: digest は fc だけ（st・lp・mm を読まない）", /select\("id, fc:digest->>fc"\)/.test(src) && !/digest->>(st|lp|mm)|digest->(st|lp|mm)|"digest"|, digest,/.test(src));
t("台本: 解剖は重点と割れの印だけ（本文・お客様の要約を読まない）", /select\("message_id, sent_at, focus:anatomy->>focus, votes:anatomy->focus_votes"\)/.test(src) && !/body|main_line|customer_gist/.test(src.replace(/\/\/.*$/gm, "")));
t("台本: 試しの会話を数えない", /!isTestConversation\(w\.conversation_id\)/.test(src));
t("台本: 写しの行に文を入れない（鍵の名簿）", /rows\.push\(\{ id: o\.id, conv: w\.conversation_id\.slice\(0, 8\), at: o\.at, verdict: w\.verdict, first: o\.first, broken: o\.broken, why: o\.why, focusRef: o\.focusRef, mc, doubt: !!o\.doubt, has: \{ rc: !!input\.rc, hnet: !!input\.hnet, fc: !!fc, anat: !!input\.goldAnatomy \} \}\)/.test(src));
t("台本: 読めない時は 止めた: で終わる", /const fail = \(m: string\): never => \{ console\.error\(`止めた: \$\{m\}`\); process\.exit\(1\); \}/.test(src) && (src.match(/return fail\(/g) ?? []).length >= 8);
t("台本: 点検に問題があれば終わりの番号 1", /if \(bad\.length\) process\.exit\(1\);/.test(src));
t("台本: 直した例は会話の頭8字と時刻の窓で結ぶ（お客様の番の1分前〜最初の手の30分後・一番近い例）", /x\.at >= turnMs - 60_000 && x\.at <= firstMs \+ 30 \* 60_000/.test(src));
t("台本: 解剖は最初の手の前後3分", /Math\.abs\(x\.at - firstMs\) <= 3 \* 60_000/.test(src));
t("台本: --rc-ruler は now か next（ほかは止める）・既定 now", /RC_RULER = arg\("rc-ruler"\) \|\| "now"/.test(src) && /if \(RC_RULER !== "now" && RC_RULER !== "next"\) return fail\(/.test(src));
t("台本: 写しの主の物差しと違えば cmp を読む（前の写しは now）", /verdictsOfRuler<V>\(t, want, j\.ruler === "next" \? "next" : "now"\)/.test(src) && /readRc\(RC, RC_RULER as RootRuler\)/.test(src));
t("台本: 使った物差しを出す", /直した例の差の層 \$\{cover\.rc\}（物差し \$\{RC_RULER\}）/.test(src));
t("台本: 文の外れの分けは毎週の表と同じ classifyMiss（返信の道の文の外れだけ・分けの名前だけ使う）", /import \{ classifyMiss, isTextMiss, type MissRow \} from "\.\.\/app\/lib\/line-watch-miss-cause"/.test(src) && /const mc = isTextMiss\(missRow\) \? classifyMiss\(missRow\)\.cause : null;/.test(src) && !/classifyMiss\(missRow\)\.why/.test(src));
t("台本: 分けの名前を番の材料に渡す", /hnet: hnet\.has\(Number\(w\.id\)\) \? \{ cause: hnet\.get\(Number\(w\.id\)\)! \} : null, mc, judgeDoubt: w\.unc === "true" \};/.test(src) && /if \(mc\) cover\.mc\+\+;/.test(src));
t("台本: verdict_detail は分けに要る欄だけ（理由・文の理由・事実の差の文を読まない）", /path:verdict_detail->>path, facts:verdict_detail->facts, extra_acts:verdict_detail->extra_acts, missing_acts:verdict_detail->missing_acts, sim:verdict_detail->>sim, unc:verdict_detail->>uncertain"/.test(src) && !/verdict_detail->>?(reason|text_reason|fact_diff|later_texts)/.test(src) && !/select\("[^"]*\bverdict_detail\b[,"]/.test(src));

t("台本: 判定の迷いは verdict_detail.uncertain（文字の true だけ）を番の材料に・数えを出す", /unc:verdict_detail->>uncertain/.test(src) && /judgeDoubt: w\.unc === "true"/.test(src) && /if \(input\.judgeDoubt\) cover\.doubt\+\+;/.test(src) && /・判定の迷い \$\{cover\.doubt\}/.test(src));
t("台本: 台帳の案は lib の rankLinks（迷いを除いた順が違う時だけ1行）", /const ranked = rankLinks\(t\), sure = rankLinks\(t, true\);/.test(src) && /if \(sure\.map\(\(\[l\]\) => l\)\.join\(","\) !== ranked\.map\(\(\[l\]\) => l\)\.join\(","\)\) console\.log\(`  判定の迷いを除くと: /.test(src) && !/CHAIN_LINKS\.map/.test(src));

// ── 2026-12-25 W1（#1722 ②）: quality_daily root_chain:* の行（作った番・DB なし）──
{
  const NOW = Date.parse("2026-12-25T13:00:00Z");
  const at = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
  const o = (id: number, d: number, first: ChainOut["first"], broken: ChainOut["broken"], why: string[], doubt = false, focusRef: ChainOut["focusRef"] = null): ChainOut => ({ id, at: at(d), first, broken, why, focusRef, doubt });
  const outs: ChainOut[] = [
    o(1, 3, "focus", ["focus", "gen"], ["focus:fc_vs_anatomy", "gen:no_hand"], true, "miss"),
    o(2, 5, "material", ["material", "focus"], ["material:fact_missing", "focus:fc_vs_anatomy"]),
    o(3, 10, "gen", ["gen"], ["gen:no_hand", "gen:extra_hand"]),
    o(4, 40, "focus", ["focus"], ["focus:fc_vs_anatomy"], false, "hit"),
    o(5, 2, "wording", [], []),
    o(6, 60, "out", [], []),
  ];
  const rows = chainQualityRows(outs, { day: "2026-12-25", recentFromMs: NOW - 28 * 86_400_000, recentDays: 28, ruler: "now", source: "test" });
  const r = (m: string) => rows.find((x) => x.metric === m)!;
  t("root_chain: 窓2つ×（all＋つなぎ9）＝20行・名前は root_chain:<つなぎ>（直近は :28d）・scope takeuchi・晩の日", rows.length === 20 && rows.every((x) => x.scope === "takeuchi" && x.day === "2026-12-25" && x.source === "test")
    && ["all", ...CHAIN_LINKS].every((l) => !!r(`root_chain:${l}`) && !!r(`root_chain:${l}:28d`)), rows.map((x) => x.metric));
  t("root_chain:all: value＝n＝外れの番・最初の印の和＝外れの番（全部 6・28日 4）", r("root_chain:all").value === 6 && r("root_chain:all").n === 6 && r("root_chain:all:28d").value === 4
    && Object.values(r("root_chain:all").detail.first as Record<string, number>).reduce((a, b) => a + b, 0) === 6 && Object.values(r("root_chain:all:28d").detail.first as Record<string, number>).reduce((a, b) => a + b, 0) === 4);
  t("root_chain:<つなぎ>: value＝最初にそこで切れた番・n＝外れの番（分母）・どこかで切れた番・うち迷い", r("root_chain:focus").value === 2 && r("root_chain:focus").n === 6 && r("root_chain:focus").detail.any === 3 && r("root_chain:focus").detail.doubt === 1
    && r("root_chain:focus:28d").value === 1 && r("root_chain:focus:28d").n === 4 && r("root_chain:focus:28d").detail.any === 2 && r("root_chain:gen:28d").value === 1 && r("root_chain:gen:28d").detail.any === 2);
  t("root_chain: 切れが0のつなぎも書く（前の晩との差が読める）・つなぎの和は外れの番を超えない", r("root_chain:final").value === 0 && r("root_chain:no_brain:28d").value === 0 && CHAIN_LINKS.reduce((a, l) => a + r(`root_chain:${l}`).value, 0) <= r("root_chain:all").value);
  t("root_chain: 印の上位はつなぎの名を外して数（多い順・5まで）・例の id は書かない", JSON.stringify(r("root_chain:gen").detail.keys) === JSON.stringify({ no_hand: 2, extra_hand: 1 }) && !JSON.stringify(rows).includes('"examples"'));
  t("root_chain: 形の版・物差し・窓を detail に残す・重点の参考は all の行だけ", rows.every((x) => x.detail.v === CHAIN_QUALITY_VERSION && x.detail.ruler === "now") && r("root_chain:all").detail.window === "all" && r("root_chain:all:28d").detail.window === "28d"
    && JSON.stringify(r("root_chain:all").detail.focus_ref) === JSON.stringify({ hit: 1, miss: 1, human: 0 }) && r("root_chain:focus").detail.focus_ref === undefined);
  const empty = chainQualityRows([], { day: "2026-12-25", recentFromMs: NOW, recentDays: 28, ruler: "now", source: "test" });
  t("root_chain 自己点検: 外れが0でも20行・数は0（NaN を作らない）", empty.length === 20 && empty.every((x) => x.value === 0 && x.n === 0 && Number.isFinite(x.value)));
  const iBad = src.indexOf("const bad = checkChain(outs, t);"), iW = src.indexOf("if (WRITE) {"), iJ = src.indexOf("if (JSON_OUT)");
  t("台本: --write は点検の後・番ごとの印の書き出しの前（壊れた数は書かない）・書かない時は「書かない:」で止めない", iBad > 0 && iW > iBad && iJ > iW && !/if \(WRITE\) \{[\s\S]{0,400}return fail\("書かない/.test(src) && /WRITE = has\("write"\)/.test(src));
}

console.log(`reply-miss-chain: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
