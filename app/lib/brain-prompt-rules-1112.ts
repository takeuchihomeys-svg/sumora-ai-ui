// app/lib/brain-prompt-rules-1112.ts — ブレインの指示文（AIX_CAPABILITY_MAP・REPLY_STYLE_RULES）の古い決まり3つを、竹内さんの今の決定に合わせて差し替える（純関数・文字列だけ）
//
// 2026-11-12 作業員19（統括役「根C」・brain-rules-facts.ts と同じやり方＝答えの指示を事実の材料に・既定 off＝今と1文字も変わらない）
//   ① 見積書の後の申込誘導: 「支払い意思つき金額質問は申込誘導を必ず添える」は、同じ指示文の「見積書の後は申込へ進めない」と食い違う。
//        竹内さんの実送信（60日・見積書送る 153回）: 見積書の後 5分以内に内覧のご案内 46%・申込の語 25%（feedback_estimate_not_apply・申込へ 10%）。申込の意思を言葉にした番は返信で受けて入居希望日を聞く（apply-intent-reply-first・KB 2385202c）
//   ② 「最も効果実績が高いボタン（most_effective 最多）」: 推定込みの成約勝率は成約データでも効果でもない→止めた（KB 5e006794・退役）。指示文に根拠として残っていた
//   ③ 「全然大丈夫です」: 要望を言い直して謝った時は『全然大丈夫です』にせず、送ってくれた事に感謝して受け入れる（KB 317c7a7c P1 10/20）
//   ④ acknowledge_check の「いきなり物件確認したで大丈夫」（10/01）の引用は、10/21 A1・11/05 竹内さんの答え No.42 (c)（cf241dbd＝物件を送ってきた時は確認の約束の返信をして AIX から送る）に上書きされているので削る。
//   ④ acknowledge_check の説明が同じ指示文で正反対に2つ（御見積書の後の代表確認／管理会社への確認依頼の文）→ 前者だけ。⑤ cost_explain の「仲介手数料は一律2,980円」は会社の事実＝返信（作業員21 の aix-catalog-map.ts・info-kind-1112 と同じ向き）
// 入れる: BRAIN_PROMPT_RULES_1112=on。差し替えは「元の文が一字一句そのままある時だけ」（見つからなければ何もしない＝壊れない側）

// 2026-11-13 作業員A: 11/13 束の試験で悪化0・既定 on（止める BRAIN_PROMPT_RULES_1112=off）
export function promptRules1112Enabled(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.BRAIN_PROMPT_RULES_1112 ?? "on").trim().toLowerCase() !== "off";
}

export type PromptRuleEdit = { id: string; from: string; to: string };

