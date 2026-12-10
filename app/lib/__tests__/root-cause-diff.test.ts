// 差の根本の層（app/lib/root-cause-diff.ts）の試験。実物は はたけ 54f412ce 12/10 08:08Z（名前・物件名は伏せた）
// 実行: npx tsx app/lib/__tests__/root-cause-diff.test.ts
import { diffParts, readTurn, partOf, cellFirst, unknownFacts, moveOfDirection, moveOfText, safeKey, isFixedKey, type RootTurn, type LedgerLookup } from "../root-cause-diff";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, d?: unknown) => { if (ok) pass++; else { fail++; console.log("  NG  " + name + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };
const L: LedgerLookup = { ofExit: (e) => (e === "final_check_regen" ? { id: "F02", layer: "final_check" } : e === "final_check_revision" ? { id: "F01", layer: "final_check" } : null), ofDs: () => null };

const DRAFT = "かしこまりました！！\n1月ご入居ですと、先ほどのお部屋は1月でご入居出来る日程を管理会社に確認させて頂きます😊！！\n確認出来次第ご連絡させて頂きます！！";
const SENT = "かしこまりました！！\n1月ご入居ですとご入居日間に合います😊！！\n\nよろしければ一度お部屋ご内覧如何でしょうか！\n〇〇さんご都合よろしいお日にちにお部屋ご案内させて頂きます！！";
const RAW = "かしこまりました！！\n1月ご入居ですと、〇〇の1月で入居出来る日程を管理会社に確認させて頂きます😊！！\n確認出来次第ご連絡させて頂きます！！";
const BDIR = "お客様の1月入居のご希望を受け止め、1月ご入居で進めるために管理会社へ確認し、お客様のご都合に合わせて内覧の段取りをご案内する流れにする";
const ERD = "我々が募集状況・確認の結果を報告した直後の返し。…次の一手を1つだけ宣言する。60〜130字。禁止: 具体的な候補日時の提示（AIX 専用） brain方向性（参考）:「" + BDIR + "」";
const turn: RootTurn = { customer: "1月からで入居しようと思います。", draft: DRAFT, sent: SENT, rawGen: RAW, brainDir: BDIR, effectiveDir: ERD, cell: "CR_ANY",
  tcMisses: ["H4:本質に無い確認の約束"], exitEdits: [{ exit: "final_check_regen", removed: ["1月ご入居ですと、〇〇の1月で入居出来る日程を管理会社に確認させて頂きます😊！！"], added: ["1月ご入居ですと、先ほどのお部屋は1月でご入居出来る日程を管理会社に確認させて頂きます😊！！"] }],
  ds: null, knownText: "〇〇最短のご入居日について管理会社に確認しましたところ 最短で12月下旬にご入居出来" };

t("部分: 内覧・次の一手・受け入れ・事実・締め", partOf("よろしければ一度お部屋ご内覧如何でしょうか！") === "viewing" && partOf("確認出来次第ご連絡させて頂きます！！") === "next" && partOf("かしこまりました！！") === "accept" && partOf("1月ご入居ですとご入居日間に合います😊！！") === "fact" && partOf("何卒宜しくお願い致します！！") === null);
const diffs = diffParts(DRAFT, SENT);
t("54f412ce の差: 内覧が消えた・答え（事実）が消えた・確認の約束が余計", diffs.some((d) => d.part === "viewing" && d.kind === "lost") && diffs.some((d) => d.part === "fact" && d.kind === "lost") && diffs.some((d) => d.part === "next" && d.kind === "extra") && !diffs.some((d) => d.part === "accept"), diffs);
const r = readTurn(turn, L);
const by = (p: string) => r.verdicts.find((v) => v.part === p);
t("内覧が消えた → ③ 往復の型（生成の前・D が型ごとに数える）", by("viewing")?.layer === "override" && by("viewing")?.key === "reply-context:CR_ANY" && by("viewing")?.pregen === true, by("viewing"));
t("答えが確認の約束になった → ① ブレインの読み違い（方向が管理会社へ確認）", by("fact")?.layer === "read" && by("next")?.layer === "read" && by("next")?.key === "read:promise_vs_answer", r.verdicts);
t("物件名を伏せた出口の書き換え（F02）は差の原因にしない（どちらも確認の約束）", !r.verdicts.some((v) => v.layer === "final"), r.verdicts);
t("ブレインの読みと送った文の手は合わない（約束 vs 答え）", r.match === false && r.brain?.mode === "promise" && r.staff.mode === "answer" && r.staff.viewing);

// 出口が消した手をスタッフは書いた → ⑤
const t2: RootTurn = { ...turn, draft: "かしこまりました！！\n1月ご入居ですとご入居日間に合います😊！！", sent: "かしこまりました！！\n1月ご入居ですとご入居日間に合います😊！！\nよろしければ一度お部屋ご内覧如何でしょうか！",
  rawGen: "かしこまりました！！\n1月ご入居ですとご入居日間に合います😊！！\nよろしければ一度お部屋ご内覧如何でしょうか！", exitEdits: [{ exit: "final_check_revision", removed: ["よろしければ一度お部屋ご内覧如何でしょうか！"], added: [] }] };
const r2 = readTurn(t2, L);
t("出口の書き直しが消した内覧 → ⑤ F01", r2.verdicts.length === 1 && r2.verdicts[0].layer === "final" && r2.verdicts[0].key === "F01", r2.verdicts);
t("出口の控えが無くても rawGen にあれば ⑤", readTurn({ ...t2, exitEdits: [] }, L).verdicts[0]?.key === "final:unknown_exit");

// 材料: スタッフだけが知る数（下書きは確認の約束）
const t3: RootTurn = { ...turn, draft: "かしこまりました！！\n初期費用を確認させて頂きます！！", sent: "かしこまりました！！\n初期費用は25万円ほどになります！！", rawGen: null, exitEdits: [], brainDir: "初期費用のご質問に答える", effectiveDir: null, cell: null, tcMisses: [], knownText: "" };
const r3 = readTurn(t3, L);
t("材料に無い金額 → ② 材料", r3.verdicts.some((v) => v.layer === "material" && v.key === "material:fact_not_in_material"), r3.verdicts);
t("知っている数は材料に無い扱いにしない", unknownFacts("最短で12月下旬", "最短で12月下旬にご入居").length === 0 && unknownFacts("25万円", "").join() === "25万円");

// 方向が先頭（PAIR_BRAIN_FIRST on）なら同じ抜けは ④ 生成
const r4 = readTurn({ ...turn, effectiveDir: "ブレインの方向（主・この番の本質）:「" + BDIR + "」。場面の型（参考）: …" }, L);
t("方向が先頭なのに内覧が抜けた → ④ 生成", r4.verdicts.find((v) => v.part === "viewing")?.layer === "gen");
t("型の先頭の見分け", cellFirst(ERD) && !cellFirst("ブレインの方向（主・この番の本質）:「x」") && !cellFirst(null));
t("方向の手: 確認・内覧", moveOfDirection(BDIR)?.mode === "promise" && moveOfDirection(BDIR)?.viewing === true && moveOfText(SENT).mode === "answer");
t("言い回しだけの差は差にしない", diffParts("かしこまりました！！\n1月ご入居ですとご入居日に間に合います！！", "かしこまりました！\n1月ご入居ですとご入居日間に合います😊！！").length === 0);
t("鍵の文字", safeKey("reply-context:CR_ANY") === "reply-context:CR_ANY" && safeKey("a b（c）") === "a_b_c_");
t("直った型", isFixedKey(0, 5) && !isFixedKey(1, 5) && !isFixedKey(0, 2));
console.log(`root-cause-diff: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
