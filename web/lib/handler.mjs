import { searchYouTube } from "./youtube.mjs";
import { LANGS, translate } from "./translate.mjs";

// Web 標準の Request/Response で書いてあるので Vercel・Netlify・ローカルサーバで共通に使える。

// GET /api/search?q=...&lang=en → { query, results: [{ id, title, channel, duration, thumbnail }] }
export async function handleSearch(request) {
  const params = new URL(request.url).searchParams;
  const q = params.get("q")?.trim() ?? "";
  const lang = params.get("lang") ?? "ja";
  if (!q) return json({ error: "q を指定してください" }, 400);
  if (q.length > 200) return json({ error: "q が長すぎます" }, 400);
  if (!LANGS.includes(lang)) return json({ error: "lang が不正です" }, 400);
  try {
    const results = await searchYouTube(q, { lang });
    return json({ query: q, results }, 200, { "Cache-Control": "public, max-age=60, s-maxage=600" });
  } catch (err) {
    return json({ error: String(err?.message ?? err) }, 502);
  }
}

// GET /api/translate?text=...&from=ja&to=en → { text }
export async function handleTranslate(request) {
  const params = new URL(request.url).searchParams;
  const text = params.get("text")?.trim() ?? "";
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  // YouTube のページで動く 2行字幕（userscripts/）からも呼べるようにする
  const origin = request.headers.get("origin") ?? "";
  const cors = /^https:\/\/(m|www)\.youtube\.com$/.test(origin)
    ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" }
    : {};
  if (!text) return json({ error: "text を指定してください" }, 400, cors);
  if (text.length > 500) return json({ error: "text が長すぎます" }, 400, cors);
  if (!LANGS.includes(from) || !LANGS.includes(to)) return json({ error: "from / to が不正です" }, 400, cors);
  try {
    const translated = await translate(text, from, to);
    return json({ text: translated }, 200, {
      // YouTube から来たときは CDN に溜めない（Origin ごとに応答のヘッダーが違うため）
      "Cache-Control": origin && cors.Vary ? "private, max-age=3600" : "public, max-age=3600, s-maxage=86400",
      ...cors,
    });
  } catch (err) {
    return json({ error: String(err?.message ?? err) }, 502, cors);
  }
}

function json(body, status, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}
