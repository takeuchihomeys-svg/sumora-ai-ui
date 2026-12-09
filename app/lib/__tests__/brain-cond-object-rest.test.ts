// 2026-12-09 深夜 作業員L2代目: 守り BRAIN_COND_OBJECT_GUARD の「残り」の見方（brain-cond-object-rest.ts）の試験
// 実行: npx tsx app/lib/__tests__/brain-cond-object-rest.test.ts
// 外す側（守らない＝ブレインの条件の変更を残す）は、過去120日の当て直しで「守りが当たるのにスタッフは条件の約束・探し直し」だった型 B の言い回し（名前・URL は伏せた）
import { brainCondGuardReason } from "../brain-cond-object-rest";

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x?: unknown) => { if (c) pass++; else { fail++; console.log("NG", n, JSON.stringify(x ?? "")); } };
const keep = (n: string, t: string, sentAny = true) => { const r = brainCondGuardReason(t, { sentAny }); ok(`守らない: ${n}`, r === null, r); };
const guard = (n: string, t: string, sentAny = true) => { const r = brainCondGuardReason(t, { sentAny }); ok(`守る: ${n}`, r !== null, r); };

// 型 B（スタッフは条件の約束・探し直し）＝守らない
keep("白基調＋送って下さってる部屋の初期費用", "白基調の部屋はあんまりないですかね？💦\n送って下さってる部屋は初期費用はいくらですか？");
keep("URL＋こんなかんじがいいです", "お願いします\nhttps://vt.tiktok.com/x/\nこんなかんじがいいです！", false);
keep("家賃2万以下とかないでしょうか＋画像＋ここどうでしょうか", "家賃2万以下とかないでしょうか？ 物置として使いたいくらいです。\n[画像]\nここどうでしょうか？");
keep("ここは最短…＋入れるところとかありますか", "見てきました。 ここは最短11月中旬でしょうか？\n10月後半くらいに入れるところとかありますか？");
keep("条件の一覧＋スクショ", "①七月までに ②〜14万まで ③50m2以上の2LDK以上 ④20年以下\nTikTokで気になる投稿があったのでスクショの詳細をお願いしたいです！\n[画像]", false);
keep("URL＋この辺りも気になって", "https://www.homes.co.jp/chintai/b-1/ 11月から見学可能です。 https://www.homes.co.jp/chintai/b-2/ この辺りも気になっております");
keep("1ldk 鶴橋今里あたり希望です＋画像", "1ldk 鶴橋今里あたり希望です\n[画像]\nこれありますか？");
keep("URL＋1DKで家賃抑えめな所ありますか", "https://lite.tiktok.com/t/x/\n詳細教えて頂きたいです。 1DKで家賃抑えめな所ありますか？");
keep("条件のフォーム＋画像", "▶︎【お部屋お探し中！】 （ご希望のお部屋探しご条件） ①【ご入居の時期】⇒2027年2〜4月\n[画像]", false);
keep("画像＋このあたりありましたら一緒に", "[画像]\n[画像]\nそれともしこのあたりありましたら一緒にお願いいたします🙇", false);
keep("URL＋白っぽいのが希望です", "https://share.google/x\n[画像]\nフローリングの色は濃い茶色は❌白っぽいのが希望です。");

// 守りが要る番（型 A・C の言い回し・12/08 の元の外れ）＝守る
guard("3bc32fb5 送った範囲の設備の問い", "ピックアップされてるとこから温水洗浄便座付きの部屋ありますか？");
guard("ここは募集してますか", "ここは募集してますか？");
guard("ここって12階空いてるんですか", "ここって12階空いてるんですか？");
guard("URL＋ここなんですけど、", "https://suumo.jp/chintai/bc_000000000000/\nここなんですけど、");
guard("画像だけ", "[画像]");
guard("画像＋これありますか", "[画像]\nこれありますか？", false);
guard("送ってもらった物件の中で駐車場付き", "送ってもらった物件の中で駐車場付きのところはありますか？");

// 前からの守りの外し（探し直しの語）は今までどおり
keep("この物件以外で近く", "この物件以外で近くありますか？");

console.log(`brain-cond-object-rest: ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
