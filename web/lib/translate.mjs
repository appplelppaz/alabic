// 翻訳。環境変数 DEEPL_API_KEY があれば DeepL、無ければ MyMemory（無料・キー不要・1日の上限あり）を使う。

export const LANGS = ["ja", "en", "zh", "es", "fr"];

const DEEPL_SOURCE = { ja: "JA", en: "EN", zh: "ZH", es: "ES", fr: "FR" };
const DEEPL_TARGET = { ja: "JA", en: "EN-US", zh: "ZH-HANS", es: "ES", fr: "FR" };
const MYMEMORY = { ja: "ja-JP", en: "en-US", zh: "zh-CN", es: "es-ES", fr: "fr-FR" };

const MAX_CHARS = 450; // MyMemory は1回 500 バイトまで

export async function translate(text, from, to, { fetchImpl = fetch, env = defaultEnv() } = {}) {
  const input = String(text ?? "").trim().slice(0, MAX_CHARS);
  if (!input || from === to) return input;
  if (!LANGS.includes(from) || !LANGS.includes(to)) throw new Error(`unsupported language: ${from} → ${to}`);

  if (env.DEEPL_API_KEY) return deepl(input, from, to, env.DEEPL_API_KEY, fetchImpl);
  return mymemory(input, from, to, env.MYMEMORY_EMAIL, fetchImpl);
}

async function deepl(text, from, to, key, fetchImpl) {
  const host = key.endsWith(":fx") ? "api-free.deepl.com" : "api.deepl.com";
  const res = await fetchImpl(`https://${host}/v2/translate`, {
    method: "POST",
    headers: { Authorization: `DeepL-Auth-Key ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ text: [text], source_lang: DEEPL_SOURCE[from], target_lang: DEEPL_TARGET[to] }),
  });
  if (!res.ok) throw new Error(`DeepL responded ${res.status}`);
  const data = await res.json();
  return data.translations?.[0]?.text ?? "";
}

async function mymemory(text, from, to, email, fetchImpl) {
  let url =
    `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}` +
    `&langpair=${MYMEMORY[from]}%7C${MYMEMORY[to]}`;
  if (email) url += `&de=${encodeURIComponent(email)}`;
  const res = await fetchImpl(url);
  const data = await res.json().catch(() => null);
  const status = Number(data?.responseStatus ?? res.status);
  if (!res.ok || status !== 200 || !data?.responseData) {
    throw new Error(`MyMemory responded ${status}`);
  }
  return decodeEntities(data.responseData.translatedText ?? "");
}

function decodeEntities(s) {
  return s
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function defaultEnv() {
  return typeof process !== "undefined" && process.env ? process.env : {};
}
