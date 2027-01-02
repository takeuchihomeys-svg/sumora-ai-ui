// scripts/lib/__tests__/ack-set-gold.test.ts — お礼・了承だけの番の試験の正解を、竹内さんの決めにそろえる（台帳 #2307）
//   実行: npx tsx scripts/lib/__tests__/ack-set-gold.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ACK_SET_KB_TAG, ACK_SET_KEEP, ACK_SET_TAG, ackSetFixOf, ackSetMismatches, ackSetSpecOf, keepAckSetGold, settleNewProblem, type GoldProblem } from "../ack-set-gold";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, got?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name} ${got === undefined ? "" : JSON.stringify(got)}`); } };
const ctx = (c: string, s: string) => [{ s: "customer", t: "ここ空いてますか？" }, { s: "staff", t: s }, { s: "customer", t: c }];
const THX = "ありがとうございます！よろしくお願いします", CHECK = "募集状況を管理会社に確認させて頂きます！！", PICK = "条件に合うお部屋をピックアップしてお送りさせて頂きます！！";
const p = (o: Partial<GoldProblem>): GoldProblem => ({ id: "q000", accept: ["AIX:property_check_result", "2段:check"], mustNot: [], tags: ["札"], asks: [], why: "訳", context: ctx(THX, CHECK), ...o });

{ const f = ackSetFixOf(p({}));
  t("約束の言い直しを正解から外し、約束を果たす AIX だけにする", f?.accept.join() === "AIX:property_check_result" && f.tags.includes(ACK_SET_TAG) && f.tags.includes(ACK_SET_KB_TAG) && f.tags.includes("札") && f.why.startsWith("訳｜"), f); }
t("正解に AIX が無かった番は、約束の種類の AIX を入れる", ackSetFixOf(p({ accept: ["返信"] }))?.accept.join() === "AIX:property_check_result");
{ const f = ackSetFixOf(p({ accept: ["返信"], mustNot: ["AIX:property_send", "2段:check"], context: ctx(THX, PICK) }));
  t("果たす AIX が「言ってはいけない」に残っていたら外す（11/26 の古い決めの問題）", f?.accept.join() === "AIX:物件" && f.mustNot.join() === "2段:check", f); }
t("もう AIX だけの正解は触らない", ackSetFixOf(p({ accept: ["AIX:property_check_result"] })) === null);
{ const f = ackSetFixOf(p({ accept: ["AIX:property_check_result"], asks: [{ q: "お礼", route: "reply", point: "受けの短い返信" }, { q: "別", route: "aix", point: "そのまま" }] }));
  t("道がもう AIX だけでも、本質の欄（asks）が「受けの返信」ならそろえる", f?.accept.join() === "AIX:property_check_result" && f.asks?.[0].route === "aix" && /約束はもう返してある/.test(String(f.asks?.[0].point)) && f.asks?.[1].point === "そのまま", f); }
{ const f = ackSetFixOf(p({ accept: ["返信"], tags: ["個人情報の守り"], asks: [{ q: "お礼", route: "reply" }] }));
  t("下書きの文を見る問題（個人情報の守り）は返信も残し、本質の欄は触らない", f?.accept.join() === "返信,AIX:property_check_result" && f.asks === null, f); }
t("竹内さんに聞いている番（q803）は残す", !!ACK_SET_KEEP.q803 && ackSetFixOf(p({ id: "q803", accept: ["返信"] })) === null);
t("問いが一緒の番は触らない", ackSetFixOf(p({ accept: ["返信"], context: ctx("ありがとうございます！初期費用はいくらですか？", CHECK) })) === null);
t("こちらの約束が無い番は触らない", ackSetFixOf(p({ accept: ["返信"], context: ctx(THX, "お部屋の資料お送りさせて頂きます！！") })) === null);
t("会話の写しの最後がこちらの番は、お客様の今の言葉（customer）を足して読む", ackSetFixOf(p({ accept: ["返信"], customer: THX, context: [{ s: "customer", t: "ここ空いてますか？" }, { s: "staff", t: CHECK }] }))?.accept.join() === "AIX:property_check_result");

