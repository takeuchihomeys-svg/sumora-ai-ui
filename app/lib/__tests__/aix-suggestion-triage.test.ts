// app/lib/__tests__/aix-suggestion-triage.test.ts — AI 提案タブの整理（作業員D・2026-12-09）
import { planMerges, keyWordsOf, descriptionWith, dismissCandidates, topGapLines, countsLine, titleStem, groupOf, scoreOf, mergedReasonOf, type SuggestionRow } from "../aix-suggestion-triage";
import { answerUpdateOf } from "../../../scripts/aix-suggestion-answer";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const NOW = Date.parse("2026-12-09T00:00:00Z"), D = 86_400_000;
let k = 0;
const row = (p: Partial<SuggestionRow> & { ago: number }): SuggestionRow => ({ id: `${String(++k).padStart(8, "0")}-0000-0000-0000-000000000000`, suggestion_type: "alignment_fix", action_type: null, suggested_title: "t", evidence_count: 1, status: "pending", created_at: new Date(NOW - p.ago * D).toISOString(), proposal_category: null, implementation_notes: null, example_diffs: null, ...p });
// 題の頭（実物の題の形）
t("題の頭は空白・末尾の括弧を外す", titleStem("【物件確認した】に「床材」のピッカー（合う AIX が無い場面）") === "【物件確認した】に「床材」のピッカー");
t("ズレの題はそのまま", titleStem("[ズレ検出] 物件提案中フェーズ: 大幅書き換え") === "[ズレ検出]物件提案中フェーズ:大幅書き換え");
// 種類
t("欠け", groupOf({ suggestion_type: "new_picker", proposal_category: null }) === "gap" && groupOf({ suggestion_type: "x", proposal_category: "aix_gap" }) === "gap");
t("磨き・ズレ・その他", groupOf({ suggestion_type: "knowledge_brushup", proposal_category: null }) === "knowledge" && groupOf({ suggestion_type: "alignment_fix", proposal_category: null }) === "alignment" && groupOf({ suggestion_type: "improvement", proposal_category: null }) === "other");
// 寄せ
const a1 = row({ ago: 40, suggested_title: "[ズレ検出] 物件提案中フェーズ: 大幅書き換え", evidence_count: 2 });
const a2 = row({ ago: 5, suggested_title: "[ズレ検出] 物件提案中フェーズ: 大幅書き換え", evidence_count: 3 });
const a3 = row({ ago: 9, suggested_title: "[ズレ検出] 物件提案中フェーズ:  大幅書き換え", evidence_count: null });
const a4 = row({ ago: 9, suggested_title: "[ズレ検出] 物件提案中フェーズ: 大幅書き換え", action_type: "hearing" });
const done = row({ ago: 9, suggested_title: "[ズレ検出] 物件提案中フェーズ: 大幅書き換え", status: "dismissed" });
const m = planMerges([a1, a2, a3, a4, done]);
t("同じ種類・AIX・題は1束", m.length === 1 && m[0].dups.length === 2, m.map((x) => [x.rep.id, x.dups.length]));
t("代表は一番新しい行", m[0].rep.id === a2.id);
t("件数は足す（空は1）", m[0].evidenceAfter === 6, m[0].evidenceAfter);
t("AIX が違えば寄せない・pending でない行は寄せない", !m[0].dups.some((d) => d.id === a4.id || d.id === done.id));
t("寄せ先の理由", mergedReasonOf(a2.id).startsWith(`寄せ先 ${a2.id}`));
// 要点の語が重なる物（統括役の決め 12/09・実物の題）
t("要点の語", keyWordsOf("電話・内覧の結果をお礼の1通の所で1タップ保存").has("内覧"));
const f1 = row({ ago: 27, suggestion_type: "new_feature", action_type: "phone_call", suggested_title: "電話・内覧の結果をお礼の1通の所で1タップ保存", evidence_count: 40 });
const f2 = row({ ago: 26, suggestion_type: "new_feature", action_type: "phone_call", suggested_title: "電話・内覧・管理会社の結果を1タップで残す（申込する等の選択肢付き）", evidence_count: 620 });
const f3 = row({ ago: 26, suggestion_type: "new_feature", action_type: "offline_result_record", suggested_title: "電話・内覧・管理会社の結果を1タップで残す（申込する等の選択肢付き）", evidence_count: 620 });
const f4 = row({ ago: 5, suggestion_type: "new_picker", action_type: "phone_call", suggested_title: "床材の色のピッカー" });
const kw = planMerges([f1, f2, f4]);
t("同じ種類・action_type・要点の語が重なれば寄せる", kw.length === 1 && kw[0].by === "key_words" && kw[0].rep.id === f2.id && kw[0].dups[0].id === f1.id && kw[0].evidenceAfter === 660, kw);
t("action_type が違えば語が重なっても寄せない", planMerges([f1, f3]).length === 0);
t("ズレは語が重なっても題の頭が違えば寄せない", planMerges([alOldX(), alNewX()]).length === 0);
const man = planMerges([f1, f3], [{ rep8: f3.id.slice(0, 8), dup8: f1.id.slice(0, 8), why: "統括役の決め" }]);
t("決めた組は代表を決めた行に・件数を足す", man.length === 1 && man[0].by === "manual" && man[0].rep.id === f3.id && man[0].dups[0].id === f1.id && man[0].evidenceAfter === 660, man);
t("決めた組の行が無ければ何もしない", planMerges([f1], [{ rep8: "ffffffff", dup8: f1.id.slice(0, 8), why: "x" }]).length === 0);
// 実物の題（12/09 の dry-run で誤って寄った組）: その他（improvement）は語が重なっても寄せない
const i1 = row({ ago: 18, suggestion_type: "improvement", action_type: "property_check_result", suggested_title: "AIX【物件確認した】の「物件なかった」で物件名を必須にする（空のままでは送れないように）" });
const i2 = row({ ago: 18, suggestion_type: "improvement", action_type: "property_check_result", suggested_title: "AIX【物件確認した】の条件の確認（管理会社に確認した mgmt_*）・代替・他の部屋・専任の送り方に、物件名を記録へ入れる配線を足す" });
t("その他は語が重なっても寄せない", planMerges([i1, i2]).length === 0);
// 実物の題（本物の重複）: 欠けの3行は1つに
const p1 = row({ ago: 144, suggestion_type: "new_picker", action_type: "property_check_result", suggested_title: "物件確認結果に募集状況・条件注記フィールドを追加" });
const p2 = row({ ago: 135, suggestion_type: "new_picker", action_type: "property_check_result", suggested_title: "物件確認結果に募集状況注記フィールドを追加" });
const p3 = row({ ago: 128, suggestion_type: "new_picker", action_type: "property_check_result", suggested_title: "物件確認結果に募集状況・条件注記欄を追加" });
const pm = planMerges([p1, p2, p3]);
t("欠けの言い換えの3行は1つに・代表は新しい行", pm.length === 1 && pm[0].rep.id === p3.id && pm[0].dups.length === 2, pm.map((x) => [x.rep.id, x.dups.length]));
// 決めた組で中身を代表の説明に足す（統括役の決め 12/09・447a9c0f ← 55715a38）
const r3 = { ...p3, description: "①観察：募集終了・退去予定" }, r2 = row({ ago: 72, suggestion_type: "new_picker", action_type: "property_check_result", suggested_title: "募集状況ピッカー（申込順位・割引可否・飼育条件の選択入力）", evidence_count: 5 });
const dm = planMerges([r3, r2], [{ rep8: r3.id.slice(0, 8), dup8: r2.id.slice(0, 8), why: "x", addToDescription: "申込順位・割引可否・飼育条件" }]);
t("代表の説明の末尾に足す・件数を足す", dm.length === 1 && dm[0].descriptionAfter === "①観察：募集終了・退去予定\n申込順位・割引可否・飼育条件" && dm[0].evidenceAfter === 6, dm[0]);
t("2回足さない", descriptionWith("a\nb", "b") === "a\nb" && descriptionWith(null, "b") === "b");
function alOldX() { return row({ ago: 50, suggested_title: "[ズレ検出] 内覧へ！: 時刻のズレ", action_type: "viewing_invite" }); }
function alNewX() { return row({ ago: 2, suggested_title: "[ズレ検出] 内覧へ！: 大幅書き換え", action_type: "viewing_invite" }); }
// 却下の候補
const ka = row({ ago: 149, suggestion_type: "knowledge_aix_align", suggested_title: "知識AIX誘導: 説得構造追加→申込へ！" });
const gOld = row({ ago: 120, suggestion_type: "new_picker", suggested_title: "【物件確認した】に「床材」のピッカー", implementation_notes: JSON.stringify({ topic: "interior_color" }) });
const gOldUsed = row({ ago: 120, suggestion_type: "new_picker", suggested_title: "騒音のピッカー", implementation_notes: JSON.stringify({ topic: "noise" }) });
const gNew = row({ ago: 3, suggestion_type: "new_picker", suggested_title: "日当たりのピッカー", implementation_notes: JSON.stringify({ topic: "sunlight" }), evidence_count: 4, example_diffs: [{ c8: "ab12cd34" }] });
const settledSame = row({ ago: 3, suggestion_type: "improvement", suggested_title: "済んだ題" });
const alOld = row({ ago: 100, suggested_title: "[ズレ検出] 内覧へ！: 時刻のズレ", action_type: "viewing_invite" });
const alNew = row({ ago: 2, suggested_title: "[ズレ検出] 内覧へ！: 大幅書き換え", action_type: "viewing_invite" });
const topics = { interior_color: { manual: 0 }, noise: { manual: 4 }, sunlight: { manual: 6, brain: 2, strong: true, examples: ["ef56ab78"] } };
const dc = dismissCandidates([ka, gOld, gOldUsed, gNew, settledSame, alOld, alNew], new Set([titleStem("済んだ題")]), topics, NOW);
const ids = new Set(dc.map((d) => d.row.id));
t("7月の知識AIX誘導は候補", ids.has(ka.id));
t("古く手打ち0の欠けは候補", ids.has(gOld.id));
t("古くても手打ちがある欠けは候補にしない", !ids.has(gOldUsed.id));
t("新しい欠けは候補にしない", !ids.has(gNew.id));
t("済んだ題と同じは候補", ids.has(settledSame.id));
t("同じ場面に新しいズレがある古いズレは候補", ids.has(alOld.id) && !ids.has(alNew.id));
t("理由が付く", dc.every((d) => d.reason.length > 4));
// 点・上位3つ
t("強い候補は点が上がる", scoreOf(gNew, topics, NOW) > scoreOf({ ...gNew, implementation_notes: JSON.stringify({ topic: "noise" }) }, topics, NOW));
const top = topGapLines([gNew, gOldUsed, gOld, a1, ka], topics, NOW, new Set([gOld.id]));
t("上位は欠けの種類だけ・外す物は外す", top.length === 2 && top[0].id8 === gNew.id.slice(0, 8) && !top.some((x) => x.id8 === gOld.id.slice(0, 8)), top);
t("はい／いいえ・id8・件数・例の1行", /^① 日当たりのピッカー を作りますか？ はい／いいえ（00000\d{3}・件数 4・手打ち 6番・ブレイン 2番★・例 ab12cd34・ef56ab78）$/.test(top[0].line), top[0].line);
t("件数の1行", countsLine([a1, a2, ka, gNew, settledSame], 1, 2) === "AI 提案タブ pending 5（AIX の欠け 1・ナレッジの磨き 1・ズレ 2・その他 1）・寄せる重複 1・却下の候補 2");
// 答え
t("はい→adopted", JSON.stringify(answerUpdateOf("yes", null, "X")) === JSON.stringify({ status: "adopted", updated_at: "X" }));
t("いいえ→dismissed と理由", answerUpdateOf("no", " 要らない ", "X").dismissed_reason === "要らない" && answerUpdateOf("no", null, "X").status === "dismissed");
console.log(`aix-suggestion-triage: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
