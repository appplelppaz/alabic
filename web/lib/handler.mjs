import { searchYouTube } from "./youtube.mjs";

// GET /api/search?q=... → { query, results: [{ id, title, channel, duration, thumbnail }] }
// Web 標準の Request/Response で書いてあるので Vercel・Netlify・ローカルサーバで共通に使える。
export async function handleSearch(request) {
  const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (!q) return json({ error: "q を指定してください" }, 400);
  if (q.length > 200) return json({ error: "q が長すぎます" }, 400);
  try {
    const results = await searchYouTube(q);
    return json({ query: q, results }, 200, { "Cache-Control": "public, max-age=60, s-maxage=600" });
  } catch (err) {
    return json({ error: String(err?.message ?? err) }, 502);
  }
}

function json(body, status, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}