export const PROMPT_RULE_EDITS_1112: PromptRuleEdit[] = [
  {
    id: "most_effective",
    from: "申込到達会話で最も効果実績が高いボタン（applying_pattern の most_effective 最多）。",
    to: "物件が会話にある番で、物件の初期費用・見積の質問・依頼に押すボタン（竹内さんの実送信・60日で見積書送る 153回）。費用の語だけでは選ばず、質問の中身（物件の初期費用か・見積の依頼か・持ち込みか）で分ける。",
  },
  {
    id: "estimate_then_apply",
    from: "返信には「お気に召されましたらお申込みでお部屋お抑えします」の申込誘導を必ず添える",
    to: "返信は金額の質問への答え（御見積書）を先に受ける。見積書の後の締めは内覧のご案内が中心で、申込誘導は必須にしない（実送信は見積書の後に内覧のご案内46%・申込の語25%）。お客様が申込の意思を言葉にした番は返信で受けて入居希望日を聞く（申込フォーマットは後の番）",
  },
  {
    id: "zenzen_daijoubu",
    from: "- 「全然大丈夫です」→ 使ってOK。顧客が「すみません」「申し訳ない」等と恐縮している場合に使う",
    to: "- 「全然大丈夫です」→ お客様が要望を言い直して・足して謝った時（「何度もすみません、〇〇で考えてて」）は使わない。要望を送ってくれた事に感謝して受け入れ、「ご満足頂けるお部屋が見つかるのが一番」の姿勢を示す（竹内さん 10/20）。それ以外の恐縮でも共感フレーズは足さず行動宣言へ",
  },
  {
    id: "acknowledge_check_one_meaning",
    from: "- acknowledge_check: 管理会社への確認依頼の文を作る（お客様宛てではない）。物件の問い合わせ（お客様の持ち込み物件・URL・物件の画像・物件名＋空き／募集状況の質問）の次の一手には選ばない → いきなり property_check_result（2026-10-01 竹内「確認します あまり使わないので、いきなり物件確認したで大丈夫」。実送信150日: ",
    to: "- acknowledge_check（上の acknowledge_check の行と同じボタン＝御見積書の後の代表確認だけ。管理会社への確認依頼の文を作るボタンではない）: 物件の問い合わせ（お客様の持ち込み物件・URL・物件の画像・物件名＋空き／募集状況の質問）の次の一手には選ばない → 募集状況の確認の約束は返信（2段）・確認の結果が出たら property_check_result（実送信150日: ",
  },
  {
    id: "cost_explain_company_fact",
    from: "仲介手数料はスモラ＝一律2,980円／イエヤス・ギガ＝0円。＋この物件の具体額",
    to: "仲介手数料・2,980円の仕組み（スモラ＝一律2,980円／イエヤス・ギガ＝0円）は会社の事実＝返信で答える。このボタンが届けるのはスタッフ入力の具体額だけ。＋この物件の具体額",
  },
];

/** 指示文の一部を差し替える。off の時は text をそのまま返す。元の文が無い編集は黙って飛ばす */
export function applyPromptRules1112(text: string, env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): string {
  if (!promptRules1112Enabled(env)) return text;
  let out = text;
  for (const e of PROMPT_RULE_EDITS_1112) if (out.includes(e.from)) out = out.replace(e.from, () => e.to);
  return out;
}

// ── 2026-11-12 作業員19（統括役の追加）: reply_mode の「判断に迷う時は必ず aix」を P0 の問いに ──
//   旧: 「線引きルール該当時・金額/契約/入居日/内覧日程の確定に関わる時・判断に迷う時は必ずaix。雑談や単純な質問への一般返信のみauto_reply」
//   P0 ca55d42b: スタッフだけが知る情報（管理会社に確認して分かった事・募集状況・交渉の結果・撮影した写真・見積の金額・内覧日の確定）は AIX。返信は AI が知り得る材料だけで書ける番で、スタッフの文と100%一致できる対象（目標100%）。
//   「迷ったら aix」は、書ける番まで AIX に倒す向き（P0 と逆）。迷いの原因は材料が届いていない／場面の読み違い／返信か AIX かの判断の誤り（P0 の外れの見方）なので、問いに戻って決める。
//   残す物: 線引きルール該当時は aix（コード側の reply_mode のフェイルクローズ・自動送信の関所は変えない）。
// 2026-11-12 23:46 JST 統括役: 既定 on（w19-replymode-p0-on 確かな悪化0・比べた 6/6問・合格 2→4・良くなった 2）。戻す BRAIN_REPLY_MODE_P0=off（旧の文と1文字も変わらない）。
// 入れる: 旧は BRAIN_REPLY_MODE_P0=on の時だけ。コード側（brain-core の replyMode の強制）は変えていない＝この変更は LLM の出力の向きだけ
export function replyModeP0Enabled(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.BRAIN_REPLY_MODE_P0 ?? "").trim().toLowerCase() !== "off";
}

