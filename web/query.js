// 話し言葉の「〜が見たい」「〜を再生して」などを取り除き、検索語だけにする。
// 例: 「YouTubeで猫の動画が見たいです」→「猫」

// 長いものから順に（「を見たい」を「見たい」より先に）。
// 「な」「の」「が」は単語の一部（バナナ、まんが）にもなるので削らない。
const SUFFIXES = [
  "してください", "ください", "お願いします", "お願い", "してほしい",
  "が見たいです", "を見たいです", "見たいです", "が見たいな", "を見たいな", "見たいな",
  "が見たい", "を見たい", "見たい",
  "が観たい", "を観たい", "観たい",
  "を見せて", "見せて", "を再生して", "再生して", "を再生",
  "を流して", "をかけて",
  "を検索して", "検索して", "を探して", "探して",
  "の動画", "動画", "のビデオ", "ビデオ",
  "です", "を",
];

const PREFIXES = [
  "youtubeで", "youtube で", "ユーチューブで", "ブレイブで", "braveで",
  "えっと", "えーと", "あの",
];

const EDGE = /^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu;
const trim = (s) => s.replace(EDGE, "");

export function cleanQuery(raw) {
  const original = trim(String(raw ?? ""));
  let text = original;
  let changed = true;
  while (changed) {
    changed = false;
    for (const suffix of SUFFIXES) {
      if (text.toLowerCase().endsWith(suffix) && text.length > suffix.length) {
        text = trim(text.slice(0, -suffix.length));
        changed = true;
        break;
      }
    }
    for (const prefix of PREFIXES) {
      if (text.toLowerCase().startsWith(prefix) && text.length > prefix.length) {
        text = trim(text.slice(prefix.length));
        changed = true;
        break;
      }
    }
  }
  return text || original;
}

// ---------------------------------------------------------------- 言語の指定

/** 話して選べる言語。speech は音声認識（字幕の文字起こし）で使う言語コード。 */
export const LANGUAGES = {
  ja: { name: "日本語", speech: "ja-JP", words: [] },
  en: { name: "英語", speech: "en-US", words: ["英語", "えいご", "エイゴ", "イングリッシュ", "english"] },
  zh: { name: "中国語", speech: "zh-CN", words: ["中国語", "ちゅうごくご", "チュウゴクゴ", "中文"] },
  es: { name: "スペイン語", speech: "es-ES", words: ["スペイン語", "すぺいんご", "スペインご"] },
  fr: { name: "フランス語", speech: "fr-FR", words: ["フランス語", "ふらんすご", "フランスご"] },
};

const LANG_WORDS = Object.entries(LANGUAGES).flatMap(([code, { words }]) => words.map((w) => [w, code]));
// 「英語で」「英語版で」。「英語の」は「英語の勉強」のように内容を指すことが多いので使わない。
const LANG_RE = new RegExp(`(${LANG_WORDS.map(([w]) => w).join("|")})(?:版)?で`, "i");

/**
 * 「英語で猫の動画が見たい」→ { lang: "en", query: "猫" }
 * 「猫の動画を英語で見たい」→ { lang: "en", query: "猫" }
 * 言語の指定が無ければ lang は "ja"。query は日本語のまま（翻訳は呼び出し側で行う）。
 */
export function parseRequest(raw) {
  const text = String(raw ?? "");
  const m = text.match(LANG_RE);
  if (!m) return { lang: "ja", query: cleanQuery(text) };
  const lang = LANG_WORDS.find(([w]) => w.toLowerCase() === m[1].toLowerCase())[1];
  const rest = text.slice(0, m.index) + text.slice(m.index + m[0].length);
  return { lang, query: cleanQuery(rest) };
}
