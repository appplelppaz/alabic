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
