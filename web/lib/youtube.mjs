// YouTube の検索結果ページから動画の一覧を取り出す（APIキー不要）。
// ページ構造が変わったときのために、取り出せなければ videoId の正規表現で拾う。

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

// 言語ごとの YouTube の表示言語（hl）・地域（gl）。その言語の動画が上に来やすくなる。
const REGIONS = {
  ja: { hl: "ja", gl: "JP", accept: "ja-JP,ja;q=0.9" },
  en: { hl: "en", gl: "US", accept: "en-US,en;q=0.9" },
  zh: { hl: "zh-CN", gl: "SG", accept: "zh-CN,zh;q=0.9" },
  es: { hl: "es", gl: "ES", accept: "es-ES,es;q=0.9" },
  fr: { hl: "fr", gl: "FR", accept: "fr-FR,fr;q=0.9" },
};

export async function searchYouTube(query, { limit = 10, fetchImpl = fetch, lang = "ja" } = {}) {
  const region = REGIONS[lang] ?? REGIONS.ja;
  // sp=EgIQAQ== は「種類: 動画」のフィルタ（チャンネル・再生リストを除く）
  const url =
    `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}` +
    `&sp=EgIQAQ%3D%3D&hl=${region.hl}&gl=${region.gl}`;
  const res = await fetchImpl(url, {
    headers: {
      "Accept-Language": region.accept,
      "User-Agent": UA,
      Cookie: "SOCS=CAI; CONSENT=YES+1",
    },
  });
  if (!res.ok) throw new Error(`YouTube responded ${res.status}`);
  return parseResults(await res.text(), limit);
}

export function parseResults(html, limit = 10) {
  const results = [];
  const seen = new Set();
  const add = (item) => {
    if (!item.id || seen.has(item.id)) return;
    seen.add(item.id);
    results.push(item);
  };

  const data = extractInitialData(html);
  if (data) {
    walk(data, (v) =>
      add({
        id: v.videoId,
        title: text(v.title),
        channel: text(v.ownerText) || text(v.longBylineText),
        duration: text(v.lengthText),
        thumbnail: `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`,
      }),
    );
  }
  if (results.length === 0) {
    for (const m of html.matchAll(/"videoId":"([A-Za-z0-9_-]{11})"/g)) {
      add({ id: m[1], title: "", channel: "", duration: "", thumbnail: `https://i.ytimg.com/vi/${m[1]}/mqdefault.jpg` });
    }
  }
  return results.slice(0, limit);
}

function extractInitialData(html) {
  const m =
    html.match(/var ytInitialData\s*=\s*(\{.*?\});\s*<\/script>/s) ||
    html.match(/window\["ytInitialData"\]\s*=\s*(\{.*?\});/s);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
}

// 文書順にたどって videoRenderer を見つける（広告は promotedVideoRenderer なので入らない）
function walk(node, visit) {
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
  } else if (node && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      if (key === "videoRenderer" && value?.videoId) visit(value);
      else walk(value, visit);
    }
  }
}

function text(t) {
  if (!t) return "";
  if (typeof t.simpleText === "string") return t.simpleText;
  if (Array.isArray(t.runs)) return t.runs.map((r) => r.text).join("");
  return "";
}
