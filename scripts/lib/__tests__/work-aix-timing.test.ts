// scripts/lib/__tests__/work-aix-timing.test.ts — 作業の要る AIX の「その番で押す／返信が先」を決める時点の作業の印で分ける（台帳 #1731 C・2026-12-25 作業員W1）の試験（合成の値だけ・DB/LLM なし）
// 実行: npx tsx scripts/lib/__tests__/work-aix-timing.test.ts（リポジトリの根から）
// 見る物: now／later の決め方（72時間の境・後の手の最初の AIX だけ）・返しの遅れの箱の境・決める時刻（1分後・スタッフの5秒前を越えない）・
//   約束が開いていたか（作った・閉じた時刻で）・済んだピックアップ（7日・その後の物件の AIX）・その日に分かる部屋（JST の日付）・印の順・数え・
//   名前が本番（AIX の表・行動台帳の line_tasks の種類）に実在するか・夜の台本の形
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { timingOf, workTargetOf, delayBucketOf, decisionCutOf, lastCustomerBefore, staffBetween, openTaskAgeH, pickupReadyAt, roomKnownToday, workMarkOf, tallyTiming, laterShare,
  WORK_AIX, TASK_OF, SEND_AIX, BRAIN_LAG_MS, KNOWN_TODAY_KINDS, WORK_MARKS, DELAY_BUCKETS, type TimingRow } from "../work-aix-timing";
import { AIX_BUTTON_LABELS } from "../../../app/lib/aix-taxonomy";

let pass = 0, fail = 0;
const t = (name: string, cond: boolean, info?: unknown) => { if (cond) pass++; else { fail++; console.log(`  ✗ ${name}${info === undefined ? "" : ` ${JSON.stringify(info).slice(0, 300)}`}`); } };
const ROOT = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");
const H = 3_600_000;
const CUT = Date.parse("2026-12-20T03:00:00Z"); // JST 12/20 12:00
const iso = (ms: number) => new Date(ms).toISOString();

// ── now／later
t("now: その番の手が物件確認した", timingOf("aix:property_check_result", [], "property_check_result") === "now");
t("その番の手が別の AIX なら null（後の手は見ない）", timingOf("aix:viewing_invite", [{ act: "aix:property_check_result", h: 1 }], "property_check_result") === null);
t("later: 返信の後の最初の AIX が物件確認した（並びの順でなく時間の順）", timingOf("reply:promise", [{ act: "aix:estimate_sheet", h: 5 }, { act: "aix:property_check_result", h: 2 }], "property_check_result") === "later");
t("later にしない: 後の最初の AIX が別の物（後に物件確認したがあっても）", timingOf("reply:promise", [{ act: "aix:estimate_sheet", h: 1 }, { act: "aix:property_check_result", h: 2 }], "property_check_result") === null);
t("72時間ちょうどは数える・72時間を越えたら数えない", timingOf("reply:promise", [{ act: "aix:property_send", h: 72 }], "property_send") === "later" && timingOf("reply:promise", [{ act: "aix:property_send", h: 72.1 }], "property_send") === null);
t("その番と同じ時刻（h=0）・返信の手は後の AIX に入れない", timingOf("reply:promise", [{ act: "aix:property_send", h: 0 }, { act: "reply:answer", h: 1 }, { act: "aix:property_send", h: 3 }], "property_send") === "later"
  && timingOf("reply:promise", [{ act: "aix:property_send", h: 0 }], "property_send") === null);
t("後の手が無い・空でも落ちない", timingOf("reply:promise", null, "property_send") === null && timingOf(null, undefined, "property_send") === null);
const wt = workTargetOf("reply:promise", [{ act: "aix:estimate_sheet", h: 4 }]);
t("作業の要る AIX を1つ選ぶ（見積書の later）・作業の要らない AIX は null", !!wt && wt.target === "estimate_sheet" && wt.timing === "later" && workTargetOf("aix:meeting_place", []) === null, wt);

// ── 返しの遅れ・決める時刻
t("返しの遅れの箱の境（0.5時間・2時間）", delayBucketOf(0.49) === "30分未満" && delayBucketOf(0.5) === "2時間未満" && delayBucketOf(1.99) === "2時間未満" && delayBucketOf(2) === "2時間以上");
t("返しの遅れが無い・負・数でないは -", delayBucketOf(null) === "-" && delayBucketOf(-1) === "-" && delayBucketOf(Number.NaN) === "-");
t("決める時刻はお客様の最後の通の1分後", BRAIN_LAG_MS === 60_000 && decisionCutOf(CUT - 10 * 60_000, CUT) === CUT - 9 * 60_000);
t("決める時刻はスタッフの最初の通の5秒前を越えない・お客様の通が無ければ5秒前", decisionCutOf(CUT - 30_000, CUT) === CUT - 5_000 && decisionCutOf(null, CUT) === CUT - 5_000);
const msgs = [{ sender: "customer", createdAt: iso(CUT - 3 * H) }, { sender: "staff", createdAt: iso(CUT - 2 * H) }, { sender: "customer", createdAt: iso(CUT - H) }, { sender: "customer", createdAt: iso(CUT) }];
t("スタッフの通より前の一番新しいお客様の通（同じ時刻は入れない・スタッフの通は見ない）", lastCustomerBefore(msgs, CUT) === CUT - H && lastCustomerBefore(msgs, CUT - 2.5 * H) === CUT - 3 * H && lastCustomerBefore(msgs, CUT - 4 * H) === null);

