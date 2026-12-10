import { test } from "node:test";
import assert from "node:assert/strict";
import { translate } from "../lib/translate.mjs";
import { handleTranslate } from "../lib/handler.mjs";

test("同じ言語なら翻訳しない", async () => {
  const fetchImpl = async () => assert.fail("fetch されてはいけない");
  assert.equal(await translate("猫", "ja", "ja", { fetchImpl, env: {} }), "猫");
});

test("キーが無ければ MyMemory を使う", async () => {
  let url = "";
  const fetchImpl = async (u) => {
    url = u;
    return Response.json({ responseStatus: 200, responseData: { translatedText: "cat&#39;s" } });
  };
  assert.equal(await translate("猫", "ja", "en", { fetchImpl, env: {} }), "cat's");
  assert.match(url, /^https:\/\/api\.mymemory\.translated\.net\/get\?q=%E7%8C%AB&langpair=ja-JP%7Cen-US$/);
});

test("MyMemory の上限エラーは例外にする", async () => {
  const fetchImpl = async () => Response.json({ responseStatus: 429, responseData: { translatedText: "MYMEMORY WARNING" } });
  await assert.rejects(translate("猫", "ja", "en", { fetchImpl, env: {} }), /429/);
});

test("DEEPL_API_KEY があれば DeepL（:fx は無料版のホスト）", async () => {
  let call;
  const fetchImpl = async (url, init) => {
    call = { url, init };
    return Response.json({ translations: [{ text: "猫" }] });
  };
  const out = await translate("cat", "en", "ja", { fetchImpl, env: { DEEPL_API_KEY: "abc:fx" } });
  assert.equal(out, "猫");
  assert.equal(call.url, "https://api-free.deepl.com/v2/translate");
  assert.equal(call.init.headers.Authorization, "DeepL-Auth-Key abc:fx");
  assert.deepEqual(JSON.parse(call.init.body), { text: ["cat"], source_lang: "EN", target_lang: "JA" });
});

test("中国語は DeepL では ZH-HANS に訳す", async () => {
  let body;
  const fetchImpl = async (_url, init) => {
    body = JSON.parse(init.body);
    return Response.json({ translations: [{ text: "猫" }] });
  };
  await translate("猫", "ja", "zh", { fetchImpl, env: { DEEPL_API_KEY: "k" } });
  assert.equal(body.target_lang, "ZH-HANS");
});

test("handleTranslate: 不正な言語は 400", async () => {
  const res = await handleTranslate(new Request("http://x/api/translate?text=a&from=ja&to=de"));
  assert.equal(res.status, 400);
});

test("handleTranslate: YouTube のページからは CORS を許可する", async () => {
  const req = new Request("http://x/api/translate?text=a&from=ja&to=de", { headers: { origin: "https://m.youtube.com" } });
  const res = await handleTranslate(req);
  assert.equal(res.status, 400);
  assert.equal(res.headers.get("access-control-allow-origin"), "https://m.youtube.com");
  const other = await handleTranslate(
    new Request("http://x/api/translate?text=a&from=ja&to=de", { headers: { origin: "https://evil.example" } }),
  );
  assert.equal(other.headers.get("access-control-allow-origin"), null);
});
