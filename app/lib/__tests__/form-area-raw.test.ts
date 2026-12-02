// npx tsx app/lib/__tests__/form-area-raw.test.ts — 埋まったフォームの⑤エリアを元の言葉のまま（2026-12-02 作業員D・「なども」案A）
import assert from "node:assert/strict";
import { formAreaRaw, keepFormAreaRaw } from "../form-area-raw";

const FORM = [
  "①【ご入居の時期】⇒12月下旬〜1月1週目",
  "②【ご希望の家賃（◯万円〜◯万円）】⇒6万円台前半",
  "③【希望の広さ・間取り】⇒1dkあれば嬉しいが1k5など、8畳あれば助かる",
  "⑤【ご希望のエリア・駅名】⇒京橋行きやすいエリア、東淀川なども",
  "⑧【その他ご要望あれば】⇒風呂トイレ別・和室NG・2階以上",
].join("\n");
// 実例（ギガ賃貸のお客様・名前は伏せる）: 元の言葉のまま
assert.equal(formAreaRaw(FORM), "京橋行きやすいエリア、東淀川なども");
// つなぎの言葉が無い（駅を並べただけ）の時は今まで通り（LLM の要約）
assert.equal(formAreaRaw(FORM.replace("京橋行きやすいエリア、東淀川なども", "京橋、東淀川")), null);
// 指定なしは今まで通り
assert.equal(formAreaRaw(FORM.replace("京橋行きやすいエリア、東淀川なども", "特になし。")), null);
// フォームでない文は今まで通り
assert.equal(formAreaRaw("京橋行きやすいエリアで、東淀川なども探してほしいです"), null);
// スイッチ off は書き換えない・on は書き換える（LLM の要約を置き換える）
{
  const p: Record<string, unknown> = { desired_area: "京橋行きやすいエリア・東淀川" };
  assert.equal(keepFormAreaRaw(p, FORM, {}), false);
  assert.equal(p.desired_area, "京橋行きやすいエリア・東淀川");
  assert.equal(keepFormAreaRaw(p, FORM, { FORM_AREA_RAW_KEEP: "on" }), true);
  assert.equal(p.desired_area, "京橋行きやすいエリア、東淀川なども");
  const q: Record<string, unknown> = { desired_area: "梅田" };
  assert.equal(keepFormAreaRaw(q, "梅田でお願いします", { FORM_AREA_RAW_KEEP: "on" }), false);
  assert.equal(q.desired_area, "梅田");
}
console.log("form-area-raw ok");
