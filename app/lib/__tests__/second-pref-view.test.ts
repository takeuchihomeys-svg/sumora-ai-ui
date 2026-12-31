// app/lib/__tests__/second-pref-view.test.ts — 第一希望・第二希望を独立の項目として名前を付けて並べる（純関数・2026-12-27 統括役）
//   竹内さん 12/27「○○さん（第一希望）　○○さん（第二希望）のように」（KB 05e032a2）。合成データだけ
import {
  SECOND_PREF_LABEL, FIRST_PREF_LABEL, isSecondPrefRow, baseNameOf, prefFieldsOf, withPrefFields, effectiveSecondPrefStatus, groupSecondPrefRows, ACTIVE_SEARCH_STATUSES, withoutSecondPrefRows,
  THIRD_PREF_LABEL, PREF_CHILD_LABELS, isThirdPrefRow, isPrefChildRow,
} from "../second-pref-view";

let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };

const P = { id: "p1", customer_name: "山田", profile_label: null, parent_customer_id: null };
const C = { id: "c1", customer_name: "山田（第二希望）", profile_label: SECOND_PREF_LABEL, parent_customer_id: "p1" };
const S = { id: "s1", customer_name: "山田（物置）", profile_label: "物置", parent_customer_id: "p1" };
const O = { id: "o1", customer_name: "鈴木", profile_label: null, parent_customer_id: null };
const links = [{ id: "c1", parent_customer_id: "p1", hold: null }];

// 見分け
t("第二希望の行: 印と親の両方がある時だけ", isSecondPrefRow(C) && !isSecondPrefRow(P) && !isSecondPrefRow(S) && !isSecondPrefRow({ id: "x", profile_label: SECOND_PREF_LABEL, parent_customer_id: null }) && !isSecondPrefRow(null));
t("元の名前: 終わりの（…）を外す", baseNameOf("山田（第二希望）") === "山田" && baseNameOf("山田") === "山田" && baseNameOf("（株）山田") === "（株）山田" && baseNameOf("") === "お客様" && baseNameOf(null) === "お客様");

// 名前と印
const fp = prefFieldsOf(P, links), fc = prefFieldsOf(C, links), fo = prefFieldsOf(O, links), fs = prefFieldsOf(S, links);
t("第一希望の行: 「山田（第一希望）」・第二希望の行の id", fp.pref_label === FIRST_PREF_LABEL && fp.display_name === "山田（第一希望）" && fp.second_pref_child_id === "c1" && fp.second_pref_parent_id === null, fp);
t("第二希望の行: 「山田（第二希望）」（（第二希望）を重ねない）・第一希望の行の id", fc.pref_label === SECOND_PREF_LABEL && fc.display_name === "山田（第二希望）" && fc.second_pref_parent_id === "p1" && fc.second_pref_child_id === null, fc);
t("第二希望の無い人: 名前はそのまま・印なし（第二希望があると見せない）", fo.pref_label === null && fo.display_name === "鈴木" && fo.second_pref_child_id === null && fo.second_pref_hold === null, fo);
t("物置の行: 第一・第二の印を付けない", fs.pref_label === null && fs.display_name === "山田（物置）", fs);
t("要確認: 第二希望の行に探さない理由", prefFieldsOf(C, [{ id: "c1", parent_customer_id: "p1", hold: "第二希望の場所が読めない" }]).second_pref_hold === "第二希望の場所が読めない");
t("第二希望の行が無い時: 第一希望の行も印なし", prefFieldsOf(P, []).pref_label === null && prefFieldsOf(P, []).display_name === "山田");
const rows = [P, O];
const w = withPrefFields(rows, links);
t("印を足す: 元の行は書き換えない", !("pref_label" in rows[0]) && w[0].pref_label === FIRST_PREF_LABEL && w[1].pref_label === null && w[0].customer_name === "山田", w);

// 状態（申込した人の第二希望を探さない）
t("状態: 動いている状態は3つ", ACTIVE_SEARCH_STATUSES.size === 3 && ["new_inquiry", "hot", "property_search"].every((s) => ACTIVE_SEARCH_STATUSES.has(s)));
t("状態: 第一希望が申込中なら第二希望も申込中", effectiveSecondPrefStatus("hot", "applying") === "applying");
t("状態: 第一希望が検討中なら第二希望も検討中", effectiveSecondPrefStatus("property_search", "pending") === "pending");
t("状態: 第一希望が動いている時は第二希望の自分の状態", effectiveSecondPrefStatus("pending", "hot") === "pending" && effectiveSecondPrefStatus("hot", "property_search") === "hot");
t("状態: 第一希望の状態が分からない時は自分の状態", effectiveSecondPrefStatus("hot", null) === "hot" && effectiveSecondPrefStatus("hot", undefined) === "hot");

// 並び
const ord = (xs: Array<{ id: string }>) => xs.map((x) => x.id).join(",");
t("並び: 第二希望の行は第一希望の行のすぐ後ろ", ord(groupSecondPrefRows([C, O, P, S])) === "o1,p1,c1,s1", ord(groupSecondPrefRows([C, O, P, S])));
t("並び: 第一希望の行が一覧に無い時は今の場所のまま（隠さない）", ord(groupSecondPrefRows([O, C, S])) === "o1,c1,s1");
t("並び: 第二希望の行が無い時は並びを変えない", ord(groupSecondPrefRows([O, S, P])) === "o1,s1,p1");
t("並び: 空", groupSecondPrefRows([]).length === 0);
t("並び: 行の数は変わらない", groupSecondPrefRows([C, O, P, S]).length === 4);

