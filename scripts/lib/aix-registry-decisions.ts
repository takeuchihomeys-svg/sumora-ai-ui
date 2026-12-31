// scripts/lib/aix-registry-decisions.ts — 表 aix_registry の「竹内さんの決めの id」の対応表（台帳 #1771【線】①・統括役 12/30 の OK の書面・純関数・DB/LLM なし）
//
// 形（直す前の理解・CLAUDE.md 8）:
//   ①形＝順に行う手（毎朝の作り直し buildRegistryRows の「決めの id を集める」所に出所を1つ足すだけ・分かれ道なし）
//   ②前提＝前: 設計知見の P0/P1 を kb.ts --q --max-p=1（言い方を2〜3通り）で引き、本文まで読んで、そのボタン（ボタンの行）か、
//      そのピッカー・中身（ピッカーの行）を名指しする竹内さんの決めだけを付けた。ボタンの決めはピッカーに受け継がない。
//      後: 表の decision_ids と赤 no_decision_id（毎朝の quality_daily aix_registry:red）。例外: 見つからない行は付けない（推測で埋めない）
//   ③入れ物＝この表（鍵→id8 の並び・見つけた日）。表に直に書かない（毎朝コードから作り直して消える）。ブレインの一覧の文・画面・
//      AIX の生成は変えない（076837cb の外）。ブレインは decision_ids を読まない（今日は「持つ」まで・読むのは別の段）。
//      AIX_MEANING_CONFIRMED（竹内さんが意味を確かめた印・お手本の不足を外す）とは別の物
//   ④言い直し: どのボタン・ピッカーからも竹内さんの決めの出所をたどれるように、見つけた id を表で持つ
//
// 2026-12-30 に見つからなかった鍵 13 は第2の竹内で答えられるかで分けた（台帳 #1771 の行）。統括役 12/30 15時台「分かる 1 だけ表に入れてください」で
//   condition_hearing/form_only（分かる）だけ足した。残りの 12 は付けない（仮説 9・分からない 3＝竹内さんへの問いの案は台帳 #1771）:
//   property_check_result/mgmt_floor_color・property_check_result/owner_other・property_search・condition_hearing/generate・
//   cost_explain/no_fee・greeting_viewing/after:{apply,apply_guide,confirm_estimate,confirm_freeword,search_new,search_expand,search_change}
// 2026-12-30 夜 #2125 案4（統括役 16:50 の OK）: 表の行だけに足した【物件について】の2つ（aix-registry の REGISTRY_ONLY_CATALOG・入居日について／設備について）に、
//   本文まで読んだ決め（2331d3a4・b2bcbbe4・379f3ca0・7aef7138・cd550b96・どれも P1 の現行）を付けた（12/31: 2331d3a4 は退役＝7b576a28 に付け替え・#2168）。隣の 確認した→入居日について（mgmt_move_in）・
//   確認した→設備について（mgmt_equipment）には、書面の後でなければ付けない（今日は付けていない）
// 各行の注は私の要約（竹内さんの言葉そのものではない）。

export type RegistryDecisionFound = { kb: readonly string[]; on: string };

const D = "2026-12-30";