t("追客の番: お客様の最後の通とこちらの最初の通の間にこちらの通がある（同じ時刻は入れない・お客様の通が無ければ追客と言わない）",
  staffBetween(msgs, CUT - 3 * H, CUT - H) === true && staffBetween(msgs, CUT - H, CUT) === false && staffBetween(msgs, CUT - 2 * H, CUT) === false && staffBetween(msgs, null, CUT) === false
  && staffBetween(msgs, CUT - 3.5 * H, CUT - 2.5 * H) === false);

// ── 約束が開いていたか
const task = (type: string, status: string, createdH: number, closedH: number | null, col: "completed_at" | "resolved_at" = "completed_at") =>
  ({ task_type: type, status, created_at: iso(CUT - createdH * H), [col]: closedH === null ? null : iso(CUT - closedH * H) });
t("開いている約束（pending・閉じていない）の経過時間", openTaskAgeH([task("property_check", "pending", 5, null)], "property_check", CUT) === 5);
t("切る時刻より前に閉じた約束は開いていない（completed_at・resolved_at のどちらでも）", openTaskAgeH([task("property_check", "completed", 5, 1)], "property_check", CUT) === null && openTaskAgeH([task("property_check", "cancelled", 5, 1, "resolved_at")], "property_check", CUT) === null);
t("切る時刻の後に閉じた約束は切る時刻には開いていた", openTaskAgeH([task("property_check", "completed", 5, -2)], "property_check", CUT) === 5);
t("切る時刻の後に作った約束・別の種類の約束は数えない", openTaskAgeH([task("property_check", "pending", -1, null), task("estimate_sheet", "pending", 3, null)], "property_check", CUT) === null);
t("閉じた時刻の無い取り消し・済みは数えない（いつ閉じたか分からない）", openTaskAgeH([task("property_check", "cancelled", 5, null), task("property_check", "completed", 6, null)], "property_check", CUT) === null);
t("開いている約束が2つなら一番新しい物の経過時間", openTaskAgeH([task("property_send", "pending", 30, null), task("property_send", "pending", 2, null)], "property_send", CUT) === 2);

// ── 済んだピックアップ
const pk = (finishedH: number, status = "done") => ({ status, finished_at: iso(CUT - finishedH * H) });
t("7日以内に済み・その後に物件の AIX が無い → 済んでいる", pickupReadyAt([pk(10)], [], CUT) === true);
t("済んだ後に物件の AIX を押した → もう出した", pickupReadyAt([pk(10)], [CUT - 5 * H], CUT) === false);
t("物件の AIX が済む前・切る時刻より後なら済んでいる", pickupReadyAt([pk(10)], [CUT - 20 * H, CUT + H], CUT) === true);
t("切る時刻より後に済んだ・7日より前・done でない → 数えない", pickupReadyAt([pk(-1)], [], CUT) === false && pickupReadyAt([pk(7 * 24 + 1)], [], CUT) === false && pickupReadyAt([pk(3, "running")], [], CUT) === false);
t("2つ済んでいれば新しい方の後で見る", pickupReadyAt([pk(50), pk(3)], [CUT - 10 * H], CUT) === true);

// ── その日に分かる部屋（JST の日付）
t("同じ JST の日に送った部屋（UTC では前の日）", roomKnownToday([{ kind: "sent", at: "2026-12-19T15:30:00Z" }], CUT) === true);
t("JST の前の日に確かめた部屋は数えない", roomKnownToday([{ kind: "check_available", at: "2026-12-19T14:30:00Z" }], CUT) === false);
t("お客様の出し直し（customer_shared）は分かる事に入れない・切る時刻の後も入れない", roomKnownToday([{ kind: "customer_shared", at: iso(CUT - H) }, { kind: "sent", at: iso(CUT + H) }], CUT) === false);
t("分かる事の名簿は送った・空き・退去予定・空いていない", [...KNOWN_TODAY_KINDS].sort().join() === "check_available,check_unavailable,check_vacating,sent");