export const REPLY_MODE_P0_EDITS: PromptRuleEdit[] = [
  {
    id: "reply_mode_p0",
    from: "線引きルール該当時・金額/契約/入居日/内覧日程の確定に関わる時・判断に迷う時は必ずaix。雑談や単純な質問への一般返信のみauto_reply",
    to: "返信か AIX かは「お客様の発言に答えるのに、スタッフだけが知る情報（管理会社に確認して分かる事・募集状況・交渉の結果・見積の金額・内覧日の確定）が要るか」で決める。要らない（会話・資料・会社の事実・物件の記録だけで答えられる）番は auto_reply、要る番と線引きルール該当時は aix（手元に無い間は約束の返信）。迷う時は「迷ったら aix」とせず、材料が届いているか・場面を読み違えていないかに戻って決める",
  },
];

/** reply_mode の指示だけを差し替える。off の時は text をそのまま返す */
export function applyReplyModeP0(text: string, env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): string {
  if (!replyModeP0Enabled(env)) return text;
  let out = text;
  for (const e of REPLY_MODE_P0_EDITS) if (out.includes(e.from)) out = out.replace(e.from, () => e.to);
  return out;
}

// ── 2026-11-13 作業員1（弱い所 G4 の 691・695・統括役の頼み）: 1112 と混ぜない別のスイッチ BRAIN_PROMPT_RULES_1113（既定 off）──
//   ⑥ 追客（691）: 指示文の「followup_revive は最後のお客様の発言から3日以上・予約送信なし」と信号6（3日沈黙で followup_revive を決め打ち）は、
//      竹内さんの決定 d76e886d（10/08「追客は AIX の物件ピックアップ または 物件オススメ」・同じ日は1回・3回無視で hot から外す）と食い違う。
//      → 指示文は追客を物件の AIX に寄せる言い方に替え、信号6 は 1113 が on の時は立てない（brain-core）
//   ⑦ ネガの文脈（695）: 古い決め打ちは「直前のスタッフ発言の『募集終了』『申し訳』」でも物件・見積・申込を止めていた。
//      竹内さんの決定 5cb4bd2f（申込が入っていた・募集終了の報告の次は代わりの物件＝営業マンの思考）と逆。お客様自身のネガの気持ちの時だけにする。
//      ⑥（お礼は aix:null）は竹内さんの数（約束が開いているお礼の番 857: 何も送らない 84%・約束を果たす AIX 2.7%・KB 120721d0）と合うので触らない。
//      ↑ 2026-11-23 作業員A: この数は30分の窓だけ・文の癖の書き手で数えた物（120721d0 は b385e315 で退役）。24時間の窓・端末の記録で竹内さん本人の番 141 では
//        最初の一手は約束を果たす AIX 87（62%・30分より後が 75%）。⑥の約束が開いている番の直しは下の BRAIN_RULE6_OPEN_PROMISE（既定 off）
//      ⑧（強く1件を推した直後の了承は再推奨しない）は今の決定と食い違わないので触らない。
//   差し替えは元の文が一字一句ある時だけ（無ければ何もしない）
// 2026-11-13 作業員A: 11/13 束の試験で悪化0・既定 on（止める BRAIN_PROMPT_RULES_1113=off）
export function promptRules1113Enabled(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.BRAIN_PROMPT_RULES_1113 ?? "on").trim().toLowerCase() !== "off";
}
export const PROMPT_RULE_EDITS_1113: PromptRuleEdit[] = [
  {
    id: "followup_revive_owner",
    from: "- followup_revive: 【時間情報】の最終顧客メッセージが3日以上前で、予約送信済みメッセージが無い時",
    to: "- followup_revive: 選ばない。お客様の返事が止まった時の追客は、送れる物件があれば AIX【物件ピックアップした】／【物件オススメ】（新着1件を含む）で送る（竹内さんの決定 10/08・同じ日は1回・3回目の追客から3日返事が無ければ hot から外す）。送れる物件が無い時は aix:null",
  },
  {
    id: "rule7_customer_own_negative",
    from: "直前スタッフ発言または直近顧客発言に「断り」「キャンセル」「できません」「否決」「募集終了」「申し訳」「残念」「難し」等が含まれる場合",
    to: "直近3メッセージ以内のお客様自身の発言に、断り・キャンセル・否決の受け止め・残念・難しい等のネガの気持ちがある場合（こちらが送った「募集終了」「申込が入っていた」の報告やこちらの「申し訳」は含めない＝その報告の次は代わりの物件を案内する・竹内さんの決定）",
  },
];
export function applyPromptRules1113(text: string, env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): string {
  if (!promptRules1113Enabled(env)) return text;
  let out = text;
  for (const e of PROMPT_RULE_EDITS_1113) if (out.includes(e.from)) out = out.replace(e.from, () => e.to);
  return out;
}

