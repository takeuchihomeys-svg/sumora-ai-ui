// 2026-12-25 作業員W1（#1701 の束の (4)・台帳 #1723）: 竹内さんの頼みの管理の見張り（scripts/lib/owner-request-managed.ts）
// 実行: npx tsx scripts/lib/__tests__/owner-request-managed.test.ts（自己完結・LLM も DB も使わない・行と問いは作り物）
import {
  normalizeActor, currentPeople, ownerIsCurrent, ownerParts, refIdsOf, questionPointsTo, ownerRequestFactOf, ownerRequestVerdict, ownerRequestFacts,
  OWNER_REQUEST_CLOSED_STAGES, PEOPLE_WINDOW_HOURS, COORDINATOR, type OwnerRequestRow, type OpenQuestion,
  // 2026-12-25 作業員W2（#1754）: ③ todo のまま動いていない頼み
  priorityOf, staleTodoLimitHours, stampTimesOf, lastMoveMsOf, STALE_TODO_HOURS_P01, STALE_TODO_HOURS_P2,
} from "../owner-request-managed";

let passed = 0, failed = 0;
const t = (name: string, c: boolean, d?: unknown) => { if (c) passed++; else { failed++; console.log("  NG  " + name + (d !== undefined ? "  " + JSON.stringify(d).slice(0, 500) : "")); } };