// 自動便（AIX（自動））で単独に選ぶ行: 第二希望の行だけ外す（物置・印の無い子・第一希望の行は残す）
const K = { id: "k1", customer_name: "鈴木（物置）", profile_label: "物置", parent_customer_id: "o1" };
t("自動便: 第二希望の行だけ外す", ord(withoutSecondPrefRows([O, P, C, S, K])) === "o1,p1,s1,k1", ord(withoutSecondPrefRows([O, P, C, S, K])));
t("自動便: 印だけで親の無い行は外さない（第二希望の行でない）", withoutSecondPrefRows([{ id: "x", profile_label: SECOND_PREF_LABEL, parent_customer_id: null }]).length === 1);
t("自動便: 空", withoutSecondPrefRows([]).length === 0);

// ── 2026-12-28 #2024 ③（作業員W1・追記1〜3）: 第三希望の行「○○（第三希望）」・pref_rank・third_pref_child_id・並びは第一→第二→第三
{
  const T3 = { id: "c3", customer_name: "山田（第三希望）", profile_label: THIRD_PREF_LABEL, parent_customer_id: "p1" };
  const links3 = [{ id: "c1", parent_customer_id: "p1", hold: null, label: SECOND_PREF_LABEL }, { id: "c3", parent_customer_id: "p1", hold: "第三希望の場所が読めない", label: THIRD_PREF_LABEL }];
  t("第三: 見分け（印と親の両方）・第二希望の行ではない", isThirdPrefRow(T3) && isPrefChildRow(T3) && !isSecondPrefRow(T3) && !isThirdPrefRow(C) && isPrefChildRow(C) && !isPrefChildRow(S) && !isThirdPrefRow({ id: "x", profile_label: THIRD_PREF_LABEL, parent_customer_id: null }));
  t("第三: 元の名前は終わりの（第三希望）を外す", baseNameOf("山田（第三希望）") === "山田" && baseNameOf("山田（第一希望）（第三希望）") === "山田（第一希望）");
  t("第三: 段の名前の表（並び）", JSON.stringify(PREF_CHILD_LABELS) === JSON.stringify(["第二希望", "第三希望"]));
  const f1 = prefFieldsOf(P, links3), f2 = prefFieldsOf(C, links3), f3 = prefFieldsOf(T3, links3);
  t("第三: 第一の行は pref_rank 1・second_pref_child_id と third_pref_child_id", f1.pref_label === "第一希望" && f1.pref_rank === 1 && f1.second_pref_child_id === "c1" && f1.third_pref_child_id === "c3" && f1.display_name === "山田（第一希望）", f1);
  t("第三: 第二の行は pref_rank 2・third_pref_child_id は null", f2.pref_label === "第二希望" && f2.pref_rank === 2 && f2.third_pref_child_id === null && f2.second_pref_parent_id === "p1", f2);
  t("第三: 第三の行は pref_rank 3・名前「○○（第三希望）」・親・要確認", f3.pref_label === "第三希望" && f3.pref_rank === 3 && f3.display_name === "山田（第三希望）" && f3.second_pref_parent_id === "p1" && f3.second_pref_hold === "第三希望の場所が読めない" && f3.second_pref_child_id === null && f3.third_pref_child_id === null, f3);
  const fOnly3 = prefFieldsOf(P, [links3[1]]);
  t("第三だけの人: 第一の行は second_pref_child_id null・third_pref_child_id", fOnly3.pref_rank === 1 && fOnly3.second_pref_child_id === null && fOnly3.third_pref_child_id === "c3", fOnly3);
  const fOld = prefFieldsOf(P, [{ id: "c1", parent_customer_id: "p1", hold: null }]);
  t("今の形: 名札の無い link は第二希望（third_pref_child_id null）", fOld.second_pref_child_id === "c1" && fOld.third_pref_child_id === null && fOld.pref_rank === 1, fOld);
  const fNone = prefFieldsOf(O, links3);
  t("子の行の無い人: pref_rank null・名前のまま", fNone.pref_rank === null && fNone.pref_label === null && fNone.display_name === "鈴木" && fNone.third_pref_child_id === null, fNone);
  // 並び: 第一→第二→第三（一覧で第三が先に来ても）・第一の行が一覧に無い子の行は今の場所のまま
  const g = groupSecondPrefRows([T3, O, C, P]).map((r) => r.id);
  t("第三: 並びは第一→第二→第三", JSON.stringify(g) === JSON.stringify(["o1", "p1", "c1", "c3"]), g);
  const g2 = groupSecondPrefRows([T3, O]).map((r) => r.id);
  t("第三: 第一の行が一覧に無い第三の行は今の場所のまま（隠さない）", JSON.stringify(g2) === JSON.stringify(["c3", "o1"]), g2);
  const g3 = groupSecondPrefRows([P, S, T3]).map((r) => r.id);
  t("第三: 物置の行は動かさない・第三は第一のすぐ後", JSON.stringify(g3) === JSON.stringify(["p1", "c3", "s1"]), g3);
  // 自動便: 第三希望の行も単独で積まない（物置は今まで通り）
  const w = withoutSecondPrefRows([P, C, T3, S, O]).map((r) => r.id);
  t("自動便: 第二・第三の行を外す・物置は残す", JSON.stringify(w) === JSON.stringify(["p1", "s1", "o1"]), w);
}

console.log(`second-pref-view: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
