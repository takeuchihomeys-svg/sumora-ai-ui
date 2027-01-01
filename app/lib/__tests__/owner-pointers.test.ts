// app/lib/__tests__/owner-pointers.test.ts — 竹内さんの指摘の帳面の分け方（2026-11-21 作業員N・台帳 #472）
//   実行: npx tsx app/lib/__tests__/owner-pointers.test.ts
import { pointerExamVerdict } from "../owner-pointers-server";
import { pointerKindsOf, pointerAreasOf, canAdvance, pointerFromWorkItem, POINTER_KINDS, isOwnerDecisionKb, ownerQuoteOfContext, pointerFromKb, pointerCoversKb, pointerCoversWorkItem, kbPointerToLink, planPointerSweep, pointerSweepSinceIso, exampleTurnRefsOf, withExampleTurns } from "../owner-pointers";
import { decisionPointerCheck, currentKbId8, pointerStateOfStage, isOtherOnlyPointer, type PointerState } from "../owner-pointers";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };

// 竹内さんの実際の言葉（台帳の引用）
t("画像の読み取り＝読めていない", pointerKindsOf("なんでこれよみとれていないのか？重要なのは、お客さんが反応した画像")[0] === "unread");
t("統括→文生成の連携＝連携が切れている", pointerKindsOf("統括→文生成の連携を細かく（統括が渡した欄が書き手に届き）")[0] === "link_broken");
t("土台を具体的に＝細分化（主）", pointerKindsOf("土台の部分もちゃんと具体的にするように細かく")[0] === "not_subdivided");
t("試験の効率＝試験", pointerKindsOf("試験いまもっと効率よく出来る方法はあるのか").includes("exam"));
t("LINE が重い＝故障", pointerKindsOf("またLINEと繋がりにくかったり重いときがある 原因見つけて改善する").includes("outage"));
t("当たらなければ other", pointerKindsOf("Aでおねがい")[0] === "other");
t("足りていない土台＝土台が無い", pointerKindsOf("この仕組み化に足りていない土台があれば設立する")[0] === "no_foundation" && pointerKindsOf("土台の部分もちゃんと具体的に")[0] === "not_subdivided");
t("built_off の行は off のままを足す", pointerKindsOf("Aでおねがい", { builtOff: true }).includes("left_off"));
t("型の名前は表の CHECK と同じ", pointerKindsOf("画像 連携 細分化 物差し 決まり 既定 off 把握 試験 拾い上げ 重い 材料").every((k) => (POINTER_KINDS as readonly string[]).includes(k)));

t("分野: 2通目と AIX", pointerAreasOf("2通目の訴求の細かいずれ").includes("aix2"));
t("分野: 画像", pointerAreasOf("画像から物件名も把握する").includes("image"));
t("分野: 無ければ other", pointerAreasOf("Aでおねがい")[0] === "other");
t("分野: 拡張・統括Pro は search", pointerAreasOf("統括Proが脳として弱点をすぐ把握")[0] === "search" && pointerAreasOf("自動モードの録画で弱い所")[0] === "search");

t("状態は前にだけ進む", canAdvance("received", "checked") && !canAdvance("on", "fixing") && canAdvance("exam_passed", "closed"));

const p = pointerFromWorkItem({ id: 461, title: "画像: お客様が反応したこちらの画像は必ず読む", requested_quote: "なんでこれよみとれていないのか？", requested_at: "2026-11-21T01:00:00Z", created_at: "2026-11-21T01:00:00Z", stage: "todo", kb_ids: ["abcdef1234"] });
t("台帳の行から: 言葉・型・状態・つなぎ", p.quote.startsWith("なんでこれ") && p.kinds[0] === "unread" && p.state === "received" && p.work_item_ids[0] === 461 && p.kb_ids[0] === "abcdef12" && p.source_ref === "461");
t("台帳 done は ready・dropped は closed", pointerFromWorkItem({ id: 1, title: "x", requested_quote: null, requested_at: null, created_at: "2026-11-11T00:00:00Z", stage: "done" }).state === "ready"
  && pointerFromWorkItem({ id: 2, title: "x", requested_quote: null, requested_at: null, created_at: "2026-11-11T00:00:00Z", stage: "dropped" }).state === "closed");
