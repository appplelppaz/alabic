import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../userscripts/youtube-dual-captions.user.js", import.meta.url), "utf8");
const sandbox = { module: { exports: {} }, URLSearchParams };
vm.runInNewContext(source, sandbox);
const { detectLang, LangVote } = sandbox.module.exports;

test("detectLang: かな・漢字", () => {
  assert.equal(detectLang("今日はパスタを作ります"), "ja");
  assert.equal(detectLang("今天我们来做意大利面"), "zh");
});

test("detectLang: 英語・スペイン語・フランス語", () => {
  assert.equal(detectLang("And then here is the side profile of the car"), "en");
  assert.equal(detectLang("Hoy vamos a cocinar la pasta con los tomates"), "es");
  assert.equal(detectLang("Aujourd'hui je vous montre la recette des pâtes"), "fr");
  assert.equal(detectLang("¿Qué tal?"), "es");
  assert.equal(detectLang("OK"), "en"); // 手がかりが無ければ英語
});

test("LangVote: 短い行に引きずられない", () => {
  const vote = new LangVote();
  vote.add("And then here is the side profile of the car, again very clean");
  vote.add("Ça va"); // フランス語っぽい短い行
  assert.equal(vote.current, "en");
  vote.reset();
  assert.equal(vote.current, "en");
});

test("ヘッダー: Userscripts 用のメタデータがある", () => {
  assert.match(source, /\/\/ @match\s+https:\/\/m\.youtube\.com\/\*/);
  assert.match(source, /\/\/ @grant\s+GM\.xmlHttpRequest/);
});
