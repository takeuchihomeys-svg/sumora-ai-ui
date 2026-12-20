// 主のお部屋（こちらが送ったお部屋）への見積もりの依頼 → 見積書送る（自己完結ハーネス・本文は実物）
// 実行: npx tsx app/lib/__tests__/focused-estimate-request.test.ts
import { resolveFocusedEstimateRequest, FOCUSED_ESTIMATE_ASK_RE, VACANCY_ASK_RE, focusRoomForEstimateAsk, lastSingleSentRoom } from "../focused-estimate-request";

let passed = 0, failed = 0; const failures: string[] = []; let current = "";
function describe(name: string, fn: () => void) { current = name; fn(); }
function it(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${current} › ${name}`); }
  catch (e) { failed++; failures.push(`${current} › ${name}`); console.log(`  ✗ ${current} › ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
const eq = (a: unknown, b: unknown, msg = "") => { if (a !== b) throw new Error(`expected ${JSON.stringify(b)} got ${JSON.stringify(a)} ${msg}`); };

const OURS = { name: "エステムコート大阪WEST", sentByUs: true, ended: false };
const BROUGHT = { name: "持ち込みのお部屋", sentByUs: false, ended: false };

describe("YUMA 事例（2026-09-27 竹内「この場面は見積書を正解にする」）", () => {
  it("こちらが送ったお部屋に「いいですね」→「見積もりお願いできますか」→ 見積書送る", () => {
    const r = resolveFocusedEstimateRequest("エステムコート大阪WESTいいですね\n「見積もりお願いできますか", OURS);
    eq(r.hit, true); eq(r.reason, "focused_estimate_request"); eq(r.focusName, "エステムコート大阪WEST");
  });
});

describe("実送信で見積書送るだった依頼（監査 ours_pointed / ours_unnamed）", () => {
  const texts = [
    "こちらの初期費用教えてください！",
    "初期費用いくらですか？",
    "この物件についてですが、初期費用の見積もり出してほしいです。",
    "こちらの物件いいですね。 初期費用はいくらほどになりますか？",
    "ありがとうございます。 こちらの見積もりも欲しいです",
    "承知しました！ 607号室での見積もりお願いいたします",
    "8/3で1回初期費用出してもらえますか？💦",
    "HandPの初期費用の見積もり仮で作ってもらうことは可能ですか？",
    "ここは初期費用等どれくらいになりますか？",
    "〇〇様です！ ご丁寧にありがとうございます😊 初期費用がおいくらになるか計算してもらえると助かります🙇‍♀️",
  ];
  for (const t of texts) it(t.slice(0, 24), () => eq(resolveFocusedEstimateRequest(t, OURS).hit, true));
});

describe("今まで通り（上書きしない）", () => {
  it("物件が決まっていない（主のお部屋なし）", () => eq(resolveFocusedEstimateRequest("初期費用いくらですか？", null).reason, "no_focus"));
  it("お客様が持ち込んだお部屋は募集状況の確認が先になり得る", () =>
    eq(resolveFocusedEstimateRequest("このふたつの物件取り扱いあれば初期費用の見積もり等いただきたいです", BROUGHT).reason, "focus_not_ours"));
  it("終了したお部屋", () => eq(resolveFocusedEstimateRequest("見積もりお願いできますか", { ...OURS, ended: true }).reason, "focus_ended"));
  it("見積書へのお礼は依頼ではない（b87d85db）", () =>
    eq(resolveFocusedEstimateRequest("見積もり書ありがとうございます！！ 近くで借りるのでも全然大丈夫です！", OURS).reason, "not_estimate_ask"));
  it("見積もりしてもらったお礼（f2967621）", () =>
    eq(FOCUSED_ESTIMATE_ASK_RE.test("見積もりしてもらいありがとうございます！！"), false));
  it("条件フォームの初期費用の項目", () =>
    eq(resolveFocusedEstimateRequest("【ご希望の家賃】⇒7万\n【初期費用の限度額】⇒20万", OURS).reason, "not_estimate_ask"));
  it("別の物件を探す依頼が主題（3722d12d）", () =>
    eq(resolveFocusedEstimateRequest("9月中旬あたりで行けるとこ探して欲しいです 初期費用いくらかかりますか？", OURS).reason, "condition_change"));
  it("別の部屋の有無（9faff2ec）", () =>
    eq(resolveFocusedEstimateRequest("白基調の部屋はあんまりないですかね？💦 送って下さってる部屋は初期費用はいくらですか？", OURS).reason, "condition_change"));
  it("空き状況も聞いている（1191b1eb）→ ブレインに任せる", () => {
    const r = resolveFocusedEstimateRequest("一部屋しか空いてない感じですか？ 初期費用教えてください！", OURS);
    eq(r.reason, "also_vacancy"); eq(r.alsoVacancy, true);
  });
  it("まだ募集していますか＋見積もり", () => eq(VACANCY_ASK_RE.test("こちらまだ募集してますか？見積もりもお願いします"), true));
  it("内覧も聞いている（bfd172e6）→ ブレインに任せる", () =>
    eq(resolveFocusedEstimateRequest("こちらだと初期費用おいくらですか？ 本日内覧可能ですか？", OURS).reason, "also_viewing"));
  it("費用の中身の質問は見積もりの依頼ではない（cost_breakdown）", () =>
    eq(resolveFocusedEstimateRequest("家賃だけ払ったら住めるんですか？", OURS).reason, "not_estimate_ask"));
  it("コスト懸念（初期費用を抑えたい）は見積もりの依頼ではない", () =>
    eq(resolveFocusedEstimateRequest("初期費用を抑えたいです", OURS).reason, "not_estimate_ask"));
});

// 2026-12-09 作業員L2（台帳 #291 の ab7ea742 の型）: 依頼の形を広げる（FOCUSED_ESTIMATE_ASK_WIDE・既定 off）。本文は言い換え（会話の材料は入れない）
describe("広げた依頼の形（wide=true だけ当たる・既定 off は今のまま）", () => {
  const wideOnly = [
    "そこ初期費用くらですか？",            // 打ち間違い（い が無い）
    "それの初期費用おねがいします",        // 初期費用＋お願い
    "この部屋の初期費用お願い致します。",
    "初期費用ぜんぶおしえてほしいです",    // ひらがなの おしえて
    "初期費用はどうなりますか？",
    "総額どれぐらいになりそうですか",
  ];
  for (const t of wideOnly) {
    it(`off は依頼と読まない: ${t}`, () => eq(resolveFocusedEstimateRequest(t, OURS, { wide: false }).reason, "not_estimate_ask"));
    it(`on は見積書送る: ${t}`, () => eq(resolveFocusedEstimateRequest(t, OURS, { wide: true }).reason, "focused_estimate_request"));
  }
  it("既定（段の表・env 無し）は off", () => {
    const keep = process.env.FOCUSED_ESTIMATE_ASK_WIDE; delete process.env.FOCUSED_ESTIMATE_ASK_WIDE;
    try { eq(resolveFocusedEstimateRequest("そこ初期費用くらですか？", OURS).reason, "not_estimate_ask"); }
    finally { if (keep !== undefined) process.env.FOCUSED_ESTIMATE_ASK_WIDE = keep; }
  });
  it("env=on で既定の読みも on", () => {
    const keep = process.env.FOCUSED_ESTIMATE_ASK_WIDE; process.env.FOCUSED_ESTIMATE_ASK_WIDE = "on";
    try { eq(resolveFocusedEstimateRequest("そこ初期費用くらですか？", OURS).reason, "focused_estimate_request"); }
    finally { if (keep === undefined) delete process.env.FOCUSED_ESTIMATE_ASK_WIDE; else process.env.FOCUSED_ESTIMATE_ASK_WIDE = keep; }
  });
  const notAsk = [
    "初期費用10万くらいに抑えたいです",     // 数の後の くらい（条件）
    "初期費用安くなりますか？",             // 値下げの相談
    "初期費用を抑えたいです",
    "費用はどうなりますか？解約の時の",     // 初期費用でない費用
    "初期費用くらいは自分で払えます",       // くらい（い あり）
  ];
  for (const t of notAsk) it(`on でも依頼ではない: ${t}`, () => eq(resolveFocusedEstimateRequest(t, OURS, { wide: true }).reason, "not_estimate_ask"));
  it("on でも持ち込みのお部屋は今のまま（focus_not_ours）", () =>
    eq(resolveFocusedEstimateRequest("それの初期費用おねがいします", BROUGHT, { wide: true }).reason, "focus_not_ours"));
  it("on でも主のお部屋が無ければ今のまま（no_focus）", () =>
    eq(resolveFocusedEstimateRequest("初期費用はどうなりますか？", null, { wide: true }).reason, "no_focus"));
  it("on でも空きを聞いていればブレインに任せる", () =>
    eq(resolveFocusedEstimateRequest("まだ空いてますか？初期費用はどうなりますか", OURS, { wide: true }).reason, "also_vacancy"));
});

// 2026-12-09 作業員L2（9faff2ec 10/05 の形を言い換え）: 主のお部屋が無い時の「一番新しく送った1部屋」
describe("focusRoomForEstimateAsk（主が無い時の一番新しく送った1部屋）", () => {
  const room = (key: string, sent: string[], status = "candidate") => ({ key, name: key, sentByUs: true, status, events: sent.map((at) => ({ kind: "sent", at })) });
  const OLD = Array.from({ length: 30 }, (_, i) => room(`古い${i}`, ["2026-09-18T09:49:00Z"]));
  const NEW = room("新しい603", ["2026-10-05T07:42:15Z"]);
  const base = [
    { sender: "customer", created_at: "2026-10-05T07:30:00Z" },
    { sender: "staff", created_at: "2026-10-05T07:42:15Z" }, // カード
    { sender: "staff", created_at: "2026-10-05T07:42:40Z" }, // 手打ちの誘い
    { sender: "customer", created_at: "2026-10-05T07:44:00Z" }, // 初期費用いくらですか？
  ];
  const st = (props: ReturnType<typeof room>[], focusKey: string | null = null) => ({ focusKey, properties: props });
  it("9faff2ec の形: カード1件→誘い→2分後に問い → 送った1部屋", () => eq(focusRoomForEstimateAsk(st([...OLD, NEW]), base, { lastSend: true })?.key, "新しい603"));
  it("スイッチ off なら今のまま null", () => eq(focusRoomForEstimateAsk(st([...OLD, NEW]), base, { lastSend: false }), null));
  it("主のお部屋がある時は主のまま（スイッチ on でも変えない）", () => eq(focusRoomForEstimateAsk(st([...OLD, NEW], "古い3"), base, { lastSend: true })?.key, "古い3"));
  it("決まりに通すと見積書送る", () => {
    const f = focusRoomForEstimateAsk(st([...OLD, NEW]), base, { lastSend: true });
    eq(resolveFocusedEstimateRequest("初期費用いくらですか？", f ? { name: f.name, sentByUs: f.sentByUs, ended: f.status === "ended" } : null).hit, true);
  });
  it("一番新しい束が2部屋（2分おき）なら決めない", () => eq(lastSingleSentRoom([...OLD, NEW, room("同じ束", ["2026-10-05T07:40:30Z"])], base), null));
  it("同じ束の別の部屋が終わっていても決めない", () => eq(lastSingleSentRoom([NEW, room("終わった", ["2026-10-05T07:41:00Z"], "ended")], base), null));
  it("送付の後・こちらの最後の発言の前にお客様の発言があれば決めない", () => eq(lastSingleSentRoom([...OLD, NEW], [
    { sender: "staff", created_at: "2026-10-05T07:42:15Z" }, { sender: "customer", created_at: "2026-10-05T07:43:00Z" },
    { sender: "staff", created_at: "2026-10-05T07:50:00Z" }, { sender: "customer", created_at: "2026-10-05T07:55:00Z" }]), null));
  it("今の連投が送付より前に始まっていれば決めない", () => eq(lastSingleSentRoom([NEW], [
    { sender: "customer", created_at: "2026-10-05T07:40:00Z" }, { sender: "customer", created_at: "2026-10-05T07:44:00Z" }]), null));
  it("送付から24時間より後の問いは決めない", () => eq(lastSingleSentRoom([NEW], [
    { sender: "staff", created_at: "2026-10-05T07:42:15Z" }, { sender: "customer", created_at: "2026-10-06T08:00:00Z" }]), null));
  it("未返信の連投が無ければ決めない", () => eq(lastSingleSentRoom([NEW], base.slice(0, 3)), null));
  it("送った部屋が無ければ null", () => eq(lastSingleSentRoom([], base), null));
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log(failures.join("\n")); process.exit(1); }