export const AIX_REGISTRY_DECISIONS: Readonly<Record<string, RegistryDecisionFound>> = {
  // ─── 確認した（条件・交渉）→ 管理会社に確認した ───
  // 567b219d: ライフライン・二人入居・入居者の条件は、資料にあれば【物件について】→その他、無ければ約束を挟まずすぐ管理会社に確かめてこのピッカー
  "property_check_result/mgmt_lifeline": { kb: ["567b219d"], on: D },
  "property_check_result/mgmt_two_person": { kb: ["567b219d"], on: D },
  // 2d860ddb: ピッカー『入居者の条件（お子様・年齢）』を作るという答え
  "property_check_result/mgmt_occupant": { kb: ["567b219d", "2d860ddb"], on: D },
  // 567b219d: 代理契約は上の決めの外で、今まで通り「交渉させて頂きます」の約束が先。c2f49d5c Q1: 審査が通らなければ別の保証会社・代理契約・別の物件に切り替える
  "property_check_result/mgmt_proxy": { kb: ["567b219d", "c2f49d5c"], on: D },
  // ffd6a7c2: 「押さえられますか」の問いは返信で手続きを答える（境目）。c3506046: 押さえられる結果の後は返事を待つ。49e67f6b: 押さえられない結果の後は代わりの物件
  "property_check_result/mgmt_room_hold": { kb: ["ffd6a7c2", "c3506046", "49e67f6b"], on: D },
  // 35d1f954: 資料に保証会社の名前が無ければ管理会社に確かめてこちら。340593e9: 審査の不安に答える番は【保証会社について】（境目）。84519320: 隣の『審査について（ご相談）』との分け方
  "property_check_result/mgmt_guarantor": { kb: ["35d1f954", "340593e9", "84519320"], on: D },
  // e2b9458c ③・60f43f3b: 管理会社の名前を聞かれたら、いつも【確認した】→管理会社
  "property_check_result/mgmt_company": { kb: ["e2b9458c", "60f43f3b"], on: D },
  // c2f49d5c Q10 ③: 契約の条件（短期解約の違約金・クリーニング代・フリーレント）のピッカーを足す・Q7: 一般的な目安は答えてよい。2205372b: フリーレントは物件ごと
  "property_check_result/mgmt_contract_terms": { kb: ["c2f49d5c", "2205372b"], on: D },
  // c2f49d5c Q10 ④: 周辺・室内の様子（日当たり・音）のピッカーを足す
  "property_check_result/mgmt_surroundings": { kb: ["c2f49d5c"], on: D },
  // c2f49d5c Q10 ⑤: 家賃の値下げの交渉の結果。365e5ccd: 気に入っている物件の費用の不満には交渉を申し出る。8891263c: 結果の後は合えば内覧・合わなければ代わりの物件
  "property_check_result/mgmt_rent_negotiation": { kb: ["c2f49d5c", "365e5ccd", "8891263c"], on: D },
  // e2b9458c ④・8ede0717 ②: 近くの月極駐車場は【物件について】側へ移す。b87bfd8c: その並び替え（AIX_PICKER_MOVE_1219）を全員の画面にする
  "property_check_result/nearby_parking": { kb: ["e2b9458c", "8ede0717", "b87bfd8c"], on: D },

  // ─── 物件について（#2125 案4・表の行だけの2つ） ───
  // 7b576a28（12/31・2331d3a4 を補って退役＝2026-12-31 作業員W1 #2168 で付け替え）: 資料に空室・入居の時期（即入居でなくても「12月下旬」など）が書いてあり入居日が分かる時は
  //   【物件について】の入居日・退去予定／清掃中／資料から入居日が分からない時は管理会社に交渉して【確認した】→管理会社に確認した（退去予定の「いつ入居」は確認の約束の返信が先・3b053f2f）。
  //   b2bcbbe4: このピッカーから送る文の型（受けの一言＋物件名・号室・時期での入居可能＋申込へつなぐ1行）
  "property_check_result/about_move_in": { kb: ["7b576a28", "b2bcbbe4"], on: D },
  // 379f3ca0: 【物件について】に設備のピッカーを作る（送った物件から設備のある物件を選ぶ・資料に記載なしは 確認した→設備について・全部なしは探し直す約束）。
  //   7aef7138・cd550b96: 設備の問いはいつも【物件について→設備について】（資料に書いてあっても）
  "property_check_result/sent_equipment": { kb: ["379f3ca0", "7aef7138", "cd550b96"], on: D },
  // 7aef7138: 退去予定日も入居日と同じ考え（資料の事実は【物件について】・管理会社に聞く事は【確認した】→管理会社に確認した）
  "property_check_result/vacate_date": { kb: ["7aef7138"], on: D },

  // ─── 申込へ！ ───
  // 2385202c: 申込の意思の番は実際の送信に合わせる。9775539f: 内覧に誘った後の「内覧なくて大丈夫」は申込へ。f30352d9: 書類が手元にある再申込は送り直さない。
  // a2b2056b: 日が経った・入居時期がずれる時は書類より先に空きを確かめる。701730c4: 申込の線は書類が届いた時
  "application_push": { kb: ["2385202c", "9775539f", "f30352d9", "a2b2056b", "701730c4"], on: D },
  // 1c7276e8: 同居人の有無。1eba4f39: フォーマット②の文。2385202c: 同じ番にフォーマット。f7ddd71b: 要るのはフォーマットと本人確認書類。f944b4e2: 申込確定の後のフォーマットは AIX で止める
  "application_push/format": { kb: ["1c7276e8", "1eba4f39", "2385202c", "f7ddd71b", "f944b4e2"], on: D },
  // f7ddd71b: 申込に要るのはフォーマットと本人確認書類（裏表）の2つだけ・他の書類は挙げない
  "application_push/docs_request": { kb: ["f7ddd71b"], on: D },
  // 21845b12: 退去予定の部屋で内覧まで1週間以内なら「申込で押さえて内覧」を勧める文は状況に応じて返信で作る（ピッカーの「退去予定」「部屋抑えて内覧」と食い違う恐れ・台帳 #1771 に書いた）
  "application_push/push": { kb: ["21845b12"], on: D },

  // ─── 追客する ───
  // 7ea3753e: 申込など物件以外の段取りの追客は【追客する】・物件に関わる追客はいつも物件の AIX（「物件探し継続中か」は食い違う恐れ・台帳 #1771 に書いた）
  "followup_revive/apply_supplement": { kb: ["7ea3753e"], on: D },
  "followup_revive/search_continue": { kb: ["7ea3753e"], on: D },

  // ─── 確認します ───
  // 5d9e56b5・1ceffebb: 募集状況の確認は弊社の営業時間中ならいつでも（管理会社の時間外・休みの日でも「今すぐ確かめます」）
  "acknowledge_check/kanri_boshu": { kb: ["5d9e56b5", "1ceffebb"], on: D },

  // ─── 条件ヒアリング ───
  // 分かる（第2の竹内）: decd2a84 条件がまだ無い初回は【条件ヒアリング】が正解・その根拠に「竹内さんの正解は条件ヒアリングのフォーム」。
  // ピッカーの記録がある竹内さんの番 7 は全部この「フォームのみ送る」（AIX生成・会話を合わせる は 0）。本文はピッカーを名指ししない＝統括役の OK で足した
  "condition_hearing/form_only": { kb: ["decd2a84"], on: D },

  // ─── 初期費用を説明 ───
  // ac8af1c6 ②: 「なぜ安い」だけを聞かれた番は、安い仕組み（広告料の還元）とこの物件の具体額を説明する
  "cost_explain/fee": { kb: ["ac8af1c6"], on: D },
  // a7e56c0e: 金額が分からない・要らない場面のための「仕組みを説明（金額なし）」（竹内さん 9/19 の初期費用の仕組みの説明から）
  "cost_explain/mechanism": { kb: ["a7e56c0e"], on: D },

  // ─── 電話する → 電話終了後 ───
  // b730e616: 電話の内容を入れる箱は電話が終わった後の画面（この AIX）にまとめる
  "phone_followup": { kb: ["b730e616"], on: D },

  // ─── 挨拶（内覧前・内覧後） ───
  // 6c38daca: 内覧挨拶の目的は内覧を忘れず確実に来てもらうため。fdab2f65・fca29a19: 内覧の当日にこの AIX をセット・AIX要対応を立てる。522ccb0f: 文も会話に合わせて作る
  "greeting_viewing": { kb: ["6c38daca", "fdab2f65", "fca29a19", "522ccb0f"], on: D },
};

const ID8 = /^[0-9a-f]{8}$/;

/** 鍵の竹内さんの決めの id（表に無い鍵は空・8字の16進でない物は落とす） */
export function registryDecisionIdsOf(key: string, table: Readonly<Record<string, RegistryDecisionFound>> = AIX_REGISTRY_DECISIONS): string[] {
  const f = Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined;
  return f ? f.kb.filter((x) => ID8.test(x)) : [];
}

/** 表の鍵のうち、表の行（一覧の鍵・ボタンだけの行）に無い物（打ち間違い・消えたピッカーを試験で止める） */
export function unknownRegistryDecisionKeys(keys: Iterable<string>, table: Readonly<Record<string, RegistryDecisionFound>> = AIX_REGISTRY_DECISIONS): string[] {
  const have = new Set(keys);
  return Object.keys(table).filter((k) => !have.has(k)).sort();
}
