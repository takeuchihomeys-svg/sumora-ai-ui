// 物件の地図（scripts/lib/property-map.ts）
// 実行: npx tsx scripts/lib/__tests__/property-map.test.ts（全 PASS で exit 0）
import { leafOf, propertyMapOf, mixupStageOf, applicationCutOf, emptyProdStageCount, addConvLeaves } from "../property-map";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean) => { if (ok) pass++; else { fail++; console.error("FAIL", n); } };
const room = (events: Array<{ at: string; kind: string; topic?: string }>, o: Record<string, unknown> = {}) => ({ key: "k", ref: {} as never, names: ["テスト101"], events: events.map((e) => ({ by: "record" as const, ...e })) as never, sentByUs: true, origin: "ours" as const, ...o });
t("送っただけ", leafOf(room([{ at: "2026-11-01T00:00:00Z", kind: "sent" }])).stage === "sent");
t("見積まで", leafOf(room([{ at: "2026-11-01T00:00:00Z", kind: "sent" }, { at: "2026-11-01T01:00:00Z", kind: "estimate" }])).stage === "estimate");
t("内覧が決まった", leafOf(room([{ at: "2026-11-01T00:00:00Z", kind: "sent" }, { at: "2026-11-02T00:00:00Z", kind: "viewing_set" }])).stage === "viewing_set");
t("見送り", leafOf(room([{ at: "2026-11-01T00:00:00Z", kind: "sent" }, { at: "2026-11-01T02:00:00Z", kind: "customer_ask", topic: "ng" }])).stage === "passed");
t("募集終了", leafOf(room([{ at: "2026-11-01T00:00:00Z", kind: "sent" }, { at: "2026-11-01T02:00:00Z", kind: "check_ended" }])).stage === "ended");
const re = leafOf(room([{ at: "2026-11-01T00:00:00Z", kind: "sent" }, { at: "2026-11-01T00:10:00Z", kind: "recommended" }, { at: "2026-11-03T00:00:00Z", kind: "sent" }]));
t("1時間以内は1回・日を空けた送りは出し直し", re.sendCount === 2 && re.resent);
const rp = leafOf(room([{ at: "2026-11-01T00:00:00Z", kind: "sent" }, { at: "2026-11-01T02:00:00Z", kind: "customer_ask", topic: "ng" }, { at: "2026-11-05T00:00:00Z", kind: "recommended" }]));
t("見送りの後の出し直し", rp.resentAfterPass);
const m = propertyMapOf({ rooms: [room([{ at: "2026-11-01T00:00:00Z", kind: "sent" }]) as never], turnTargets: [] });
t("地図の段の数", m.byStage.sent === 1 && m.resent === 0);
t("取り違えの段", mixupStageOf(m.leaves, "テスト101", (a, b) => a === b) === "sent" && mixupStageOf(m.leaves, "別", (a, b) => a === b) === "none");
console.log(`property-map: PASS ${pass} / FAIL ${fail}`);
if (fail) process.exitCode = 1;
// 2026-12-01 作業員C: 見送りの網（detectPropertyPass の wide にそろえる）と本番の取り違えの照らし
import { passTimesOf, leafWithPass, prodMixupOf } from "../property-map";
{
  const eq = (a: string, b: string) => a.replace(/\s/g, "").includes(b.replace(/\s/g, "")) || b.replace(/\s/g, "").includes(a.replace(/\s/g, ""));
  const rA = room([{ at: "2026-11-01T00:00:00Z", kind: "sent" }], { key: "a", names: ["セレニテ阿波座"] }) as never;
  const rB = room([{ at: "2026-11-01T00:00:10Z", kind: "sent" }], { key: "b", names: ["ルッソ豊中"] }) as never;
  const rOld = room([{ at: "2026-10-01T00:00:00Z", kind: "sent" }], { key: "old", names: ["昔の物件"] }) as never;
  const det = (text: string) => /セレニテはあまり好きじゃ/.test(text) ? { object: "セレニテ", basis: "named" } : /こちらの2件はパス/.test(text) ? { object: "こちらの2件", basis: "demonstrative" } : null;
  const msgs = [{ sender: "staff", text: "2件お送りします", created_at: "2026-11-01T00:00:20Z" }, { sender: "customer", text: "こちらの2件はパスします", created_at: "2026-11-01T01:00:00Z" }];
  const pm = passTimesOf(msgs, [rA, rB, rOld], det, eq);
  t("指し示しの見送りは直前に送ったまとまりだけ", pm.has("a") && pm.has("b") && !pm.has("old"));
  const pm2 = passTimesOf([{ sender: "customer", text: "少しセレニテはあまり好きじゃありません", created_at: "2026-11-02T00:00:00Z" }], [rA, rB], det, eq);
  t("名前の見送りはその物件だけ", pm2.has("a") && !pm2.has("b"));
  t("見送りの時刻で段が見送りになる", leafWithPass(rA, "2026-11-02T00:00:00Z").stage === "passed" && leafWithPass(rA, null).stage === "sent");
  t("本番の取り違え", prodMixupOf({ brainProp: "セレニテ阿波座", staffProps: ["セレニテ阿波座 403"], same: eq }) === "match" && prodMixupOf({ brainProp: "ルッソ豊中", staffProps: ["セレニテ阿波座"], same: eq }) === "miss" && prodMixupOf({ brainProp: null, staffProps: ["x"], same: eq }) === "brain_null" && prodMixupOf({ brainProp: "x", staffProps: [], same: eq }) === "no_staff_property");
  console.log(`property-map（見送り・本番の取り違え）: PASS ${pass} / FAIL ${fail}`);
  if (fail) process.exitCode = 1;
}
// 2026-12-01 作業員C: 名前の読み違いの寄せ（同じ会話で送った物件に1つだけ当たる時だけ）
import { sameWithMisread, nearByMisread, buildingKeyLoose } from "../property-map";
{
  const strict = (x: string, y: string) => buildingKeyLoose(x) === buildingKeyLoose(y);
  t("梅→橘の1字の崩れ（送った物件に1つだけ）", sameWithMisread("ラヴィータ西橘田603号室", "ラ ヴィータ西梅田 603号室", ["ラ ヴィータ西梅田 603号室", "セレニテ難波 401"], strict));
  t("資料の読み取りの崩れ（南泉⇔南巽）", sameWithMisread("サンシエ南泉103", "サンシエ南巽 103号室", ["サンシエ南巽 103号室", "FmaisonLOREI番館 203号室"], strict));
  t("英字の方角とカナ（EAST⇔イースト）", sameWithMisread("シーズンフラッツ心斎橋イースト", "シーズンフラッツ心斎橋EAST 201号室", [], strict));
  t("守り: 別の建物の2字違い（6字）は寄せない", !nearByMisread("セレニテ難波", "セレニテ桜川") && !sameWithMisread("セレニテ難波", "セレニテ桜川", ["セレニテ桜川"], strict));
  t("守り: 送った物件に近いのが2つある時は寄せない", !sameWithMisread("サンシエ南泉", "サンシエ南巽", ["サンシエ南巽", "サンシエ南森"], strict));
  t("守り: 短い名前（5字未満）は寄せない", !nearByMisread("ルッソ", "ルッソ2"));
  t("守り: 大きく違う名前は寄せない", !sameWithMisread("プレジオ難波EURO 0402号室", "大阪難波Noah 1006号室", ["大阪難波Noah"], strict));
  t("守り: 1字違いでも送った物件の一覧に無ければ寄せない", !sameWithMisread("サンシエ南泉", "サンシエ南巽", [], strict));
  t("整えると同じ（英字の方角とカナ）は送った一覧に無くても同じ", sameWithMisread("シーズンフラッツ心斎橋イースト", "シーズンフラッツ心斎橋EAST 201号室", [], () => false));
  console.log(`property-map（読み違いの寄せ）: PASS ${pass} / FAIL ${fail}`);
  if (fail) process.exitCode = 1;
}
// 2026-12-02 作業員C: お客様が名前で挙げた物件の当て方（--prod の持ち込みの判定と同じ式）
{
  const custText = buildingKeyLoose("リーガルあみだ池新町\nパンセ新町\nの見積もいただくことは可能でしょうか");
  t("名前で挙げた持ち込みはお客様の文に入る", custText.includes(buildingKeyLoose("パンセ新町 701号室")) && !custText.includes(buildingKeyLoose("CITY SPIRE難波WEST 305号室")));
  console.log(`property-map（持ち込みの名前）: PASS ${pass} / FAIL ${fail}`);
  if (fail) process.exitCode = 1;
}

