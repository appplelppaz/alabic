import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanQuery } from "../query.js";

const cases = [
  ["YouTubeで猫の動画が見たいです", "猫"],
  ["米津玄師のLemonを再生して", "米津玄師のLemon"],
  ["えっと、ポケモンの動画を見せてください。", "ポケモン"],
  ["バナナの動画", "バナナ"], // 「な」を削らない
  ["まんがを見たい", "まんが"], // 「が」を削らない
  ["追いかけて", "追いかけて"], // 「かけて」を削らない
  ["動画", "動画"], // 全部消えるときは元のまま
  ["  ドラえもん！ ", "ドラえもん"],
];

for (const [input, expected] of cases) {
  test(`${input} → ${expected}`, () => assert.equal(cleanQuery(input), expected));
}

import { parseRequest } from "../query.js";

const requests = [
  ["英語で猫の動画が見たい", { lang: "en", query: "猫" }],
  ["猫の動画を英語で見たい", { lang: "en", query: "猫" }],
  ["中国語で料理を再生して", { lang: "zh", query: "料理" }],
  ["スペイン語でサッカー", { lang: "es", query: "サッカー" }],
  ["YouTubeでフランス語でパリの動画", { lang: "fr", query: "パリ" }],
  ["English版でニュース", { lang: "en", query: "ニュース" }],
  ["英語の勉強の動画", { lang: "ja", query: "英語の勉強" }], // 「英語の」は内容なので言語指定にしない
  ["米津玄師のLemon", { lang: "ja", query: "米津玄師のLemon" }],
];

for (const [input, expected] of requests) {
  test(`parseRequest: ${input}`, () => assert.deepEqual(parseRequest(input), expected));
}