// ── 2026-11-23 作業員A（統括役の頼み・台帳 #612 の続き）: ルール⑥（お礼・了承だけの番は aix を null）と、約束が開いているお礼の番の竹内さんの数の食い違い ──
//   本番は BRAIN_RULES_678_FACTS が off（既定）＝旧の⑥「**aix フィールドは null にする（…感謝返し場面でスタッフがAIXボタンを押す必要はない）**」が太字で生きている。
//   同じ番に ackAfterPickupTurnLine（10/21 A2・KB 2d0f33cf「お礼には返信せず約束を果たす AIX」）が入る＝決まり同士の食い違い。
//   竹内さん本人の番（scripts/audit-ack-fulfil-timing.ts・90日・端末の記録・24時間の窓・KB b385e315）: 約束が開いているお礼・了承だけの番 141 の最初の一手は
//   約束を果たす AIX 87（62%・30分より後が 75%）・返信 54。60日の外れの一番太い型（お礼 × 前のピックアップの約束で竹内さんは AIX・ブレインは返信）8番はどれもこの⑥が入った番。
//   直し: 太字の1文を「約束が開いていない番は null・開いている番は約束を果たす AIX のまま」に替える（約束の無いお礼は今のまま null）。
//   既定 off（BRAIN_RULE6_OPEN_PROMISE=on で入る）＝off の時は指示文は1文字も変わらない。ACK_PICKUP_AIX_PATH・ACK_FORM_COUNT_WITH_AIX と同じ①の組で別の行に流す。
//   差し替えは元の文が一字一句ある時だけ（BRAIN_RULES_678_FACTS=on の時は旧の⑥が無いので何もしない）
export function rule6OpenPromiseOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  // 2026-12-01 作業員A（統括役の決め）: 段階の名簿で読む（本番で pct を入れられる）。画面からも読まれ得るので switch-stage を import せず、サーバーで置かれる
  //   globalThis.__switchStagedOn の口を使う（company-facts と同じ）。口が無い所は今までと同じ env の =on だけ（既定 off）
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Record<string, string | undefined>, d: { kind: "off" }) => boolean }).__switchStagedOn;
  return g ? g("BRAIN_RULE6_OPEN_PROMISE", env, { kind: "off" }) : (env.BRAIN_RULE6_OPEN_PROMISE ?? "").trim().toLowerCase() === "on";
}
export const RULE6_OPEN_PROMISE_EDIT: PromptRuleEdit = {
  id: "rule6_open_promise_aix",
  from: "**aix フィールドは null にする（直前と同じAIXアクションを繰り返さない・感謝返し場面でスタッフがAIXボタンを押す必要はない）**",
  to: "**こちらの約束（ピックアップ・確認・見積）が開いていない番は aix フィールドを null にする（直前と同じAIXアクションを繰り返さない）。直前にこちらが約束してまだ果たしていない番（【まだ果たしていないこちらの約束】・ピックアップ／確認／見積の約束の直後のお礼）は、aix を約束を果たす AIX のままにする（竹内さん本人の最初の一手は約束を果たす AIX が 62%・30分より後に送る事が多い・竹内さんの決定 10/21 A2）**",
};
export function applyRule6OpenPromise(text: string, env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): string {
  if (!rule6OpenPromiseOn(env) || !text.includes(RULE6_OPEN_PROMISE_EDIT.from)) return text;
  return text.replace(RULE6_OPEN_PROMISE_EDIT.from, () => RULE6_OPEN_PROMISE_EDIT.to);
}
