import { test } from "node:test";
import assert from "node:assert/strict";
import { parseResults, searchYouTube } from "../lib/youtube.mjs";
import { handleSearch } from "../lib/handler.mjs";

const initialData = {
  contents: {
    sectionListRenderer: {
      contents: [
        { promotedVideoRenderer: { videoId: "AAAAAAAAAAA", title: { simpleText: "広告" } } },
        {
          itemSectionRenderer: {
            contents: [
              {
                videoRenderer: {
                  videoId: "abcdefghijk",
                  title: { runs: [{ text: "かわいい" }, { text: "猫" }] },
                  ownerText: { runs: [{ text: "ねこチャンネル" }] },
                  lengthText: { simpleText: "3:21" },
                },
              },
              { videoRenderer: { videoId: "ZYXWVUTSRQP", title: { runs: [{ text: "猫2" }] } } },
              { videoRenderer: { videoId: "abcdefghijk", title: { runs: [{ text: "重複" }] } } },
            ],
          },
        },
      ],
    },
  },
};
const html = `<html><script>var ytInitialData = ${JSON.stringify(initialData)};</script></html>`;

test("videoRenderer を文書順に取り出し、広告と重複を除く", () => {
  const results = parseResults(html);
  assert.deepEqual(
    results.map((r) => r.id),
    ["abcdefghijk", "ZYXWVUTSRQP"],
  );
  assert.equal(results[0].title, "かわいい猫");
  assert.equal(results[0].channel, "ねこチャンネル");
  assert.equal(results[0].duration, "3:21");
  assert.equal(results[0].thumbnail, "https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg");
});

test("ytInitialData が無いときは videoId の正規表現で拾う", () => {
  const results = parseResults('{"videoId":"0123456789a"} {"videoId":"0123456789a"} {"videoId":"b123456789_"}');
  assert.deepEqual(
    results.map((r) => r.id),
    ["0123456789a", "b123456789_"],
  );
});

test("limit で件数を絞る", () => {
  assert.equal(parseResults(html, 1).length, 1);
});

test("searchYouTube は検索語をエンコードして動画フィルタ付きで取りに行く", async () => {
  let requested = "";
  const fetchImpl = async (url) => {
    requested = url;
    return new Response(html, { status: 200 });
  };
  const results = await searchYouTube("猫 動画", { fetchImpl });
  assert.match(requested, /search_query=%E7%8C%AB%20%E5%8B%95%E7%94%BB&sp=EgIQAQ%3D%3D&hl=ja&gl=JP$/);
  assert.equal(results.length, 2);
});

test("searchYouTube は lang に合わせて hl / gl / Accept-Language を変える", async () => {
  let requested = "";
  let headers = {};
  const fetchImpl = async (url, init) => {
    requested = url;
    headers = init.headers;
    return new Response(html, { status: 200 });
  };
  await searchYouTube("cat", { fetchImpl, lang: "en" });
  assert.match(requested, /&hl=en&gl=US$/);
  assert.match(headers["Accept-Language"], /^en-US/);
});

test("handleSearch: 不正な lang は 400", async () => {
  const res = await handleSearch(new Request("http://x/api/search?q=a&lang=xx"));
  assert.equal(res.status, 400);
});

test("handleSearch: q が無いと 400", async () => {
  const res = await handleSearch(new Request("http://x/api/search"));
  assert.equal(res.status, 400);
});
