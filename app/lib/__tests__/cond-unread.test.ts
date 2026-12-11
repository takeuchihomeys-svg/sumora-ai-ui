// cond-unread（2026-12-11 作業員F）: 条件の読み残しを集める。今日の実物の言い方の形（会話 id・名前なし）
// 実行: npx tsx app/lib/__tests__/cond-unread.test.ts
import { condUnreadOf, unreadKey, unreadTop, condUnreadLine } from "../cond-unread";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, d?: unknown) => { if (ok) pass++; else { fail++; console.log("  NG  " + n + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };
const NOW = "2026-12-11T03:00:00Z";
const kinds = (r: Parameters<typeof condUnreadOf>[0]) => condUnreadOf(r, NOW).map((u) => `${u.kind}:${u.key}`);
t("型: 数字と駅を伏せる", unreadKey("野江駅まで電車20分") === "X駅まで電車N分", unreadKey("野江駅まで電車20分"));
t("型: 区を伏せる", unreadKey("港区から車で30分ぐらい") === "X区から車でN分ぐらい", unreadKey("港区から車で30分ぐらい"));
t("地名だけの節は読み残しにしない", kinds({ desired_area: "難波・西区" }).length === 0, kinds({ desired_area: "難波・西区" }));
t("間取りの文（記号なし）は読み残し", kinds({ floor_plan: "特にこだわりなし" }).length === 0 && kinds({ floor_plan: "リビング広め" }).some((k) => k.startsWith("floor_plan:")), kinds({ floor_plan: "リビング広め" }));
t("間取りの記号は読めている", kinds({ floor_plan: "1LDK・2DK" }).length === 0);
t("築: 築浅は読めている（読み残しにしない）", kinds({ other_requests: "なるべく築浅" }).length === 0, kinds({ other_requests: "なるべく築浅" }));
t("築: 築年数は気にしない は読み残しにしない", kinds({ other_requests: "築年数は気にしない" }).length === 0);
t("築: 列に値があれば見ない", kinds({ other_requests: "綺麗めな築", building_age: 20 }).length === 0);
t("広さ: 畳は読み残し（値にしない）", kinds({ preferences: "8畳くらい" }).some((k) => k.startsWith("size:")), kinds({ preferences: "8畳くらい" }));
t("入居: 期日は読めている", kinds({ move_in_time: "2月まで" }).length === 0, kinds({ move_in_time: "2月まで" }));
t("入居: 急がない言い方は読み残しにしない", kinds({ move_in_time: "決まり次第" }).length === 0);
t("入居: 読めない言い方は読み残し", kinds({ move_in_time: "卒業後" }).some((k) => k.startsWith("move_in:")), kinds({ move_in_time: "卒業後" }));
const top = unreadTop([[{ kind: "area", key: "A" }], [{ kind: "area", key: "A" }, { kind: "move_in", key: "B" }], []], 10);
t("上位は人数の順", top[0].key === "A" && top[0].people === 2 && top.length === 2, top);
t("1行の形", condUnreadLine(top, 2, 3, 7).includes("3人中 2人") && condUnreadLine(top, 2, 3, 7).includes("エリア「A」2人"), condUnreadLine(top, 2, 3, 7));
console.log(`cond-unread: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