// 2026-12-02 作業員C: 本番の段の数え（D の pickup:chosen_rate の口）
{
  let pass = 0, fail = 0;
  const t = (n: string, ok: boolean) => { if (ok) pass++; else { fail++; console.error("FAIL", n); } };

  t("申込の記録が無い前の会話は切らない", JSON.stringify(applicationCutOf({ isPostApply: false, records: [{ first: null }] })) === JSON.stringify({ skip: false, cutAt: null }));
  t("一番早い記録で切る", applicationCutOf({ isPostApply: true, records: [{ first: "2026-11-05T00:00:00Z" }, { first: "2026-11-02T00:00:00Z" }, { first: null }] }).cutAt === "2026-11-02T00:00:00Z");
  t("時刻の無い申込以降は外す", applicationCutOf({ isPostApply: true, records: [] }).skip);
  t("読めない会話は外す", applicationCutOf({ isPostApply: false, unreadable: true, records: [] }).skip && applicationCutOf(null).skip);
  const acc = emptyProdStageCount();
  addConvLeaves(acc, [{ stage: "sent" }, { stage: "sent" }, { stage: "viewing_set" }]);
  addConvLeaves(acc, [{ stage: "sent" }]);
  addConvLeaves(acc, []);
  t("葉の段の数", acc.leaves === 4 && acc.byStage.sent === 3 && acc.byStage.viewing_set === 1);
  t("会話の数と段のある会話の数", acc.convs === 3 && acc.convsWithStage.sent === 2 && acc.convsWithStage.viewing_set === 1);
  console.log(`property-map（本番の段の数え）: PASS ${pass} / FAIL ${fail}`);
  if (fail) process.exitCode = 1;
}
