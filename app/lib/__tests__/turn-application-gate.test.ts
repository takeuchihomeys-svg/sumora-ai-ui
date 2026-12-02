// app/lib/__tests__/turn-application-gate.test.ts — 過去の番が申込の手前か（npx tsx で回す）
import { turnApplicationReason, isRejectNotice, type TurnApplicationRecords } from "../turn-application-gate";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const base = (o: Partial<TurnApplicationRecords> = {}): TurnApplicationRecords => ({ status: "proposing", isPostApply: false, records: [], backAt: null, unreadable: false, ...o });
const rec = (kind: string, first: string, last = first) => ({ kind, first, last });

t("記録なし・申込前の status は残す", turnApplicationReason(base(), "2026-10-01T00:00:00Z") === null);
t("読めなければ外す", turnApplicationReason(base({ unreadable: true }), "2026-10-01T00:00:00Z") !== null && turnApplicationReason(null, "2026-10-01T00:00:00Z") !== null);
t("申込へ押下の後の番は外す", /申込へ押下/.test(turnApplicationReason(base({ records: [rec("申込へ押下", "2026-09-30T00:00:00Z")] }), "2026-10-01T00:00:00Z") ?? ""));
t("最初の記録より前の番は残す（今が申込中でも）", turnApplicationReason(base({ status: "applying", records: [rec("申込へ押下", "2026-10-05T00:00:00Z")] }), "2026-10-01T00:00:00Z") === null);
t("記録の時刻が無く今が申込以降は外す", turnApplicationReason(base({ status: "applying" }), "2026-10-01T00:00:00Z") !== null);
t("印だけで時刻が無い時も外す", turnApplicationReason(base({ isPostApply: true }), "2026-10-01T00:00:00Z") !== null);
const moved = base({ records: [rec("証明書類", "2026-09-20T00:00:00Z", "2026-09-22T00:00:00Z")], backAt: "2026-09-25T00:00:00Z" });
t("全部の記録の後に戻し、その後の番は残す（否決→物件提案中）", turnApplicationReason(moved, "2026-10-01T00:00:00Z") === null);
t("戻す前の番は外す", turnApplicationReason(moved, "2026-09-24T00:00:00Z") !== null);
t("戻した後にまた申込の記録があれば、その前の戻しでは残さない", turnApplicationReason(base({ records: [rec("申込へ押下", "2026-09-20T00:00:00Z", "2026-10-10T00:00:00Z")], backAt: "2026-09-25T00:00:00Z" }), "2026-10-01T00:00:00Z") !== null);
t("時刻が読めない記録は外す", turnApplicationReason(base({ records: [rec("申込へ押下", "x")] }), "2026-10-01T00:00:00Z") !== null);

