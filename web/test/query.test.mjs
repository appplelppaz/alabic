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