// 試験の係との受け口（H と決めた: その行の qids だけで見る・揺れだけは進めない）
t("全部比べて悪化なし＝進める", pointerExamVerdict(["q441", "q442"], { compared: ["q441", "q442", "q057"], worseSure: ["q057"], flaky: [] }) === "advance");
t("確かな悪化＝worse", pointerExamVerdict(["q441"], { compared: ["q441"], worseSure: ["q441"], flaky: [] }) === "worse");
t("比べていない qid＝incomplete", pointerExamVerdict(["q441", "q999"], { compared: ["q441"], worseSure: [], flaky: [] }) === "incomplete");
t("揺れだけ＝flaky（進めない）", pointerExamVerdict(["q441"], { compared: ["q441"], worseSure: [], flaky: ["q441"] }) === "flaky");
t("qids が空＝incomplete", pointerExamVerdict([], { compared: [], worseSure: [], flaky: [] }) === "incomplete");
t("引用が無い時は題を言葉の代わりに", pointerFromWorkItem({ id: 3, title: "時系列の把握", requested_quote: null, requested_at: null, created_at: "2026-11-15T00:00:00Z", stage: "building" }).quote === "時系列の把握");

// ── 入口を1つに（2026-12-23 作業員W1・竹内さんの決め 6b99087e）──
{
  t("決定: 題が【決定】", isOwnerDecisionKb({ title: "【決定】竹内さんの指摘は『正解と理由が分かっている外れ』として…", tags: ["分析強化の原則"] }));
  t("決定: 題が【絶対・最優先】", isOwnerDecisionKb({ title: "【絶対・最優先】竹内さんの決定（11/11）: お客様の一通は…", tags: [] }));
  t("決定: 題が「竹内さんの決定」で始まる", isOwnerDecisionKb({ title: "竹内さんの決定（12/02 19時台）: 探す約束へのお礼だけの番は…", tags: [] }));
  t("決定: 札「竹内さんの決定」", isOwnerDecisionKb({ title: "AIX の2通目の型", tags: ["竹内さんの決定", "AIX"] }));
  t("決定でない: 作業員の実装の知見（P2）", !isOwnerDecisionKb({ title: "同じプロバイダーの LINE アカウントは同じ人に同じ userId が付く — …", tags: ["静かに壊れる", "汎用"] }));
  t("決定でない: 題の途中の【決定】は見ない", !isOwnerDecisionKb({ title: "古い行の整理（【決定】の行を3つまとめた）", tags: [] }));

  // 6b99087e の状況（実物の形）: 竹内さんの言葉の後に作業員の読み（元の決め）が続く
  const ctx6b = "竹内さん 12/23 13時「で、返信の質を上げれるのが、一番やから。それだと、間違いがあったとしたら、そこなんでこうなってるのかとか、なんでこんなことが起きてるのかとかっていうのを根本的なところを見つけて、で、他にそういうことが起きてるんちゃうかっていうところも根本的な原因を見つけて、で、改善するような考えになってるのかな。例えば俺から指摘あったら、俺から指摘あったことが結果となったら、結構その理由わかると思うから、そこから頻発してるミスの根本的な原因を探して、でそれをまたもし自信ないんだったら俺に聞いてもらったら、そこでわかるから、それを繰り返したら絶対にめっちゃ質高くなると思う。」 元の決め: ede436eb（11/21 指摘・試験・設計知見を1つのサイクルに）・5be49dda（10/18 一番多い型の根っこ）";
  const q6b = ownerQuoteOfContext(ctx6b) ?? "";
  t("言葉: 竹内さんの言葉だけ（200字を超える言葉も拾う・作業員の読みは入れない）", q6b.startsWith("で、返信の質を上げれるのが") && !q6b.includes("ede436eb") && !q6b.includes("元の決め"));
  t("言葉: 300字に収まる言葉は切らない（281字・最後まで）", q6b.length === 281 && q6b.endsWith("質高くなると思う。"));
  const qLong = ownerQuoteOfContext(`竹内さん「${"あ".repeat(400)}」`) ?? "";
  t("言葉: 300字を超える言葉は 300字で切る（最後は …）", qLong.length === 300 && qLong.endsWith("…"));
  t("言葉: 続けて並ぶ「…」も同じ人の言葉", ownerQuoteOfContext("竹内さん 10/21（打ち合わせ）「AIXでおくる」「物件確認した」。試験の正解の食い違いは AIX 側にそろえる") === "AIXでおくる ／ 物件確認した");
  t("言葉: 竹内さんの言葉の無い状況は null", ownerQuoteOfContext("2026-12-23 作業員W1。見張り #23303 を本番 DB で読んで見つけた。統括役の承認で直した") === null);
  t("言葉: 同じ言葉は1回", ownerQuoteOfContext("竹内さん「Aでおねがい」。のちに竹内さん「Aでおねがい」") === "Aでおねがい");
  t("言葉: 問い「Q」→「A」は答えだけ（作業員の問いは入れない）", ownerQuoteOfContext("2026-12-15 竹内さんの答え。問い「送った部屋が全部募集なしと返した後のお礼だけの番は？」→「都度確認＋引き続きピックアップ」") === "都度確認＋引き続きピックアップ");
  t("言葉: 問い「Q」→ 竹内さん「A」も答えだけ", ownerQuoteOfContext("竹内さんの答え。問い「答えるだけの番では約束を付けないのが基本でしょうか？」→ 竹内さん「付けないのが基本」。根拠の表: x.md") === "付けないのが基本");
  t("言葉: 括弧の注（統括役の選ぶ形の質問）の後の「…」は竹内さんの答え", ownerQuoteOfContext("竹内さん（統括役の選ぶ形の質問）「最短の時期だけ伝える」") === "最短の時期だけ伝える");
  t("言葉: 「竹内さんに確認。竹内さんの言葉:「…」」は近い方の竹内から読む", ownerQuoteOfContext("統括役が W1 の問い1を竹内さんに確認。竹内さんの言葉:「AIXの見積書からおくる」") === "AIXの見積書からおくる");
  t("言葉: 竹内さんの後でも、間に別の人がいる「…」は拾わない", ownerQuoteOfContext("竹内さんが内覧の候補日を出し、お客様が「明日のお昼行けますよ」と返した") === null);
  t("言葉: お客様の「…」は拾わない（竹内の後だけ）", ownerQuoteOfContext("お客様「いつ内覧できますか」に竹内さん 12/02「その場で答える」") === "その場で答える");

  const kb = { id: "6b99087e-0f40-4320-aca6-bbb23a9082da", title: "【決定】竹内さんの指摘は『正解と理由が分かっている外れ』として、同じ型を本番で数えて直す", insight: "帳面 owner_pointers・点検", context: ctx6b, tags: ["竹内さんの決定", "分析強化の原則"], created_at: "2026-12-23T04:00:00Z" };
  const pk = pointerFromKb(kb);
  t("設計知見から: source=kb・source_ref は KB の id・kb_ids は id8・受けた", pk.row.source === "kb" && pk.row.source_ref === kb.id && pk.row.kb_ids[0] === "6b99087e" && pk.row.state === "received" && pk.quoteSrc === "context");
  t("設計知見から: 言葉が無ければ題（quoteSrc=title）", pointerFromKb({ ...kb, context: "作業員の読みだけ" }).quoteSrc === "title" && pointerFromKb({ ...kb, context: null }).row.quote === kb.title);

  const meeting = { id: 104, source: "meeting", source_ref: "1d0bddce-0000-0000-0000-000000000000", kb_ids: ["1d0bddce"], work_item_ids: [], state: "received", said_at: "2026-11-16T00:00:00Z" };
  const fromWi = { id: 61, source: "work_item", source_ref: "461", kb_ids: ["56691196"], work_item_ids: [461], state: "fixing", said_at: "2026-11-21T00:00:00Z" };
  t("重ねない: 同じ id の source_ref", pointerCoversKb(meeting, "1d0bddce-0000-0000-0000-000000000000"));
  t("重ねない: 台帳から来た行の kb_ids に id8", pointerCoversKb(fromWi, "56691196-aaaa-bbbb-cccc-000000000000") && !pointerCoversKb(fromWi, "6b99087e-0f40-4320-aca6-bbb23a9082da"));
  t("台帳: source_ref か work_item_ids", pointerCoversWorkItem(fromWi, 461) && pointerCoversWorkItem({ source: "kb", source_ref: "x", work_item_ids: [1435] }, 1435) && !pointerCoversWorkItem(fromWi, 1420));

  const kbPtr = { id: 400, source: "kb", source_ref: kb.id, kb_ids: ["6b99087e"], work_item_ids: [], state: "received", said_at: "2026-12-23T04:00:00Z" };
  t("つなぐ: 同じ決定の kb の行・3日の内", kbPointerToLink({ kb_ids: ["6b99087e"], requested_at: "2026-12-23T05:00:00Z", created_at: "2026-12-23T05:00:00Z" }, [kbPtr])?.id === 400);
  t("つながない: 5日後に古い決定を引いた新しい指示（竹内さんの新しい言葉）", kbPointerToLink({ kb_ids: ["6b99087e"], requested_at: "2026-12-28T05:00:00Z", created_at: "2026-12-28T05:00:00Z" }, [kbPtr]) === null);
  t("つながない: 閉じた行・kb でない行・KB の id が無い台帳", kbPointerToLink({ kb_ids: ["6b99087e"], requested_at: "2026-12-23T05:00:00Z", created_at: "x" }, [{ ...kbPtr, state: "closed" }]) === null
    && kbPointerToLink({ kb_ids: ["56691196"], requested_at: "2026-11-21T01:00:00Z", created_at: "x" }, [fromWi]) === null
    && kbPointerToLink({ kb_ids: [], requested_at: "2026-12-23T05:00:00Z", created_at: "x" }, [kbPtr]) === null);

  // 掃き: 12/23 の形（設計知見に入れた決定・SQL で直に足した owner_request #1435（言葉なし）・同じ決定を引いた台帳・入っている台帳・やめた台帳）
  const newKb = { id: "9e0ef8e5-1111-2222-3333-444444444444", title: "【決定】改善を回す流れの詰まりを点検する", insight: "", context: "竹内さん 12/23「ちゃんと回っているか見る」", tags: ["竹内さんの決定"], created_at: "2026-12-23T01:00:00Z" };
  const p2 = { id: "aaaaaaaa-1111-2222-3333-444444444444", title: "rollout の段の見方（実装の知見）", insight: "", context: "", tags: ["汎用"], created_at: "2026-12-23T01:00:00Z" };
  const old = { ...newKb, id: "1d0bddce-0000-0000-0000-000000000000", title: "【決定】photo_learn の枚数は統括が決める" };
  const wi = (id: number, o: Partial<{ kb_ids: string[]; stage: string; requested_quote: string | null }> = {}) => ({ id, title: `台帳 ${id}`, requested_quote: o.requested_quote ?? null, requested_at: "2026-12-23T02:00:00Z", created_at: "2026-12-23T02:00:00Z", stage: o.stage ?? "todo", kb_ids: o.kb_ids ?? [] });
  const plan = planPointerSweep({ kbRows: [newKb, p2, old], workItems: [wi(1435, { requested_quote: "" }), wi(1436, { kb_ids: ["9e0ef8e5"] }), wi(461), wi(999, { stage: "dropped" })], pointers: [meeting, fromWi] });
  t("掃き: 帳面に無い決定だけ足す（P2・入っている決定は足さない）", plan.kbAdd.length === 1 && plan.kbAdd[0].id === newKb.id);
  t("掃き: SQL で直に足した owner_request は足す・入っている・やめた台帳は足さない", plan.wiAdd.map((w) => w.id).join(",") === "1435");
  t("掃き: 同じ回で足す決定を引いた台帳はつなぐ（重ねない）", plan.wiLink.length === 1 && plan.wiLink[0].workItemId === 1436 && plan.wiLink[0].pointer.id < 0 && plan.wiLink[0].pointer.source_ref === newKb.id);
  // 統括役の決め 12/23: 11/22〜12/11 の埋め直しは状況に竹内さんの言葉がある決定だけ
  const noQuote = { id: "aaaaaaaa-0000-4000-8000-000000000001", title: "【決定】題だけの決定", insight: "", context: "2026-12-05 統括役の選択で決めた", tags: [], created_at: "2026-12-05T00:00:00Z" };
  const withQuote = { id: "bbbbbbbb-0000-4000-8000-000000000002", title: "【決定】言葉のある決定", insight: "", context: "竹内さん「これでおねがい」", tags: [], created_at: "2026-12-05T00:00:00Z" };
  const pq = planPointerSweep({ kbRows: [noQuote, withQuote], workItems: [], pointers: [], requireQuote: true });
  t("掃き --need-quote: 竹内さんの言葉がある決定だけ足す（題だけの決定は足さない）", pq.kbAdd.length === 1 && pq.kbAdd[0].id === withQuote.id);
  t("掃き: --need-quote が無ければ題だけの決定も足す（今まで通り）", planPointerSweep({ kbRows: [noQuote, withQuote], workItems: [], pointers: [] }).kbAdd.length === 2);
  // 例の番（統括役の決め 12/23: 列は作らず check_detail.example_turns）
  t("例の番: 見張りの番の #5〜6桁だけ拾う（台帳の #1444 は拾わない・重ねない・並べる）", JSON.stringify(exampleTurnRefsOf("見張り #24140 と #23303（台帳 #1444・#23303 もう一度）")) === "[23303,24140]");
  t("例の番: 7桁以上の数字の一部は拾わない", exampleTurnRefsOf("#1234567").length === 0);
  const d1 = withExampleTurns({ by_kind: { unread: { ran: "r" } }, example_turns: [24140] }, [23303, 24140]);
  t("例の番: 前の番と他の鍵（by_kind）は残し、重ねずに足す", JSON.stringify(d1.example_turns) === "[23303,24140]" && !!(d1.by_kind as Record<string, unknown>).unread);
  t("例の番: 番が無ければ鍵を作らない", !("example_turns" in withExampleTurns(null, [])));
  t("朝の掃きの幅: 12/12 より前は見ない（12/23 の朝は 12/12 0時から）", pointerSweepSinceIso(Date.parse("2026-12-23T22:00:00Z")) === "2026-12-11T15:00:00.000Z");
  t("朝の掃きの幅: 床を越えたら14日（1/10 の朝は 12/27 から）", pointerSweepSinceIso(Date.parse("2027-01-10T00:00:00Z")) === "2026-12-27T00:00:00.000Z");
}

