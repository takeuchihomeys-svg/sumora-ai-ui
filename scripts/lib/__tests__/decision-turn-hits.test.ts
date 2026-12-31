// 竹内さんの決め8行が何番に当たるか（scripts/lib/decision-turn-hits.ts・#1600）
// 実行: npx tsx scripts/lib/__tests__/decision-turn-hits.test.ts（全 PASS で exit 0）。値は全部作り物（本物の会話の値は使わない・名前は YUMA／架空 花子）
import {
  DECISION_HITS, axisValueOf, practiceOf, countDecisionHits, buildHitTurns, sentPropsRecently, isHoldTurn, pressesOf,
  type HitTurn, type HitMsg, type WatchTurnRow,
} from "../decision-turn-hits";

let pass = 0, fail = 0;
const ok = (name: string, c: boolean, d: unknown = "") => { if (c) pass++; else { fail++; console.error(`✗ ${name}`, d); } };

const T = "2026-12-20T03:00:00.000Z";
const before = (h: number) => new Date(Date.parse(T) - h * 3_600_000).toISOString();
const after = (min: number) => new Date(Date.parse(T) + min * 60_000).toISOString();
const cm = (text: string, at = T, o: Partial<HitMsg> = {}): HitMsg => ({ sender: "customer", text, created_at: at, ...o });
const sm = (text: string, at: string, aix = false): HitMsg => ({ sender: "staff", text, created_at: at, is_aix_generated: aix });
const turn = (o: Partial<HitTurn>): HitTurn => ({ conv: "c0000001-aaaa", at: T, scene: "返信:質問", writer: "employee", cust: [cm("ありがとうございます！")], staff: [], aixTexts: [], presses: [], hist: [], prior: [], ...o });
const row = (kb: string) => { const r = DECISION_HITS.find((x) => x.kb === kb); if (!r) throw new Error(`no row ${kb}`); return r; };
const sent = [{ aix_type: "property_send", at: before(10) }];

// ─── 行の名簿 ───
ok("8行・3696fe20 は入れない・kb は重ならない", DECISION_HITS.length === 8 && !DECISION_HITS.some((r) => r.kb === "3696fe20") && new Set(DECISION_HITS.map((r) => r.kb)).size === 8);
ok("軸は3つのどれか", DECISION_HITS.every((r) => ["stage", "role", "property_state"].includes(r.axis)));

// ─── 前に物件を送った ───
ok("72時間以内の物件資料＝送った", sentPropsRecently(turn({ prior: sent })));
ok("100時間前の物件資料は送った扱いにしない", !sentPropsRecently(turn({ prior: [{ aix_type: "property_send", at: before(100) }] })));
ok("物件ピックアップ（property_recommendation）も送った", sentPropsRecently(turn({ prior: [{ aix_type: "property_recommendation", at: before(2) }] })));
ok("番より後の押しは前に送った事にしない", !sentPropsRecently(turn({ prior: [{ aix_type: "property_send", at: after(5) }] })));

// ─── b66f9a9b（送った部屋に触れないお礼だけ） ───
const b66 = row("b66f9a9b");
ok("b66f9a9b: 送った後のお礼だけ＝当たる", b66.hits(turn({ prior: sent })));
ok("b66f9a9b: 送っていないお礼は当たらない", !b66.hits(turn({})));
ok("b66f9a9b: 質問付きは当たらない", !b66.hits(turn({ prior: sent, cust: [cm("ありがとうございます。2件目の家賃はいくらですか？")] })));
ok("b66f9a9b: 連投の2通目に質問があれば当たらない", !b66.hits(turn({ prior: sent, cust: [cm("ありがとうございます"), cm("サンプルハイツ北堀江は駐輪場ありますか？", after(1))] })));

// ─── a7a7ae4c（お礼だけ・保留） ───
const a7a = row("a7a7ae4c");
ok("a7a7ae4c: 送った後の保留＝当たる（b66f9a9b は当たらない）", a7a.hits(turn({ prior: sent, cust: [cm("少し考えます")] })) && !b66.hits(turn({ prior: sent, cust: [cm("少し考えます")] })));
ok("a7a7ae4c: 場面が検討中なら文の語が無くても当たる", a7a.hits(turn({ prior: sent, scene: "返信:検討中・一時保留", cust: [cm("うーん")] })));
ok("a7a7ae4c: 送っていない保留は当たらない", !a7a.hits(turn({ cust: [cm("迷っています")] })));

