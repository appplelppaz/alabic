import { test } from "node:test";
import assert from "node:assert/strict";

// captions.js はブラウザ用（window を参照する）なので、最小限の window を用意して読み込む
globalThis.window = {};
const { joinText } = await import("../captions.js");

test("joinText: 英語などは空白で、中国語・日本語は空白なしでつなぐ", () => {
  assert.equal(joinText(["Hello", "", "world"], "en"), "Hello world");
  assert.equal(joinText(["你好", "世界"], "zh"), "你好世界");
  assert.equal(joinText(["こんにちは", "世界"], "ja"), "こんにちは世界");
});