t("記録が無く戻した印だけ: 戻す前の番は外す・後は残す（8590144d の形）", turnApplicationReason(base({ status: "proposing", backAt: "2026-09-26T08:04:57Z" }), "2026-09-22T13:12:39Z") !== null && turnApplicationReason(base({ status: "proposing", backAt: "2026-09-26T08:04:57Z" }), "2026-10-01T00:00:00Z") === null);
t("戻しの後にだけ記録がある時も、戻す前の番は外す（8590144d の実物の形）", turnApplicationReason(base({ status: "applying", backAt: "2026-09-26T08:04:57Z", records: [rec("書類の印の通", "2026-10-05T00:00:00Z")] }), "2026-09-23T13:47:33Z") !== null);
t("戻しの前に記録があれば今まで通り（最初の記録より前の番は残す）", turnApplicationReason(base({ status: "proposing", backAt: "2026-09-28T04:28:44Z", records: [rec("申込へ押下", "2026-09-05T02:02:05Z", "2026-09-14T04:17:31Z")] }), "2026-09-04T08:08:51Z") === null);
console.log(`turn-application-gate: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
// 2026-12-02 作業員C（統括役の決め・審査落ち→切り替えだけ対象）: 否決の後の狭い通し道（allowAfterReject の時だけ）
{

  const ap = base({ records: [{ kind: "記入済みフォーム", first: "2026-09-20T04:11:00Z", last: "2026-11-05T09:00:00Z", times: ["2026-09-20T04:11:00Z", "2026-11-05T09:00:00Z"] }], rejectAts: ["2026-09-24T03:04:00Z"] });
  t("既定（通し道なし）は否決の後の番も今まで通り外す", turnApplicationReason(ap, "2026-11-05T03:32:25Z") !== null);
  t("否決の後・次の申込の記録の前の番は通す（969f0162 の形）", turnApplicationReason(ap, "2026-11-05T03:32:25Z", { allowAfterReject: true }) === null);
  t("否決の前の申込の後の番は今まで通り外す", turnApplicationReason(ap, "2026-09-22T00:00:00Z", { allowAfterReject: true }) !== null);
  t("否決の後に次の申込の記録が出た後の番は外す", turnApplicationReason(ap, "2026-11-06T00:00:00Z", { allowAfterReject: true }) !== null);
  const noTimes = base({ records: [{ kind: "記入済みフォーム", first: "2026-09-20T04:11:00Z", last: "2026-11-05T09:00:00Z" }], rejectAts: ["2026-09-24T03:04:00Z"] });
  t("記録の時刻の全部が無く否決をまたぐ時は外す（fail-closed）", turnApplicationReason(noTimes, "2026-11-05T03:32:25Z", { allowAfterReject: true }) !== null);
  t("否決の知らせが無ければ外す", turnApplicationReason(base({ records: ap.records }), "2026-11-05T03:32:25Z", { allowAfterReject: true }) !== null);
  t("否決の前に申込の記録が無ければ外す", turnApplicationReason(base({ records: [{ kind: "記入済みフォーム", first: "2026-10-01T00:00:00Z", last: "2026-10-01T00:00:00Z", times: ["2026-10-01T00:00:00Z"] }], rejectAts: ["2026-09-24T03:04:00Z"] }), "2026-10-02T00:00:00Z", { allowAfterReject: true }) !== null);
  t("否決の知らせの言い切りは読む・仮の話は読まない", isRejectNotice("管理会社より保証会社の審査が否決となり審査継続不可能とのご連絡がございました。") && !isRejectNotice("仮に審査否決となった場合は別の保証会社で審査させて頂きます。") && !isRejectNotice("審査通りやすいお部屋となります！！"));
  const deal = base({ records: [{ kind: "申込（成約の記録）", first: "2026-09-20T04:11:00Z", last: "2026-09-24T03:10:00Z", times: ["2026-09-20T04:11:00Z", "2026-09-24T03:10:00Z"] }, { kind: "記入済みフォーム", first: "2026-09-20T04:11:00Z", last: "2026-09-20T04:11:00Z", times: ["2026-09-20T04:11:00Z"] }], rejectAts: ["2026-09-24T03:04:00Z"] });
  t("否決の数分後の成約の記録（同じ申込の締め）は次の申込にしない", turnApplicationReason(deal, "2026-11-05T03:32:25Z", { allowAfterReject: true }) === null);
  const late = base({ records: [{ kind: "申込（成約の記録）", first: "2026-09-20T04:11:00Z", last: "2026-10-10T00:00:00Z", times: ["2026-09-20T04:11:00Z", "2026-10-10T00:00:00Z"] }], rejectAts: ["2026-09-24T03:04:00Z"] });
  t("否決から1時間より後の成約の記録は次の申込として外す", turnApplicationReason(late, "2026-11-05T03:32:25Z", { allowAfterReject: true }) !== null);
  const formLate = base({ records: [{ kind: "記入済みフォーム", first: "2026-09-20T04:11:00Z", last: "2026-09-24T03:20:00Z", times: ["2026-09-20T04:11:00Z", "2026-09-24T03:20:00Z"] }], rejectAts: ["2026-09-24T03:04:00Z"] });
  t("お客様の側の記録は猶予なし（否決の16分後のフォームでも外す）", turnApplicationReason(formLate, "2026-11-05T03:32:25Z", { allowAfterReject: true }) !== null);
  console.log(`turn-application-gate（否決の後の通し道）: ${pass} pass / ${fail} fail`);
  if (fail) process.exit(1);
}
