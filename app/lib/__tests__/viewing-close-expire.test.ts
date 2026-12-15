// 実行: npx tsx app/lib/__tests__/viewing-close-expire.test.ts
// 2026-12-15 作業員W1: VIEWING_CLOSE_EXPIRE（内覧の日付の締めの下書きに「いつまで正しいか」を持たせ、過ぎた物を消して作り直す・既定 off）
//   例は VIEWING_ACK_DATE_CLOSE の30日の当ての「時刻の違い」7番（会話 id の頭8字・お客様の文はそのまま）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { viewingAckDateCloseOf, viewingCloseValidUntilMs, viewingCloseMarkOf, isExpiredViewingCloseDraft, viewingCloseExpireOn } from "../viewing-ack-date-close";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }
const jst = (s: string) => Date.parse(`${s}+09:00`);
type A = { dateMD: string | null; time: string | null; place: string | null; day: "today" | "tomorrow" | "later" | "unknown"; sentAt: string | null };
const ap = (day: A["day"], dateMD: string | null, time: string | null): A => ({ day, dateMD, time, place: "現地エントランス", sentAt: null });
const sched = { scheduled: true, source: "meeting_place" as const };

console.log("スイッチ");
t("既定 off", viewingCloseExpireOn({}) === false);
t("=on で on", viewingCloseExpireOn({ VIEWING_CLOSE_EXPIRE: "on" }) === true);
t("段階の名簿に既定 off で載っている", /\{ name: "VIEWING_CLOSE_EXPIRE", defaultStage: \{ kind: "off" \} \}/.test(readFileSync(join(__dirname, "..", "switch-stage.ts"), "utf8")));
t("brain-core は触らない", !readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").includes("VIEWING_CLOSE_EXPIRE"));
t("line-webhook-text は触らない", !readFileSync(join(__dirname, "..", "line-webhook-text.ts"), "utf8").includes("VIEWING_CLOSE_EXPIRE"));

console.log("締めが正しい最後の時刻（分かれ道: 本日／明日／日付）");
t("本日・13:00 → その日の 13:00", viewingCloseValidUntilMs(ap("today", "11/20", "13:00"), jst("2026-11-20T11:03:00")) === jst("2026-11-20T13:00:00"));
t("本日・時刻なし → その日の終わり", viewingCloseValidUntilMs(ap("today", "11/20", null), jst("2026-11-20T11:03:00")) === jst("2026-11-21T00:00:00"));
t("明日 → 今日の終わり（翌日になると「明日」はずれる）", viewingCloseValidUntilMs(ap("tomorrow", "12/5", "13:00"), jst("2026-12-04T12:42:00")) === jst("2026-12-05T00:00:00"));
t("12/5は（絶対の日付）→ 12/5 13:00 まで（日をまたいでもずれない）", viewingCloseValidUntilMs(ap("later", "12/5", "13:00"), jst("2026-12-03T19:17:00")) === jst("2026-12-05T13:00:00"));
t("12月に 1/5 → 来年の 1/5", viewingCloseValidUntilMs(ap("later", "1/5", "10:00"), jst("2026-12-20T10:00:00")) === jst("2027-01-05T10:00:00"));
t("日付の読めない → null（触らない）", viewingCloseValidUntilMs(ap("unknown", null, null), jst("2026-12-04T12:00:00")) === null);

console.log("作る時（expireAtMs）: 内覧が始まった後に「本日何卒」を作らない（消す→同じ締めで作る、を繰り返さない）");
const ackText = "宜しくお願いします";
t("36bb96d9 11/20 11:03（始まりの前）→ 本日何卒", viewingAckDateCloseOf({ appointment: ap("today", "11/20", "13:00"), scheduled: sched, customerText: ackText, expireAtMs: jst("2026-11-20T11:03:00") }) === "本日何卒よろしくお願い致します！！");
t("同じ番を 13:20 に作り直す（始まりの後・60分以内）→ null（今の締め）", viewingAckDateCloseOf({ appointment: ap("today", "11/20", "13:00"), scheduled: sched, customerText: ackText, expireAtMs: jst("2026-11-20T13:20:00") }) === null);
t("expireAtMs を渡さない（off）は今と同じ", viewingAckDateCloseOf({ appointment: ap("today", "11/20", "13:00"), scheduled: sched, customerText: ackText }) === "本日何卒よろしくお願い致します！！");

console.log("印（ai_draft_check.viewing_close）");
const mk = viewingCloseMarkOf("本日何卒よろしくお願い致します！！", ap("today", "12/10", "11:00"), jst("2026-12-10T10:09:00"));
t("a3cc571e 12/10 10:09 → valid_until 11:00", mk?.valid_until === new Date(jst("2026-12-10T11:00:00")).toISOString(), JSON.stringify(mk));
t("締めが無い → 印なし", viewingCloseMarkOf(null, ap("today", "12/10", "11:00"), jst("2026-12-10T10:09:00")) === null);

console.log("消すか（過ぎた・下書きにその締めが今も入っている時だけ）");
const draftA = "はい😊！！ 何卒よろしくお願い致します！！";
const draftToday = "はい😊！！ 本日何卒よろしくお願い致します！！";
t("a3cc571e: 11:00 を過ぎた 本日何卒 の下書き → 消す", isExpiredViewingCloseDraft(draftToday, { viewing_close: mk }, jst("2026-12-10T11:30:00")));
t("同じ下書きで 10:50（始まりの前）→ 消さない", !isExpiredViewingCloseDraft(draftToday, { viewing_close: mk }, jst("2026-12-10T10:50:00")));
t("「本日は何卒よろしくお願いいたします」の書きぶりも当たる", isExpiredViewingCloseDraft("はい😊！！ 本日は何卒よろしくお願いいたします！！", { viewing_close: mk }, jst("2026-12-10T11:30:00")));
t("下書きが別の物に入れ替わった（日付の締めが無い）→ 消さない", !isExpiredViewingCloseDraft(draftA, { viewing_close: mk }, jst("2026-12-10T11:30:00")));
t("「本日」が別の所にあるだけ（本日お時間頂き…）→ 消さない", !isExpiredViewingCloseDraft("〇〇さん 本日お時間頂きありがとうございました！！", { viewing_close: mk }, jst("2026-12-10T11:30:00")));
const mkTomorrow = viewingCloseMarkOf("明日何卒よろしくお願い致します！！", ap("tomorrow", "12/5", "13:00"), jst("2026-12-04T12:42:00"));
t("36bb96d9 12/04 の 明日何卒 → 12/05 9:00 に消す", isExpiredViewingCloseDraft("はい😊！！ 明日何卒よろしくお願い致します！！", { viewing_close: mkTomorrow }, jst("2026-12-05T09:00:00")));
t("同じ下書きで 12/04 22:00 → 消さない", !isExpiredViewingCloseDraft("はい😊！！ 明日何卒よろしくお願い致します！！", { viewing_close: mkTomorrow }, jst("2026-12-04T22:00:00")));
const mkLater = viewingCloseMarkOf("12/5は何卒よろしくお願い致します！！", ap("later", "12/5", "13:00"), jst("2026-12-03T19:17:00"));
t("36bb96d9 12/03 の 12/5は → 翌日 12/04 には消さない（絶対の日付はずれない）", !isExpiredViewingCloseDraft("はい！！ 12/5は何卒よろしくお願い致します！！", { viewing_close: mkLater }, jst("2026-12-04T12:00:00")));
t("同じ下書きで 12/05 13:30 → 消す", isExpiredViewingCloseDraft("はい！！ 12/5は何卒よろしくお願い致します！！", { viewing_close: mkLater }, jst("2026-12-05T13:30:00")));
t("印が無い ai_draft_check → 消さない", !isExpiredViewingCloseDraft(draftToday, { tpo_debug: null }, jst("2026-12-10T11:30:00")) && !isExpiredViewingCloseDraft(draftToday, null, jst("2026-12-10T11:30:00")));
t("壊れた valid_until → 消さない", !isExpiredViewingCloseDraft(draftToday, { viewing_close: { line: "本日何卒よろしくお願い致します！！", valid_until: "x" } }, jst("2026-12-10T11:30:00")));

console.log("つなぎ（コードの場所）");
const cron = readFileSync(join(__dirname, "..", "..", "api", "cron", "generate-pending-drafts", "route.ts"), "utf8");
const gen = readFileSync(join(__dirname, "..", "..", "api", "generate-reply", "route.ts"), "utf8");
t("cron: 夜の待ち（night_defer）の後で消す・ai_draft が読んだ時のままの時だけ", cron.lastIndexOf("await clearExpiredViewingCloseDrafts(db") > cron.indexOf("reason: \"night_defer\"") && /eq\("ai_draft", c\.ai_draft as string\)[\s\S]{0,400}viewing-close-expire/.test(cron));
t("generate-reply: ai_draft_check に viewing_close を足す（スイッチ on の時だけ）", /viewing_close: viewingCloseMark/.test(gen) && /viewingAckDateClose && viewingCloseExpireOn\(\)/.test(gen));

console.log(`viewing-close-expire: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