{ // 名の表記ゆれ
  t("「W2」と「作業員W2」は同じ", normalizeActor("W2") === "作業員W2" && normalizeActor("作業員W2") === "作業員W2" && normalizeActor("作業員 W2") === "作業員W2");
  t("「統括役（棚卸し）」「統括役(棚卸し)」は統括役", normalizeActor("統括役（棚卸し）") === "統括役" && normalizeActor("統括役(棚卸し)") === "統括役");
  t("全角は半角に（作業員Ｗ１＝作業員W1）", normalizeActor("作業員Ｗ１") === "作業員W1");
  t("空・null は空の名", normalizeActor(null) === "" && normalizeActor("  ") === "");
  t("中の（…）は消さない（終わりだけ）", normalizeActor("作業員（夜）W3") === "作業員(夜)W3");
  t("持ち主の欄を1人ずつ（区切り ・／/、, ・名は1つに・重なりなし・空は無し）", JSON.stringify(ownerParts("作業員W1・W2")) === JSON.stringify(["作業員W1", "作業員W2"]) && JSON.stringify(ownerParts("W1／作業員W1、統括役（棚卸し）,")) === JSON.stringify(["作業員W1", "統括役"]) && ownerParts(null).length === 0 && ownerParts(" ").length === 0, ownerParts("W1／作業員W1、統括役（棚卸し）,"));
  const people = currentPeople(["作業員W1", "W2", "統括役（棚卸し）", null, "session"]);
  t("今いる人: 名を1つにして・統括役はいつも", people.has("作業員W1") && people.has("作業員W2") && people.has(COORDINATOR) && !people.has("W2") && currentPeople([]).has(COORDINATOR));
  t("持ち主が今いる人か（2人の欄はどちらか）", ownerIsCurrent("作業員W1", people) && ownerIsCurrent("作業員A・W2", people) && !ownerIsCurrent("作業員A", people) && !ownerIsCurrent("", people) && !ownerIsCurrent(null, people));
}
{ // 問いが行を指すか
  t("source_ref の #id（#9730 は #973 でない）", refIdsOf("#973 と #996（#9730）").has(973) && refIdsOf("#973 と #996").has(996) && !refIdsOf("#9730").has(973));
  t("全角の「＃９７３」も #973", refIdsOf("台帳＃９７３").has(973) && refIdsOf(null).size === 0);
  // 2026-12-25 統括役: 12/23 の問い f447b972・e78ef770 は source_ref が # の無い番号の並びだった（本番の形そのまま）
  t("# の無い番号の並びも番号（f447b972 の形）", (() => { const s = refIdsOf("5,12,45,77,78,104,122,128,164,351,352,388,440,804"); return s.has(5) && s.has(12) && s.has(804) && !s.has(1) && !s.has(4) && s.size === 14; })());
  t("読点の並び・1つだけの番号も番号", refIdsOf("7、313").has(313) && refIdsOf(" 973 ").has(973));
  t("自己点検: 日付・KB の頭8字・字の混じった文は並びとして読まない", refIdsOf("KB 701730c4・9/20 同期").size === 0 && refIdsOf("2026-12-24 21時 竹内さん").size === 0 && refIdsOf("app/lib/line-webhook-text.ts 464・696").size === 0 && refIdsOf("5,12 の続き").size === 0);
  const q: OpenQuestion = { id: "524d96f7-1111-2222-3333-444455556666", source_ref: "台帳 #973 の答え待ち" };
  t("問いの source_ref が行の #id を持つ", questionPointsTo({ id: 973, next_step: null }, q) && !questionPointsTo({ id: 97, next_step: null }, q));
  t("行の next_step に問いの頭8字", questionPointsTo({ id: 1, next_step: "竹内さんの答え待ち（問い 524d96f7）" }, { id: q.id, source_ref: null }));
  t("頭7字では指さない", !questionPointsTo({ id: 1, next_step: "問い 524d96f" }, { id: q.id, source_ref: null }));
  t("行の owner_question_uuid がその問い", questionPointsTo({ id: 1, next_step: null, owner_question_uuid: q.id }, { id: q.id, source_ref: null }) && !questionPointsTo({ id: 1, next_step: null, owner_question_uuid: "other" }, { id: q.id, source_ref: null }));
}
// ─── 本番の形の作り物（今朝の #1723 の型: 持ち主がもういない・答え待ちなのに問いが無い・待っていた問いが obsolete） ───
const ACT = ["作業員W1", "W2", "統括役（棚卸し）"];
const OPEN_Q: OpenQuestion[] = [
  { id: "db2a1233-aaaa-bbbb-cccc-000000000001", source_ref: "#1723 の棚卸し: 済みにしてよいか（#1001・#1007）" },
  { id: "50152950-aaaa-bbbb-cccc-000000000002", source_ref: "物件検索の高層の線" },
];
const ROWS: OwnerRequestRow[] = [
  { id: 973, stage: "waiting_owner", owner: "統括役", next_step: "問い 524d96f7 の答え待ち（もう obsolete）" },
  { id: 996, stage: "waiting_owner", owner: "統括役", next_step: "竹内さんの答え待ち" },
  { id: 1001, stage: "waiting_owner", owner: "統括役", next_step: "済み（棚卸し）" },
  { id: 1002, stage: "todo", owner: "作業員A", next_step: null },
  { id: 1003, stage: "building", owner: "W2", next_step: null },
  { id: 1004, stage: "done", owner: "作業員A", next_step: null },
  { id: 1005, stage: "on", owner: null, next_step: null },
  { id: 1006, stage: "waiting_owner", owner: null, next_step: null },
  { id: 1007, stage: "waiting_owner", owner: "作業員W1", next_step: null },
  { id: 1008, stage: "waiting_owner", owner: "作業員W2", next_step: "高層の線の問い 50152950 の答えで直す" },
  { id: 1009, stage: "testing", owner: "作業員D", next_step: null, origin: "coordinator" },
];
{
  const f = ownerRequestFactOf(ROWS, ACT, OPEN_Q);
  t("開いた行: 閉じた段（done・on）と頼みでない行を除く", f.open === 8 && f.waiting === 6, f);
  t("① 持ち主が今いない: もういない作業員・持ち主なし（閉じた行は見ない）", JSON.stringify(f.unowned) === JSON.stringify([{ id: 1002, owner: "作業員A" }, { id: 1006, owner: null }]), f.unowned);
  t("② 答え待ちなのに開いた問いが指していない（obsolete の問いだけを指す #973 も）", JSON.stringify(f.waitingNoQuestion) === JSON.stringify([973, 996, 1006]), f.waitingNoQuestion);
  t("今いる人に W2 の表記ゆれと統括役", JSON.stringify(f.people) === JSON.stringify(["作業員W1", "作業員W2", "統括役"]), f.people);
  const v = ownerRequestVerdict(f);
  t("赤: ①②の数と例の id・持ち主の名", v.state === "bad" && v.why.includes("① 持ち主が今いない 2行（#1002・#1006・持ち主: 作業員A 1・なし 1）") && v.why.includes("② 答え待ち（waiting_owner）なのに開いた問いが指していない 3行（#973・#996・#1006）") && v.why.includes("開いた竹内さんの頼み 8行・答え待ち 6行・開いた問い 2"), v.why);
  const okRows = ROWS.filter((r) => ![973, 996, 1002, 1006].includes(r.id));
  const ok = ownerRequestVerdict(ownerRequestFactOf(okRows, ACT, OPEN_Q));
  t("緑: 持ち主なし 0・答え待ちは全部問いを指す", ok.state === "ok" && ok.why.startsWith("持ち主なし 0・答え待ちは全部開いた問いを指す"), ok);
  t("？: 読んでいない・読めない", ownerRequestVerdict(undefined).state === "unknown" && ownerRequestVerdict(null).state === "unknown");
  const many = ownerRequestFactOf(Array.from({ length: 9 }, (_, i) => ({ id: 2000 + i, stage: "todo", owner: "作業員Z", next_step: null })), ACT, []);
  t("例の id は6つまで＋ほか", ownerRequestVerdict(many).why.includes("#2000・#2001・#2002・#2003・#2004・#2005 ほか3"));
  // 自己点検: 悪い入力を止める（閉じた段に持ち主のいない行があっても赤にしない・問いが無くても答え待ちでない行は②にしない）
  const closedOnly = ownerRequestFactOf(OWNER_REQUEST_CLOSED_STAGES.map((s, i) => ({ id: 3000 + i, stage: s, owner: null, next_step: null })), ACT, []);
  t("自己点検: 閉じた段（done・dropped・on・passed）は見ない", closedOnly.open === 0 && ownerRequestVerdict(closedOnly).state === "ok");
  // 2026-12-25 統括役: 12/24 の問い 50d09933 は source_ref に行の番号が無く、本文にだけ #43 があった（本番の形）
  const hintQ: OpenQuestion = { id: "50d09933-aaaa-bbbb-cccc-000000000003", source_ref: "work_log の棚卸し（作業員W2 12/24）", question: "・#43 文の要素の弱い所 → compose-prod-daily が持つ\n・#473 が毎朝組む" };
  const hinted = ownerRequestFactOf([{ id: 43, stage: "waiting_owner", owner: "統括役", next_step: null }, { id: 44, stage: "waiting_owner", owner: "統括役", next_step: null }], ACT, [hintQ]);
  t("自己点検: 問いの本文の #番号だけでは指したことにしない（受け皿として書いた番号で緑にしない）", JSON.stringify(hinted.waitingNoQuestion) === JSON.stringify([43, 44]), hinted);
  t("本文に #番号がある行は、直す先の問いの頭8字を出す（無い行は出さない）", JSON.stringify(hinted.waitingHint) === JSON.stringify([{ id: 43, q8: "50d09933" }]), hinted.waitingHint);
  const hv = ownerRequestVerdict(hinted);
  t("赤の訳に「source_ref に #番号を足せば緑」と #43→問い 50d09933", hv.state === "bad" && hv.why.includes("うち 1行は開いた問いの本文に #番号がある") && hv.why.includes("#43→問い 50d09933"), hv);
  t("本文の無い問い（前の形の行）でも動く", JSON.stringify(ownerRequestFactOf([{ id: 43, stage: "waiting_owner", owner: "統括役", next_step: null }], ACT, [{ id: hintQ.id, source_ref: null }]).waitingHint) === "[]");
  const todoNoQ = ownerRequestFactOf([{ id: 4000, stage: "todo", owner: "統括役", next_step: null }], [], []);
  t("自己点検: 答え待ちでない行は問いが無くても②にしない・統括役は窓の外でも今いる人", todoNoQ.waitingNoQuestion.length === 0 && todoNoQ.unowned.length === 0);
}
// ─── ③ todo のまま動いていない竹内さんの頼み（2026-12-25 作業員W2・台帳 #1754・統括役 12/25 23時台） ───
{
  const NOW3 = Date.parse("2026-12-25T14:00:00.000Z"); // JST 12/25 23:00
  const H = 3_600_000;
  const at = (h: number) => new Date(NOW3 - h * H).toISOString();
  const jst = (s: string) => Date.parse(`${s}+09:00`);
  t("線: P0/P1 は24時間・P2 以下と段の無い行は72時間（文字の 1 も P1・変な値は P2 以下）", staleTodoLimitHours(0) === 24 && staleTodoLimitHours(1) === 24 && staleTodoLimitHours(2) === 72 && staleTodoLimitHours(394) === 72 && staleTodoLimitHours(null) === 72 && staleTodoLimitHours(undefined) === 72 && staleTodoLimitHours("1" as unknown as number) === 24 && staleTodoLimitHours("" as unknown as number) === 72 && staleTodoLimitHours(NaN) === 72 && STALE_TODO_HOURS_P01 === 24 && STALE_TODO_HOURS_P2 === 72);
  // 追記の印（本番の形: 統括役の「[12/25 23:05 統括役]」・「【12/24 19時半 竹内さんの答え】」・「【12/24 20時 統括役】」）
  t("印: [月/日 時:分] を JST で読む", JSON.stringify(stampTimesOf("W2 の今の仕事の後 ⏎ [12/25 22:05 統括役] W1 に移した", NOW3)) === JSON.stringify([jst("2026-12-25T22:05:00")]), stampTimesOf("[12/25 22:05 統括役]", NOW3));
  t("印: 全角（［１２/２５ ２２：０５）も同じ", JSON.stringify(stampTimesOf("［１２/２５ ２２：０５ 統括役］", NOW3)) === JSON.stringify([jst("2026-12-25T22:05:00")]));
  t("印: 【月/日 時時】・【月/日 時時半】も読む", JSON.stringify(stampTimesOf("【12/24 20時 統括役】・【12/24 19時半 竹内さんの答え】", NOW3)) === JSON.stringify([jst("2026-12-24T20:00:00"), jst("2026-12-24T19:30:00")]));
  t("自己点検: 括弧の無い日付・時刻の無い印・日付として無い物（2/30・13/01・24:00・10:60）は読まない", stampTimesOf("12/25 22:05 W2: 進めた・[12/25] 順番・[2/30 10:00]・[13/01 10:00]・[12/25 24:00]・[12/25 10:60]", NOW3).length === 0, stampTimesOf("12/25 22:05 W2・[12/25]・[2/30 10:00]・[13/01 10:00]・[12/25 24:00]・[12/25 10:60]", NOW3));
  t("自己点検: 今より先の印は前の年（未来の時刻を書いた印で緑にしない）", JSON.stringify(stampTimesOf("[12/26 08:00 統括役] 明日やる", NOW3)) === JSON.stringify([jst("2025-12-26T08:00:00")]));
  t("年の跨ぎ: 1/2 に読む「[12/31 10:00」は前の年の 12/31", JSON.stringify(stampTimesOf("[12/31 10:00 統括役]", jst("2027-01-02T01:00:00"))) === JSON.stringify([jst("2026-12-31T10:00:00")]));
  t("動いた時: 作った時・最後の更新・印のいちばん新しい物", lastMoveMsOf({ created_at: at(100), updated_at: at(50), next_step: "[12/25 20:00 統括役] 追記" }, NOW3) === jst("2026-12-25T20:00:00") && lastMoveMsOf({ created_at: at(100), updated_at: at(50), next_step: null }, NOW3) === NOW3 - 50 * H);
  t("自己点検: 今＋1時間より先の時刻の欄は読まない・どれも無ければ null", lastMoveMsOf({ created_at: at(80), updated_at: new Date(NOW3 + 5 * H).toISOString(), next_step: null }, NOW3) === NOW3 - 80 * H && lastMoveMsOf({ created_at: null, updated_at: "壊れた", next_step: "" }, NOW3) === null);
  const R3: OwnerRequestRow[] = [
    { id: 5001, stage: "todo", owner: "作業員W2", next_step: null, priority: 1, created_at: at(26), updated_at: at(26) },
    { id: 5002, stage: "todo", owner: "作業員W2", next_step: null, priority: 1, created_at: at(23), updated_at: at(23) },
    { id: 5003, stage: "todo", owner: "作業員W1", next_step: null, priority: 2, created_at: at(71), updated_at: at(71) },
    { id: 5004, stage: "todo", owner: "作業員W1", next_step: null, priority: 2, created_at: at(73), updated_at: at(73) },
    { id: 5005, stage: "todo", owner: "統括役", next_step: null, priority: null, created_at: at(30), updated_at: at(30) },
    { id: 5006, stage: "todo", owner: "統括役", next_step: null, priority: 0, created_at: at(120), updated_at: at(2) },
    { id: 5007, stage: "todo", owner: "統括役", next_step: "[12/25 20:00 統括役] 順番を組み直した（#1720 の後）", priority: 0, created_at: at(120), updated_at: at(120) },
    { id: 5008, stage: "building", owner: "作業員W2", next_step: null, priority: 0, created_at: at(120), updated_at: at(120) },
    { id: 5009, stage: "todo", owner: "統括役", next_step: null, priority: 0, created_at: at(120), updated_at: at(120), origin: "coordinator" },
    { id: 5010, stage: "done", owner: "統括役", next_step: null, priority: 0, created_at: at(120), updated_at: at(120) },
    { id: 5011, stage: "todo", owner: "統括役", next_step: null, priority: 1 },
    { id: 5012, stage: "todo", owner: "作業員W2", next_step: "[12/26 09:00 統括役] 明日の朝に始める", priority: 1, created_at: at(72), updated_at: new Date(NOW3 + 5 * H).toISOString() },
    { id: 5013, stage: "todo", owner: "作業員W2", next_step: null, priority: 1, created_at: at(24), updated_at: at(24) },
  ];
  const f3 = ownerRequestFactOf(R3, ["作業員W1", "作業員W2"], [], NOW3);
  t("③ todo のまま線を超えた行だけ（P0/P1 が先・境目ちょうど 24時間は超えていない）", JSON.stringify(f3.staleTodo) === JSON.stringify([{ id: 5001, priority: 1, hours: 26, limit: 24 }, { id: 5012, priority: 1, hours: 72, limit: 24 }, { id: 5004, priority: 2, hours: 73, limit: 72 }]), f3.staleTodo);
  t("③ 自己点検: todo でない段・頼みでない行・閉じた行・時刻の無い行・最後の更新や追記が新しい行・段の無い30時間の行は数えない", f3.todo === 10 && !f3.staleTodo!.some((x) => [5002, 5003, 5005, 5006, 5007, 5008, 5009, 5010, 5011, 5013].includes(x.id)), f3);
  const v3 = ownerRequestVerdict(f3);
  t("③ 赤: 数と例の id・P0/P1 と P2 以下の数・いちばん長い行", v3.state === "bad" && v3.why.includes("③ todo のまま動いていない 3行（") && v3.why.includes("#5001・#5012・#5004・P0/P1 2・P2 以下 1・いちばん長い #5004 73時間）") && v3.why.includes("todo 10行のうち止まった 3"), v3.why);
  // 本番の形: #1585（竹内さん 12/24 13:18 の頼み・W2 の todo・12/24 13:30 に始めて戻した後は動かず）＝①②に当たらず緑だった
  const r1585: OwnerRequestRow = { id: 1585, stage: "todo", owner: "作業員W2", next_step: "W2 の今の仕事の後: 突き合わせの台本（昼は軽い読み）→問いの束", priority: 1, created_at: "2026-12-24T04:18:00.000Z", updated_at: "2026-12-24T04:30:00.000Z" };
  const f1585 = ownerRequestFactOf([r1585], ["作業員W2"], [], NOW3);
  t("本番の形 #1585: ①② は当たらないが ③ で赤（33時間）", f1585.unowned.length === 0 && f1585.waitingNoQuestion.length === 0 && JSON.stringify(f1585.staleTodo) === JSON.stringify([{ id: 1585, priority: 1, hours: 33, limit: 24 }]) && ownerRequestVerdict(f1585).state === "bad", f1585);
  t("#1585 に統括役の追記（[12/25 23:05 統括役]）が付けば動いた（todo のままでも）・building に移せば数えない", ownerRequestFactOf([{ ...r1585, next_step: `${r1585.next_step}\n[12/25 22:55 統括役] W1 に移した` }], ["作業員W2"], [], NOW3).staleTodo!.length === 0 && ownerRequestFactOf([{ ...r1585, stage: "building" }], ["作業員W2"], [], NOW3).staleTodo!.length === 0);
  const ok3 = ownerRequestVerdict(ownerRequestFactOf(R3.filter((r) => ![5001, 5004, 5012].includes(r.id)), ["作業員W1", "作業員W2"], [], NOW3));
  t("③ 緑: 止まった行が無ければ緑（前の言い方の頭のまま・todo の数を base に）", ok3.state === "ok" && ok3.why.startsWith("持ち主なし 0・答え待ちは全部開いた問いを指す（") && ok3.why.includes("todo 7行のうち止まった 0"), ok3.why);
  t("段の値: 数でない・空は段の無い行（null）", priorityOf(1) === 1 && priorityOf("0") === 0 && priorityOf("") === null && priorityOf(null) === null && priorityOf(undefined) === null && priorityOf("高") === null);
  const oldShape = { open: 1, waiting: 0, unowned: [], waitingNoQuestion: [], people: ["統括役"], openQuestions: 0 };
  t("自己点検: ③ の欄の無い前の形の事実でも動く（止まった 0 と見る）", ownerRequestVerdict(oldShape).state === "ok" && ownerRequestVerdict(oldShape).why.includes("todo 0行のうち止まった 0"), ownerRequestVerdict(oldShape));
}
// ─── 読み（作り物の sb） ───
type Call = { table: string; select?: string; eq: Array<[string, unknown]>; not: Array<[string, string, unknown]>; gte: Array<[string, unknown]>; range?: [number, number] };
const fakeSb = (data: Record<string, unknown[]>, err?: string) => {
  const calls: Call[] = [];
  return {
    calls,
    sb: {
      from(table: string) {
        const c: Call = { table, eq: [], not: [], gte: [] };
        calls.push(c);
        const q = {
          select: (s: string) => { c.select = s; return q; },
          eq: (k: string, v: unknown) => { c.eq.push([k, v]); return q; },
          not: (k: string, op: string, v: unknown) => { c.not.push([k, op, v]); return q; },
          gte: (k: string, v: unknown) => { c.gte.push([k, v]); return q; },
          order: () => q,
          range: (a: number, b: number) => { c.range = [a, b]; return Promise.resolve(err === table ? { data: null, error: { message: "boom" } } : { data: (data[table] ?? []).slice(a, b + 1), error: null }); },
        };
        return q;
      },
    },
  };
};
(async () => {
  const NOW = Date.parse("2026-12-25T01:00:00.000Z");
  const { sb, calls } = fakeSb({ work_items: ROWS.filter((r) => !["done", "on"].includes(r.stage)), work_log: ACT.map((actor) => ({ actor })), owner_questions: OPEN_Q });
  const f = await ownerRequestFacts(sb, NOW);
  const wi = calls.find((c) => c.table === "work_items"), wl = calls.find((c) => c.table === "work_log"), oq = calls.find((c) => c.table === "owner_questions");
  t("読み: work_items は origin=owner_request の閉じた段の外だけ", !!wi && JSON.stringify(wi.eq) === JSON.stringify([["origin", "owner_request"]]) && JSON.stringify(wi.not) === JSON.stringify([["stage", "in", "(done,dropped,on,passed)"]]) && /owner_question_uuid/.test(wi.select ?? ""), wi);
  t(`読み: work_log は ${PEOPLE_WINDOW_HOURS}時間の actor だけ`, !!wl && wl.select === "actor" && JSON.stringify(wl.gte) === JSON.stringify([["created_at", new Date(NOW - 48 * 3_600_000).toISOString()]]), wl);
  t("読み: owner_questions は開いた問いだけ", !!oq && oq.select === "id, source_ref, question" && JSON.stringify(oq.eq) === JSON.stringify([["status", "open"]]), oq);
  t("読み: 3回で事実（作り物の答えと同じ）", calls.length === 3 && JSON.stringify(f.waitingNoQuestion) === JSON.stringify([973, 996, 1006]) && f.unowned.length === 2, f);
  // 2026-12-25 W2（#1754）: ③ の材料（段・作った時・最後の更新）を読む・止まりは渡した今（nowMs）で数える（Date.now() で数えると 23時間前の行も止まりに見える）
  t("読み: work_items は ③ の材料 priority・created_at・updated_at も読む", ["priority", "created_at", "updated_at"].every((c) => (wi?.select ?? "").split(/\s*,\s*/).includes(c)), wi?.select);
  const s3 = fakeSb({ work_items: [{ id: 7001, stage: "todo", owner: "作業員W1", next_step: null, priority: 1, created_at: new Date(NOW - 23 * 3_600_000).toISOString(), updated_at: new Date(NOW - 23 * 3_600_000).toISOString() }, { id: 7002, stage: "todo", owner: "作業員W1", next_step: null, priority: 1, created_at: new Date(NOW - 25 * 3_600_000).toISOString(), updated_at: null }], work_log: [{ actor: "作業員W1" }], owner_questions: [] });
  const f3r = await ownerRequestFacts(s3.sb, NOW);
  t("読み: ③ は渡した今で数える（23時間の行は止まりでない・25時間の行は止まり）", JSON.stringify((f3r.staleTodo ?? []).map((x) => x.id)) === JSON.stringify([7002]) && f3r.todo === 2, f3r.staleTodo);
  for (const tb of ["work_items", "work_log", "owner_questions"]) {
    let msg = ""; try { await ownerRequestFacts(fakeSb({}, tb).sb, NOW); } catch (e) { msg = String(e); }
    t(`読み: ${tb} が読めなければ投げる（数を作らない）`, msg.includes(`${tb}:`) && msg.includes("boom"), msg);
  }
  console.log(`owner-request-managed: ${passed} OK / ${failed} NG`);
  if (failed) process.exit(1);
})();
