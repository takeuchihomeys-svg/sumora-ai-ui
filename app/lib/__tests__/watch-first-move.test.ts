// app/lib/__tests__/watch-first-move.test.ts
// 「この番の最初の一手」の物差し（watch-first-move）の試験。75番の実物の型（約束の文→後で結果の AIX・AIX の後に文・AIX だけ）を構造で見る。
// 実行: npx tsx app/lib/__tests__/watch-first-move.test.ts
import { firstMoveOf, watchFirstMoveOn } from "../watch-first-move";

let pass = 0; let fail = 0;
const ok = (n: string, c: boolean, info?: unknown) => { if (c) pass++; else { fail++; console.log("NG", n, info ?? ""); } };
const T = (at: string, text = "x", burst = true) => ({ at, text, burst });
const Pr = (at: string, aix_type: string) => ({ aix_type, check_pattern: null, at, burst: false });

// 型1（19520 37677382 の形）: 約束の文 → 1時間後に確認結果の AIX。ブレインは返信 → 最初の一手で合う・今の数え方とは違う
{
  const f = firstMoveOf({ texts: [T("2026-12-03T06:35:00Z")], presses: [Pr("2026-12-03T06:52:00Z", "property_check_result")] }, "");
  ok("約束の文が先→text", f.kind === "text" && f.brain === "返信" && f.path_match === true, f);
  ok("今の数え方（窓に AIX＝AIX）と違う印", f.differs_from_window === true);
}
// 型2（21230 fc32c8f3 の形）: 16分で物件送付の AIX だけ。ブレインは返信 → 外れのまま
{
  const f = firstMoveOf({ texts: [], presses: [Pr("2026-12-08T08:31:00Z", "property_send")] }, null);
  ok("AIX だけ→aix・外れ", f.kind === "aix" && f.aix_type === "property_send" && f.path_match === false && f.differs_from_window === false, f);
}
// AIX の後に文を足す（押下は送信の少し前・文は30秒後）→ AIX が先
{
  const f = firstMoveOf({ texts: [T("2026-12-04T02:52:30Z")], presses: [Pr("2026-12-04T02:52:00Z", "property_recommendation")] }, "property_recommendation");
  ok("AIX→文は AIX", f.kind === "aix" && f.path_match === true && f.type_match === true, f);
}
// 押下の時刻が文より 40秒後でも同じ時とみなし AIX（押した記録は送信の少し前の時刻）
{
  const f = firstMoveOf({ texts: [T("2026-12-04T02:52:00Z")], presses: [Pr("2026-12-04T02:52:40Z", "estimate_sheet")] }, "estimate_sheet");
  ok("60秒以内は AIX を先", f.kind === "aix", f);
}
// 文の2分後に AIX → 文が先
{
  const f = firstMoveOf({ texts: [T("2026-12-04T02:50:00Z")], presses: [Pr("2026-12-04T02:52:00Z", "estimate_sheet")] }, "estimate_sheet");
  ok("文の2分後の AIX は文が先", f.kind === "text" && f.path_match === false && f.type_match === null, f);
}
// AIX の文だけ（押下が窓に無い）→ aix・種類 null
{
  const f = firstMoveOf({ texts: [], presses: [], aixTexts: [T("2026-12-04T02:52:00Z")] }, "property_check_result");
  ok("AIX の文だけ", f.kind === "aix" && f.aix_type === null && f.path_match === true && f.type_match === null, f);
}
// 種類違い（ブレイン property_check_result・スタッフ property_send）
{
  const f = firstMoveOf({ texts: [], presses: [Pr("2026-12-04T02:52:00Z", "property_send")] }, "property_check_result");
  ok("種類違い", f.path_match === true && f.type_match === false, f);
}
// 何も無い → none・数えない
{
  const f = firstMoveOf({ texts: [], presses: [] }, "");
  ok("何も無い→none", f.kind === "none" && f.path_match === null && f.differs_from_window === false, f);
}
// 並びが時刻順でなくても最初を取る
{
  const f = firstMoveOf({ texts: [T("2026-12-04T05:00:00Z"), T("2026-12-04T03:00:00Z")], presses: [Pr("2026-12-04T04:00:00Z", "property_send")] }, "");
  ok("時刻順に直す", f.kind === "text" && f.at === "2026-12-04T03:00:00Z", f);
}
ok("スイッチ 既定 off", watchFirstMoveOn({}) === false && watchFirstMoveOn({ WATCH_FIRST_MOVE: "on" }) === true);

console.log(`watch-first-move: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
