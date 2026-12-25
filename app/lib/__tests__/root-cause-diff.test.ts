// 差の根本の層（app/lib/root-cause-diff.ts）の試験。実物は はたけ 54f412ce 12/10 08:08Z（名前・物件名は伏せた）
// 実行: npx tsx app/lib/__tests__/root-cause-diff.test.ts
import { diffParts, readTurn, layerOf, partOf, cellFirst, unknownFacts, moveOfDirection, moveOfText, safeKey, isFixedKey, directionClauses, typeReplacedBrain, POST_APPLY_RE, exitHitBySentence, unknownExitSubOf, contain, dice, EXIT_SENT_MIN, UNKNOWN_EXIT_SUBS, WRITER_REWRITE_KEY, type RootTurn, type LedgerLookup } from "../root-cause-diff";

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
// 2026-12-10 夜の目読み（8通）: 人だけが知る結果は材料の層（読み違いにしない）
{ const L0 = { ofExit: () => null, ofDs: () => null } as unknown as Parameters<typeof layerOf>[2];
  const T0 = { customer: "金額調整は難しいでしょうか？", draft: "確認させて頂きます！！", sent: "", rawGen: null, brainDir: "聞かれた事を確認すると約束する", effectiveDir: null, cell: null, tcMisses: [], exitEdits: [], ds: null, knownText: "" };
  for (const s of ["管理会社に家賃の減額交渉させて頂きましたが減額等は考えていないとのご返答でした。", "弊社代表に交渉させて頂き¥13,000円の割引の許可がおりましたので改めてお見積書お送りさせて頂きました！！", "これまでのお部屋のお申し込みで審査が否決となっております。", "過去お送りと重複しないお部屋が募集に出てきていない状況となります。"])
    t("人だけが知る結果は material: " + s.slice(0, 12), layerOf({ part: "answer", kind: "lost", sentText: s, draftText: "" }, T0, L0).key === "material:staff_check_result", layerOf({ part: "answer", kind: "lost", sentText: s, draftText: "" }, T0, L0)); }
// 2026-12-11 D と揃えた鍵（竹内さん KB 207387d6）: 管理会社・代表に確認／交渉した結果を返信の欄で送った番は judge:aix_not_reply:<細分>
{ const L0 = { ofExit: () => null, ofDs: () => null } as unknown as Parameters<typeof layerOf>[2];
  const S = "管理会社に交渉させて頂きましたが家賃の減額等は考えていないとのご返答でした。";
  const T1 = { customer: "金額調整は難しいでしょうか？", draft: "確認させて頂きます！！", sent: S, rawGen: null, brainDir: "確認すると約束する", effectiveDir: null, cell: null, tcMisses: [], exitEdits: [], ds: null, knownText: "" };
  const it = { part: "answer" as const, kind: "lost" as const, sentText: S, draftText: "" };
  t("judge: ブレインが返信 → brain_reply", layerOf(it, T1, L0).key === "judge:aix_not_reply:brain_reply" && layerOf(it, T1, L0).layer === "judge");
  t("judge: ブレインは AIX・ピッカー無し → no_picker", layerOf(it, { ...T1, brainAix: "property_check_result" }, L0).key === "judge:aix_not_reply:no_picker");
  t("judge: ブレインは AIX＋ピッカー → staff_typed", layerOf(it, { ...T1, brainAix: "property_check_result", brainPicker: "rent_nego" }, L0).key === "judge:aix_not_reply:staff_typed");
  t("judge: 送った文が確認の結果でなければ当てない", !layerOf({ ...it, sentText: "12月下旬にご入居可能です" }, { ...T1, sent: "12月下旬にご入居可能です" }, L0).key.startsWith("judge")); }