// ── 型が「その他」だけの指摘の点検（2027-01-02 統括役・流れの点検の赤「受けたまま3日を超える指摘 115」の実物の id と分け）──
{
  const V = (status: string, ledger: number[] = [], why = "") => ({ status, why, ledger });
  const vm = new Map<string, { status: string; why: string; ledger: number[] }>([
    ["4ff221d9", V("built_off", [], "スイッチが全部 off: AIX_READ_CARD_FIRST")], ["c07fac24", V("in_ledger", [120], "台帳 #120 が todo")],
    ["86b931a5", V("in", [], "applied_to のファイルがある")], ["c51dda3e", V("built_off", [1750], "スイッチが全部 off: VIEWING_ADD_SENT_DIRECT")],
    ["2de19774", V("not_built")], ["70967071", V("unsure")], ["a1a1a1a1", V("principle")],
  ]);
  const P = (id: number, kb: string[], o: { state?: PointerState; kinds?: string[]; wi?: Array<number | string> } = {}) => ({ id, state: o.state ?? "received" as PointerState, kinds: o.kinds ?? ["other"], kb_ids: kb, work_item_ids: o.wi ?? [] });
  const sup = new Map([["b1aa3683", "c51dda3e-2ed6-40e4-8d2b-12dc341a4d63"], ["95a09d19", "c51dda3e-2ed6-40e4-8d2b-12dc341a4d63"], ["aaaaaaaa", "bbbbbbbb"], ["bbbbbbbb", "aaaaaaaa"]]);
  const r419 = decisionPointerCheck(P(419, ["4ff221d9"]), vm);
  t("その他: 作ったが止めたまま（P419）→ fixing・穴1", r419?.to === "fixing" && r419.gaps.length === 1 && r419.gaps[0].includes("作ったが止めたまま"));
  const r398 = decisionPointerCheck(P(398, ["c07fac24"]), vm, { stageById: new Map([[120, "todo"]]) });
  t("その他: 台帳にあるが作りかけ（P398・#120 todo）→ checked・台帳 #120 をつなぐ", r398?.to === "checked" && r398.ledger.join() === "120" && r398.gaps.length === 1);
  const r408 = decisionPointerCheck(P(408, ["86b931a5"]), vm);
  t("その他: 入っている・台帳なし（P408）→ checked・穴0", r408?.to === "checked" && r408.gaps.length === 0);
  const r434 = decisionPointerCheck(P(434, ["b1aa3683", "c51dda3e"]), vm, { supersededBy: sup });
  t("その他: 退役した決め（P434 b1aa3683）は置き換えた c51dda3e をたどる・同じ決めは1回・fixing", r434?.to === "fixing" && r434.found.length === 1 && r434.found[0].kb === "c51dda3e" && r434.found[0].via === "b1aa3683" && r434.ledger.includes(1750));
  t("その他: 作っていない・迷うは checked のまま穴に残す", decisionPointerCheck(P(667, ["2de19774"]), vm)?.final === "checked" && decisionPointerCheck(P(399, ["70967071"]), vm)?.gaps.length === 1);
  t("その他: 考え方・運用は入っている扱い（穴0）", decisionPointerCheck(P(1, ["a1a1a1a1"]), vm)?.gaps.length === 0);
  t("その他: 決めも台帳も読めない → null（状態を動かさない）", decisionPointerCheck(P(898, ["8d571448"]), vm) === null);
  t("その他: 型の点検がある指摘（link_broken 等）は扱わない", decisionPointerCheck(P(882, ["86b931a5"], { kinds: ["link_broken", "no_measure", "exam"] }), vm) === null);
  t("その他: 入っている＋台帳が全部 done → ready（closed にはしない）", decisionPointerCheck(P(2, ["86b931a5"], { wi: ["700"] }), vm, { stageById: new Map([[700, "done"]]) })?.to === "ready");
  t("その他: 入っている＋台帳の一番遅い段が testing → fixing", decisionPointerCheck(P(3, ["86b931a5"], { wi: [700, 701] }), vm, { stageById: new Map([[700, "done"], [701, "testing"]]) })?.to === "fixing");
  t("その他: 止めたまま＋台帳 done（食い違い）→ fixing（遅い方）", decisionPointerCheck(P(4, ["c51dda3e"]), vm, { stageById: new Map([[1750, "done"]]) })?.to === "fixing");
  t("その他: 台帳だけ（決めなし）・全部 dropped → checked（落とした行で進めない）", decisionPointerCheck(P(5, [], { wi: [800] }), vm, { stageById: new Map([[800, "dropped"]]) })?.to === "checked");
  const r3 = decisionPointerCheck(P(3, [], { wi: ["452"] }), vm, { stageById: new Map([[452, "todo"]]) });
  t("その他: 台帳だけ（決めなし）・todo → checked・未着手を穴に残す（P3 #452）", r3?.to === "checked" && r3.gaps.length === 1 && r3.gaps[0] === "台帳 #452 が未着手（todo）");
  t("その他: 決めが入っている時は台帳の未着手を穴に数えない（決めの分けが先）", decisionPointerCheck(P(439, ["86b931a5"], { wi: [1485] }), vm, { stageById: new Map([[1485, "todo"]]) })?.gaps.length === 0);
  t("その他: 前にだけ進む（fixing の行を checked に戻さない）", decisionPointerCheck(P(6, ["86b931a5"], { state: "fixing" }), vm)?.to === null);
  t("その他: 置き換えの輪は止まる", currentKbId8("aaaaaaaa", sup) === "bbbbbbbb" && currentKbId8("cccccccc", sup) === "cccccccc");
  t("その他: 台帳の段の読みは pointerFromWorkItem と同じ", ["todo", "building", "testing", "built_off", "passed", "on", "done", "dropped"].every((s) => pointerStateOfStage(s) === pointerFromWorkItem({ id: 1, title: "x", requested_quote: null, requested_at: null, created_at: "2026-12-01", stage: s }).state));
  t("その他: 型が空の行はその他だけと読まない", !isOtherOnlyPointer({ kinds: [] }) && isOtherOnlyPointer({ kinds: ["other"] }) && !isOtherOnlyPointer({ kinds: ["other", "exam"] }));
  // 自己点検: 悪い形（台帳の行が closed 段の読みで指摘を閉じる）を止める＝どの組み合わせでも final は closed にならない
  const stages = ["todo", "done", "dropped", "on", "passed", "testing"];
  t("その他（自己点検）: どの段の組でも closed にしない", stages.every((a) => stages.every((b) => decisionPointerCheck(P(7, ["86b931a5"], { wi: [1, 2] }), vm, { stageById: new Map([[1, a], [2, b]]) })?.final !== "closed")));
}

console.log(`\n${pass} OK / ${fail} NG`);
if (fail) process.exit(1);
