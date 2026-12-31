// app/lib/station-expect-snapshot.ts — 駅の想定の表の試験の写し（自動で作った表・手で直さない）
// 作り方: npx tsx --env-file=.env.local scripts/station-expect-build.ts --snapshot（W2 の全部の記録から問題集の会話を除いて作る・本文も会話 id も入れない）
// 読む所: app/lib/station-expect-server.ts（試験の回だけ・本番は quality_daily の表）。地図の駅の id・名前・本線が変わったら作り直す（試験 station-expect-server.test.ts が止める）
export const STATION_EXPECT_SNAPSHOT: unknown = {
 "v": "station-expect@1",
 "builtAt": "2026-12-28T13:12:36.041Z",
 "mapFp": "f14212465",
 "mapV": "m22fcdda4",
 "record": {
  "from": "2026-05-18",
  "to": "2026-12-27",
  "at": "2026-12-28T13:12:36.041Z",
  "turns": 585,
  "convs": 190
 },
 "level1": "駅×場面",
 "level1From": "朝の数 backdata:map:next1 の shape_record.use_line=true",
 "gate1": {
  "level": "駅×場面",
  "hit": 43.9,
  "naive": 40.1,
  "from": "shape_record.one.split／shape_record.station",
  "day": "2026-12-29"
 },
 "thinN": 5,
 "names": {
  "applying": "申込・審査",
  "estimate": "見積",
  "hearing": "条件ヒアリング",
  "inquiry": "問い合わせ",
  "interested": "気に入った物件あり",
  "pickup": "物件ピックアップ",
  "proposing": "物件の提案（反応待ち）",
  "viewed": "内覧後",
  "viewing_arrange": "内覧調整",
  "viewing_scheduled": "内覧予定"
 },
 "acts": {
  "aix:estimate_sheet": "AIX estimate_sheet",
  "aix:property_recommendation": "AIX property_recommendation",
  "aix:property_send": "AIX property_send",
  "reply:answer": "答える返信",
  "reply:promise": "約束の返信（2段の1段目）"
 },
 "rows": {
  "proposing": {
   "n": 171,
   "c": 82,
   "nx": [
    [
     "estimate",
     31
    ],
    [
     "pickup",
     31
    ],
    [
     "applying",
     16
    ],
    [
     "interested",
     6
    ],
    [
     "viewing_arrange",
     6
    ],
    [
     "viewing_scheduled",
     3
    ]
   ],
   "nxN": 93,
   "ap": [
    36,
    169
   ],
   "vw": [
    7,
    168
   ],
   "dA": 5.9,
   "mA": 4,
   "mv": [
    {
     "act": "aix:property_recommendation",
     "n": 45,
     "nx": [
      [
       "pickup",
       3
      ],
      [
       "estimate",
       2
      ],
      [
       "viewing_arrange",
       1
      ]
     ],
     "nxN": 6,
     "src": "takeuchi"
    },
    {
     "act": "reply:promise",
     "n": 17,
     "nx": [
      [
       "pickup",
       9
      ],
      [
       "applying",
       3
      ],
      [
       "viewing_arrange",
       1
      ]
     ],
     "nxN": 13,
     "src": "takeuchi"
    },
    {
     "act": "reply:answer",
     "n": 9,
     "nx": [
      [
       "estimate",
       4
      ],
      [
       "applying",
       2
      ],
      [
       "interested",
       1
      ]
     ],
     "nxN": 7,
     "src": "takeuchi"
    },
    {
     "act": "aix:estimate_sheet",
     "n": 8,
     "nx": [
      [
       "estimate",
       4
      ],
      [
       "pickup",
       3
      ],
      [
       "applying",
       1
      ]
     ],
     "nxN": 8,
     "src": "takeuchi"
    }
   ],
   "src": "takeuchi"
  },
  "pickup": {
   "n": 125,
   "c": 73,
   "nx": [
    [
     "proposing",
     41
    ],
    [
     "applying",
     12
    ],
    [
     "estimate",
     11
    ],
    [
     "viewing_arrange",
     7
    ],
    [
     "interested",
     6
    ]
   ],
   "nxN": 77,
   "ap": [
    26,
    124
   ],
   "vw": [
    7,
    124
   ],
   "dA": 17.5,
   "mA": 5,
   "mv": [
    {
     "act": "aix:property_send",
     "n": 18,
     "nx": [
      [
       "proposing",
       8
      ],
      [
       "applying",
       1
      ],
      [
       "estimate",
       1
      ],
      [
       "viewing_arrange",
       1
      ]
     ],
     "nxN": 11,
     "src": "takeuchi"
    }
   ],
   "src": "takeuchi"
  },
  "hearing": {
   "n": 92,
   "c": 74,
   "nx": [
    [
     "pickup",
     22
    ],
    [
     "applying",
     18
    ],
    [
     "proposing",
     6
    ],
    [
     "estimate",
     2
    ],
    [
     "interested",
     2
    ]
   ],
   "nxN": 50,
   "ap": [
    8,
    88
   ],
   "vw": [
    2,
    88
   ],
   "dA": 65.1,
   "mA": 3,
   "mv": [
    {
     "act": "reply:promise",
     "n": 30,
     "nx": [
      [
       "pickup",
       13
      ],
      [
       "applying",
       3
      ],
      [
       "proposing",
       1
      ]
     ],
     "nxN": 17,
     "src": "takeuchi"
    },
    {
     "act": "reply:answer",
     "n": 9,
     "nx": [
      [
       "pickup",
       3
      ],
      [
       "applying",
       2
      ]
     ],
     "nxN": 5,
     "src": "takeuchi"
    }
   ],
   "src": "takeuchi"
  },
  "estimate": {
   "n": 55,
   "c": 34,
   "nx": [
    [
     "proposing",
     13
    ],
    [
     "applying",
     12
    ],
    [
     "pickup",
     9
    ],
    [
     "interested",
     3
    ],
    [
     "viewing_arrange",
     3
    ],
    [
     "viewed",
     2
    ]
   ],
   "nxN": 42,
   "ap": [
    21,
    55
   ],
   "vw": [
    7,
    55
   ],
   "dA": 8.3,
   "mA": 3,
   "mv": [
    {
     "act": "aix:property_recommendation",
     "n": 6,
     "nx": [
      [
       "proposing",
       5
      ]
     ],
     "nxN": 5,
     "src": "takeuchi"
    }
   ],
   "src": "takeuchi"
  },
  "inquiry": {
   "n": 53,
   "c": 53,
   "nx": [
    [
     "hearing",
     12
    ],
    [
     "applying",
     7
    ],
    [
     "pickup",
     6
    ],
    [
     "proposing",
     6
    ],
    [
     "viewing_arrange",
     3
    ],
    [
     "estimate",
     1
    ]
   ],
   "nxN": 35,
   "ap": [
    10,
    50
   ],
   "vw": [
    3,
    51
   ],
   "dA": 15.2,
   "mA": 3,
   "mv": [],
   "src": "takeuchi"
  },
  "viewing_arrange": {
   "n": 46,
   "c": 25,
   "nx": [
    [
     "applying",
     24
    ],
    [
     "pickup",
     6
    ],
    [
     "viewing_scheduled",
     5
    ],
    [
     "proposing",
     4
    ],
    [
     "estimate",
     3
    ]
   ],
   "nxN": 42,
   "ap": [
    29,
    46
   ],
   "vw": [
    7,
    46
   ],
   "dA": 7,
   "mA": 2,
   "mv": [],
   "src": "takeuchi"
  },
  "viewing_scheduled": {
   "n": 19,
   "c": 9,
   "nx": [
    [
     "applying",
     10
    ],
    [
     "viewed",
     6
    ],
    [
     "pickup",
     1
    ],
    [
     "viewing_arrange",
     1
    ]
   ],
   "nxN": 18,
   "ap": [
    16,
    19
   ],
   "vw": [
    13,
    19
   ],
   "dA": 2.5,
   "mA": 2,
   "mv": [],
   "src": "takeuchi"
  },
  "interested": {
   "n": 17,
   "c": 14,
   "nx": [
    [
     "applying",
     5
    ],
    [
     "proposing",
     3
    ],
    [
     "viewing_scheduled",
     3
    ],
    [
     "pickup",
     2
    ],
    [
     "viewing_arrange",
     2
    ]
   ],
   "nxN": 15,
   "ap": [
    11,
    17
   ],
   "vw": [
    4,
    17
   ],
   "dA": 5.1,
   "mA": 3,
   "mv": [],
   "src": "takeuchi"
  },
  "viewed": {
   "n": 7,
   "c": 6,
   "nx": [
    [
     "applying",
     4
    ],
    [
     "estimate",
     1
    ]
   ],
   "nxN": 5,
   "ap": [
    4,
    7
   ],
   "vw": [
    0,
    7
   ],
   "dA": 2.4,
   "mA": 1,
   "mv": [],
   "src": "takeuchi"
  }
 },
 "cells": {
  "駅×場面": {
   "estimate > ack": {
    "n": 12,
    "nx": [
     [
      "applying",
      3
     ],
     [
      "proposing",
      3
     ],
     [
      "pickup",
      2
     ],
     [
      "viewing_arrange",
      1
     ]
    ],
    "nxN": 9,
    "src": "takeuchi"
   },
   "estimate > conditions": {
    "n": 6,
    "nx": [
     [
      "pickup",
      3
     ],
     [
      "proposing",
      2
     ]
    ],
    "nxN": 5,
    "src": "takeuchi"
   },
   "estimate > cost": {
    "n": 8,
    "nx": [
     [
      "proposing",
      4
     ],
     [
      "applying",
      2
     ],
     [
      "pickup",
      1
     ]
    ],
    "nxN": 7,
    "src": "takeuchi"
   },
   "estimate > question": {
    "n": 10,
    "nx": [
     [
      "applying",
      3
     ],
     [
      "proposing",
      2
     ],
     [
      "interested",
      1
     ],
     [
      "pickup",
      1
     ]
    ],
    "nxN": 7,
    "src": "takeuchi"
   },
   "hearing > ack": {
    "n": 14,
    "nx": [
     [
      "applying",
      4
     ],
     [
      "pickup",
      2
     ]
    ],
    "nxN": 6,
    "src": "takeuchi"
   },
   "hearing > conditions": {
    "n": 49,
    "nx": [
     [
      "pickup",
      19
     ],
     [
      "applying",
      3
     ],
     [
      "proposing",
      3
     ],
     [
      "estimate",
      1
     ]
    ],
    "nxN": 26,
    "src": "takeuchi"
   },
   "inquiry > conditions": {
    "n": 16,
    "nx": [
     [
      "pickup",
      4
     ],
     [
      "proposing",
      3
     ],
     [
      "hearing",
      2
     ],
     [
      "viewing_arrange",
      1
     ]
    ],
    "nxN": 10,
    "src": "takeuchi"
   },
   "inquiry > property_share": {
    "n": 10,
    "nx": [
     [
      "applying",
      2
     ],
     [
      "hearing",
      2
     ],
     [
      "proposing",
      2
     ],
     [
      "estimate",
      1
     ]
    ],
    "nxN": 7,
    "src": "takeuchi"
   },
   "inquiry > question": {
    "n": 10,
    "nx": [
     [
      "applying",
      4
     ],
     [
      "hearing",
      2
     ],
     [
      "viewing_arrange",
      2
     ]
    ],
    "nxN": 8,
    "src": "takeuchi"
   },
   "pickup > ack": {
    "n": 60,
    "nx": [
     [
      "proposing",
      23
     ],
     [
      "applying",
      6
     ],
     [
      "estimate",
      6
     ],
     [
      "interested",
      4
     ],
     [
      "viewing_arrange",
      4
     ]
    ],
    "nxN": 43,
    "src": "takeuchi"
   },
   "pickup > conditions": {
    "n": 18,
    "nx": [
     [
      "proposing",
      5
     ],
     [
      "interested",
      2
     ],
     [
      "viewing_arrange",
      1
     ]
    ],
    "nxN": 8,
    "src": "takeuchi"
   },
   "pickup > property_share": {
    "n": 10,
    "nx": [
     [
      "estimate",
      3
     ],
     [
      "applying",
      1
     ],
     [
      "proposing",
      1
     ]
    ],
    "nxN": 5,
    "src": "takeuchi"
   },
   "proposing > ack": {
    "n": 33,
    "nx": [
     [
      "pickup",
      5
     ],
     [
      "applying",
      2
     ]
    ],
    "nxN": 7,
    "src": "takeuchi"
   },
   "proposing > apply": {
    "n": 12,
    "nx": [
     [
      "estimate",
      4
     ],
     [
      "pickup",
      1
     ]
    ],
    "nxN": 5,
    "src": "takeuchi"
   },
   "proposing > conditions": {
    "n": 27,
    "nx": [
     [
      "pickup",
      9
     ],
     [
      "applying",
      2
     ],
     [
      "estimate",
      2
     ],
     [
      "interested",
      1
     ],
     [
      "viewing_arrange",
      1
     ]
    ],
    "nxN": 15,
    "src": "takeuchi"
   },
   "proposing > cost": {
    "n": 16,
    "nx": [
     [
      "estimate",
      6
     ],
     [
      "pickup",
      4
     ],
     [
      "viewing_arrange",
      2
     ],
     [
      "applying",
      1
     ],
     [
      "interested",
      1
     ]
    ],
    "nxN": 14,
    "src": "takeuchi"
   },
   "proposing > property_share": {
    "n": 22,
    "nx": [
     [
      "estimate",
      7
     ],
     [
      "applying",
      2
     ],
     [
      "pickup",
      1
     ],
     [
      "viewing_arrange",
      1
     ]
    ],
    "nxN": 11,
    "src": "takeuchi"
   },
   "proposing > question": {
    "n": 19,
    "nx": [
     [
      "estimate",
      6
     ],
     [
      "pickup",
      5
     ],
     [
      "applying",
      2
     ],
     [
      "interested",
      1
     ],
     [
      "viewing_scheduled",
      1
     ]
    ],
    "nxN": 15,
    "src": "takeuchi"
   },
   "viewing_arrange > ack": {
    "n": 5,
    "nx": [
     [
      "applying",
      2
     ],
     [
      "pickup",
      2
     ],
     [
      "proposing",
      1
     ]
    ],
    "nxN": 5,
    "src": "takeuchi"
   },
   "viewing_arrange > property_share": {
    "n": 10,
    "nx": [
     [
      "applying",
      6
     ],
     [
      "proposing",
      2
     ],
     [
      "estimate",
      1
     ]
    ],
    "nxN": 9,
    "src": "takeuchi"
   },
   "viewing_arrange > viewing": {
    "n": 20,
    "nx": [
     [
      "applying",
      8
     ],
     [
      "pickup",
      4
     ],
     [
      "viewing_scheduled",
      3
     ],
     [
      "estimate",
      2
     ],
     [
      "proposing",
      1
     ]
    ],
    "nxN": 18,
    "src": "takeuchi"
   },
   "viewing_scheduled > ack": {
    "n": 7,
    "nx": [
     [
      "applying",
      4
     ],
     [
      "viewed",
      2
     ]
    ],
    "nxN": 6,
    "src": "takeuchi"
   },
   "viewing_scheduled > viewing": {
    "n": 6,
    "nx": [
     [
      "applying",
      3
     ],
     [
      "viewed",
      3
     ]
    ],
    "nxN": 6,
    "src": "takeuchi"
   }
  }
 },
 "fit": {
  "apply30": {
   "n": 575,
   "convs": 183,
   "base": 0.2055,
   "station": 0.1789,
   "stationScene": 0.188,
   "stationMove": 0.1806
  },
  "viewing14": {
   "n": 575,
   "convs": 183,
   "base": 0.0806,
   "station": 0.07,
   "stationScene": 0.0719,
   "stationMove": 0.0729
  }
 },
 "excludedConvs": 196,
 "srcCounts": {
  "takeuchi": 40,
  "staff_polished": 0,
  "backoff": 0
 }
};
