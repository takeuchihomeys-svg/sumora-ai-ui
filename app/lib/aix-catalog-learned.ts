// app/lib/aix-catalog-learned.ts — 生成物（scripts/learn-aix-meanings.ts が作る・手で直さない）
// 作った時: 2026-12-25 22:25 JST・aix_usage_logs 3749件（2026-06-26〜）・竹内基準（竹内さんの送信 messages.staff_writer='takeuchi' と定義・設計知見）だけで意味を作る
// お手本は伏せた文だけ（お客様の名前・電話・住所・物件名・URL は出さない）。needsOwnerGold＝竹内さんのお手本が 3 未満（竹内さんに聞く）
import type { LearnedMeaning } from "./aix-meaning-learn";

export const AIX_LEARNED_GENERATED_AT = "2026-12-25 22:25";
export const AIX_LEARNED: Readonly<Record<string, LearnedMeaning>> = {
  "property_check_result/available": {
    "key": "property_check_result/available",
    "purpose": "送る情報: 管理会社に確認した募集中の結果（＋最大限割引の御見積書を同封）／使う時: 確認の約束の後・募集中だった",
    "writeContains": [
      "募集中の結果（90%）",
      "御見積書（80%）",
      "号室・部屋数（69%）"
    ],
    "structure": {
      "uke": 14,
      "amount": 7,
      "promise": 39,
      "appeal": 51,
      "close": 3
    },
    "nextStep": [
      "AIX 物件ピックアップした（25%）"
    ],
    "before": [
      "物件の共有（64%）"
    ],
    "exemplars": [
      "YUMAさんお送り頂きましたil bianco 8階部分は募集終了しておりますが10階部分のお部屋が現在募集中となります😊！！\n\n最大限割引しました初期費用の御見積書同封させて頂きました！！\nお気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます！！\nお手隙の際にご査収ください😌！！",
      "YUMAさんお世話になっております！！\nAlivis浪速東Sol. TERRACE 〇〇号室、現在募集中となります！！\n\nお気に召されましたらお申込みしお部屋抑えさせて頂きます！！\nお手隙の際にご査収ください😌！！",
      "お送り頂きましたお部屋\n現在募集中のお部屋となります！！\n最大限割引しました初期費用の御見積書同封させて頂きました😊！！\nお手隙の際にご査収ください😌！！"
    ],
    "counts": {
      "owner": 59,
      "all": 437,
      "misPressStaff": 10,
      "misPressOwner": 4
    },
    "needsOwnerGold": false,
    "kb": [
      "07e45e8e",
      "c18a0d32"
    ],
    "handExemplars": [
      "YUMAさんお待たせ致しました！！\nこちらがサザンネスト住ノ江駅前現在募集されているお部屋一覧となります！！\n\n管理会社に水道代について確認しましたところ、水道代は家賃に含まれておらず別途お支払い頂く形となります！！",
      "YUMAさんお待たせ致しました！！\n淀川区周辺全域からYUMAさんご希望のご条件にあったお部屋探させて頂きましたところ、1件だけご条件に合ったお部屋が募集しておりました！！\nお手隙の際にご査収ください😌！！",
      "プルス新北野ですが不動産業者が見る事が出来る物件掲載情報確認しましたところ、募集されていないお部屋となります！！SUUMO掲載期間2週間となりますので、条件の良いお部屋はその間に募集終了する可能性御座います！！\nお送り頂きましたお部屋全て確認させて頂きます！！"
    ],
    "ownerHand": 11
  },
  "property_check_result/alternative": {
    "key": "property_check_result/alternative",
    "purpose": "送る情報: 聞かれた部屋は満室・同じ建物の別の部屋が募集中という結果／使う時: 聞かれた部屋は満室だが同じ建物の別の部屋が募集中（同じ間取り／違う間取り）",
    "writeContains": [
      "号室・部屋数（80%）",
      "御見積書（60%）",
      "募集中の結果（60%）",
      "募集終了の結果（60%）"
    ],
    "structure": {
      "uke": 20,
      "amount": 20,
      "promise": 40,
      "appeal": 40,
      "close": 0
    },
    "nextStep": [
      "AIX 見積書送る（40%）",
      "AIX 物件オススメ（1件特にオススメ）（40%）",
      "AIX 物件ピックアップした（20%）"
    ],
    "before": [
      "物件の共有（60%）",
      "物件の質問（40%）"
    ],
    "exemplars": [
      "YUMAさんお送り頂きましたエステムプラザ梅田・中崎町IIIツインマークスNR 9階のお部屋につきまして確認させて頂きましたところ、現在募集に出ていないお部屋となっております！！\n\n同じ間取りのお部屋でこちら4階部分のお部屋募集でております！！\n1部屋のみの募集となりますのでお気に召されましたらお申込みしお部屋抑えさせて頂きます！！\nお手隙の際にご査収ください😌！！",
      "YUMAさんお待たせ致しました！！\nお送り頂きました13階部分のお部屋募集終了しておりましたが、同じ間取りで7階部分のお部屋が11月末退去予定で募集出ております！！\n\n最大限割引しました初期費用の御見積書同封させて頂きました😊！！\nお気に召されましたらお申込しお部屋抑えさせて頂きます！！\nお手隙の際にご査収ください😌！！",
      "YUMAさんお世話になっております！！\nお送り頂きましたお部屋確認させて頂きましたところジュネーゼグラン難波ミラージュとなります！！\nこちらのお部屋で現在募集しているお部屋の中で最も家賃を抑えられるお部屋がこちらの〇〇号室となります！\nお手隙の際にご査収ください😌！！"
    ],
    "counts": {
      "owner": 5,
      "all": 11,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": false,
    "kb": [
      "33ceda3b",
      "82027521",
      "857788d6"
    ],
    "handExemplars": [
      "ビバーチェ鷺洲ですがお送り頂きました1LDKのお部屋募集終了しておりますので、別の間取りとなりますが1DKのお部屋まだ募集されております！！\n最大限割引しました初期費用御見積させて頂きました！！\nお手隙の際にご査収ください😌！！"
    ],
    "ownerHand": 1
  },
  "property_check_result/unavailable": {
    "key": "property_check_result/unavailable",
    "purpose": "送る情報: 管理会社に確認した募集終了の結果／使う時: 確認の約束の後・募集が終わっていた（見積書を作ろうとして終わっていた時も）",
    "writeContains": [
      "募集終了の結果（100%）"
    ],
    "structure": {
      "uke": 8,
      "amount": 0,
      "promise": 30,
      "appeal": 16,
      "close": 24
    },
    "nextStep": [
      "AIX 物件オススメ（1件特にオススメ）（35%）",
      "AIX 物件ピックアップした（35%）"
    ],
    "before": [
      "物件の共有（65%）",
      "お礼・了承（27%）"
    ],
    "exemplars": [
      "YUMAさんお送り頂きましたプレサンス立売堀パークシティにつきまして募集状況確認させて頂きましたところ、現在募集に出ていないお部屋となっております！！",
      "YUMAさんお送り頂きましたクリエオーレ本庄につきまして募集状況確認させて頂きましたところ、現在募集に出ていないお部屋となっております！！\nYUMAさんのご条件にあったオススメ出来るお部屋探させて頂き新しく新着で募集に出次第お送りさせていただきます！！\nご満足頂くお部屋が見つかるまで全力でサポートさせて頂きます！！\n引き続きよろしくお願いいたします。",
      "YUMAさんお送り頂きましたシェモワアサヒ1階のお部屋につきまして募集状況確認させて頂きましたところ、現在募集に出ていないお部屋となっております！！\n何卒よろしくお願い致します！！"
    ],
    "counts": {
      "owner": 37,
      "all": 107,
      "misPressStaff": 4,
      "misPressOwner": 1
    },
    "needsOwnerGold": false,
    "kb": [
      "2123b6ce",
      "c18a0d32"
    ],
    "handExemplars": [
      "はい！！\n11月1日よろしくお願い致します😌！！\n\n管理会社確認しましたところ、お部屋お問い合わせが多いとの事で、内覧出来るようになるとすぐに埋まってしまう可能性が御座います！！\nよろしければお申込してお部屋抑えた状態で11月1日にお部屋ご内覧頂く事可能となります！！\nお部屋ご内覧頂きました後にご判断頂く事可能となります！！\nお部屋抑えられる場合はお気軽にお申し付けください！！",
      "YUMAさんお送り頂きました物件の募集状況確認させて頂きましたところ、こちらのクレストコート靭公園は現在募集が埋まってしまったお部屋となります！！\nYUMAさんにオススメできるお部屋を引き続きピックアップしてお送りさせて頂きますので、何卒よろしくお願い致します！！",
      "YUMAさんお待たせ致しました！！\nお送り頂きました物件3件につきまして募集状況確認させて頂きましたところ、現在募集に出ていないお部屋となっております！！"
    ],
    "ownerHand": 6
  },
  "property_check_result/exclusive": {
    "key": "property_check_result/exclusive",
    "purpose": "送る情報: 専任物件で弊社から紹介できないという結果／使う時: 専任のため弊社でご紹介できない",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 1,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "property_check_result/move_in_date": {
    "key": "property_check_result/move_in_date",
    "purpose": "送る情報: 退去日から計算した入居可能日（資料の画像）／使う時: 退去日から入居可能日を計算して送る（物件資料の画像）",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "property_check_result/interior_photo": {
    "key": "property_check_result/interior_photo",
    "purpose": "送る情報: 手元の室内写真・室内イメージ URL／使う時: 室内の写真を頼まれ、頼まれた物件の室内イメージが手元にある",
    "writeContains": [
      "室内写真（100%）"
    ],
    "structure": {
      "uke": 0,
      "amount": 0,
      "promise": 0,
      "appeal": 0,
      "close": 0
    },
    "nextStep": [
      "AIX 物件オススメ（1件特にオススメ）（45%）"
    ],
    "before": [
      "お礼・了承（45%）",
      "物件の質問（36%）"
    ],
    "exemplars": [
      "ドエル市岡\n（室内イメージ）\n（URL） 〇〇〇ea83c8d4e 〇〇〇c91f 〇〇〇ac/?bid=143842（電話番号）&nx_id=archive_room_publish_frame",
      "上三青山ハイツ\n（室内イメージ）\n（URL）",
      "西青山ハイツ\n（室内イメージ）\n（URL）"
    ],
    "counts": {
      "owner": 11,
      "all": 12,
      "misPressStaff": 0,
      "misPressOwner": 1
    },
    "needsOwnerGold": false,
    "kb": [],
    "handExemplars": [
      "（室内イメージ）\n（URL）",
      "（室内イメージ）\n（URL） 〇〇〇e64e 〇〇〇e5aae58c11b0/?bid=143842（電話番号）&referral_content=list_search_result&srr=2#photos",
      "③ オルフェア難波東10番館\n\n（室内イメージ）\n（URL）"
    ],
    "ownerHand": 14
  },
  "property_check_result/other_room_check": {
    "key": "property_check_result/other_room_check",
    "purpose": "送る情報: 同じ建物の別の部屋・別の間取りの有無／使う時: 同じ建物の別の部屋・別の間取りを聞かれた（ある／ない）",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 2,
      "all": 2,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": [],
    "handExemplars": [
      "お世話になっております！！\n管理会社担当確認しましたところバルコニーに洗濯機置く事が出来るとの事です！！\nこちらの〇〇号室のみ募集中となり、\n現在空室ですので、よろしければ一度ご内覧頂きお確かめ頂く形となります！！"
    ],
    "ownerHand": 1
  },
  "property_check_result/mgmt_availability": {
    "key": "property_check_result/mgmt_availability",
    "purpose": "送る情報: 管理会社に聞いた募集状況（募集している／終了）／使う時: 管理会社に募集状況を聞いた（募集している／募集終了した）",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 2,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": [
      "b87bfd8c"
    ]
  },
  "property_check_result/vacate_date": {
    "key": "property_check_result/vacate_date",
    "purpose": "送る情報: 管理会社に聞いた退去予定日／使う時: 退去予定日を管理会社に聞いた",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "property_check_result/mgmt_move_in": {
    "key": "property_check_result/mgmt_move_in",
    "purpose": "送る情報: 管理会社に聞いた入居可能日・希望日で入れるか／使う時: 募集中と分かっているお部屋の入居可能日・希望日で入れるか",
    "writeContains": [
      "入居日・退去日（100%）",
      "申込（75%）",
      "内訳（50%）",
      "号室・部屋数（50%）"
    ],
    "structure": {
      "uke": 25,
      "amount": 0,
      "promise": 0,
      "appeal": 75,
      "close": 0
    },
    "nextStep": [
      "AIX 申込へ！（50%）",
      "お客様: 申込・審査（25%）",
      "AIX 物件ピックアップした（25%）"
    ],
    "before": [
      "物件の質問（75%）",
      "申込・審査（25%）"
    ],
    "exemplars": [
      "YUMAさんお世話になっております！！\nスプランディッド大阪EAST最短のご入居日について管理会社に確認しましたところ\n最短で12月下旬にご入居出来る予定となります！！\n審査に1週間から長くて2週間程お時間必要となり、審査承認後契約手続きに移り12月中のご入居に間に合う形となります！！\n\nYUMAさんよろしければお申込みしお部屋を抑えてから審査をかけた状態でご内覧もできます😊！！\n保証会社の審査通過するまでキャンセル料も不要となります！！\n一度お申込みはいかがでしょうか！！",
      "お世話になっております！！\nララプレイス難波シエール〇〇号室ご入居日、確認しましたところ審査と契約書類準備の為\n最短で9月下旬（9月20日頃）にご入居出来る予定となります！！\nYUMAさん良ければ先にお申込みでお部屋を抑えてから内覧もできます！！\nお申込みはいかがでしょうか😌！！",
      "YUMAさんお世話になっております！！\nブランドール新大阪PARKレジデンス〇〇号室管理会社に確認しましたところ\n7月20日退去予定の為\n最短で8月中旬にご入居出来る予定となります！！\nYUMAさん良ければ先にお申込みでお部屋を抑えてからご内覧もできます😊！！\nよろしければお申し込みしお部屋抑えるのは如何でしょうか！！"
    ],
    "counts": {
      "owner": 4,
      "all": 5,
      "misPressStaff": 0,
      "misPressOwner": 1
    },
    "needsOwnerGold": false,
    "kb": [
      "3b053f2f",
      "48c1ba30",
      "b2bcbbe4"
    ],
    "handExemplars": [
      "ご入居日ですが最短確認しましたところ室内の清掃状況によるとの回答となります！！\n室内の状況が一般的な汚れの場合ですとクリーニング業者の手配も時間あわせて長くて3週間程を見ていただきたいとのことです！！\n出来るだけ早くご入居間に合いますよう契約書作成等の準備は弊社と管理会社協力して尽力させて頂きます！！\nYUMAさんご満足頂けるご入居頂けますよう最善を尽くさせて頂きます！！\n\n何卒よろしくお願い致します！！",
      "YUMAさんお世話になっております！！\nサンライトあべの〇〇号室ですが、管理会社が変更となり確認しましたところお子様のご入居可能との事です！！\n連帯保証人が必須となりますので、連帯保証人様をつける事が出来ましたら審査可能となります！！\nよろしければ一度ご内覧如何でしょうか😊！！",
      "YUMAさんお世話になっております！！\nご入金は審査通過後\nご入居日のおおよそ1週間前程にご入金頂く流れとなります！！\n\nまたフリーレントについて確認しましたところ初期費用に当たることができますので、初期費用かなり抑える事ができ\n29,000円と別途お支払いの火災保険費用でご入居ができます！！\n※ご入居日によって日割家賃が発生致します。\n\n初期費用面もかなり費用を抑えられます😊！！"
    ],
    "ownerHand": 6
  },
  "property_check_result/mgmt_initial_cost": {
    "key": "property_check_result/mgmt_initial_cost",
    "purpose": "送る情報: 管理会社・代表・オーナーとの初期費用の交渉の結果（礼金・消臭代を外せるか 等）／使う時: 管理会社に初期費用の**交渉**（礼金・消臭代を外せるか等）をした結果。費用を知りたいだけの依頼は見積書送る",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 4,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": [
      "2845c395",
      "76212115",
      "7faf32d3"
    ],
    "handExemplars": [
      "お待たせ致しました！！\n\nセレニテ難波ミラク参番館〇〇号室・エスリード難波ザ・プレミア〇〇号室、2件とも最大限割引しました初期費用の御見積書となります！！\n\nどちらのお部屋と敷金礼金なしのため、初期費用をかなり抑えてご入居頂けます😊！！",
      "YUMAさんお待たせ致しました！！\n\nS-RESIDENCE江坂Eminence 〇〇〇\nかなりオススメ出来るお部屋となります！！\n敷金礼金なし、更に弊社割引させて頂き初期費用をかなり抑えてご入居頂けます！！\n\nYUMAさん、お気に召されましたら、オンライン内見や、室内撮影も行わせていただきます！！\nお手隙の際にご査収ください😌！！",
      "YUMAさんお世話になっております！！\n\nシャンヴェルジェ豊中Ⅲ〇〇号室ですが\n貸主様側に交渉しましたところ\n今月内のお申込で初期費用を更に減額する事が可能となりました！！\nそこから弊社最大限割引させて頂きました御見積金額となります！！\nかなりの好条件となります！！\n確認させて頂きましたところ、現在募集が出ているお部屋で、初期費用を抑えられるかつフリーレントのお部屋で、YUMAさんのご希望のご条件に合ったお部屋、こちらのシャンヴェルジェ豊中Ⅲのみとなります！！\nお手隙の際にご査収ください😌！！"
    ],
    "ownerHand": 3
  },
  "property_check_result/mgmt_proxy": {
    "key": "property_check_result/mgmt_proxy",
    "purpose": "送る情報: 代理契約の可否（管理会社の回答）／使う時: 代理契約の可否（可能／不可）",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": [],
    "handExemplars": [
      "アーバンフラッツ心斎橋に代理契約可能か確認させて頂きましたところ\n代理契約可能となります😊！！",
      "お待たせ致しました！！\nS-RESIDENCE難波大国町Deux\nS-RESIDENCE難波Brillerともに\n代理契約可能となります！！\n\nよろしければ一度お部屋ご内覧如何でしょうか😊！！\nご都合よろしいお日にちにお部屋ご案内させて頂きます！！"
    ],
    "ownerHand": 2
  },
  "property_check_result/mgmt_lifeline": {
    "key": "property_check_result/mgmt_lifeline",
    "purpose": "送る情報: ライフラインの指定・連絡先（管理会社の回答）／使う時: ライフライン（電気・ガス・水道）の指定の有無と連絡先を管理会社に確認した結果。お客様に聞かれたら先に「ライフラインのお手続きにつきましては別途ご案内させて頂きます」と約束→答えをここから（2026-10-18 竹内さん 10/18）",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "property_check_result/mgmt_two_person": {
    "key": "property_check_result/mgmt_two_person",
    "purpose": "送る情報: 二人入居の可否（管理会社の回答・2026-10-18）／使う時: 二人入居の可否（可能／不可）。お客様に聞かれたら先に「物件ごとに違うので管理会社に確認させて頂きます」と約束→答えをここから（2026-10-18 竹内さん 10/16）",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "property_check_result/mgmt_occupant": {
    "key": "property_check_result/mgmt_occupant",
    "purpose": "送る情報: 管理会社に確認したお子様のご入居の可否・年齢などの条件／使う時: 「子ども不可ですか」「小学生でも入居できますか」に管理会社に確認すると約束した後",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "property_check_result/mgmt_room_hold": {
    "key": "property_check_result/mgmt_room_hold",
    "purpose": "送る情報: 管理会社・代表・オーナーに確認して分かった結果（募集中か・募集終了・別の部屋・入居可能日・設備・費用の交渉の結果 等）／使う時: 申込でお部屋を押さえられるか管理会社に確認した結果（申込可能／申込不可＋理由）",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "property_check_result/mgmt_floor_color": {
    "key": "property_check_result/mgmt_floor_color",
    "purpose": "送る情報: 管理会社・代表・オーナーに確認して分かった結果（募集中か・募集終了・別の部屋・入居可能日・設備・費用の交渉の結果 等）／使う時: お部屋の床の色を管理会社・資料で確かめた結果（色・階ごとの違い）",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "property_check_result/mgmt_guarantor": {
    "key": "property_check_result/mgmt_guarantor",
    "purpose": "送る情報: 管理会社に聞いた保証会社・保証人・審査の条件／使う時: 募集中と分かっているお部屋の保証会社・保証人・審査の条件",
    "writeContains": [
      "保証会社（100%）",
      "審査（100%）"
    ],
    "structure": {
      "uke": 33,
      "amount": 0,
      "promise": 0,
      "appeal": 33,
      "close": 0
    },
    "nextStep": [
      "AIX 申込へ！（33%）",
      "AIX 物件ピックアップした（33%）",
      "返事なし（2日）（33%）"
    ],
    "before": [
      "お礼・了承（33%）",
      "申込・審査（33%）",
      "なし（33%）"
    ],
    "exemplars": [
      "YUMAさんSUN生A号棟の保証会社確認しましたところ全保連・日本セーフティとなります！！\n日本セーフティ独立系の為審査基準緩い保証会社となります！！",
      "アベニュー西長居〇〇号室の\n保証会社が全保連となりLICC系の保証となります！！\nLICC系保証会社となり、独立系の保証会社に比べると審査基準は上がりますが、信用情報を重視した審査基準とはなりませんので審査通過する可能性十分に御座います！！\n保証会社の審査が通過後オーナー審査に移行するまではキャンセル料かかりませんので、お気に召されましたら一度審査かけさせて頂くこと可能となります！！",
      "お待たせ致しました！！\nヴィラ汐町・オーラコート杭瀬の\n保証会社が日本セーフティと独立系の保証会社となります！！\n独立系保証会社の為審査基準緩く、審査通過する可能性十分に御座います！！\n\nよろしければ一度お申込みし審査かけてみるのは如何でしょうか😌！！"
    ],
    "counts": {
      "owner": 3,
      "all": 3,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": false,
    "kb": [],
    "handExemplars": [
      "YUMAさんお待たせいたしました！！\nサンシエ南巽 〇〇号室最大限割引しました初期費用の御見積書となります！！\n保証会社独立系保証会社の為審査基準が緩い保証会社となりますので審査通過する可能性十分にございます！！\nお気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます😊！！\nお手隙の際にご査収ください😌！！",
      "お待たせ致しました！！\n・ジーメゾン石津町東プリシェ\n・フジパレス瓜破Ⅱ番館\nそれぞれの御見積書となります😊！！\n\nジーメゾン石津町東プリシェ〇〇号室は空室ですので審査通過しましたらご入居出来るお部屋となります！！\n保証会社もエイト賃貸保証と独立系の保証会社ですので審査基準が緩く審査通過する可能性御座います！！\n\nYUMAさんよろしければ一度審査かけてみるのは如何でしょうか😌！！",
      "YUMAさんお世話になっております。\nクイーンズハイツ名倉ですが審査結果が管理会社から連絡はいり、審査否決となってしまいました。\n独立系保証会社の審査で審査継続不能との事です。"
    ],
    "ownerHand": 3
  },
  "property_check_result/mgmt_screening": {
    "key": "property_check_result/mgmt_screening",
    "purpose": "送る情報: 管理会社・保証会社に確認した審査の見込みと必要書類／使う時: 事情（名義・保証人なし・職業・国籍）の審査の相談に確認を約束した後",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": [
      "84519320"
    ],
    "handExemplars": [
      "確認しましたところ現在まだ審査中となります！！\n審査状況進捗あり次第ご連絡させて頂きます！！",
      "お待たせ致しました！！\n最大限割引しました初期費用の御見積書となります！！\n夜職の方でも審査通りますようサポートさせて頂きます😊！！\nお仕事面をご用意させて頂く審査面の費用もこちらの御見積書込の金額となります！！"
    ],
    "ownerHand": 2
  },
  "property_check_result/mgmt_application_status": {
    "key": "property_check_result/mgmt_application_status",
    "purpose": "送る情報: 管理会社に確認したほかの方の申込の有無・何番手・1番手の審査の状況／使う時: 「何人待ち」「申込入ってますか」を管理会社に確認した結果（何番手・繰り上がり・申込への誘導）",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": [
      "d08bc127",
      "ec545624"
    ],
    "handExemplars": [
      "はい😊！！\nお申込みでお部屋を抑えられるのは、お送りさせて頂いた1LDKの〇〇号室となります！！\nそれ以外のお部屋はお申込みがはいっており２番手以降でのお申込みとなります！\n〇〇号室もお申込みが入ってしまう可能性が十分に御座います！！\nご検討いただきますと幸いです！！",
      "新大阪中央ハイツですが1番手お申込みが入り、2番手以降でのお申込となります！\nお申込みはいっておりますが、明日ご内覧可能となります！！",
      "13階のお部屋現在1人審査中となります！\nその為2番手でのお申込となり、1番手の方が審査否決となった場合YUMAさんが1番手に審査繰り上がる形となります！！\nよろしければ2番手でお申込を行い、1番手への審査繰り上がりを待ちながら並行して物件をお探しさせて頂くのは如何でしょうか！！"
    ],
    "ownerHand": 10
  },
  "property_check_result/mgmt_company": {
    "key": "property_check_result/mgmt_company",
    "purpose": "送る情報: 資料・管理会社で確かめた管理会社の名前・連絡先／使う時: 管理会社そのもの（名前・どこ・連絡先）を聞かれた。資料・管理会社で確かめた名前を送る（2026-09-30 竹内「管理会社の名前は『確認した』から送る」）",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "property_check_result/mgmt_parking": {
    "key": "property_check_result/mgmt_parking",
    "purpose": "送る情報: 管理会社に聞いた駐車場の有無・料金・空き／使う時: 物件の駐車場・バイク置き場の有無・料金・空き（中で駐車場／バイク置き場を選ぶ）",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 3,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": [
      "95d3831d"
    ],
    "handExemplars": [
      "お世話になっております。\n駐輪場ですがご入居後でのご契約大丈夫との事です😊！！",
      "現在駐輪場途中申請可能か管理会社確認中となります。\nこちら管理会社から連絡があり次第ご連絡させて頂きます！！\n何卒よろしくお願い致します。"
    ],
    "ownerHand": 2
  },
  "property_check_result/mgmt_pet": {
    "key": "property_check_result/mgmt_pet",
    "purpose": "送る情報: 管理会社に聞いたペットの可否・条件／使う時: ペット可否・条件",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 1,
      "all": 1,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": [
      "408cf7bb"
    ],
    "handExemplars": [
      "はい！！\n鳴き声が近隣の住民の方とトラブルになる可能性があるとの事でペット飼育出来ないとのことでした。\nペット2匹可のお部屋を中心に、布施〜八戸の里あたりで改めてピックアップしてお送りさせて頂きます！！",
      "お待たせ致しました！！\nこちら最大限割引しました初期費用の御見積書となります！！\nペット飼育時別途敷金1ヶ月分必要となります！！\nお手隙の際にご査収ください😌！！",
      "管理会社担当と確認させて頂きました！！\n体重10キロ程のコーギー飼育可能との事です！！\nこちらどちらも物件を管理している管理会社が同じとなりますので、お申し込みさせて頂く場合どちらか1物件となります！"
    ],
    "ownerHand": 3
  },
  "property_check_result/mgmt_equipment": {
    "key": "property_check_result/mgmt_equipment",
    "purpose": "送る情報: 管理会社に聞いた設備の有無／使う時: 設備の有無（エアコン・洗濯機置場 等）",
    "writeContains": [
      "設備（100%）"
    ],
    "structure": {
      "uke": 0,
      "amount": 0,
      "promise": 75,
      "appeal": 0,
      "close": 25
    },
    "nextStep": [
      "AIX 申込へ！（50%）",
      "お客様: お礼・了承（25%）",
      "AIX 物件ピックアップした（25%）"
    ],
    "before": [
      "お礼・了承（25%）",
      "物件の共有（25%）",
      "その他（25%）"
    ],
    "exemplars": [
      "サンメゾンの設備状況につきまして管理会社へ確認させて頂きました！！\nリフォーム業者が16日まで夏季休暇となっており、壁紙・バスルーム・エアコン設置場所・和室の洋室変更・サッシの詳細につきましては17日以降に正確な内容が分かるとのことです！！サンメゾンの状況につきまして17日に再度催促させて頂き、改めて確認しご連絡させて頂きます！！",
      "YUMAさんお世話になっております！！\n昨日はお時間頂きありがとうございました！！\n\nサンメゾンの設備状況につきまして管理会社担当者へ確認させて頂きました！！\nエアコン・温水洗浄便座・インターフォンが新しく新設されます！！\nYUMAさんお気に召されましたらお申込みしお部屋抑えさせて頂きます！！",
      "YUMAさんお世話になっております！！\nセレコート平野 〇〇号室の設備状況につきまして管理会社へ確認させて頂きました！！\nエアコンは現状設置されていないお部屋となります！！\n\nYUMAさんのご条件に合ったお部屋募集出次第お送りさせてます！！\n何卒よろしくお願い致します！！"
    ],
    "counts": {
      "owner": 4,
      "all": 7,
      "misPressStaff": 0,
      "misPressOwner": 3
    },
    "needsOwnerGold": false,
    "kb": [
      "7aef7138"
    ]
  },
  "property_check_result/mgmt_contract_terms": {
    "key": "property_check_result/mgmt_contract_terms",
    "purpose": "送る情報: 管理会社に確認した短期解約の違約金・クリーニング代・フリーレント（物件ごと）／使う時: 短期解約の違約金・クリーニング代・フリーレントを管理会社に確認した結果（物件ごと）",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 3,
      "misPressStaff": 0,
      "misPressOwner": 3
    },
    "needsOwnerGold": true,
    "kb": [],
    "handExemplars": [
      "YUMAさんお待たせ致しました！！\n3件の初期費用の御見積と確認事項の確認をさせて頂きました！！\n\n家賃やフリーレントは交渉出来ないとの事でしたが弊社にて初期費用面最大限割引させて頂きました！！\n御見積同封させて頂いております😊！！\nお手隙の際にご査収ください😌！！",
      "YUMAさんお世話になっております！！\n管理会社に交渉させて頂きましたがこちらクリーニング費用必須となります。\nクリーニング費用に関しましてはご入居の際、または退去時に必ず必要となりますが出来る限りの交渉はさせて頂きます。\nYUMAさん出来る限りご満足頂くご入居が出来ますよう最善のサポートをさせて頂きます！！",
      "YUMAさんお待たせ致しました！！\nお送り頂きました5物件の最大限割引しました初期費用の御見積書となります😊！！\nスプランディッド梅田WEST〇〇号室はフリーレントのキャンペーン中となり、今月中のお申込みでご入居後1ヶ月の家賃が免除となります！！\n\nYUMAさんお気に召されたお部屋全てご都合よろしいお日にちにご案内させて頂きます！！\nお気軽にお申し付けください😌！！"
    ],
    "ownerHand": 4
  },
  "property_check_result/mgmt_rent_negotiation": {
    "key": "property_check_result/mgmt_rent_negotiation",
    "purpose": "送る情報: 家賃の値下げを交渉した結果／使う時: 頼まれて家賃の値下げを交渉した結果（下がった／下がらなかった）",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "property_check_result/mgmt_surroundings": {
    "key": "property_check_result/mgmt_surroundings",
    "purpose": "送る情報: 現地で見た・管理会社に聞いた日当たり・音・周辺の様子／使う時: 日当たり・音・周辺の様子を現地で見た／管理会社に聞いた結果",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": [],
    "handExemplars": [
      "YUMAさん、はじめまして😊！！この度ご連絡頂きありがとうございます！！お部屋探しを担当させて頂きます鈴木と申します！！\n\n都島駅・桜ノ宮駅周辺全域から家賃7万円〜10万円以内・1LDKまたは2LDKのYUMAさんにオススメできるお部屋をピックアップしてお送りさせて頂きます！！\n\n騒音にお悩みとのことですので、防音性の高いRC造のお部屋を中心に、初期費用も最大限割引させて頂きYUMAさんのお引越しにかかる費用を出来る限り抑えさせて頂きます😌！！\n\nYUMAさんがご満足頂くお部屋が見つかるまでお部屋探し全力でサポ…"
    ],
    "ownerHand": 1
  },
  "property_check_result/nearby_parking": {
    "key": "property_check_result/nearby_parking",
    "purpose": "送る情報: 近隣の月極駐車場（名前・距離・料金・空き）／使う時: 近くの月極駐車場（名前・距離・料金・空き）",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "property_check_result/owner_other": {
    "key": "property_check_result/owner_other",
    "purpose": "送る情報: オーナーに確認した内容と結果／使う時: オーナーに確認した内容と結果",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 1,
      "all": 1,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "property_check_result/room_vacancies": {
    "key": "property_check_result/room_vacancies",
    "purpose": "送る情報: 募集一覧で見た建物の募集中の号室・間取り・家賃／使う時: 建物の何部屋・どの号室が空いているかを聞かれた",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": [
      "398b9781"
    ]
  },
  "property_send/normal": {
    "key": "property_send/normal",
    "purpose": "送る情報: スタッフが検索して選んだ物件（資料）／使う時: まだ物件を送っていないお客様に初めて送る（初回まとめ）",
    "writeContains": [
      "物件の束（99%）",
      "1件の推し（71%）"
    ],
    "structure": {
      "uke": 11,
      "amount": 38,
      "promise": 27,
      "appeal": 71,
      "close": 0
    },
    "nextStep": [
      "AIX 物件オススメ（1件特にオススメ）（82%）"
    ],
    "before": [
      "お礼・了承（52%）"
    ],
    "exemplars": [
      "YUMAさん桜川・大国町・南船場・島之内・本町周辺全域から、家賃8万円以内・1K・2階以上でYUMAさんにオススメできるお部屋ピックアップさせて頂きました😊！！\n\nお気に召されたお部屋ご都合よろしいお日にちにご案内させて頂きます！！\nお手隙の際にご査収ください😌！！",
      "YUMA様夜分遅くに失礼致します！！\n\n南森町・北浜・肥後橋・福島・北新地のエリア全域から家賃8万円以内でオススメできるお部屋ピックアップさせて頂きました😊！！\n\nお気に召されたお部屋ご都合よろしいお日にちにご案内させて頂きます！！\nお手隙の際にご査収ください😌！！",
      "YUMAさん夜分遅くに失礼致します！！\n桜川・難波・四ツ橋周辺全域からYUMAさんにオススメできるオートロック付きの1LDKのお部屋ピックアップさせて頂きました😊！！\n\nお気に召されたお部屋ご都合よろしいお日にちにご案内させて頂きます！！\nお手隙の際にご査収ください😌！！"
    ],
    "counts": {
      "owner": 79,
      "all": 283,
      "misPressStaff": 8,
      "misPressOwner": 1
    },
    "needsOwnerGold": false,
    "kb": [],
    "handExemplars": [
      "こちらのお部屋如何でしょうか😊！！\n\nカウンターキッチンでペット飼育可能・2人入居可能の1LDKで、リビング10.5帖・40.52㎡とゆとりある広さとなり、家賃管理費込71,100円で、YUMAさんにかなりオススメ出来るお部屋となります！！\n\nYUMAさんご希望のご条件に近いお部屋でカウンターキッチン付のお部屋はこちらのお部屋1部屋となります！！\nお気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます！！\nお手隙の際にご査収ください😌！！",
      "べニール南堀江募集されているお部屋はこちらの2部屋となります！！\n白基調のお部屋ではなく木目基調のお部屋となります！！",
      "こちらのお部屋かなりオススメできます！！\n41㎡とお部屋広くリビング12帖、カウンターキッチン付で開放感抜群の間取りとなります！！\nYUMAさんに理想の間取りとなります！！\nこちら1部屋のみ募集となりますのでお気に召されましたらお申込しお部屋抑えさせて頂きます😌！！\nお気軽にお申し付けください！！"
    ],
    "ownerHand": 24
  },
  "property_send/new_arrival": {
    "key": "property_send/new_arrival",
    "purpose": "送る情報: スタッフが検索して選んだ物件（資料）／使う時: 前に送った後の新着（追客・他の物件も見たい）",
    "writeContains": [
      "物件の束（95%）",
      "1件の推し（76%）"
    ],
    "structure": {
      "uke": 14,
      "amount": 26,
      "promise": 33,
      "appeal": 76,
      "close": 0
    },
    "nextStep": [
      "AIX 物件オススメ（1件特にオススメ）（67%）"
    ],
    "before": [
      "お礼・了承（38%）"
    ],
    "exemplars": [
      "YUMAさん夜分遅くに失礼致します！！\n\n家賃7万円以内に絞らせて頂き、大国町・本町・堺筋本町エリア全域から1DKでYUMAさんにオススメできるお部屋ピックアップさせて頂きました！！\n\n現在募集されているのはこちら2部屋となります！\nお手隙の際にご査収ください😌！！",
      "YUMAさん桜川・西長堀周辺全域から家賃10万円以内・バス・トイレ別の1LDKのお部屋で、YUMAさんにオススメできる新着のお部屋ピックアップさせて頂きました😊！！\nYUMAさんお気に召されたお部屋全てご案内させて頂きます！！\nお手隙の際にご査収ください😌！！",
      "エアコン付きのお部屋でYUMAさんにオススメ出来るご条件のお部屋を新着物件含めてお送りさせて頂きました！！\nお手隙の際にご査収ください😌！！"
    ],
    "counts": {
      "owner": 42,
      "all": 341,
      "misPressStaff": 14,
      "misPressOwner": 9
    },
    "needsOwnerGold": false,
    "kb": [],
    "handExemplars": [
      "YUMAさんお世話になっております！！\n長居駅から徒歩24分と距離は離れてしまいますが、かなりご条件に合ったお部屋が1件募集にでました！！\n近隣（徒歩2分）に月極駐車場御座います！！\nお気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます！！\n\nYUMAさんお手隙の際にご査収ください😌！！"
    ],
    "ownerHand": 1
  },
  "property_send/widen": {
    "key": "property_send/widen",
    "purpose": "送る情報: スタッフが検索して選んだ物件（資料）／使う時: 希望どおりが無く条件を広げて探した・お客様が条件を広げた",
    "writeContains": [
      "物件の束（94%）"
    ],
    "structure": {
      "uke": 17,
      "amount": 22,
      "promise": 17,
      "appeal": 28,
      "close": 0
    },
    "nextStep": [
      "AIX 物件オススメ（1件特にオススメ）（61%）",
      "AIX 見積書送る（22%）"
    ],
    "before": [
      "お礼・了承（39%）",
      "条件（22%）"
    ],
    "exemplars": [
      "お世話になっております！！\n\n心斎橋付近全域からタワーマンションのお部屋でご条件に近いお部屋全てピックアップさせて頂きました！！\nお気に召されたお部屋ご都合よろしいお日にちにご案内させて頂きます！！\nお手隙の際にご査収ください😌！！",
      "左側エリア全域から、現在募集中のお部屋\n全て確認させて頂きましたところ白基調のお部屋でYUMAさんご条件に近いお部屋御座いまんでした。\n白基調ではないですが、ご条件に近いお部屋ピックアップさせて頂きました！！\nお手隙の際にご査収ください😌！！",
      "お世話になっております！！\n\n中央区・浪速区全域から家賃のご上限を上げたご条件で、YUMAさんにオススメできるお部屋ピックアップさせて頂きました！！\n\nお手隙の際にご査収ください😌！！"
    ],
    "counts": {
      "owner": 18,
      "all": 75,
      "misPressStaff": 5,
      "misPressOwner": 1
    },
    "needsOwnerGold": false,
    "kb": []
  },
  "property_send/alternative": {
    "key": "property_send/alternative",
    "purpose": "送る情報: スタッフが検索して選んだ物件（資料）／使う時: 気に入った物件が募集終了・紹介不可の代わり（物件確認した→物件なかった の後）",
    "writeContains": [
      "物件の束（100%）",
      "1件の推し（67%）"
    ],
    "structure": {
      "uke": 33,
      "amount": 0,
      "promise": 0,
      "appeal": 100,
      "close": 0
    },
    "nextStep": [
      "AIX 物件オススメ（1件特にオススメ）（67%）",
      "AIX 物件確認した（募集状況）／確認した（条件・交渉）（33%）"
    ],
    "before": [
      "その他（33%）",
      "お礼・了承（33%）",
      "物件の共有（33%）"
    ],
    "exemplars": [
      "YUMAさんお送り頂きました物件の類似条件のお部屋でYUMAさんにオススメできるお部屋ピックアップさせて頂きました！！\n\nお手隙の際にご査収ください😌！！",
      "動物園前・天王寺・長居・昭和町・西田辺周辺全域からペット猫OKのご条件で、YUMAさんにオススメできるお部屋ピックアップさせて頂きました！！\n※ラシュレエグゼ天王寺のみ洗面所とトイレが同じアメリカンセパレートの間取りとなります！\n\nお手隙の際にご査収ください😌！！",
      "お世話になっております！！\n\nこちら2部屋如何でしょうか😊！！\n・2面鏡独立洗面台・ベランダ前に遮るものがなく日当たり・開放感のあるご条件に合った代替のお部屋をピックアップさせて頂きました！！\n2部屋とも敷金礼金0円の為初期費用を抑える事が出来ます！！\n\nお手隙の際にご査収ください😌！！\n\n※ラクラス本町東は7月末退去予定のお部屋となります。"
    ],
    "counts": {
      "owner": 3,
      "all": 5,
      "misPressStaff": 0,
      "misPressOwner": 2
    },
    "needsOwnerGold": false,
    "kb": []
  },
  "property_recommendation/新規ピックアップ": {
    "key": "property_recommendation/新規ピックアップ",
    "purpose": "送る情報: スタッフが選んだ1件（資料の画像）とその推しどころ／使う時: まだ物件を送っていない（初回の）お客様に1件だけ勧める（竹内さん 4%）",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 1,
      "all": 34,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": [],
    "handExemplars": [
      "🌟お申込み後の流れとなります！！\n\n①【物件名】\nお申込み後、保証会社の審査に移ります。\n（審査期間3日〜1週間）\n※ご本人確認としまして保証会社からお電話が入る可能性が御座います。\n\n②【物件名】\n保証会社審査通過後、オーナーによる最終審査に移ります。\n※こちらでご入居日の最終確認をさせて頂きます。\n\n③【物件名】\nオーナー審査通過後、ご契約のお手続きに移ります。\nご契約の流れに関しまして改めてご連絡させて頂きます。\n\n④【物件名】\nご契約のお手続き完了後、ご入居日に鍵をお渡しさせて頂きます。\n\nこちらでご契約…",
      "（住所の行）\n\n（オススメポイント）\n・家賃100,000円・管理費なし\n・間取り：2DK（DK7.5帖、洋室4.5帖・和室6帖）\n・中型犬飼育可能\n・環状線「弁天町」徒歩9分・中央線「弁天町」徒歩8分\n・室内洗濯機置場・エアコン付き",
      "🌟グランバシフィック桜川WEST 〇〇号室\n\n（オススメポイント）\n・家賃69,000円・共益費7,000円（合計76,000円）\n・洋室7.2帖\n・大正駅徒歩5分\n・敷金礼金なしのため初期費用をかなり抑えてご入居頂けます！！\n・2020年3月築で築年数浅く室内綺麗なお部屋です！！\n・オートロック・宅配BOX・独立洗面台・温水洗浄便座・TVモニターホン\n・室内洗濯機置場あり\n\n🌟最大限割引しました初期費用の御見積書同封させて頂きました！"
    ],
    "ownerHand": 15
  },
  "property_recommendation/新着1件": {
    "key": "property_recommendation/新着1件",
    "purpose": "送る情報: スタッフが選んだ1件（資料の画像）とその推しどころ／使う時: 前に物件を送った後に新しく募集に出た1件を勧める（追客・束から1時間超・竹内さん 60%）",
    "writeContains": [
      "1件の推し（98%）",
      "設備（93%）",
      "金額（90%）",
      "号室・部屋数（88%）"
    ],
    "structure": {
      "uke": 0,
      "amount": 90,
      "promise": 0,
      "appeal": 100,
      "close": 0
    },
    "nextStep": [
      "AIX 物件確認した（募集状況）／確認した（条件・交渉）（33%）",
      "返事なし（2日）（20%）"
    ],
    "before": [
      "お礼・了承（30%）",
      "なし（30%）"
    ],
    "exemplars": [
      "🌟スプランディッド難波SOUTH 〇〇号室\n\n（オススメポイント）\n家賃72,000円・管理費8,000円（合計80,000円）\n敷金礼金なしのため初期費用をかなり抑えてご入居頂けます！！\n御堂筋線「大国町」徒歩3分\n洋室の1K・専有面積23.78㎡\n2021年12月築で築年数浅いお部屋です！！\nインターネット（Wi-Fi）無料\n\n🌟最大限割引しました初期費用の御見積書同封させて頂きました！",
      "🌟ディナスティ清水谷 〇〇〇\n\n1件新着でYUMAさんにかなりオススメ出来るお部屋が募集に出ました！！\n\n（オススメポイント）\n・家賃48,000円・管理費7,000円（合計55,000円）\n・間取り：1K（専有面積18.06㎡）\n（住所の行）\n・敷金礼金なしのため初期費用をかなり抑えてご入居頂けます！！\n・室内洗濯機置き場完備\n・オートロック・集合ポスト・専用ゴミ置き場あり\n・エアコン完備\n\n🌟最大限割引しました初期費用の御見積書同封させて頂きました！",
      "🌟メビウス難波WESTレジデンス 〇〇〇\n\n1件新着でYUMAさんにかなりオススメ出来るお部屋が募集に出ました！！\n\n（オススメポイント）\n・家賃62,000円・管理費8,000円（合計70,000円）\n・1DK（DK4.5帖・洋室4.0帖／21.71㎡）\n・敷金礼金なしのため初期費用をかなり抑えてご入居頂けます！！\n・バストイレ別・トイレ個室のセパレートタイプ\n・2口コンロ・都市ガスでガスコンロ調理可能\n・独立洗面台（洗面所独立・洗髪洗面化粧台）\n・クローゼット付き\n・角部屋\n・インターネット完備・オートロック…"
    ],
    "counts": {
      "owner": 40,
      "all": 271,
      "misPressStaff": 22,
      "misPressOwner": 1
    },
    "needsOwnerGold": false,
    "kb": [],
    "handExemplars": [
      "YUMAさんにオススメ出来るお部屋が募集に出ました！！\n礼金0円キャンペーン中となり、初期費用面もかなり抑える事が出来ます！！\nお気に召されましたらお部屋ご案内させて頂きます😌！！\nお気軽にお申し付けください！！",
      "🌟新着で1件YUMAさんにオススメ出来るお部屋が募集に出ました！！\n\n江坂駅エリアでフルリノベーション済みのお部屋で、リビング11帖・洋室6帖・洋室6帖の2LDK・約60.24㎡とご希望の2LDK・50㎡以上にしっかり収まる広さとなっております！！南向き・角部屋で採光・通風も良好です。\n\n家賃110,000円・共益費10,000円の合計120,000円で、ご希望の14万円以内にも余裕を持って収まっております。\n\n無料インターネット（Wi-Fi・1Gbps対応）導入物件のため、毎月の通信費も抑えてお過ごし頂けます\ud83d…",
      "🌟YUMAさんオススメのお部屋が新着で募集に出ました！！\n初期費用につきまして管理会社営業時間外ですので、分かる範囲で御見積書作成させて頂いております！！\n※鍵交換費用等別途必要となる可能性御座います！\n正確な費用分かりましたら再度見積書お送りさせて頂きます！！\n\n1部屋のみ募集となりますので、お気に召されましたらお申込しお部屋抑えさせて頂きます！！"
    ],
    "ownerHand": 9
  },
  "property_recommendation/継続ピックアップ": {
    "key": "property_recommendation/継続ピックアップ",
    "purpose": "送る情報: スタッフが選んだ1件（資料の画像）とその推しどころ／使う時: AIX【物件ピックアップした】で複数件送った直後（1時間以内）に、続けてその中から1件を推す（竹内さん 23%・「お送りさせて頂きましたお部屋の中でも」）",
    "writeContains": [
      "金額（100%）",
      "1件の推し（100%）",
      "設備（100%）",
      "号室・部屋数（100%）"
    ],
    "structure": {
      "uke": 0,
      "amount": 100,
      "promise": 0,
      "appeal": 100,
      "close": 0
    },
    "nextStep": [
      "AIX 物件ピックアップした（40%）",
      "AIX 内覧日調整（内覧へ！）（20%）",
      "AIX 申込へ！（20%）"
    ],
    "before": [
      "お礼・了承（60%）",
      "条件（20%）",
      "物件の質問（20%）"
    ],
    "exemplars": [
      "🌟ディナスティ清水谷III 〇〇号室\n\n（オススメポイント）\n・家賃49,000円・管理費5,000円（合計54,000円）\n・間取り：1K（洋室6.3帖）・専有面積18.75㎡\n（住所の行）\n・敷金礼金なしのため初期費用をかなり抑えてご入居頂けます！！\n・オートロック・宅配ボックス完備\n・エアコン付き\n\n🌟最大限割引しました初期費用の御見積書同封させて頂きました！",
      "🌟グロースハイツ新石切4 〇〇号室\n\nご希望のご条件に最も近く一番オススメできるご条件のお部屋となります！！\n（オススメポイント）\n・家賃81,000円・管理費9,000円（合計90,000円）\n・間取り：2LDK（リビング16.5帖、洋室5.8帖・和室4.5帖）専有面積59.3㎡\n・近鉄けいはんな線「新石切」徒歩11分・近鉄奈良線「石切」徒歩14分\n・2018年11月築で築年数浅く、室内が綺麗なお部屋です！！\n・ペット飼育可能（犬・猫）\n・独立洗面台・カウンターキッチン・3口ガスコンロ・浴室乾燥機付き\n・角部屋…",
      "🌟リンクハウス南堀江 〇〇号室\n\n（オススメポイント）\n・家賃113,000円・管理費10,000円（合計123,000円）\n・間取り：1LDK（リビング8帖、洋室4帖）\n・敷金礼金0円　\n・長堀鶴見線「西長堀」徒歩4分、千日前線「桜川」徒歩7分\n・2021年3月築（築5年）で築年数浅く\n・角部屋・オートロック・宅配ボックスで安心の設備\n\n🌟最大限割引しました初期費用の御見積書同封させて頂きました！\n※こちらクリーニング費用入居時支払いの物件となります。"
    ],
    "counts": {
      "owner": 5,
      "all": 8,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": false,
    "kb": [],
    "handExemplars": [
      "🌟YMK NAMBA\nお送りさせて頂いたお部屋の中でも\n30.77㎡とお部屋かなり広いです！！\n敷金礼金0円の為初期費用面も抑える事が出来、オススメのご条件のお部屋となります！！"
    ],
    "ownerHand": 1
  },
  "property_recommendation/条件広げピックアップ": {
    "key": "property_recommendation/条件広げピックアップ",
    "purpose": "送る情報: スタッフが選んだ1件（資料の画像）とその推しどころ／使う時: 条件を広げた束（物件ピックアップした→条件を広げた）を送った直後に、その中から1件を推す（竹内さん 6%）",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 1,
      "all": 6,
      "misPressStaff": 1,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "property_recommendation/代替ピックアップ": {
    "key": "property_recommendation/代替ピックアップ",
    "purpose": "送る情報: スタッフが選んだ1件（資料の画像）とその推しどころ／使う時: 気に入った・聞いた物件が募集終了・紹介不可だった（物件確認した→物件なかった）後に代わりの1件（竹内さん 6%）",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 1,
      "all": 1,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "property_recommendation/現状伝えて1件": {
    "key": "property_recommendation/現状伝えて1件",
    "purpose": "送る情報: スタッフが選んだ1件（資料の画像）とその推しどころ／使う時: ご条件どおりの空室が無い・ご希望エリアに無い現状を1文で伝えてから、退去予定・周辺の1件を勧める（まれ）",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "estimate_sheet/single": {
    "key": "estimate_sheet/single",
    "purpose": "送る情報: 管理会社の資料から作った御見積書の金額（最大限割引）／使う時: お部屋1件の御見積書",
    "writeContains": [
      "金額（100%）",
      "入居日・退去日（100%）",
      "号室・部屋数（100%）"
    ],
    "structure": {
      "uke": 0,
      "amount": 100,
      "promise": 0,
      "appeal": 94,
      "close": 0
    },
    "nextStep": [],
    "before": [
      "費用（39%）",
      "物件の共有（30%）"
    ],
    "exemplars": [
      "【物件名】\n\n初期費用さらに\n🌟48,000円割引させて頂き\n初期費用：188,780円\n\nスモラなら一般的な不動産業者より123,978円節約出来ます！！\n\n※ご入居日によって日割家賃が発生致します。",
      "【物件名】\n\n初期費用さらに\n🌟50,000円割引させて頂き\n初期費用：111,480円\n\nスモラなら一般的な不動産業者より122,920円節約出来ます！！\n\n※ご入居日によって日割家賃が発生致します。",
      "【物件名】\n\n初期費用さらに\n🌟40,000円割引させて頂き\n初期費用：193,180円\n\nスモラなら一般的な不動産業者より106,551円節約出来ます！！\n\n※ご入居日によって日割家賃が発生致します。"
    ],
    "counts": {
      "owner": 67,
      "all": 115,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": false,
    "kb": [
      "07df680c",
      "12adf1bd",
      "205280e0"
    ],
    "handExemplars": [
      "YUMAさん、はじめまして😊！！この度ご連絡頂きありがとうございます！！お部屋探しを担当させて頂きます鈴木と申します！！\n\n福島区・西区（野田・玉川・阿波座辺り）周辺全域から家賃75000円ほどまで・1K以上・バストイレ別・独立洗面台・2階以上のお部屋をピックアップしてお送りさせて頂きます！！\n\n初期費用も最大限割引させて頂き、YUMAさんのお引越しにかかる費用を出来る限り抑えさせて頂きます！！\n\nYUMAさんがご満足頂くお部屋が見つかるまでお部屋探し全力でサポートさせて頂きます😌！！",
      "こちらお送り頂きました物件の詳細となります😊！！\n初期費用を106,900円割引させて頂き\n前家賃+2,980円でご入居できます！！\nお気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます！！",
      "🟢気になるお部屋の初期費用がスモ割最大適用【物件名】だけに✨\n\n（スモ割方法）\n①SUUMO等で気になるお部屋をスクショ\n②LINEに送るだけ📲\n初期費用を最大限割引させて頂きます！\n\nYUMAさん気になるお部屋御座いましたらお気軽にお送りください☺️💫"
    ],
    "ownerHand": 28
  },
  "estimate_sheet/multi": {
    "key": "estimate_sheet/multi",
    "purpose": "送る情報: 管理会社の資料から作った御見積書の金額（最大限割引）／使う時: 2〜3件の御見積書を一度に",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 2,
      "all": 19,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "viewing_invite/通常": {
    "key": "viewing_invite/通常",
    "purpose": "送る情報: スタッフの空いている日時（内覧の候補日）・退去予定の部屋の内覧開始日／使う時: 内覧の希望（日時なし・今見られる部屋）に候補日を出す",
    "writeContains": [
      "内覧の日時（100%）",
      "号室・部屋数（41%）"
    ],
    "structure": {
      "uke": 59,
      "amount": 0,
      "promise": 76,
      "appeal": 18,
      "close": 0
    },
    "nextStep": [
      "AIX 待ち合わせ（53%）"
    ],
    "before": [
      "内覧（35%）",
      "その他（24%）"
    ],
    "exemplars": [
      "かしこまりました！！\nil bianco 〇〇号室ご案内させて頂きます！！\n\n直近ですと\n明日 12/21(月) 15:00〜17:00\n12/22(火) 11:00〜13:00\n12/23(水) 13:00〜15:00にてご案内可能です😊！！\n\nYUMAさんご都合よろしいお日にち御座いますでしょうか😌！！",
      "かしこまりました！！\n\n来週ですと\n12/21(月) 13:00〜15:00\n12/22(火) 15:00〜17:00\n12/23(水) 13:00〜15:00にてご案内可能です！！\n\nYUMAさんご都合よろしいお日にち御座いますでしょうか😌！！",
      "YUMAさんお世話になっております！！\nかしこまりました！！\nお部屋ご案内させて頂きます😊！！\n\n直近ですと\n明日 12/18(金) 11:00〜12:00\n12/19(土) 13:00〜15:00にてご案内可能です！！\n\nYUMAさんご都合よろしいお日にち御座いますでしょうか😌！！"
    ],
    "counts": {
      "owner": 17,
      "all": 74,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": false,
    "kb": [],
    "handExemplars": [
      "YUMAさんよろしければご内覧私の方でもさせて頂きます😊！！\n土曜日15:00〜17:00ですとご内覧可能となりますがYUMAさんご都合如何でしょうか！！\nご都合よろしければご案内させて頂きますのでお気軽にお申し付けください😌！！",
      "確認させて頂きましたところ22日弊社の竹内が代理でお部屋ご案内させて頂きます😊！！\n22日13:00〜15:00の間ご案内可能です！！\nお時間ご都合如何でしょうか！！",
      "はい😊！！\n夕方のご案内は18時までとなります！！\nYUMAさんお時間ご都合如何でしょうか！！"
    ],
    "ownerHand": 11
  },
  "viewing_invite/退去予定物件": {
    "key": "viewing_invite/退去予定物件",
    "purpose": "送る情報: 管理会社に確認した退去予定の部屋の内覧開始日／使う時: 退去予定の部屋の内覧（確認の約束の後）",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 1,
      "all": 1,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": [],
    "handExemplars": [
      "よろしければ一度ご内覧如何でしょうか😊！！\n\nThe Peak Osaka Bay 〇〇号室は空室ですので、YUMAさんご都合よろしいお日にちにお部屋ご案内させて頂きます！！\n\nエスリード弁天町パークプレイスにつきましては退去予定のお部屋となりますので10月1日以降ご内覧可能です😌！！",
      "YUMAお気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます😊！！\n\n　\n・PLAISIR La Lumierepure\n空室の為ご内覧可能です！！\n\n・ALEGRIA姫島\n7月29日退去予定の為7月30日以後ご内覧可能です！！\n\n・リアライズ小路\n8月末退去予定となります！！"
    ],
    "ownerHand": 2
  },
  "viewing_invite/内覧日指定あり": {
    "key": "viewing_invite/内覧日指定あり",
    "purpose": "送る情報: スタッフの空いている日時（内覧の候補日）・退去予定の部屋の内覧開始日／使う時: お客様が初めて日時を指定した（候補日を出す前）",
    "writeContains": [
      "内覧の日時（100%）"
    ],
    "structure": {
      "uke": 47,
      "amount": 0,
      "promise": 80,
      "appeal": 40,
      "close": 0
    },
    "nextStep": [
      "AIX 待ち合わせ（60%）"
    ],
    "before": [
      "内覧（53%）"
    ],
    "exemplars": [
      "YUMAさんお世話になっております！！\n\n日曜日ご案内可能です！！\n弊社代わりの者が日曜日ご案内させて頂きます！！\n\n12/13(日) 14:00〜15:00\nにてご案内可能です！！\n\nYUMAさんご都合如何でしょうか😊！！",
      "YUMAさんお世話になっております！！\nかしこまりました！！\nコーポ加島PART1 A棟・新大阪中央ハイツご案内させて頂きます！！\n\n11/8(日) 11:30～14:00\nご案内可能です😊！！",
      "YUMAさんお世話になっております！！\n11/1(日) 17:30〜18:30\nご案内可能です！！\n\nご都合如何でしょうか！！\nお送りいただきました物件の募集状況につきましても併せて確認させていただきます！！"
    ],
    "counts": {
      "owner": 15,
      "all": 50,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": false,
    "kb": [
      "f44ca5c3"
    ],
    "handExemplars": [
      "かしこまりました😊！！\nプレサンス難波EASTモダニティ〇〇号室、明日ご案内させて頂きます！！\n\n10/28(水) 17:30〜18:30にてご案内可能です！！\n\nYUMAさんご都合如何でしょうか😌！！",
      "かしこまりました😊！！\n\n弊社直近ですと\n本日18:00〜18:30\n明日 12:00〜16:00\nご案内可能です！！\nYUMAさんご都合如何でしょうか😌！！",
      "かしこまりました！！\n本日ご内覧如何でしょうか😊！！\n17:30〜18:30お部屋ご案内出来ます！！"
    ],
    "ownerHand": 4
  },
  "viewing_invite/日程変更": {
    "key": "viewing_invite/日程変更",
    "purpose": "送る情報: スタッフの空いている日時（内覧の候補日）・退去予定の部屋の内覧開始日／使う時: 決まった内覧の日時を変える",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 6,
      "misPressStaff": 1,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "meeting_place": {
    "key": "meeting_place",
    "purpose": "送る情報: 内覧の確定（日時）と待ち合わせの場所・住所（番地まで）／使う時: 内覧の候補日を出した後、お客様が日時を選んだ・了承した",
    "writeContains": [
      "待ち合わせ（100%）",
      "内覧の日時（76%）"
    ],
    "structure": {
      "uke": 94,
      "amount": 0,
      "promise": 88,
      "appeal": 4,
      "close": 96
    },
    "nextStep": [
      "AIX 挨拶（内覧前・内覧後）（22%）"
    ],
    "before": [
      "お礼・了承（40%）",
      "物件の質問（24%）"
    ],
    "exemplars": [
      "かしこまりました😊！！\n明日13:00〜ご案内させて頂きます！！\n\n12/11 13:00にレオンコンフォート難波リオ \n現地エントランスお待ち合わせで何卒よろしくお願い致します！！\n（住所の行）",
      "かしこまりました！！\n本日14:00〜ご案内させて頂きます！！\n\n本日14:00にKSレジデンス上新庄 \n現地エントランスお待ち合わせで何卒よろしくお願い致します！！\n（住所の行）",
      "かしこまりました！！\n明日11:00ご案内させて頂きます！！\n\n11/1 11:00にロイヤルヒルI \n現地エントランスお待ち合わせで何卒よろしくお願い致します！！\n（住所の行）"
    ],
    "counts": {
      "owner": 50,
      "all": 159,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": false,
    "kb": [
      "5cb26143"
    ],
    "handExemplars": [
      "明日12:00に新大阪中央ハイツ \n現地エントランスお待ち合わせ如何でしょうか！！\n（住所の行）",
      "YUMAさんよろしければ12:00お待ち合わせ如何でしょうか😌！！\n\n15:00よりご内覧のお約束御座いますのでYUMAさんお部屋全部屋ご案内させて頂く為にも12:00〜14:00ご内覧頂ければ幸いです😊！！",
      "はい😊！！\n明日24日17:30に現地エントランスお待ち合わせ何卒よろしくお願い致します！！"
    ],
    "ownerHand": 9
  },
  "application_push/push": {
    "key": "application_push/push",
    "purpose": "送る情報: 申込の手続き（申込書の様式・必要書類の案内）／使う時: まだ決めていないお客様の申込の後押し（退去予定の先押さえ・部屋を抑えて内覧）",
    "writeContains": [
      "申込（100%）"
    ],
    "structure": {
      "uke": 0,
      "amount": 0,
      "promise": 100,
      "appeal": 0,
      "close": 33
    },
    "nextStep": [
      "返事なし（2日）（100%）"
    ],
    "before": [
      "物件の質問（33%）",
      "申込・審査（33%）",
      "なし（33%）"
    ],
    "exemplars": [
      "YUMAさんお世話になっております！！\n\n現在お申込み完了してない状態となります！！\n\nお送り頂き次第、お部屋お申込みしお部屋抑えさせて頂きます！！\nご不明点ございましたらいつでもお気軽にご連絡ください！！",
      "YUMAさんお世話になっております！！\n\n現在まだお申込完了していない状況となります！！\nご不明点等ございましたら、いつでもお気軽にご連絡ください😊！！\nお気に召されましたらお申込みさせて頂き、お部屋抑えさせて頂きますので何卒よろしくお願い致します！！",
      "YUMAさんお世話になっております！！\n周辺環境如何でしたでしょうか！！\nお気に召されましたら、いつでもお申込みでお部屋抑えさせて頂きますのでお気軽にご連絡ください！！\n他にも気になる点ございましたら何なりとお申し付けください！！"
    ],
    "counts": {
      "owner": 3,
      "all": 9,
      "misPressStaff": 0,
      "misPressOwner": 1
    },
    "needsOwnerGold": false,
    "kb": []
  },
  "application_push/confirm": {
    "key": "application_push/confirm",
    "purpose": "送る情報: 申込の手続き（申込書の様式・必要書類の案内）／使う時: お客様が申込を決めた（確定のご連絡と次の手順）",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 4,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": [
      "ab1c07e6"
    ]
  },
  "application_push/format": {
    "key": "application_push/format",
    "purpose": "送る情報: 申込の手続き（申込書の様式・必要書類の案内）／使う時: 申込を決めた後に申込書（記入フォーマット）を送る",
    "writeContains": [
      "申込フォーマット（100%）",
      "申込（100%）",
      "駐車場（100%）",
      "ペット（100%）"
    ],
    "structure": {
      "uke": 0,
      "amount": 0,
      "promise": 0,
      "appeal": 0,
      "close": 0
    },
    "nextStep": [],
    "before": [
      "申込・審査（41%）",
      "お礼・了承（34%）"
    ],
    "exemplars": [],
    "counts": {
      "owner": 29,
      "all": 108,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": false,
    "kb": [],
    "handExemplars": [],
    "ownerHand": 4
  },
  "application_push/docs_request": {
    "key": "application_push/docs_request",
    "purpose": "送る情報: 申込の手続き（申込書の様式・必要書類の案内）／使う時: 不足している書類の依頼",
    "writeContains": [
      "申込（100%）"
    ],
    "structure": {
      "uke": 0,
      "amount": 0,
      "promise": 100,
      "appeal": 0,
      "close": 33
    },
    "nextStep": [
      "お客様: 物件の共有（67%）",
      "AIX 見積書送る（33%）"
    ],
    "before": [
      "申込・審査（67%）",
      "物件の共有（33%）"
    ],
    "exemplars": [],
    "counts": {
      "owner": 3,
      "all": 3,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": false,
    "kb": [],
    "handExemplars": [
      "かしこまりました！！\nお部屋お申込みし抑えさせていただきます！！\n\nこちらのフォーマットのご入力と運転免許証またはマイナンバーカードの裏表の写真をお送り頂き次第、お申込みしお部屋抑えさせて頂きます😌！！\n何卒よろしくお願い致します！！",
      "かしこまりました！！\nこちらで審査かけさせて頂きます！！\n\n上記フォーマットのご入力と、運転免許証またはマイナンバーカードの裏表の写真をお送りください！！\n\nお送り頂き次第、〇〇号室お申込し審査かけさせて頂きます😊！！",
      "申込フォーマットをお送りさせて頂きました！！\nお手隙の際にご入力頂き、運転免許証またはマイナンバーカードの表裏の写真もお送りください😌！！\n\nお送り頂き次第、お申込みしてお部屋を抑えさせて頂きます！！\nお部屋を抑えた状態で、引き続き並行してお部屋探しさせて頂きます😊！！"
    ],
    "ownerHand": 29
  },
  "followup_revive/apply_supplement": {
    "key": "followup_revive/apply_supplement",
    "purpose": "送る情報: 定型の文・フォーム／使う時: 申込の書類・情報が届かないまま止まった",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "followup_revive/search_continue": {
    "key": "followup_revive/search_continue",
    "purpose": "送る情報: 定型の文・フォーム／使う時: 物件を送った後に返信が3日以上止まった（お部屋探しを続けているか）",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 1,
      "all": 1,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": [],
    "handExemplars": [
      "YUMAさんお世話になっております！！\nお部屋探し継続されていますでしょうか😌！！\n1件YUMAさんにオススメ出来るお部屋募集に出ましたのでお送りさせて頂きました！！\n最大限割引しました初期費用の御見積書同封させて頂いております！\nお手隙の際にご査収ください😊！！"
    ],
    "ownerHand": 1
  },
  "acknowledge_check/daihyo_initial_cost": {
    "key": "acknowledge_check/daihyo_initial_cost",
    "purpose": "送る情報: 定型の文・フォーム／使う時: 御見積書の後に「更に安くならないか」と聞かれた → 代表に初期費用の更なる割引を確認・交渉する約束（お客様あて）",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 1,
      "all": 2,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": [
      "a1435722"
    ]
  },
  "acknowledge_check/kanri_boshu": {
    "key": "acknowledge_check/kanri_boshu",
    "purpose": "送る情報: 定型の文・フォーム／使う時: （押下なし）管理会社に募集状況を確認する",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "condition_hearing/generate": {
    "key": "condition_hearing/generate",
    "purpose": "送る情報: 定型の文・フォーム／使う時: 初回でまだ物件を送っておらず、エリアと家賃の両方がそろっていない",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "condition_hearing/conv_match": {
    "key": "condition_hearing/conv_match",
    "purpose": "送る情報: 定型の文・フォーム／使う時: 初回でまだ物件を送っておらず、エリアと家賃の両方がそろっていない",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": [
      "9586ae37",
      "ff29aaf3"
    ]
  },
  "condition_hearing/form_only": {
    "key": "condition_hearing/form_only",
    "purpose": "送る情報: 定型の文・フォーム／使う時: 初回でまだ物件を送っておらず、エリアと家賃の両方がそろっていない",
    "writeContains": [
      "条件ヒアリング（100%）",
      "駐車場（100%）",
      "ペット（100%）"
    ],
    "structure": {
      "uke": 0,
      "amount": 6,
      "promise": 0,
      "appeal": 0,
      "close": 0
    },
    "nextStep": [
      "AIX 物件ピックアップした（44%）",
      "返事なし（2日）（33%）"
    ],
    "before": [
      "物件の共有（39%）",
      "お礼・了承（22%）"
    ],
    "exemplars": [
      "（YUMAさんご希望のお部屋探しご条件）\n①ご入居時期\n②ご希望家賃（管理費込み）\n③ご希望間取り\n④ご希望築年数\n⑤ご希望エリア・最寄り駅\n⑥駅からの徒歩分数\n⑦初期費用ご予算\n⑧その他こだわり条件（ペット・保証人・駐車場等）\n⑨ご入居人数",
      "（YUMAさんご希望のお部屋探しご条件）\n①ご入居時期　年明け前後\n②ご希望家賃（管理費込み）　〜10万円\n③ご希望間取り　2LDK\n④ご希望築年数\n⑤ご希望エリア・最寄り駅\n⑥駅からの徒歩分数\n⑦初期費用ご予算\n⑧その他こだわり条件（ペット・保証人・駐車場等）\n⑨ご入居人数",
      "（ご希望のお部屋探しご条件）\n①ご入居時期\n②ご希望家賃（管理費込み）\n③ご希望間取り\n④ご希望築年数\n⑤ご希望エリア・最寄り駅\n⑥駅からの徒歩分数\n⑦初期費用ご予算\n⑧その他こだわり条件（ペット・保証人・駐車場等）\n⑨ご入居人数"
    ],
    "counts": {
      "owner": 18,
      "all": 35,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": false,
    "kb": [],
    "handExemplars": [
      "（ご希望のお部屋探しご条件）\n①【物件名】⇒\n②【物件名】⇒\n③【物件名】⇒\n④【物件名】\n⑤【物件名】⇒\n⑥【物件名】⇒\n⑦【物件名】⇒\n⑧【物件名】⇒"
    ],
    "ownerHand": 3
  },
  "cost_explain/fee": {
    "key": "cost_explain/fee",
    "purpose": "送る情報: 貸主からの報酬（AD）と還元額／使う時: 費用の安さを不審に思われた・安い理由を聞かれた",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "cost_explain/no_fee": {
    "key": "cost_explain/no_fee",
    "purpose": "送る情報: 貸主からの報酬（AD）と還元額／使う時: 費用の安さを不審に思われた・安い理由を聞かれた",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "cost_explain/mechanism": {
    "key": "cost_explain/mechanism",
    "purpose": "送る情報: 貸主からの報酬（AD）と還元額／使う時: 費用の安さを不審に思われた・安い理由を聞かれた",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "cost_breakdown": {
    "key": "cost_breakdown",
    "purpose": "送る情報: 送った御見積書の内訳（項目と金額）／使う時: 御見積書の後に初期費用の中身（何が含まれるか・家賃だけで入居できるか）を聞かれた",
    "writeContains": [
      "金額（100%）",
      "1件の推し（100%）",
      "入居日・退去日（100%）",
      "号室・部屋数（67%）"
    ],
    "structure": {
      "uke": 0,
      "amount": 100,
      "promise": 33,
      "appeal": 100,
      "close": 0
    },
    "nextStep": [
      "AIX 物件ピックアップした（33%）",
      "AIX 申込へ！（33%）",
      "返事なし（2日）（33%）"
    ],
    "before": [
      "条件（67%）",
      "費用（33%）"
    ],
    "exemplars": [
      "YUMAさんご連絡頂きありがとうございます！！\n\nアーバネックス堺筋本町〇〇号室の初期費用170,480円には、前家賃（翌月分家賃167,500円＋共益費13,000円）が含まれている金額となります😊！！\nご入居日によって日割家賃が発生致しますが、1日ご入居の場合はかかりませんので、初期費用を出来る限り抑える場合は1日でのご入居がオススメです😌！！",
      "YUMAさんお世話になっております！！\n\n初期費用翌月分の前家賃込みとなります！！\n初期費用137,980円に鍵交換代・賃貸保証料・火災保険・仲介手数料まで含めさせて頂いております😊！！\n\n※ご入居日によって日割家賃が発生致しますが、1日ご入居の場合はかかりませんので、初期費用を出来る限り抑える場合は1日でのご入居がオススメです😌！！\n\nYUMAさんご不明点ございましたらいつでもお気軽にご連絡ください！！",
      "YUMAさんお世話になっております！！\nレシオス阿倍野ヴィータ〇〇号室は初期費用39,300円は翌月分の家賃を支払った費用となります！！\n\n別途必要な費用はご入居日によって日割家賃が発生いたします！\n※1日ご入居の場合は日割家賃は発生いたしません）\n\n南向き・5階以上・御堂筋線沿線のご条件でも改めてYUMAさんにオススメできるお部屋ピックアップさせて頂きます！！"
    ],
    "counts": {
      "owner": 3,
      "all": 3,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": false,
    "kb": [
      "2845c395",
      "938a9094"
    ]
  },
  "guarantor_info": {
    "key": "guarantor_info",
    "purpose": "送る情報: 物件ごとの保証会社名・種類（管理会社に確認した物）／使う時: 保証会社そのもの（どこか・種類・通りやすさ）を聞かれた・複数の物件の保証会社を伝える",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 2,
      "all": 2,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": [
      "2cefbfef",
      "3b455d67",
      "a0c5ecf0"
    ]
  },
  "phone_call": {
    "key": "phone_call",
    "purpose": "送る情報: 定型の文・フォーム／使う時: お客様が電話で話したい（電話の依頼）",
    "writeContains": [
      "電話（100%）",
      "審査（55%）"
    ],
    "structure": {
      "uke": 18,
      "amount": 0,
      "promise": 27,
      "appeal": 9,
      "close": 18
    },
    "nextStep": [
      "AIX 申込へ！（27%）"
    ],
    "before": [
      "申込・審査（45%）",
      "物件の質問（27%）"
    ],
    "exemplars": [
      "ご事情お聞かせいただき有難うございます！！\n審査についてお電話で5分程でお打合せさせて頂ければと思います！！\nこちらの電話をかけるよりお電話の程お願い致します！！",
      "かしこまりました！！\nご事情お聞かせいただきありがとうございます！！\n審査通過するにあたりまして5分程お電話でお打ち合わせさせていただけばと思います！！\nこちらの電話をかけるボタンよりお電話お願い致します😊！！",
      "YUMAさん\nお送り頂きありがとうございます！！\n\nかしこまりました！！\nご勤務先のご情報についてお電話でお打ち合わせさせて頂きます！！\n電話をかけるボタンよりお電話お願い致します😊！！"
    ],
    "counts": {
      "owner": 11,
      "all": 58,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": false,
    "kb": [
      "030882c3",
      "701e2665",
      "72b25e63"
    ],
    "handExemplars": [
      "お電話大丈夫です😊！！\nこちらの電話をかけるボタンよりお電話お願い致します！！"
    ],
    "ownerHand": 1
  },
  "phone_followup": {
    "key": "phone_followup",
    "purpose": "送る情報: 電話で話した内容／使う時: 電話の後のまとめ（スタッフが押す）",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": false,
    "kb": []
  },
  "zenryoku_support": {
    "key": "zenryoku_support",
    "purpose": "送る情報: スタッフが探した結果（条件に合うお部屋が今は無い）／使う時: 条件で探したが送れる物件が無かった時（新着が出次第送る約束）（10/08 竹内さん「進めて良い」）",
    "writeContains": [
      "新着（100%）",
      "全力サポート（100%）"
    ],
    "structure": {
      "uke": 25,
      "amount": 0,
      "promise": 100,
      "appeal": 25,
      "close": 75
    },
    "nextStep": [
      "AIX 物件オススメ（1件特にオススメ）（25%）",
      "返事なし（2日）（25%）",
      "お客様: 費用（25%）"
    ],
    "before": [
      "お礼・了承（75%）",
      "その他（25%）"
    ],
    "exemplars": [
      "中津駅周辺を重点的に敷地内駐車場付きのお部屋でYUMAさんのご条件に合うお部屋の新着が出次第、お送りさせて頂きます！！\n何卒よろしくお願い致します😌！！\nご満足頂くお部屋が見つかるまで全力でサポートさせて頂きます！！\n何卒よろしくお願い致します！！",
      "お世話になっております！！\nご意見お聞かせ頂きありがとうございます😌！！\n先ほど頂いたご感想も踏まえ、クローゼットの収納もしっかり確保出来るお部屋を新着中心にピックアップして改めてお送りさせて頂きます！！\nYUMAさんにぴったりのお部屋が見つかるまで全力でサポートさせて頂きます😊！！",
      "はい😊！！\n新着物件も随時確認させて頂き、YUMAさんにオススメ出来る新着のお部屋が募集に出次第お送りさせて頂きます！！\nご満足頂くお部屋が見つかるまでお部屋探し全力でサポートさせて頂きます！何卒よろしくお願い致します！！"
    ],
    "counts": {
      "owner": 4,
      "all": 17,
      "misPressStaff": 1,
      "misPressOwner": 0
    },
    "needsOwnerGold": false,
    "kb": [
      "3f67fd3f",
      "411bf56e",
      "76212115"
    ]
  },
  "greeting_viewing/before": {
    "key": "greeting_viewing/before",
    "purpose": "送る情報: 内覧の日時／使う時: 内覧の前（当日の朝・前日）の挨拶",
    "writeContains": [
      "内覧の日時（40%）"
    ],
    "structure": {
      "uke": 0,
      "amount": 0,
      "promise": 100,
      "appeal": 0,
      "close": 100
    },
    "nextStep": [
      "AIX 申込へ！（60%）",
      "お客様: お礼・了承（20%）",
      "AIX 物件ピックアップした（20%）"
    ],
    "before": [
      "お礼・了承（40%）",
      "物件の質問（20%）",
      "なし（20%）"
    ],
    "exemplars": [
      "YUMAさんお世話になっております！！\n本日お部屋ご案内させて頂きます！\n本日は何卒よろしくお願い致します！！",
      "YUMAさんお世話になっております！！\n本日17:30よりお部屋ご案内させて頂きます！\n本日は何卒よろしくお願い致します！！",
      "YUMAさんお世話になっております！！\n本日10時半お部屋ご案内させて頂きます！\n本日鈴木の代わりに弊社の竹内と言う者がお部屋ご案内させて頂きます！！\n何卒よろしくお願い致します！！"
    ],
    "counts": {
      "owner": 5,
      "all": 38,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": false,
    "kb": [
      "210f6223",
      "6c38daca",
      "9b013637"
    ],
    "handExemplars": [
      "お世話になっております！！\n本日16時よりお部屋ご案内させて頂きます！\n本日は何卒よろしくお願い致します😌！！"
    ],
    "ownerHand": 1
  },
  "greeting_viewing/after:apply": {
    "key": "greeting_viewing/after:apply",
    "purpose": "送る情報: 内覧の日時（内覧前）／内覧に行ったスタッフが分かった事（内覧後）／使う時: 内覧の後にお申込みでお部屋を抑える",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 2,
      "all": 43,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "greeting_viewing/after:apply_guide": {
    "key": "greeting_viewing/after:apply_guide",
    "purpose": "送る情報: 内覧の日時（内覧前）／内覧に行ったスタッフが分かった事（内覧後）／使う時: 内覧の後に気に入ったら申込を促す",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 1,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "greeting_viewing/after:confirm_estimate": {
    "key": "greeting_viewing/after:confirm_estimate",
    "purpose": "送る情報: 内覧の日時（内覧前）／内覧に行ったスタッフが分かった事（内覧後）／使う時: 内覧で出た確認事項を御見積書と一緒に送る",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 1,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "greeting_viewing/after:confirm_freeword": {
    "key": "greeting_viewing/after:confirm_freeword",
    "purpose": "送る情報: 内覧の日時（内覧前）／内覧に行ったスタッフが分かった事（内覧後）／使う時: 内覧で出た確認事項の答えを送る",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "greeting_viewing/after:search_new": {
    "key": "greeting_viewing/after:search_new",
    "purpose": "送る情報: 内覧の日時（内覧前）／内覧に行ったスタッフが分かった事（内覧後）／使う時: 内覧した物件が合わず新着を探す",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 6,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "greeting_viewing/after:search_expand": {
    "key": "greeting_viewing/after:search_expand",
    "purpose": "送る情報: 内覧の日時（内覧前）／内覧に行ったスタッフが分かった事（内覧後）／使う時: 内覧の後に条件を広げて探す",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "greeting_viewing/after:search_change": {
    "key": "greeting_viewing/after:search_change",
    "purpose": "送る情報: 内覧の日時（内覧前）／内覧に行ったスタッフが分かった事（内覧後）／使う時: 内覧の後に新しい条件で探す",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": true,
    "kb": []
  },
  "property_search": {
    "key": "property_search",
    "purpose": "送る情報: 定型の文・フォーム／使う時: （文は送らない）拡張ツールで探す操作。お客様への最初の一手は約束の返信（2段）",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 0,
      "all": 0,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": false,
    "kb": []
  },
  "property_check_result": {
    "key": "property_check_result",
    "purpose": "送る情報: 管理会社に確認した募集中の結果（＋最大限割引の御見積書を同封）／使う時: 確認の約束の後・募集中だった",
    "writeContains": [
      "募集終了の結果（49%）",
      "募集中の結果（45%）",
      "号室・部屋数（42%）"
    ],
    "structure": {
      "uke": 12,
      "amount": 4,
      "promise": 33,
      "appeal": 34,
      "close": 10
    },
    "nextStep": [
      "AIX 物件ピックアップした（26%）",
      "AIX 物件オススメ（1件特にオススメ）（24%）"
    ],
    "before": [
      "物件の共有（53%）",
      "お礼・了承（21%）"
    ],
    "exemplars": [
      "YUMAさんお送り頂きましたil bianco 8階部分は募集終了しておりますが10階部分のお部屋が現在募集中となります😊！！\n\n最大限割引しました初期費用の御見積書同封させて頂きました！！\nお気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます！！\nお手隙の際にご査収ください😌！！",
      "YUMAさんお送り頂きましたプレサンス立売堀パークシティにつきまして募集状況確認させて頂きましたところ、現在募集に出ていないお部屋となっております！！",
      "YUMAさんお世話になっております！！\nAlivis浪速東Sol. TERRACE 〇〇号室、現在募集中となります！！\n\nお気に召されましたらお申込みしお部屋抑えさせて頂きます！！\nお手隙の際にご査収ください😌！！"
    ],
    "counts": {
      "owner": 127,
      "all": 640,
      "misPressStaff": 14,
      "misPressOwner": 13
    },
    "needsOwnerGold": false,
    "kb": []
  },
  "property_send": {
    "key": "property_send",
    "purpose": "送る情報: スタッフが検索して選んだ物件（資料）／使う時: まだ物件を送っていないお客様に初めて送る（初回まとめ）",
    "writeContains": [
      "物件の束（97%）",
      "1件の推し（66%）"
    ],
    "structure": {
      "uke": 14,
      "amount": 31,
      "promise": 27,
      "appeal": 68,
      "close": 0
    },
    "nextStep": [
      "AIX 物件オススメ（1件特にオススメ）（76%）"
    ],
    "before": [
      "お礼・了承（48%）"
    ],
    "exemplars": [
      "YUMAさん桜川・大国町・南船場・島之内・本町周辺全域から、家賃8万円以内・1K・2階以上でYUMAさんにオススメできるお部屋ピックアップさせて頂きました😊！！\n\nお気に召されたお部屋ご都合よろしいお日にちにご案内させて頂きます！！\nお手隙の際にご査収ください😌！！",
      "YUMA様夜分遅くに失礼致します！！\n\n南森町・北浜・肥後橋・福島・北新地のエリア全域から家賃8万円以内でオススメできるお部屋ピックアップさせて頂きました😊！！\n\nお気に召されたお部屋ご都合よろしいお日にちにご案内させて頂きます！！\nお手隙の際にご査収ください😌！！",
      "YUMAさん夜分遅くに失礼致します！！\n桜川・難波・四ツ橋周辺全域からYUMAさんにオススメできるオートロック付きの1LDKのお部屋ピックアップさせて頂きました😊！！\n\nお気に召されたお部屋ご都合よろしいお日にちにご案内させて頂きます！！\nお手隙の際にご査収ください😌！！"
    ],
    "counts": {
      "owner": 149,
      "all": 786,
      "misPressStaff": 29,
      "misPressOwner": 13
    },
    "needsOwnerGold": false,
    "kb": [
      "1f03674d",
      "8af5e463",
      "8f2f88aa"
    ]
  },
  "property_recommendation": {
    "key": "property_recommendation",
    "purpose": "送る情報: スタッフが選んだ1件（資料の画像）とその推しどころ／使う時: まだ物件を送っていない（初回の）お客様に1件だけ勧める（竹内さん 4%）",
    "writeContains": [
      "1件の推し（100%）",
      "金額（92%）",
      "設備（83%）",
      "号室・部屋数（53%）"
    ],
    "structure": {
      "uke": 0,
      "amount": 92,
      "promise": 1,
      "appeal": 100,
      "close": 0
    },
    "nextStep": [
      "返事なし（2日）（31%）"
    ],
    "before": [
      "お礼・了承（32%）",
      "なし（32%）"
    ],
    "exemplars": [
      "🌟堀江サン・ユー 〇〇号室\n\n（オススメポイント）\n・家賃90,000円・管理費10,000円（家賃管理費込100,000円）\n・リノベーション物件(室内綺麗です）\n・長堀鶴見緑地線「ドーム前千代崎」駅徒歩4分・「西長堀」駅徒歩9分\n・2DK・専有面積45.53㎡（リビング・洋室）\n・3口ガスコンロ・シーリングライト・TVモニター付インターホン完備\n・オートロック・防犯カメラ付きで安心",
      "🌟スプランディッド難波SOUTH 〇〇号室\n\n（オススメポイント）\n家賃72,000円・管理費8,000円（合計80,000円）\n敷金礼金なしのため初期費用をかなり抑えてご入居頂けます！！\n御堂筋線「大国町」徒歩3分\n洋室の1K・専有面積23.78㎡\n2021年12月築で築年数浅いお部屋です！！\nインターネット（Wi-Fi）無料\n\n🌟最大限割引しました初期費用の御見積書同封させて頂きました！",
      "🌟サンネクテール天満橋 〇〇号室\n\n（オススメポイント）\n・洋室11帖　専有面積26.3㎡\n・敷金・礼金0円のため初期費用をかなり抑えてご入居頂けます！！\n・角部屋\n・独立洗面台、浴室乾燥機、2口ガスコンロ完備\n・オートロック、宅配ボックス、TVモニター付インターホン付き\n・納戸付きで収納も確保出来ます！！\n・インターネット無料で月々の通信費も節約出来ます！！\n・2017年11月築（築9年）\n・JR東西線「大阪天満宮」徒歩8分・地下鉄谷町線「天満橋」徒歩8分"
    ],
    "counts": {
      "owner": 339,
      "all": 1156,
      "misPressStaff": 30,
      "misPressOwner": 4
    },
    "needsOwnerGold": false,
    "kb": []
  },
  "estimate_sheet": {
    "key": "estimate_sheet",
    "purpose": "送る情報: 管理会社の資料から作った御見積書の金額（最大限割引）／使う時: お部屋1件の御見積書",
    "writeContains": [
      "金額（100%）",
      "入居日・退去日（100%）",
      "号室・部屋数（99%）"
    ],
    "structure": {
      "uke": 0,
      "amount": 100,
      "promise": 0,
      "appeal": 98,
      "close": 0
    },
    "nextStep": [],
    "before": [
      "物件の共有（35%）",
      "費用（30%）",
      "お礼・了承（22%）"
    ],
    "exemplars": [
      "【物件名】\n\n初期費用さらに\n🌟48,000円割引させて頂き\n初期費用：188,780円\n\nスモラなら一般的な不動産業者より123,978円節約出来ます！！\n\n※ご入居日によって日割家賃が発生致します。",
      "【物件名】\n\n初期費用さらに\n🌟50,000円割引させて頂き\n初期費用：111,480円\n\nスモラなら一般的な不動産業者より122,920円節約出来ます！！\n\n※ご入居日によって日割家賃が発生致します。",
      "【物件名】\n\n初期費用さらに\n🌟40,000円割引させて頂き\n初期費用：193,180円\n\nスモラなら一般的な不動産業者より106,551円節約出来ます！！\n\n※ご入居日によって日割家賃が発生致します。"
    ],
    "counts": {
      "owner": 213,
      "all": 383,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": false,
    "kb": [
      "2845c395",
      "41b70b59",
      "56d334a6"
    ]
  },
  "viewing_invite": {
    "key": "viewing_invite",
    "purpose": "送る情報: スタッフの空いている日時（内覧の候補日）・退去予定の部屋の内覧開始日／使う時: 内覧の希望（日時なし・今見られる部屋）に候補日を出す",
    "writeContains": [
      "内覧の日時（100%）"
    ],
    "structure": {
      "uke": 54,
      "amount": 0,
      "promise": 68,
      "appeal": 29,
      "close": 0
    },
    "nextStep": [
      "AIX 待ち合わせ（58%）"
    ],
    "before": [
      "内覧（52%）"
    ],
    "exemplars": [
      "かしこまりました！！\nil bianco 〇〇号室ご案内させて頂きます！！\n\n直近ですと\n明日 12/21(月) 15:00〜17:00\n12/22(火) 11:00〜13:00\n12/23(水) 13:00〜15:00にてご案内可能です😊！！\n\nYUMAさんご都合よろしいお日にち御座いますでしょうか😌！！",
      "かしこまりました！！\n\n来週ですと\n12/21(月) 13:00〜15:00\n12/22(火) 15:00〜17:00\n12/23(水) 13:00〜15:00にてご案内可能です！！\n\nYUMAさんご都合よろしいお日にち御座いますでしょうか😌！！",
      "YUMAさんお世話になっております！！\nかしこまりました！！\nお部屋ご案内させて頂きます😊！！\n\n直近ですと\n明日 12/18(金) 11:00〜12:00\n12/19(土) 13:00〜15:00にてご案内可能です！！\n\nYUMAさんご都合よろしいお日にち御座いますでしょうか😌！！"
    ],
    "counts": {
      "owner": 69,
      "all": 233,
      "misPressStaff": 3,
      "misPressOwner": 1
    },
    "needsOwnerGold": false,
    "kb": []
  },
  "application_push": {
    "key": "application_push",
    "purpose": "送る情報: 申込の手続き（申込書の様式・必要書類の案内）／使う時: まだ決めていないお客様の申込の後押し（退去予定の先押さえ・部屋を抑えて内覧）",
    "writeContains": [
      "申込（100%）",
      "申込フォーマット（76%）",
      "駐車場（76%）",
      "ペット（76%）"
    ],
    "structure": {
      "uke": 5,
      "amount": 0,
      "promise": 24,
      "appeal": 0,
      "close": 13
    },
    "nextStep": [],
    "before": [
      "申込・審査（39%）",
      "お礼・了承（29%）"
    ],
    "exemplars": [
      "YUMAさんお世話になっております！！\n\n現在お申込み完了してない状態となります！！\n\nお送り頂き次第、お部屋お申込みしお部屋抑えさせて頂きます！！\nご不明点ございましたらいつでもお気軽にご連絡ください！！",
      "YUMAさんお世話になっております！！\n\n現在まだお申込完了していない状況となります！！\nご不明点等ございましたら、いつでもお気軽にご連絡ください😊！！\nお気に召されましたらお申込みさせて頂き、お部屋抑えさせて頂きますので何卒よろしくお願い致します！！",
      "かしこまりました！！\n10月末のご入居でご希望でお申込み手続き進めさせて頂きます！！\n無事1番手でお申込完了しているか確認出来次第ご連絡させて頂きます！！\n何卒よろしくお願い致します！！"
    ],
    "counts": {
      "owner": 38,
      "all": 129,
      "misPressStaff": 0,
      "misPressOwner": 1
    },
    "needsOwnerGold": false,
    "kb": []
  },
  "followup_revive": {
    "key": "followup_revive",
    "purpose": "送る情報: 定型の文・フォーム／使う時: 申込の書類・情報が届かないまま止まった",
    "writeContains": [],
    "structure": null,
    "nextStep": [],
    "before": [],
    "exemplars": [],
    "counts": {
      "owner": 1,
      "all": 4,
      "misPressStaff": 0,
      "misPressOwner": 3
    },
    "needsOwnerGold": true,
    "kb": [
      "3948d74c",
      "7ea3753e"
    ],
    "handExemplars": [
      "YUMAさんお世話になっております！！\n現在まだお申込が完了していない状況との事です！！\n\n別物件お探しの場合も切り替える事可能ですのでお気軽にご連絡ください😌！！\n何卒よろしくお願い致します！！"
    ],
    "ownerHand": 1
  },
  "acknowledge_check": {
    "key": "acknowledge_check",
    "purpose": "送る情報: 定型の文・フォーム／使う時: 御見積書の後に「更に安くならないか」と聞かれた → 代表に初期費用の更なる割引を確認・交渉する約束（お客様あて）",
    "writeContains": [
      "約束（100%）",
      "代表（67%）"
    ],
    "structure": {
      "uke": 33,
      "amount": 0,
      "promise": 100,
      "appeal": 67,
      "close": 67
    },
    "nextStep": [
      "AIX 物件確認した（募集状況）／確認した（条件・交渉）（100%）"
    ],
    "before": [
      "条件（33%）",
      "物件の質問（33%）",
      "費用（33%）"
    ],
    "exemplars": [
      "かしこまりました！！弊社代表に初期費用更に割引可能か確認させていただきます！！代表からの許可あり次第最大限割引させて頂きました初期費用お送りさせて頂きます！！\n何卒よろしくお願い致します！！",
      "鍵交換費用必須となります！！\n鍵交換を外す事が出来るか一度管理会社に交渉させて頂きます！！\n確認出来次第ご連絡させて頂きます！！",
      "Zeus難波CUBE 〇〇号室について、初期費用の割引余地がないか弊社代表に確認させていただきます！！\n代表からの許可あり次第、改めて金額をご連絡させていただきます！！\n何卒よろしくお願い致します😌！！"
    ],
    "counts": {
      "owner": 3,
      "all": 8,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": false,
    "kb": [
      "a1435722"
    ]
  },
  "condition_hearing": {
    "key": "condition_hearing",
    "purpose": "送る情報: 定型の文・フォーム／使う時: 初回でまだ物件を送っておらず、エリアと家賃の両方がそろっていない",
    "writeContains": [
      "条件ヒアリング（100%）",
      "駐車場（91%）",
      "ペット（91%）"
    ],
    "structure": {
      "uke": 0,
      "amount": 3,
      "promise": 0,
      "appeal": 0,
      "close": 0
    },
    "nextStep": [
      "AIX 物件ピックアップした（45%）",
      "返事なし（2日）（24%）"
    ],
    "before": [
      "お礼・了承（21%）",
      "物件の共有（21%）"
    ],
    "exemplars": [
      "（YUMAさんご希望のお部屋探しご条件）\n①ご入居時期\n②ご希望家賃（管理費込み）\n③ご希望間取り\n④ご希望築年数\n⑤ご希望エリア・最寄り駅\n⑥駅からの徒歩分数\n⑦初期費用ご予算\n⑧その他こだわり条件（ペット・保証人・駐車場等）\n⑨ご入居人数",
      "（YUMAさんご希望のお部屋探しご条件）\n①ご入居時期　年明け前後\n②ご希望家賃（管理費込み）　〜10万円\n③ご希望間取り　2LDK\n④ご希望築年数\n⑤ご希望エリア・最寄り駅\n⑥駅からの徒歩分数\n⑦初期費用ご予算\n⑧その他こだわり条件（ペット・保証人・駐車場等）\n⑨ご入居人数",
      "（ご希望のお部屋探しご条件）\n①ご入居時期\n②ご希望家賃（管理費込み）\n③ご希望間取り\n④ご希望築年数\n⑤ご希望エリア・最寄り駅\n⑥駅からの徒歩分数\n⑦初期費用ご予算\n⑧その他こだわり条件（ペット・保証人・駐車場等）\n⑨ご入居人数"
    ],
    "counts": {
      "owner": 33,
      "all": 78,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": false,
    "kb": [
      "decd2a84"
    ]
  },
  "cost_explain": {
    "key": "cost_explain",
    "purpose": "送る情報: 貸主からの報酬（AD）と還元額／使う時: 費用の安さを不審に思われた・安い理由を聞かれた",
    "writeContains": [
      "金額（100%）",
      "安さの理由（100%）"
    ],
    "structure": {
      "uke": 0,
      "amount": 100,
      "promise": 75,
      "appeal": 50,
      "close": 25
    },
    "nextStep": [
      "AIX 物件ピックアップした（50%）",
      "返事なし（2日）（25%）",
      "AIX 申込へ！（25%）"
    ],
    "before": [
      "お礼・了承（25%）",
      "物件の質問（25%）",
      "物件の共有（25%）"
    ],
    "exemplars": [
      "ご質問ありがとうございます😊！！\n弊社は仲介手数料2,980円のみでご案内させて頂いております！！オーナー様からの広告料をお客様に還元させて頂いている仕組みのため、初期費用を一般的な不動産業者様よりお安くご提案出来ております！！\n\nこちらの物件は貸主から家賃1ヶ月分の手数料を弊社不動産仲介会社は頂く事が出来ます！！\n64,000円を貸主から頂き、そこから24,000円をYUMAさんの初期費用に還元させて頂いております！！",
      "YUMAさんお世話になっております！！\n弊社代表から許可頂き125,000円をキャッシュバックさせて頂きます😊！！\n\nこちらのエスリードレジデンス ザ・グラン新大阪フラッツは、貸主様から家賃2ヶ月分の手数料192,727円（税抜）を頂けるお部屋となり、そのうち125,000円をYUMAさんの初期費用に還元し125,000円をキャッシュバックさせて頂く形となります！！",
      "初期費用を抑えられる仕組みについてご説明させて頂きますね😊！！\n\nお部屋によっては貸主様から手数料（家賃1〜2ヶ月分）を頂いており、YUMAさんの初期費用に還元させて頂くことで、費用を抑えられる形となっております！！\n\n仲介手数料は一律2,980円のみとさせて頂いておりますので、最大限費用を抑えさせて頂く形となります！！\n\nこちらの物件は貸主から家賃1ヶ月分の手数料を弊社不動産仲介会社は頂く事が出来ます！！\n35,000円を貸主から頂き、そこから12,000円をYUMAさんさんの初期費用に還元させて頂きます😌！…"
    ],
    "counts": {
      "owner": 4,
      "all": 4,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": false,
    "kb": [
      "41b70b59",
      "d144af29"
    ],
    "handExemplars": [
      "お待たせ致しました！！\nアスヴァル難波EAST〇〇号室\n今月末退去予定で募集中となります！！\n\nこちら貸主から一切手数料を頂けないお部屋の為、初期費用から割引は出来ないお部屋となってしまいますが\n仲介手数料を最大限抑えさせて頂き、22,000円でお取引させて頂きます😊！！\n\nお部屋お気に召されましたらお申込しお部屋抑えさせて頂きます！！\nお気軽にお申し付けください！！",
      "YUMAさんお待たせ致しました！！\nお送り頂きましたお部屋の中で、現在こちらの2件弊社にてお取り扱いできます！！\nshamaison 学研都市星田 〇〇〇はシャーメゾンの専属のお部屋となります！！\n\nグレイスカルムですが貸主から報酬が少ないお部屋となりますが、仲介手数料0円でお取引させて頂きます！！",
      "お待たせ致しました！！\n初期費用の御見積書となります！！\n貸主様から報酬が出ない物件となりますので、スモ割は出来ませんが仲介手数料33,000円となりますので、最安値の費用でお取引させて頂きます😌！！"
    ],
    "ownerHand": 14
  },
  "greeting_viewing": {
    "key": "greeting_viewing",
    "purpose": "送る情報: 内覧の日時／使う時: 内覧の前（当日の朝・前日）の挨拶",
    "writeContains": [],
    "structure": {
      "uke": 0,
      "amount": 0,
      "promise": 86,
      "appeal": 0,
      "close": 100
    },
    "nextStep": [
      "AIX 申込へ！（43%）",
      "AIX 物件ピックアップした（29%）"
    ],
    "before": [
      "お礼・了承（43%）"
    ],
    "exemplars": [
      "YUMAさんお世話になっております！！\n本日お部屋ご案内させて頂きます！\n本日は何卒よろしくお願い致します！！",
      "YUMAさんお世話になっております！！\n本日17:30よりお部屋ご案内させて頂きます！\n本日は何卒よろしくお願い致します！！",
      "YUMAさん本日お時間頂きありがとうございました！！\nご不明点等出てきましたら何時でもお気軽にご連絡ください😌！！\n何卒よろしくお願い致します！！"
    ],
    "counts": {
      "owner": 7,
      "all": 89,
      "misPressStaff": 0,
      "misPressOwner": 0
    },
    "needsOwnerGold": false,
    "kb": []
  }
};