// ─── 5bb9f76a（家族・友人と相談） ───
const fam = row("5bb9f76a");
ok("5bb9f76a: 家族と相談＝当たる", fam.hits(turn({ cust: [cm("家族と相談してみます！")] })));
ok("5bb9f76a: 相談の後に彼氏＝当たる", fam.hits(turn({ cust: [cm("一度相談して彼氏にも見せます")] })));
ok("5bb9f76a: 相談だけ（誰とかが無い）は当たらない", !fam.hits(turn({ cust: [cm("相談したいことがあります")] })));

// ─── 006c7bb8（条件の言い直し・最初の番でない） ───
const cond = row("006c7bb8");
ok("006c7bb8: 条件提示で前にお客様の発言＝当たる", cond.hits(turn({ scene: "返信:条件提示", hist: [cm("2回目の条件です", before(30))] })));
ok("006c7bb8: 最初の番（前にお客様の発言なし）は当たらない", !cond.hits(turn({ scene: "返信:条件提示", hist: [sm("友だち追加ありがとうございます", before(1))] })));
ok("006c7bb8: 場面が条件提示でなければ当たらない", !cond.hits(turn({ scene: "返信:質問", hist: [cm("前の発言", before(30))] })));

// ─── 6c20aec9（決めきれない） ───
const hold = row("6c20aec9");
ok("6c20aec9: 迷っています＝当たる", hold.hits(turn({ cust: [cm("2件で迷っています")] })) && isHoldTurn(turn({ cust: [cm("2件で迷っています")] })));
ok("6c20aec9: 検討させてください＝当たる", hold.hits(turn({ cust: [cm("検討させてください")] })));
ok("6c20aec9: お礼だけは当たらない", !hold.hits(turn({})));

// ─── 73fac451（物件確認した で入居できる日を伝えた後） ───
const chk = row("73fac451");
const pressAt = before(3);
const chkHist = [sm("サンプルハイツ北堀江101号室、入居可能日は1月10日からとの事です！！", new Date(Date.parse(pressAt) + 60_000).toISOString(), true)];
ok("73fac451: 最後の押しが物件確認した＋10分以内の AIX の文に入居＝当たる", chk.hits(turn({ prior: [{ aix_type: "property_check_result", at: pressAt }], hist: chkHist })));
ok("73fac451: AIX の文に入居の語が無ければ当たらない", !chk.hits(turn({ prior: [{ aix_type: "property_check_result", at: pressAt }], hist: [sm("募集中との事です！！", pressAt, true)] })));
ok("73fac451: 後で物件資料を押していれば当たらない（最後の押しで見る）", !chk.hits(turn({ prior: [{ aix_type: "property_check_result", at: pressAt }, { aix_type: "property_send", at: before(1) }], hist: chkHist })));
ok("73fac451: 手打ちの文（AIX でない）は数えない", !chk.hits(turn({ prior: [{ aix_type: "property_check_result", at: pressAt }], hist: [sm("入居可能日は1月10日です", pressAt, false)] })));

// ─── 34c4e0e6（送った物件を送り返し＋気になってます） ───
const back = row("34c4e0e6");
const img = cm("ここ気になってます！", T, { image_url: "https://example.invalid/x.jpg" });
ok("34c4e0e6: 画像＋気になって＋14日以内に物件を送った＝当たる", back.hits(turn({ cust: [img], prior: [{ aix_type: "property_send", at: before(24 * 5) }] })));
ok("34c4e0e6: 物件を送っていなければ当たらない", !back.hits(turn({ cust: [img] })));
ok("34c4e0e6: 15日前の送りは当たらない", !back.hits(turn({ cust: [img], prior: [{ aix_type: "property_send", at: before(24 * 15) }] })));
ok("34c4e0e6: 引用（quoted_message_id）も送り返しに数える", back.hits(turn({ cust: [cm("この部屋いいなと思いました", T, { quoted_message_id: "m-1" })], prior: sent })));
ok("34c4e0e6: 画像だけで気持ちの語が無ければ当たらない", !back.hits(turn({ cust: [cm("", T, { image_url: "https://example.invalid/y.jpg" })], prior: sent })));