// 2026-12-24 W2（#1665・読み違いの上位3型 35番を1通ずつ読んだ）: 物差しの誤り（答えでない文・方向にある手を語で拾えない・対象外の番）を直した形。文は作った文（実物の本文は使わない）
{ const L0 = { ofExit: () => null, ofDs: () => null } as unknown as Parameters<typeof layerOf>[2];
  // 部分の分け: 気遣い・名乗り・お時間のお礼・「ご確認ください」の一言は数えない（前は「答え」）
  for (const c of ["お気をつけてお越しください😌！！", "一度失礼致します😌！！", "お部屋探しを担当させていただきます山田と申します😊！！", "〇〇さんご連絡頂きありがとうございます！！", "ご案内の際にご確認いただけますと幸いです！！", "本日お時間頂きありがとうございました！！"])
    t("気遣い・名乗りは数えない: " + c.slice(0, 10), partOf(c) === null, partOf(c));
  // 悪い入力の止め: 中身のある文は消さない（時刻・お送り・内覧・フォーマットのお願い・長い文）
  t("時刻のある「お越しください」は事実のまま", partOf("明日10時に現地へお越しください！！") === "fact", partOf("明日10時に現地へお越しください！！"));
  t("お送りした・お送りしますの文は次の一手のまま", partOf("御見積書お送りしましたのでご確認ください！！") === "next");
  t("フォーマットのお願いは次の一手（お客様にしてほしい一手）", partOf("お手隙の際にお部屋探しフォーマットのご入力いただけますと幸いです！！") === "next");
  t("気遣いの語があっても 40字を超える中身の文は答えのまま", partOf("お気をつけてお越しください、なお駐車場は建物の裏手にございまして、お車の方はそちらをご利用頂けます") === "answer");
  // 内覧・提案・次の一手の見分け
  t("「ご案内も」「ご案内いかが」は内覧", partOf("お気に召されましたらお部屋のご案内もさせていただきます！！") === "viewing" && partOf("お部屋のご案内いかがでしょうか😊！！") === "viewing");
  t("「オススメ…ピックアップさせて」は探す約束＝次の一手（提案にしない）", partOf("引き続きオススメできるお部屋もピックアップさせていただきます！！") === "next" && partOf("1月下旬入居に向けてお部屋探し続けさせていただきます！！") === "next");
  t("「お申込させて頂きます」は提案", partOf("お気に召されましたらお申込させて頂きます😊！！") === "proposal" && partOf("お部屋のお申し込みもさせていただきます！！") === "proposal");
  // 対象外の番（申込の後）は judge:post_apply・申込の前の「契約って形」は当てない
  const T0: RootTurn = { customer: "重説は何時からでしょうか？", draft: "確認させて頂きます！！", sent: "明日18時から重説させていただきます。", rawGen: null, brainDir: "宅建士に確認すると約束する", effectiveDir: null, cell: null, tcMisses: [], exitEdits: [], ds: null, knownText: "" };
  t("申込の後の番 → judge:post_apply", layerOf({ part: "fact", kind: "lost", sentText: "明日18時から重説させていただきます。", draftText: "" }, T0, L0).key === "judge:post_apply");
  t("申込の前の「契約って形でも」は対象外にしない", !POST_APPLY_RE.test("1ヶ月後にまだ空いていたら契約って形でも大丈夫ですか") && POST_APPLY_RE.test("契約書類をお送りさせていただきます"));
  // 内覧の待ち合わせ＝AIX の番（待ち合わせの語が別の文にあっても時刻・住所の文は待ち合わせ）
  const SM = "かしこまりました！！\n16:00に〇〇マンション\n現地エントランスお待ち合わせで何卒よろしくお願い致します！！\n住所: 大阪市〇〇";
  const TM: RootTurn = { ...T0, customer: "こちらも見たいです", sent: SM, draft: "かしこまりました！！\nあわせてご案内できるか確認させて頂きます！！", brainDir: "あわせて内覧できるか確認する" };
  t("待ち合わせの時刻の文 → judge:aix_not_reply:viewing_meeting", layerOf({ part: "fact", kind: "lost", sentText: "16:00に〇〇マンション", draftText: "" }, TM, L0).key === "judge:aix_not_reply:viewing_meeting");
  t("待ち合わせの無い送った文の時刻は当てない", layerOf({ part: "fact", kind: "lost", sentText: "16:00に〇〇マンション", draftText: "" }, { ...TM, sent: "16:00に〇〇マンションでございます" }, L0).key !== "judge:aix_not_reply:viewing_meeting");
  // 人だけが知る結果（割引の限界・探した結果・管理会社の返答）
  for (const c of ["こちら〇〇の割引限界値となります！", "設備付きのお部屋はお送りいただきました2部屋のみとなります！", "図面上ですと2号室の前にエレベーターとの事です！"])
    t("人だけが知る結果 → material:staff_check_result: " + c.slice(0, 8), layerOf({ part: "answer", kind: "lost", sentText: c, draftText: "" }, { ...T0, customer: "どうですか", sent: c }, L0).key === "material:staff_check_result");
  // 次の一手: 話題が同じ時だけ「ブレインにある」・打ち消しの節とお客様の連絡は手に数えない
  const LOST_SEARCH = { part: "next" as const, kind: "lost" as const, sentText: "引き続きオススメできるお部屋もピックアップさせていただきます！！", draftText: "" };
  const TN: RootTurn = { ...T0, customer: "お世話になっております。", sent: LOST_SEARCH.sentText, draft: "はい😊！！", brainDir: "御見積書は初期費用が確認出来次第お送りする旨を伝える" };
  t("ブレインは見積の一手・スタッフは探し続ける一手 → read:missing_next", layerOf(LOST_SEARCH, TN, L0).key === "read:missing_next", layerOf(LOST_SEARCH, TN, L0));
  t("ブレインにも新着ピックアップがある → 生成が落とした（gen:dropped_next）", layerOf(LOST_SEARCH, { ...TN, brainDir: "お礼を受け止め、新着ピックアップ継続の姿勢で締める" }, L0).key === "gen:dropped_next");
  t("「到着の連絡を受け取り」はこちらの一手でない → read:missing_next", layerOf(LOST_SEARCH, { ...TN, brainDir: "到着の連絡を受け取り、すぐ向かう旨を伝えて合流する" }, L0).key === "read:missing_next");
  t("打ち消しの節の手は数えない", directionClauses("お礼を受け止める。新着のピックアップは書かない") === "お礼を受け止める、" || !/ピックアップ/.test(directionClauses("お礼を受け止める。新着のピックアップは書かない")));
  // その番の判断が無い・使い回し → read:no_brain_direction:stale（読み違いに混ぜない）
  t("古い方針だけの番 → read:no_brain_direction:stale", layerOf(LOST_SEARCH, { ...TN, brainStale: true }, L0).key === "read:no_brain_direction:stale");
  // お礼の型が本質の行の無い番で方向を丸ごと決めた → 型の上書き（③）
  const GRAT = "感謝を1行で受け取り、次のアクション文を1つだけ添える: 「気になる点等出てきましたらいつでもお気軽にご連絡ください！！」。上記以外のアクション・情報追加は絶対禁止";
  const LOST_FORMAT = { part: "next" as const, kind: "lost" as const, sentText: "お手隙の際にお部屋探しフォーマットのご入力いただけますと幸いです！！", draftText: "" };
  const TG: RootTurn = { ...T0, customer: "ありがとうございます！", sent: LOST_FORMAT.sentText, draft: "はい！！\n何卒よろしくお願い致します！！", brainDir: "了承を受け、フォーマットのご入力をお願いし物件ピックアップをお送りする待ちの一文で締める", effectiveDir: GRAT };
  t("お礼の型が丸ごと・本質なし → reply-context:gratitude:replaced", layerOf(LOST_FORMAT, { ...TG, brainBlocked: true }, L0).key === "reply-context:gratitude:replaced" && layerOf(LOST_FORMAT, { ...TG, brainBlocked: true }, L0).layer === "override");
  t("本質の行がある番（brainBlocked なし）は前の通り", layerOf(LOST_FORMAT, TG, L0).key === "gen:dropped_next");
  t("型の丸ごとの見分け（参考の印・ブレインの先頭は丸ごとでない）", typeReplacedBrain(GRAT, TG.brainDir) && !typeReplacedBrain(GRAT + " brain方向性（参考）:「x」", TG.brainDir) && !typeReplacedBrain("ブレインの方向（主）:「x」", "y") && !typeReplacedBrain(null, "x"));
  // 申込の一言が両方にある（物件名の有無だけ）→ 言い方の差
  t("申込の一言が両方 → wording", layerOf({ part: "proposal", kind: "changed", sentText: "〇〇お気に召されましたらお申込しお部屋抑えさせて頂きます！", draftText: "お申込しお部屋抑えさせて頂きます！" }, { ...T0, customer: "ありがとうございます", sent: "〇〇お気に召されましたらお申込しお部屋抑えさせて頂きます！", brainDir: "お礼を受け止める" }, L0).key === "wording:-");
}
// 2026-12-25 作業員W1（#1722・次の物差し）: ①出口の控えを1文ずつも当てる ②final:unknown_exit を版の跡で3つ。文は作った文（実物の本文は使わない）
{ const LX: LedgerLookup = { ofExit: (e) => (e === "final_check_regen" ? { id: "F02", layer: "final_check" } : null), ofDs: () => null };
  const KEEP = "内覧のご案内は土日の午前中でしたら可能でございます！！";
  const S1 = "かしこまりました！！", S2 = "初期費用は敷金礼金なしのお部屋でございます！！", S3 = "最寄り駅からは徒歩で八分ほどの距離となります！！", S4 = "ご不明点がございましたらご連絡くださいませ！！";
  const RAW1 = [S1, S2, S3, KEEP, S4].join("\n"), RAW2 = [S1, "お部屋の詳しい資料を改めてお送りさせて頂きます！！", S4].join("\n");
  // 最終チェックの作り直しが下書きを丸ごと書き直した（消えた文 5・その1つがスタッフの書いた内覧の文）
  const T: RootTurn = { customer: "内覧はできますか？", draft: RAW2, sent: [S1, KEEP].join("\n"), rawGen: RAW1, rawGenLast: RAW2, rawGenVersions: 2, brainDir: "内覧の可否を答える", effectiveDir: null, cell: null, tcMisses: [],
    exitEdits: [{ exit: "final_check_regen", removed: [S1, S2, S3, KEEP, S4], added: [S1, "お部屋の詳しい資料を改めてお送りさせて頂きます！！", S4] }], ds: null, knownText: "" };
  const LOST = { part: "viewing" as const, kind: "lost" as const, sentText: KEEP, draftText: "" };
  t("前提: つないだ消えた文では内覧の文が薄まる（0.5 未満）", contain([S1, S2, S3, KEEP, S4].join(""), KEEP) < 0.5 && contain(KEEP, KEEP) === 1);
  t("今の物差し: 控えのある作り直しなのに final:unknown_exit（今の数えのまま）", layerOf(LOST, T, LX).key === "final:unknown_exit", layerOf(LOST, T, LX));
  t("次の物差し: 控えの1文で当たる → 作り直しの台帳 F02", layerOf(LOST, T, LX, { ruler: "next" }).key === "F02" && layerOf(LOST, T, LX, { ruler: "next" }).layer === "final", layerOf(LOST, T, LX, { ruler: "next" }));
  t("1文ずつの当たりの関数", exitHitBySentence(T.exitEdits[0], LOST, T) && !exitHitBySentence({ exit: "x", removed: [S2], added: [] }, LOST, T));
  // 悪い入力の止め: 短い文は偶然に当たる→見ない・同じ中身の言い直しの出口は見ない・下書きに残っている差は見ない
  const SHORT = { part: "accept" as const, kind: "lost" as const, sentText: "承知しました！", draftText: "" };
  t(`短い文（${EXIT_SENT_MIN}字に満たない）の1文は当てない`, !exitHitBySentence({ exit: "x", removed: ["承知しました！", S2, S3], added: [] }, SHORT, { draft: "はい", sent: "承知しました！" }));
  t("同じ中身の言い直しの出口は当てない", !exitHitBySentence({ exit: "x", removed: [KEEP], added: [KEEP.replace("！！", "😊！！")] }, LOST, T));
  t("下書きに残っている差は当てない", !exitHitBySentence(T.exitEdits[0], LOST, { draft: KEEP, sent: KEEP }));
  // 足された差（extra）: 作り直しが足した文を、スタッフは送らなかった
  const ADDED = "お部屋の詳しい資料を改めてお送りさせて頂きます！！";
  const EXTRA = { part: "next" as const, kind: "extra" as const, sentText: "", draftText: ADDED };
  t("足された文が消えた文の言い直し（同じ中身）なら当てない", !exitHitBySentence({ exit: "x", removed: [ADDED.replace("！！", "です。")], added: [ADDED] }, EXTRA, { draft: ADDED, sent: S1 }) && exitHitBySentence({ exit: "x", removed: [S3], added: [ADDED] }, EXTRA, { draft: ADDED, sent: S1 }));
  t("足された差も1文で当たる → F02", layerOf(EXTRA, { ...T, exitEdits: [{ exit: "final_check_regen", removed: [S2, S3], added: [ADDED, S2.replace("！！", "です"), S3.replace("！！", "です"), "ほかに何かございましたら"] }] }, LX, { ruler: "next" }).key === "F02");
  // 今の物差しで当たった出口は次の物差しでも同じ（前の試験の t2 = F01）
  t("今の物差しで当たった出口は次でも変えない（F01）", readTurn(t2, L, undefined, { ruler: "next" }).verdicts[0]?.key === "F01" && readTurn(t2, L).verdicts[0]?.key === "F01");
  // ② 控えに跡の無い差の3つ（版の跡）
  const NOEE: RootTurn = { ...T, exitEdits: [] };
  // 作り直しの控え（final_check_regen）はあるが、その控えの文では当たらない（6文の外・短い文の型）→ regen
  const REGEN_EE: RootTurn = { ...T, exitEdits: [{ exit: "final_check_regen", removed: [S2], added: [] }] };
  t("消えた差・元の版が最後の版で作り直しの控えあり → regen", unknownExitSubOf(LOST, REGEN_EE) === "regen" && layerOf(LOST, REGEN_EE, LX, { ruler: "next" }).key === "final:unknown_exit:regen", layerOf(LOST, REGEN_EE, LX, { ruler: "next" }));
  t("消えた差・元の版が後の版で作り直しの控えなし → rewrite（書き手の書き直し・層 gen）", unknownExitSubOf(LOST, NOEE) === "rewrite" && layerOf(LOST, NOEE, LX, { ruler: "next" }).key === WRITER_REWRITE_KEY && layerOf(LOST, NOEE, LX, { ruler: "next" }).layer === "gen", layerOf(LOST, NOEE, LX, { ruler: "next" }));
  t("消えた差・最後の版にはある（版1）→ after_gen", unknownExitSubOf(LOST, { ...NOEE, draft: [S1, S2, S3, S4].join("\n"), rawGenLast: RAW1, rawGenVersions: 1 }) === "after_gen");
  t("下書きが最後の版とほとんど重ならない → other_draft", unknownExitSubOf(LOST, { ...NOEE, draft: "全く別の文面でございます。土日のご予定はいかがでしょうか。" }) === "other_draft");
  t("足された差・元の版（最後の版）にある・作り直しの控えあり → regen", unknownExitSubOf(EXTRA, REGEN_EE) === "regen" && layerOf(EXTRA, REGEN_EE, LX, { ruler: "next" }).key === "final:unknown_exit:regen", layerOf(EXTRA, REGEN_EE, LX, { ruler: "next" }));
  t("足された差・元の版（後の版）にある・作り直しの控えなし → rewrite", unknownExitSubOf(EXTRA, NOEE) === "rewrite");
  t("足された差・最後の版にも無い → after_gen", unknownExitSubOf(EXTRA, { ...NOEE, rawGenLast: RAW1, rawGenVersions: 1, draft: [S1, S2, S3, KEEP, S4, ADDED].join("\n") }) === "after_gen");
  t("版の数が1なのに最後の版が違う（壊れた控え）は作り直しと言わない → after_gen", unknownExitSubOf(LOST, { draft: [S1, S2, S3, S4].join("\n"), rawGen: RAW1, rawGenLast: [S1, S2, S3, S4].join("\n"), rawGenVersions: 1 }) === "after_gen");
  t("版の数が無い控え（前の写し）は rawGen の1版として読む", unknownExitSubOf(LOST, { draft: [S1, S2].join("\n"), rawGen: RAW1 }) === "after_gen");
  t("分けの名前は4つ（rewrite は層 gen の鍵）", UNKNOWN_EXIT_SUBS.length === 4 && UNKNOWN_EXIT_SUBS.every((s) => /^[a-z_]+$/.test(s)) && WRITER_REWRITE_KEY === "gen:writer_rewrite");
  // 元の版の選び方（12/25 15時台 route を読んで直した: 書き直しを使わなかった番も版は積まれる＝最後の版を元と決めない）
  const RW_UNUSED = [S1, S2, S3, "お部屋の詳しい資料もお送りさせて頂きますのでご確認くださいませ！！", S4].join("\n"); // 内覧の文を落として別の文を足した書き直し（使わなかった）
  const UNUSED: RootTurn = { ...NOEE, draft: [S1, S2, S3, S4].join("\n"), rawGenAll: [RAW1, RW_UNUSED], rawGenLast: RW_UNUSED, rawGenVersions: 2 };
  t("使わなかった書き直し: 元の版は最初の版（Dice）→ 後処理で消えた after_gen（前の読みなら regen と取り違えた）", unknownExitSubOf(LOST, UNUSED) === "after_gen" && dice(UNUSED.draft, RAW1) > dice(UNUSED.draft, RW_UNUSED) && contain(KEEP, RW_UNUSED) < 0.5, { sub: unknownExitSubOf(LOST, UNUSED), d1: dice(UNUSED.draft, RAW1), d2: dice(UNUSED.draft, RW_UNUSED) });
  const ASK = "ご都合のよろしい日時をお知らせくださいませ！！";
  const USED_RW = [S1, S2, S3, S4, ASK].join("\n"); // 使った書き直し（内覧の文を落として日時の文を足した）
  const USED: RootTurn = { ...NOEE, draft: USED_RW, rawGenAll: [RAW1, USED_RW], rawGenLast: USED_RW, rawGenVersions: 2 };
  t("使った書き直し: 元の版は後の版 → 消えた差も足された差も rewrite", unknownExitSubOf(LOST, USED) === "rewrite" && unknownExitSubOf({ part: "next", kind: "extra", sentText: "", draftText: ASK }, USED) === "rewrite");
  t("版が3つ（書き直し＋作り直し）: 元の版が最後で控えあり → regen・元の版が真ん中 → rewrite", (() => {
    const three: RootTurn = { ...REGEN_EE, draft: RAW2, rawGenAll: [RAW1, USED_RW, RAW2], rawGenLast: RAW2, rawGenVersions: 3 };
    const mid: RootTurn = { ...REGEN_EE, draft: USED_RW, rawGenAll: [RAW1, USED_RW, RAW2], rawGenLast: RAW2, rawGenVersions: 3 };
    return unknownExitSubOf(LOST, three) === "regen" && unknownExitSubOf(LOST, mid) === "rewrite";
  })());
  t("元の版のままの差（後の版が元でも、その版に差が残っている）→ after_gen", unknownExitSubOf(LOST, { ...USED, rawGenAll: [RAW1, [S1, S2, KEEP].join("\n"), USED_RW], draft: [S1, S2].join("\n") }) === "after_gen");
  t("同点は後の版を元にする（Dice が同じ・後の版で消えた → rewrite）", unknownExitSubOf({ part: "answer", kind: "lost", sentText: "ijklmnop", draftText: "" }, { draft: "abcdefgh", rawGen: "abcdefgh\nijklmnop", rawGenAll: ["abcdefgh\nijklmnop", "abcdefgh\nqrstuvwx"], exitEdits: [] }) === "rewrite" && dice("abcdefgh", "abcdefgh\nijklmnop") === dice("abcdefgh", "abcdefgh\nqrstuvwx"));
  t("どの版も下書きの半分を持たない → other_draft（全部の版で見る）", unknownExitSubOf(LOST, { ...UNUSED, draft: "全く別の文面でございます。土日のご予定はいかがでしょうか。" }) === "other_draft");
  t("最初の版だけが下書きを持つ（最後の版とは重ならない）→ other_draft にしない", unknownExitSubOf(LOST, { ...UNUSED, rawGenAll: [RAW1, "全く別の文面でございます。土日のご予定はいかがでしょうか。"] }) === "after_gen");
  t("全部の版の読みが無い写しは rawGen と rawGenLast の2つ（版2）で読む", unknownExitSubOf(LOST, { ...UNUSED, rawGenAll: undefined }) === "after_gen" && unknownExitSubOf(LOST, { ...USED, rawGenAll: undefined }) === "rewrite");
  t("版が1つしか無い番は、どの版にも無い差でも書き直し・作り直しと言わない → after_gen", unknownExitSubOf({ part: "answer", kind: "lost", sentText: "管理会社へ空室の確認を取ります！！", draftText: "" }, { draft: RAW1, rawGen: RAW1 }) === "after_gen" && contain("管理会社へ空室の確認を取ります！！", RAW1) < 0.5);
  t("版の文が空白だけ（読める版が無い）→ 前と同じ after_gen", unknownExitSubOf({ part: "next", kind: "extra", sentText: "", draftText: ADDED }, { draft: ADDED, rawGen: "  ", rawGenAll: ["", " "] }) === "after_gen");
  t("空の版は数えない（空だけなら rawGen の読み）", unknownExitSubOf(LOST, { ...UNUSED, rawGenAll: ["", "  "] }) === unknownExitSubOf(LOST, { ...UNUSED, rawGenAll: undefined }));
  t("Dice は向きなし・空は0・同じ文は1", dice("あいうえ", "いうえお") === dice("いうえお", "あいうえ") && dice("", "あい") === 0 && dice("あい", "") === 0 && dice("あいう", "あいう") === 1);
  { const a2 = readTurn(USED, LX), b2 = readTurn(USED, LX, undefined, { ruler: "next" });
    t("書き手の書き直しの差: 今の物差しは final:unknown_exit・次は層 gen（差の数・部分・向きは同じ）", a2.verdicts.length === b2.verdicts.length && a2.verdicts.every((v, i) => v.part === b2.verdicts[i].part && v.kind === b2.verdicts[i].kind) && a2.verdicts.some((v) => v.key === "final:unknown_exit") && b2.verdicts.some((v) => v.key === WRITER_REWRITE_KEY && v.layer === "gen") && !b2.verdicts.some((v) => v.key.startsWith("final:unknown_exit")), { a: a2.verdicts.map((v) => v.key), b: b2.verdicts.map((v) => v.key) }); }
  t("今の物差しの鍵は前のまま（分けない）", layerOf(LOST, NOEE, LX).key === "final:unknown_exit");
  // 層の合計は物差しで変わらない（final のまま・差の数も同じ）
  const a = readTurn(T, LX), b = readTurn(T, LX, undefined, { ruler: "next" });
  t("差の数・部分・向きは物差しで変わらない", a.verdicts.length === b.verdicts.length && a.verdicts.every((v, i) => v.part === b.verdicts[i].part && v.kind === b.verdicts[i].kind));
  t("readTurn は物差しを渡す（今は unknown_exit 2つ・次は作り直しの台帳 F02 が2つ）", a.verdicts.length === 2 && a.verdicts.every((v) => v.key === "final:unknown_exit") && b.verdicts.every((v) => v.key === "F02"), { a: a.verdicts.map((v) => v.key), b: b.verdicts.map((v) => v.key) });
}
console.log(`root-cause-diff: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