// 新しく作る問題・表の作り直し
{ const spec: Record<string, unknown> = { id: "q900", accept: ["AIX:property_check_result", "2段:check"], mustNot: [], tags: ["本物の外れ"], why: "w" }, built: Record<string, unknown> = { ...spec, context: ctx(THX, CHECK) };
  const line = settleNewProblem(spec, built);
  t("新しい問題は作る時にそろえる（spec と会話の写しの両方）", !!line && JSON.stringify(spec.accept) === '["AIX:property_check_result"]' && JSON.stringify(built.accept) === JSON.stringify(spec.accept) && (spec.tags as string[]).includes(ACK_SET_KB_TAG), line);
  const want = { accept: ["AIX:property_check_result", "2段:check"], mustNot: [], tags: ["本物の外れ", "新しい札"], why: "表の訳" };
  const k = keepAckSetGold(spec as { accept: string[]; tags: string[]; why: string }, want);
  t("表の作り直しで、そろえた正解を元に戻さない・新しい札は足す", k.accept?.join() === "AIX:property_check_result" && k.tags.includes("新しい札") && k.tags.includes(ACK_SET_KB_TAG) && k.why !== "表の訳", k);
  t("そろえていない問題の作り直しは今まで通り", keepAckSetGold({ accept: ["返信"], tags: [] }, want) === want); }

// 余計な返信が出た番を問題にする正解
{ const s = ackSetSpecOf([{ sender: "customer", text: THX }, { sender: "staff", text: PICK }]);
  t("余計な返信の番: 約束を果たす AIX だけが正解・返信と約束の言い直しは✕・決めの欄つき", !("skip" in s) && s.accept.join() === "AIX:物件" && s.mustNot.join() === "返信,2段:pickup" && s.decisions[0].kb === "2d0f33cf" && s.decisions[0].move === "AIX:物件" && s.decisions[0].polarity === "allow", s); }
for (const [name, ms, re] of [
  ["問いの番", [{ sender: "customer", text: "初期費用はいくらですか？" }, { sender: "staff", text: PICK }], /お礼・了承だけでない/],
  ["約束の無い番", [{ sender: "customer", text: THX }, { sender: "staff", text: "お部屋の資料お送りさせて頂きます！！" }], /開いた約束が無い/],
  ["最後がこちら", [{ sender: "staff", text: PICK }], /お客様でない/],
] as const) { const s = ackSetSpecOf(ms as never); t(`この型でない番は訳を書いて外す（${name}）`, "skip" in s && re.test(s.skip), s); }

// 今の問題集: 決めと食い違う正解が残っていない（会話の写しは git の外＝札の付いた問題の正解の形だけを見る）
{ const raw = JSON.parse(readFileSync(join(__dirname, "..", "..", "brain-exam", "spec.json"), "utf8")) as unknown;
  const all = (Array.isArray(raw) ? raw : (raw as { problems: unknown[] }).problems) as Array<GoldProblem & { asks?: Array<{ route?: string }> }>;
  const set = all.filter((x) => (x.tags ?? []).includes(ACK_SET_KB_TAG));
  const bad = set.filter((x) => !(x.tags ?? []).some((g) => /個人情報/.test(g)) && (x.accept ?? []).some((a) => !/^(?:AIX|2択)/.test(a)));
  t(`札の付いた問題 ${set.length}問（30問より多い）・正解に返信や約束の言い直しが残っていない`, set.length > 30 && bad.length === 0, bad.map((x) => x.id));
  t("点検の口は食い違いが無ければ空", ackSetMismatches([p({ accept: ["AIX:property_check_result"] })]).length === 0 && ackSetMismatches([p({})]).length === 1); }

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