// ─── 01684665（物件資料の2通目） ───
ok("01684665: 窓で物件資料を押した＝当たる", row("01684665").hits(turn({ presses: ["property_send"] })) && !row("01684665").hits(turn({ presses: ["estimate_sheet"] })));

// ─── 軸の値 ───
ok("段: 申込の話（スタッフの文に審査）", axisValueOf("stage", turn({ hist: [sm("審査は2〜3日ほどです", before(5))] })) === "申込の話あり");
ok("段: 申込を押した", axisValueOf("stage", turn({ prior: [{ aix_type: "application_push", at: before(200) }] })) === "申込の話あり");
ok("段: 内覧済み", axisValueOf("stage", turn({ hist: [cm("昨日見てきました", before(20))] })) === "内覧済み");
ok("段: 72時間以内に内覧の誘い", axisValueOf("stage", turn({ prior: [{ aix_type: "viewing_invite", at: before(30) }] })) === "内覧の話あり");
ok("段: 4日前の内覧の文は内覧の話にしない", axisValueOf("stage", turn({ hist: [sm("ご内覧いかがでしょうか", before(100))] })) === "まだ");
ok("段: 何も無ければ まだ", axisValueOf("stage", turn({})) === "まだ");
ok("役目: 押した", axisValueOf("role", turn({ presses: ["property_send"], staff: ["お送りします"] })) === "AIX を送った");
ok("役目: 探す約束", axisValueOf("role", turn({ staff: ["新着が出ましたらお送りさせて頂きます！！"] })) === "探す約束で終える");
ok("役目: 聞いて終える", axisValueOf("role", turn({ staff: ["ご都合いかがでしょうか？"] })) === "聞いて終える");
ok("役目: 受けて閉じる", axisValueOf("role", turn({ staff: ["承知しました！！"] })) === "受けて閉じる");
ok("役目: 返事なし", axisValueOf("role", turn({})) === "返事なし");
ok("物件の状態: 退去予定と伝えた", axisValueOf("property_state", turn({ hist: [sm("モデルコート西長堀202号室は退去予定のため", before(2))] })) === "まだ見られない（退去予定など）");
ok("物件の状態: 見られる", axisValueOf("property_state", turn({})) === "見られる");

// ─── スタッフがした事 ───
const pr = practiceOf(turn({ staff: ["ご満足頂くお部屋が見つかるまで全力でサポートさせて頂きます！！", "新着が出ましたらご連絡します"], aixTexts: ["ご内覧いかがでしょうか"], presses: ["viewing_invite"] }));
ok("した事: 全力・新着（手打ち）・内覧（AIX の文も）・押した AIX", pr.zenryoku && pr.shinchaku && pr.viewing && pr.aix.join() === "viewing_invite", pr);
ok("した事: AIX の文の全力は手打ちに数えない", !practiceOf(turn({ aixTexts: ["全力でサポートさせて頂きます"] })).zenryoku);

// ─── 数え ───
const turns: HitTurn[] = [
  turn({ conv: "c0000001-aaaa", prior: sent, writer: "takeuchi", staff: ["新着が出ましたらお送りさせて頂きます！！全力でサポートさせて頂きます"] }),
  turn({ conv: "c0000002-bbbb", prior: sent, presses: ["property_send"] }),
  turn({ conv: "c0000003-cccc", cust: [cm("家族と相談します")] }),
];
const counts = countDecisionHits(turns);
const cb = counts.find((c) => c.kb === "b66f9a9b")!;
ok("数え: b66f9a9b は2番・竹内さん1番", cb.n === 2 && cb.nTakeuchi === 1, cb);
ok("数え: 軸の値ごと（竹内さんの番は別にも）", cb.byAxis["まだ"] === 2 && cb.byAxisTakeuchi["まだ"] === 1, cb.byAxis);
ok("数え: した事（全力1・新着1・押した物件資料1）", cb.practice.zenryoku === 1 && cb.practice.shinchaku === 1 && cb.practice.aix.property_send === 1, cb.practice);
ok("数え: 会話は頭8字だけ", cb.convs.join() === "c0000001,c0000002" && counts.every((c) => c.convs.every((x) => x.length === 8)));
ok("数え: 多い順（a7a7ae4c と b66f9a9b が2番で先・1番の行が後）", counts[0].n === 2 && counts[1].n === 2 && counts.slice(2).every((c) => c.n <= 1), counts.map((c) => `${c.kb}:${c.n}`));
ok("数え: 当たらない行も0で出す（8行全部）", counts.length === 8 && counts.some((c) => c.n === 0));

