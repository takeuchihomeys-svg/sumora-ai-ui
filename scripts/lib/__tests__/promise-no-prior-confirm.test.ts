// 2026-12-02 作業員L 2代目（統括役の頼み・D の一覧・竹内さんの決め 12/02 昼 KB 7e13c776）:
//   ライフライン・二人入居・入居者の条件は、先の約束（「別途ご案内させて頂きます」「確認させて頂きます」）を挟まず、すぐ AIX【確認した→管理会社に確認した】で答える。
//   その時に約束の台帳が ①偽の期日超え（開いた確認の約束）を作らない ②果たした数（B1 の約束の数・期限内の数）を落とさない を、合わせた枝で確かめる。
//   今までの流れ（先に約束→後で AIX）も、古い会話・人が手で約束した時の受け口として今まで通り閉じる事も見る。
// 実行: npx tsx scripts/lib/__tests__/promise-no-prior-confirm.test.ts
import assert from "node:assert/strict";
import { buildActionLedger, type LedgerAixRow, type LedgerMessage } from "../../../app/lib/action-ledger";
import { overduePromisesOf, type PdMsg, type PdAix } from "../../../app/lib/promise-drop-watch";
import { promisesOf } from "../../audit-promise-kept";

const T = (s: string) => `2026-11-${s}:00.000Z`;
const NOW = Date.parse(T("30T03:00")); // 約束・AIX から何日も後（期日はとっくに過ぎた時刻で見る）
const DAY = 86_400_000;
let n = 0;
const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };

// 3つの要件（check_pattern）と、お客様の問い・先の約束の文（今までの流れ）
const CASES = [
  { name: "ライフライン", pattern: "mgmt_lifeline", ask: "ライフラインのご連絡先など送って頂きたいです🙏🏻", promise: "ライフラインのお手続きにつきましては別途ご案内させて頂きます😊！！" },
  { name: "二人入居", pattern: "mgmt_two_person", ask: "こちらのお部屋は二人入居できますか？", promise: "二人入居が可能か管理会社に確認させて頂きます😊！！" },
  { name: "入居者の条件", pattern: "mgmt_occupant", ask: "学生でも入居できますか？", promise: "入居者の条件につきまして管理会社に確認させて頂きます😊！！" },
] as const;

for (const c of CASES) {
  const aixRow: LedgerAixRow = { aix_type: "property_check_result", check_pattern: c.pattern, created_at: T("20T03:10"), sent_at: T("20T03:10"), generated_text: `${c.name}につきまして管理会社に確認させて頂きましたところ…` };
  const aixMsg = { sender: "staff", text: aixRow.generated_text as string, createdAt: T("20T03:10"), isAix: true };
  // ── ① 約束なしで、すぐ AIX ──
  const direct = buildActionLedger({ messages: [{ sender: "customer", text: c.ask, createdAt: T("20T03:00") }, aixMsg] as LedgerMessage[], recentAixRows: [aixRow], now: NOW });
  ok(!direct.facts.confirmationPromisedUnfulfilled, `${c.name}: 約束なしで AIX＝開いた確認の約束を作らない（偽の期日超えにしない）`);
  ok(direct.facts.confirmationReported, `${c.name}: 約束なしでも確認の結果の報告として数える`);
  ok(!direct.entries.some((e) => e.status === "promised" && e.kind === "confirmation_promised"), `${c.name}: AIX の本文（確認させて頂きましたところ）を約束と読まない`);
  // 期日超えの見張り（promise-drop-watch）: 約束が無い＝期日超えは 0
  const pdMsgs: PdMsg[] = [{ sender: "customer", text: c.ask, created_at: T("20T03:00") }, { sender: "staff", text: aixMsg.text, created_at: T("20T03:10"), is_aix_generated: true }];
  const pdAix: PdAix[] = [{ aix_type: "property_check_result", sent_at: T("20T03:10"), created_at: T("20T03:10") }];
  ok(overduePromisesOf({ status: null, msgs: pdMsgs, aix: pdAix, sent: [] }, NOW).length === 0, `${c.name}: 約束なしで AIX＝期日超えの見張りに出ない`);
  // B1（約束を守った割合）: 約束が無い番は分母にも分子にも入らない
  ok(promisesOf("conv0001", null, pdMsgs, pdAix, [], NOW - 30 * DAY, NOW, []).length === 0, `${c.name}: 約束なしで AIX＝B1 の約束の行を作らない`);

  // ── ② 今までの流れ（先に約束→後で AIX）は今まで通り閉じる（古い会話・人が手で約束した時の受け口） ──
  const before = buildActionLedger({
    messages: [{ sender: "customer", text: c.ask, createdAt: T("20T03:00") }, { sender: "staff", text: c.promise, createdAt: T("20T03:05") }, aixMsg] as LedgerMessage[],
    recentAixRows: [aixRow], now: NOW,
  });
  ok(!before.facts.confirmationPromisedUnfulfilled, `${c.name}: 先の約束は AIX で閉じる（開いたまま残さない）`);
  // 約束だけで AIX がまだ＝開いている（受け口が生きている）
  const onlyPromise = buildActionLedger({ messages: [{ sender: "customer", text: c.ask, createdAt: T("20T03:00") }, { sender: "staff", text: c.promise, createdAt: T("20T03:05") }] as LedgerMessage[], now: NOW });
  ok(onlyPromise.facts.confirmationPromisedUnfulfilled, `${c.name}: 先の約束だけ（AIX がまだ）は開いた約束として残る`);
}

// ── ③ 果たした数を落とさない: 別の約束（探す約束）を果たした会話に、約束なしの確認の AIX が来ても、B1 の行と状態は変わらない ──
{
  const base: PdMsg[] = [
    { sender: "customer", text: "梅田あたりで探してほしいです", created_at: T("18T03:00") },
    { sender: "staff", text: "ご条件に合うお部屋ピックアップさせて頂きます😊！！", created_at: T("18T03:05") },
    { sender: "staff", text: "【物件オススメ】…", created_at: T("18T09:00"), is_aix_generated: true },
  ];
  const baseAix: PdAix[] = [{ aix_type: "property_recommend", sent_at: T("18T09:00"), created_at: T("18T09:00") }];
  const rowsA = promisesOf("conv0002", null, base, baseAix, [], NOW - 30 * DAY, NOW, []);
  const plus: PdMsg[] = [...base, { sender: "customer", text: "二人入居できますか？", created_at: T("20T03:00") }, { sender: "staff", text: "二人入居につきまして管理会社に確認させて頂きましたところ…", created_at: T("20T03:10"), is_aix_generated: true }];
  const plusAix: PdAix[] = [...baseAix, { aix_type: "property_check_result", sent_at: T("20T03:10"), created_at: T("20T03:10") }];
  const rowsB = promisesOf("conv0002", null, plus, plusAix, [], NOW - 30 * DAY, NOW, []);
  ok(rowsA.length === 1 && rowsA[0].state === "in_time", "前提: 探す約束は期限内に果たした");
  ok(JSON.stringify(rowsB.map((r) => [r.kind, r.state])) === JSON.stringify(rowsA.map((r) => [r.kind, r.state])), "約束なしの確認の AIX が来ても、B1 の約束の数・期限内の数は変わらない");
  ok(overduePromisesOf({ status: null, msgs: plus, aix: plusAix, sent: [] }, NOW).length === 0, "期日超えの見張りも 0 のまま");
}
console.log(`promise-no-prior-confirm ok ${n}`);