// ── 印の順
t("物件確認した: その日に分かる部屋が約束より先", workMarkOf("property_check_result", { knownToday: true, pickupReady: true, openTaskH: 3 }) === "その日に分かる部屋");
t("物件送付: 済んだピックアップが約束より先・その日に分かる部屋は見ない", workMarkOf("property_send", { knownToday: true, pickupReady: true, openTaskH: 3 }) === "ピックアップが済んでいる" && workMarkOf("property_send", { knownToday: true, pickupReady: false, openTaskH: null }) === "作業の印なし");
t("見積書: その日に分かる部屋・ピックアップは見ない（約束だけ）", workMarkOf("estimate_sheet", { knownToday: true, pickupReady: true, openTaskH: 1 }) === "約束が開いている" && workMarkOf("estimate_sheet", { knownToday: true, pickupReady: true, openTaskH: null }) === "作業の印なし");
t("物件確認した: 済んだピックアップは見ない", workMarkOf("property_check_result", { knownToday: false, pickupReady: true, openTaskH: null }) === "作業の印なし");

// ── 数え
const rows: TimingRow[] = [
  { target: "property_send", timing: "now", mark: "ピックアップが済んでいる", delay: "30分未満" },
  { target: "property_send", timing: "later", mark: "作業の印なし", delay: "30分未満" },
  { target: "property_send", timing: "later", mark: "作業の印なし", delay: "30分未満" },
  { target: "property_send", timing: "now", mark: "作業の印なし", delay: "2時間以上" },
];
const byMark = tallyTiming(rows, (r) => r.mark);
t("印ごとの now／later の数", byMark.get("ピックアップが済んでいる")?.now === 1 && byMark.get("作業の印なし")?.later === 2 && byMark.get("作業の印なし")?.now === 1, [...byMark]);
t("later の割合（整数の %）・0件は -", laterShare(byMark.get("作業の印なし")) === "67%" && laterShare(byMark.get("ピックアップが済んでいる")) === "0%" && laterShare(undefined) === "-");
t("自己点検: 全部の番を数え漏らさない", [...tallyTiming(rows, () => "計").values()].reduce((s, c) => s + c.now + c.later, 0) === rows.length);

// ── 名前が本番に実在するか（変わったら止まる）
t("作業の要る AIX の名は AIX の表にある", WORK_AIX.every((k) => typeof AIX_BUTTON_LABELS[k] === "string"), WORK_AIX.filter((k) => !AIX_BUTTON_LABELS[k]));
t("物件を出す AIX は作業の要る AIX の中", [...SEND_AIX].every((k) => (WORK_AIX as readonly string[]).includes(k)));
const ledger = src("app/lib/action-ledger.ts");
t("約束の line_tasks の種類は行動台帳が読む名と同じ", [...new Set(Object.values(TASK_OF))].every((k) => ledger.includes(`task.task_type === '${k}'`)), Object.values(TASK_OF));
t("印と箱の名簿", WORK_MARKS.length === 4 && WORK_MARKS[WORK_MARKS.length - 1] === "作業の印なし" && DELAY_BUCKETS.join() === "30分未満,2時間未満,2時間以上");

// ── 夜の台本の形
{
  const s = src("scripts/audit-work-aix-timing.ts");
  t("台本: 追客の番（お客様の通に返す番でない）は数えない", s.includes("if (staffBetween(base.messages, custLast, a.staffFirst)) { followUp++; continue; }"));
  t("台本: 約束は AIX ごとの line_tasks の種類で見る・その日に分かる部屋は物件確認したの部屋で見る・返しの遅れは時間で出す",
    s.includes("openTaskAgeH(tasks, TASK_OF[a.target], cut)") && s.includes("knownToday = !!room && roomKnownToday(room.events, cut)") && s.includes("(a.staffFirst - custLast) / H"));
  t("台本: 全部の記録の番から作業の要る AIX を選び、決める時刻で切って作り直す", ["workTargetOf(t.act", "decisionCutOf(", "lastCustomerBefore(", "loadCustomerStateInput", "resolveCustomerState", "now: cut", "workMarkOf(", "tallyTiming("].every((k) => s.includes(k)));
  t("台本: 約束は line_tasks を閉じた時刻つきで読む・ピックアップは済んだ時刻で読む", s.includes('from("line_tasks").select("conversation_id, task_type, status, created_at, completed_at, resolved_at")') && s.includes('from("property_pickup_completions").select("conversation_id, status, finished_at")'));
  t("台本: 会話は頭8字から1つに決まる物だけ・YUMA の頭は外す", s.includes("convIdsByPrefix(sb,") && s.includes("pr.ids.has(") && s.includes("YUMA_CONV.slice(0, 8)"));
  t("台本: 昼（JST 8〜22時）は読まない・--force-day で外す", /h >= 8 && h < 22/.test(s) && s.includes("--force-day"));
  const logs = s.split(/\r?\n/).filter((l) => /console\.(log|error)\(/.test(l));
  const BAD = /\.text\b|\.name\b|property_name|building_key|customer_name|focusName|result_note/;
  t("台本: 出す行に本文・物件名・お客様の名前を入れない", logs.length > 5 && logs.every((l) => !BAD.test(l)), logs.filter((l) => BAD.test(l)).map((l) => l.trim().slice(0, 80)));
  t("台本: DB に書かない（insert・upsert・update・delete が無い）", !/\.(insert|upsert|update|delete)\(/.test(s));
}

console.log(`work-aix-timing: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