// ─── 番を作る（窓は見張りの staffWindowOf と同じ） ───
const conv = "c0000009-zzzz";
const msgs: HitMsg[] = [
  sm("友だち追加ありがとうございます", before(48)),
  cm("2LDK で探しています", before(47)),
  sm("物件をお送りします", before(46.9), true),
  cm("ありがとうございます！", T),
  cm("よろしくお願いします", after(1)),
  sm("承知しました！！", after(5)),
  sm("新着をお送りします", after(6), true),
  cm("内覧したいです", after(120)),
  sm("ご都合いかがでしょうか？", after(125)),
];
const wrows: WatchTurnRow[] = [
  { conversation_id: conv, customer_turn_at: before(47), scene_key: "返信:条件提示", staff_aix: [{ aix_type: "property_send", at: before(46.9), burst: true }], writer: "employee" },
  { conversation_id: conv, customer_turn_at: T, scene_key: "返信:短い了承・お礼", staff_aix: [{ aix_type: "property_recommendation", at: after(6), burst: true }], writer: "takeuchi" },
  { conversation_id: conv, customer_turn_at: T, scene_key: "返信:短い了承・お礼", staff_aix: [], writer: "takeuchi" }, // 同じ番の2行目は数えない
  { conversation_id: conv, customer_turn_at: after(120), scene_key: "返信:内覧調整", staff_aix: null, writer: "employee" },
];
const built = buildHitTurns(wrows, new Map([[conv, msgs]]), Date.parse(before(1)), Date.parse(after(60 * 30)));
ok("番を作る: 数える期間より前の番は返さない（前の番の AIX には使う）・同じ番は1つ", built.length === 2 && built[0].at === T, built.map((b) => b.at));
const b0 = built[0];
ok("番を作る: お客様の連投2通", b0.cust.length === 2 && b0.cust.every((m) => m.sender === "customer"), b0.cust);
ok("番を作る: 窓の手打ちと AIX の文を分ける（次のお客様の発言の前まで・文は NFKC）", b0.staff.join("|") === "承知しました!!" && b0.aixTexts.join("|") === "新着をお送りします", { s: b0.staff, a: b0.aixTexts });
ok("番を作る: 窓の押し・前の番の押し（時刻つき）", b0.presses.join() === "property_recommendation" && b0.prior.length === 1 && b0.prior[0].aix_type === "property_send" && b0.prior[0].at === before(46.9), b0.prior);
ok("番を作る: 前の発言＝番より前の3通・書き手・場面", b0.hist.length === 3 && b0.writer === "takeuchi" && b0.scene === "返信:短い了承・お礼");
ok("番を作る: 次の番は前の番2つの押しを持つ・staff_aix が null でも落ちない", built[1].prior.length === 2 && built[1].presses.length === 0 && built[1].staff.join() === "ご都合いかがでしょうか?", built[1].prior);
ok("番を作る: 作った番に行を当てる（b66f9a9b・送ってから47時間のお礼）", row("b66f9a9b").hits(b0));
ok("押しの読み: 形の悪い物は捨てる", pressesOf([{ aix_type: "estimate_sheet", at: T }, { aix_type: "" }, null, "x", { at: T }]).length === 1 && pressesOf(null).length === 0 && pressesOf({}).length === 0);

console.log(`decision-turn-hits: PASS ${pass} / FAIL ${fail}`);
if (fail) process.exit(1);
