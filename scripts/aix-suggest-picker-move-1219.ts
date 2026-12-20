// scripts/aix-suggest-picker-move-1219.ts — 竹内さんの決め（12/18 夜「両方変える」・KB 8ede0717・187445ce）を AI 提案タブ（aix_feature_suggestions）に approved で2行入れる
//   改善の流れ（memory feedback_aix_improvement_flow.md「AIX の改善は AI 提案タブから」）: 打ち合わせで確定した仕様＝approved（実装待ち）。
//   実装はスイッチ AIX_PICKER_MOVE_1219（既定 off・app/lib/aix-picker-move-1219.ts）。段を上げて画面で確かめたら、タブで implemented にする。
// 実行: npx tsx --env-file=.env.local scripts/aix-suggest-picker-move-1219.ts [--apply]（無しは見るだけ・同じ題の行があれば入れない）
import { createClient } from "@supabase/supabase-js";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
const APPLY = process.argv.includes("--apply");

const ROWS = [
  {
    suggestion_type: "new_picker",
    action_type: "property_check_result",
    proposal_category: "new_picker",
    suggested_title: "確認した（条件・交渉）→管理会社に確認した→募集状況について を画面から外す",
    description: "【確認した（条件・交渉）】→管理会社に確認した の一覧から「募集状況について」（mgmt_availability）を外す。空きの有無は【物件確認した】→物件あった／物件なかった で送る。",
    reason: "竹内さん 12/18 夜「両方変える」（KB 8ede0717・P1）。12/16 S6「使わない」。",
    implementation_notes: "スイッチ AIX_PICKER_MOVE_1219（段・既定 off・画面は client-stages の名簿）。page.tsx の管理会社に確認した の一覧を mgmtMenuVisible で絞る／確かめた結果の話題「募集状況・空室」はピッカー無しで開く（check-result-offer）／やることリストの指示は 物件あった／物件なかった（staff-todo-instruction）。ブレインの出せる値には元から無い（BRAIN_CHECK_PATTERN_VALUES）。試験 app/lib/__tests__/aix-picker-move-1219.test.ts",
  },
  {
    suggestion_type: "new_picker",
    action_type: "property_check_result",
    proposal_category: "new_picker",
    suggested_title: "近隣の月極駐車場 を【物件について】→その他物件の事 へ移す",
    description: "「近隣の月極駐車場を確認した」を【確認した（条件・交渉）】の『誰に確認したか』から外し、【物件について】→その他物件の事 に「近くの月極駐車場」として置く。入力欄（名前・距離・料金・空き）と送る文の型は今のまま。",
    reason: "竹内さん 12/18 夜「両方変える」（KB 187445ce・P1）。12/16 S7（出所＝資料・調べた事）。",
    implementation_notes: "スイッチ AIX_PICKER_MOVE_1219（段・既定 off）。page.tsx の誰に確認したか を koshoWhoVisible で絞る／AixModal の その他物件の事 に aboutOtherChoicesFor で足す（check_via は付けない）／ブレインとスタッフに見せる言葉（aix-taxonomy の ui_button＝物件について・check-source の path・staff-todo-instruction）を揃える。試験 app/lib/__tests__/aix-picker-move-1219.test.ts",
  },
];

(async () => {
  for (const r of ROWS) {
    const { data: ex } = await sb.from("aix_feature_suggestions").select("id, status").eq("suggested_title", r.suggested_title).limit(1);
    if (ex?.length) { console.log(`あり（入れない）: ${r.suggested_title} id=${ex[0].id} status=${ex[0].status}`); continue; }
    if (!APPLY) { console.log(`入れる予定: ${r.suggested_title}`); continue; }
    const { data, error } = await sb.from("aix_feature_suggestions").insert({ ...r, status: "approved", evidence_count: 1 }).select("id").single();
    console.log(error ? `失敗: ${error.message}` : `入れた: ${r.suggested_title} id=${data.id}`);
  }
})().catch((e) => { console.error(e); process.exit(1); });
