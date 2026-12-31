// npx tsx scripts/lib/__tests__/exam-application-gate.test.ts
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { filterGateExcluded, gateCheckSpecs, readGateExcluded, writeGateExcluded, examTurnApplicationReason, recordsUpTo, staffRecordsFollowed, openPostStart, type ExamGateExtra } from "../exam-application-gate";
import { turnApplicationReason, type TurnApplicationRecords } from "../../../app/lib/turn-application-gate";

(async () => {
  let n = 0;
  const rec = (records: TurnApplicationRecords["records"], o: Partial<TurnApplicationRecords> = {}): TurnApplicationRecords => ({ status: null, isPostApply: false, records, backAt: null, unreadable: false, ...o });
  const db: Record<string, TurnApplicationRecords> = {
    a: rec([{ kind: "記入済みフォーム", first: "2026-09-15T00:00:00Z", last: "2026-09-15T00:00:00Z" }]),
    b: rec([]),
    c: rec([], { unreadable: true }),
  };
  let loads = 0;
  const load = async (conv: string) => { loads++; return db[conv]; };
  const out = await gateCheckSpecs([
    { id: "q1", conv: "a", at: "2026-09-16T00:00:00Z" }, // 記入済みフォームの後＝外す
    { id: "q2", conv: "a", at: "2026-09-10T00:00:00Z" }, // 前＝残す
    { id: "q3", conv: "b", at: "2026-09-10T00:00:00Z" }, // 記録なし＝残す
    { id: "q4", conv: "c", at: "2026-09-10T00:00:00Z" }, // 読めない＝外す（迷えば外す）
  ], load);
  assert.deepEqual(out.map((x) => x.id), ["q1", "q4"]); n++;
  assert.match(out[0].reason, /申込以降（記入済みフォームの後）/); n++;
  assert.equal(loads, 3); n++; // 会話ごとに1回
  const f = filterGateExcluded([{ id: "q1" }, { id: "q2" }, { id: "q4" }], new Map(out.map((x) => [x.id, x.reason])));
  assert.deepEqual(f.kept.map((x) => x.id), ["q2"]); assert.deepEqual(f.dropped.map((x) => x.id), ["q1", "q4"]); n++;
  // 読み書き（本文は書かない＝id と理由だけ）
  const dir = mkdtempSync(join(tmpdir(), "w10-gate-")); mkdirSync(join(dir, "scripts", "brain-exam"), { recursive: true });
  writeGateExcluded(out, dir);
  const m = readGateExcluded(dir);
  assert.equal(m.get("q1"), out[0].reason); assert.equal(m.size, 2); n++;
  assert.equal(readGateExcluded(join(dir, "none")).size, 0); n++;

  // ═══ 2026-12-24 W2: 試験と表の側の門（A・B・D）。形は本物の外れの表で門に止められた番（会話・時刻の分は伏せて丸めた）═══
  const T = (s: string) => `2026-${s}:00.000Z`;
  const k = (kind: string, ts: string[] | null, fl?: [string | null, string | null]) => ({ kind, first: fl ? fl[0] : (ts?.[0] ?? null), last: fl ? fl[1] : (ts?.[ts.length - 1] ?? null), ...(ts ? { times: ts } : {}) });
  // A の形: 申込（押下・記入済みフォーム）→ 同じ日に戻す → 翌日の番 → 2日後に再申込（証明書類）
  const aRec = rec([
    k("申込へ押下", [T("12-03T01:20")]),
    k("証明書類", [T("12-05T08:15"), T("12-05T08:19")]),
    k("記入済みフォーム", [T("12-03T03:53")]),
    k("書類の印の通", [T("12-03T01:20"), T("12-03T03:53"), T("12-05T08:15"), T("12-05T08:19")]),
    k("申込（成約の記録）", []),
  ], { backAt: T("12-03T09:11") });
  const aTurn = T("12-04T03:23");
  assert.match(turnApplicationReason(aRec, aTurn, { allowAfterReject: true }) ?? "", /申込以降/); n++; // 旧の門は外していた（戻しを番より後の再申込とも比べた）
  assert.equal(examTurnApplicationReason(aRec, aTurn, { allowAfterReject: true }), null); n++; // A: 戻しは番より前の記録とだけ比べる＝戻した後の番は通す
  assert.match(examTurnApplicationReason(aRec, T("12-05T09:00")) ?? "", /申込以降/); n++; // 再申込の後の番は外す
  assert.match(examTurnApplicationReason(aRec, T("12-03T06:00")) ?? "", /申込以降/); n++; // 戻す前の番は外す
  // A の迷えば外す: 時刻の全部が無い種類で番をまたぐ（最初が番より前・最後が番より後＝間に記録があるか分からない）
  const aSpan = rec([k("申込へ押下", null, [T("12-03T01:20"), T("12-03T01:20")]), k("書類の印の通", null, [T("12-03T01:20"), T("12-05T08:19")])], { backAt: T("12-03T09:11") });
  assert.match(examTurnApplicationReason(aSpan, aTurn) ?? "", /申込以降/); n++;
  // 最後も番より前なら時刻の全部が無くても通す（戻しより前に閉じている）
  const aNoTimes = rec([k("申込へ押下", null, [T("12-03T01:20"), T("12-03T01:20")]), k("証明書類", null, [T("12-05T08:15"), T("12-05T08:19")])], { backAt: T("12-03T09:11") });
  assert.equal(examTurnApplicationReason(aNoTimes, aTurn), null); n++;
  const upTo = recordsUpTo(aRec, Date.parse(aTurn));
  assert.deepEqual(upTo.records.map((x) => `${x.kind}:${x.times?.length ?? "-"}`), ["申込へ押下:1", "記入済みフォーム:1", "書類の印の通:2"]); n++; // 番より後だけの種類は落ちる・時刻は番まで

  // B の形: スタッフが申込書（空のフォーム）を送っただけ・お客様の記入も書類も無い・戻しなし
  const bRec = rec([k("申込へ押下", [T("09-04T05:00")]), k("証明書類", []), k("記入済みフォーム", []), k("書類の印の通", [T("09-04T05:00")])]);
  const bExtra: ExamGateExtra = { presses: [{ at: T("09-04T05:00"), subMode: "format" }], docMarks: [{ at: T("09-04T05:00"), customer: false }] };
  const bTurn = T("12-02T21:53");
  assert.match(turnApplicationReason(bRec, bTurn) ?? "", /申込以降（申込へ押下の後）/); n++; // 旧の門
  assert.match(examTurnApplicationReason(bRec, bTurn) ?? "", /申込以降/); n++; // 材料が無ければ今まで通り（A だけでは通らない）
  assert.equal(examTurnApplicationReason({ rec: bRec, extra: bExtra }, bTurn), null); n++; // B: お客様が続かないスタッフの側の記録は数えない
  // 後押し（push）の押下も同じ（スタッフの側の記録）
  assert.equal(examTurnApplicationReason({ rec: bRec, extra: { ...bExtra, presses: [{ at: T("09-04T05:00"), subMode: "push" }] } }, bTurn), null); n++;
  // お客様の記入が続いた（同じ申込の間）＝スタッフの押下から申込に数える
  const bFollowed = rec([k("申込へ押下", [T("09-04T05:00")]), k("証明書類", []), k("記入済みフォーム", [T("09-05T02:00")]), k("書類の印の通", [T("09-04T05:00"), T("09-05T02:00")])]);
  const bFollowedX: ExamGateExtra = { presses: bExtra.presses, docMarks: [{ at: T("09-04T05:00"), customer: false }, { at: T("09-05T02:00"), customer: true }] };
  assert.match(examTurnApplicationReason({ rec: bFollowed, extra: bFollowedX }, T("09-04T12:00")) ?? "", /申込以降（申込へ押下の後）/); n++; // 記入の前の番も押下から外す
  assert.match(examTurnApplicationReason({ rec: bFollowed, extra: bFollowedX }, T("09-06T00:00")) ?? "", /申込以降/); n++;
  // 迷えば外す: 書類の印の通が読めない（上限）・お客様の書類の時刻の全部が無い時は今まで通り数える
  assert.match(examTurnApplicationReason({ rec: bRec, extra: { ...bExtra, docMarks: null } }, bTurn) ?? "", /申込以降/); n++;
  // 書類の印の通が読めない時は、お客様の書類の文（電話番号・記入の文）が押下の後に来たか分からない＝押下だけの記録でも数える
  const bPressOnly = rec([k("申込へ押下", [T("09-04T05:00")]), k("証明書類", []), k("記入済みフォーム", []), k("書類の印の通", [])]);
  assert.equal(examTurnApplicationReason({ rec: bPressOnly, extra: bExtra }, bTurn), null); n++;
  assert.match(examTurnApplicationReason({ rec: bPressOnly, extra: { ...bExtra, docMarks: null } }, bTurn) ?? "", /申込以降（申込へ押下の後）/); n++;
  const bNoTimes = rec([k("申込へ押下", [T("09-04T05:00")]), k("証明書類", null, [null, null]), k("記入済みフォーム", []), k("書類の印の通", [T("09-04T05:00")])]);
  assert.match(examTurnApplicationReason({ rec: bNoTimes, extra: bExtra }, bTurn) ?? "", /申込以降/); n++;
  // 戻しで申込の間が閉じた後のお客様の書類は、前の押下の続きに数えない（押下→戻し→再申込の書類）
  const bEp = rec([k("申込へ押下", [T("12-12T05:00")]), k("証明書類", [T("12-23T02:00")]), k("記入済みフォーム", []), k("書類の印の通", [T("12-12T05:00"), T("12-23T02:00")])], { backAt: T("12-17T03:30") });
  const bEpX: ExamGateExtra = { presses: [{ at: T("12-12T05:00"), subMode: "format" }], docMarks: [{ at: T("12-12T05:00"), customer: false }, { at: T("12-23T02:00"), customer: true }] };
  assert.deepEqual(staffRecordsFollowed(bEp, bEpX).records.map((x) => `${x.kind}:${x.times?.length ?? "-"}`), ["申込へ押下:0", "証明書類:1", "記入済みフォーム:0", "書類の印の通:1"]); n++;
  const bEpBefore = rec(bEp.records, { backAt: T("12-24T00:00") }); // 戻しが書類の後＝同じ申込の間
  assert.deepEqual(staffRecordsFollowed(bEpBefore, bEpX).records.map((x) => `${x.kind}:${x.times?.length ?? "-"}`), ["申込へ押下:1", "証明書類:1", "記入済みフォーム:0", "書類の印の通:2"]); n++;
  // 戻しの後の番は通す・戻す前（status だけの申込の間）の番は今まで通り外す（turn-application-gate の「申込から戻す前の番」）
  assert.equal(examTurnApplicationReason({ rec: bEp, extra: bEpX }, T("12-18T02:00")), null); n++;
  assert.match(examTurnApplicationReason({ rec: bEp, extra: bEpX }, T("12-17T03:29")) ?? "", /申込から戻す前の番/); n++;
  // 下見の実物の形: 申込書だけ（お客様はまだ）→ 戻し → 番 → 戻しの後にまた申込書（お客様はまだ・今は申込中）。
  //   番より後のスタッフの押下は落とさない（落とすと始まりの時刻が無くなり、戻しの後の番が「今が申込以降で始まりの時刻が分からない」で外れた）
  const cRec = rec([k("申込へ押下", [T("12-12T05:00"), T("12-23T02:00")]), k("証明書類", []), k("記入済みフォーム", []), k("書類の印の通", [T("12-12T05:00"), T("12-23T02:00")])], { backAt: T("12-17T03:30"), status: "applying" });
  const cX: ExamGateExtra = { presses: [{ at: T("12-12T05:00"), subMode: "format" }, { at: T("12-23T02:00"), subMode: "format" }], docMarks: [{ at: T("12-12T05:00"), customer: false }, { at: T("12-23T02:00"), customer: false }] };
  assert.equal(examTurnApplicationReason({ rec: cRec, extra: cX }, T("12-18T02:00")), null); n++;
  assert.match(examTurnApplicationReason({ rec: cRec, extra: cX }, T("12-17T03:29")) ?? "", /申込から戻す前の番/); n++;
  assert.match(examTurnApplicationReason({ rec: cRec, extra: cX }, T("12-24T00:00")) ?? "", /今が申込以降で始まりの時刻が分からない/); n++; // 今の申込中の番は今まで通り外す
  // LINE の外で申込した会話（申込書の押下の後、お客様の書類は LINE に無いまま否決の知らせ）: 否決が続いた押下は申込に数える＝審査の間の番は外す・否決の後の切り替えは今まで通り通す
  const rRec = rec([k("申込へ押下", [T("09-26T02:40"), T("10-11T02:11")]), k("証明書類", []), k("記入済みフォーム", []), k("書類の印の通", [T("09-26T02:40"), T("10-11T02:11")])], { rejectAts: [T("10-10T01:17")] });
  const rX: ExamGateExtra = { presses: [{ at: T("09-26T02:40"), subMode: "format" }, { at: T("10-11T02:11"), subMode: "format" }], docMarks: [{ at: T("09-26T02:40"), customer: false }, { at: T("10-11T02:11"), customer: false }] };
  assert.match(examTurnApplicationReason({ rec: rRec, extra: rX }, T("10-05T00:00"), { allowAfterReject: true }) ?? "", /申込以降（申込へ押下の後）/); n++;
  assert.equal(examTurnApplicationReason({ rec: rRec, extra: rX }, T("12-06T16:22"), { allowAfterReject: true }), null); n++; // 否決の後・次の押下にお客様が続かない＝切り替えの番
  // 読めない記録は今まで通り外す
  assert.equal(examTurnApplicationReason({ rec: rec([], { unreadable: true }), extra: bExtra }, bTurn), "申込の記録が読めない"); n++;

  // D の形: 申込書の押下 → 戻し（申込の取り消し）→ 翌日の番
  const D0 = [Date.parse(T("12-09T07:00"))];
  assert.equal(openPostStart(D0, T("12-11T04:31"), Date.parse(T("12-12T08:13"))), null); n++; // 戻した後の番＝申込以降の番にしない
  assert.equal(openPostStart(D0, T("12-11T04:31"), Date.parse(T("12-10T00:00"))), D0[0]); n++; // 戻す前の番は今まで通り
  assert.equal(openPostStart(D0, T("12-09T07:00"), Date.parse(T("12-12T08:13"))), D0[0]); n++; // 同時刻は閉じた側に倒さない
  assert.equal(openPostStart(D0, null, Date.parse(T("12-12T08:13"))), D0[0]); n++;
  assert.equal(openPostStart(D0, T("12-13T00:00"), Date.parse(T("12-12T08:13"))), D0[0]); n++; // 番より後の戻しは見ない
  assert.equal(openPostStart([...D0, Date.parse(T("12-12T00:00"))], T("12-11T04:31"), Date.parse(T("12-12T08:13"))), Date.parse(T("12-12T00:00"))); n++; // 戻しの後にまた申込書
  assert.equal(openPostStart([Date.parse(T("12-13T00:00"))], null, Date.parse(T("12-12T08:13"))), null); n++; // 番より後の始まりは数えない

  // 一覧の門も材料つきの形を読む（会話ごとに1回）
  let loads2 = 0;
  const out2 = await gateCheckSpecs([{ id: "q5", conv: "b", at: bTurn }, { id: "q6", conv: "b", at: T("12-02T22:00") }, { id: "q7", conv: "a", at: aTurn }], async (c) => { loads2++; return c === "b" ? { rec: bRec, extra: bExtra } : aRec; });
  assert.deepEqual(out2.map((x) => x.id), []); n++;
  assert.equal(loads2, 2); n++;
  console.log(`exam-application-gate: ${n} pass`);
})();
