// ==UserScript==
// @name         YouTube 2行字幕（原文＋日本語）
// @namespace    https://voicetube-yt.netlify.app/
// @version      1.0.0
// @description  YouTube の字幕（自動生成を含む）を読み取り、原文の下に日本語訳を出す
// @match        https://m.youtube.com/*
// @match        https://www.youtube.com/*
// @grant        GM.xmlHttpRequest
// @run-at       document-idle
// @updateURL    https://voicetube-yt.netlify.app/userscripts/youtube-dual-captions.user.js
// @downloadURL  https://voicetube-yt.netlify.app/userscripts/youtube-dual-captions.user.js
// ==/UserScript==

/*
 * しくみ
 * - YouTube プレーヤーが画面に出している字幕（.ytp-caption-segment）を 0.25 秒ごとに読む
 * - その文の言語を見分け（英語・中国語・スペイン語・フランス語）、VoiceTube の翻訳 API で日本語にする
 * - YouTube の字幕は隠し、代わりに「原文（白）＋日本語（黄）」の2行をプレーヤーの中に出す
 *   （プレーヤーの中に置くので、YouTube の全画面でも消えない）
 * - 日本語の動画や、字幕が出ていないときは何もしない
 */

const API = "https://voicetube-yt.netlify.app/api/translate";
const POLL_MS = 250;
const SETTLE_MS = 600; // 字幕が書き換わり終わるのを待つ時間
const MAX_WAIT_MS = 1500; // 書き換わり続けていても、この間隔で訳す（自動生成字幕は1語ずつ増えるため）
const CLEAR_MS = 1200; // 字幕が消えてから2行字幕を消すまで

// ---------------------------------------------------------------- 言語の見分け

const STOPWORDS = {
  en: "the and is are you to of that it this was for with have be not on what we they i",
  es: "el la los las de que y en es por una para con no se lo del al como pero muy más",
  fr: "le la les de et est que un une des je vous pas en du dans pour il ce qui sur avec",
};
const STOP = Object.fromEntries(Object.entries(STOPWORDS).map(([k, v]) => [k, new Set(v.split(" "))]));

/** 字幕の文がどの言語かを返す（ja / zh / en / es / fr）。 */
function detectLang(text) {
  if (/[぀-ヿ]/.test(text)) return "ja"; // かな
  if (/[一-鿿]/.test(text)) return "zh";
  const score = { en: 0, es: 0, fr: 0 };
  if (/[ñ¿¡]/i.test(text)) score.es += 3;
  if (/[çœèêëàâîôûù]/i.test(text)) score.fr += 3;
  if (/[áíóú]/i.test(text)) score.es += 1;
  for (const word of text.toLowerCase().match(/[a-zà-ÿœ']+/g) ?? []) {
    for (const lang of Object.keys(score)) if (STOP[lang].has(word)) score[lang] += 1;
  }
  const best = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
  return best[1] > 0 ? best[0] : "en";
}

/** 1本の動画の中で言語が行ごとにぶれないよう、多数決で決める。 */
class LangVote {
  constructor() {
    this.reset();
  }
  reset() {
    this.counts = {};
  }
  add(text) {
    const lang = detectLang(text);
    this.counts[lang] = (this.counts[lang] ?? 0) + Math.min(text.length, 80);
    return this.current;
  }
  get current() {
    const entries = Object.entries(this.counts).sort((a, b) => b[1] - a[1]);
    return entries[0]?.[0] ?? "en";
  }
}

// ---------------------------------------------------------------- 翻訳

const cache = new Map();

function request(url) {
  // GM.xmlHttpRequest は拡張機能から送るので、YouTube のページの制限（CSP）を受けない
  if (typeof GM !== "undefined" && GM.xmlHttpRequest) {
    return new Promise((resolve, reject) => {
      GM.xmlHttpRequest({
        method: "GET",
        url,
        onload: (res) => {
          try {
            const data = JSON.parse(res.responseText);
            if (res.status >= 400) reject(new Error(data.error || `HTTP ${res.status}`));
            else resolve(data);
          } catch (err) {
            reject(err);
          }
        },
        onerror: () => reject(new Error("通信エラー")),
      });
    });
  }
  return fetch(url).then(async (res) => {
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  });
}

function translate(text, from) {
  const key = `${from}:${text}`;
  if (!cache.has(key)) {
    const params = new URLSearchParams({ text: text.slice(0, 450), from, to: "ja" });
    const promise = request(`${API}?${params}`).then((data) => data.text || "");
    promise.catch(() => cache.delete(key)); // 失敗したものは次にやり直す
    cache.set(key, promise);
    if (cache.size > 300) cache.delete(cache.keys().next().value);
  }
  return cache.get(key);
}

// ---------------------------------------------------------------- 表示

const STYLE = `
.vtdc-box {
  position: absolute; left: 50%; bottom: 9%; transform: translateX(-50%);
  width: max-content; max-width: 92%; z-index: 60; pointer-events: none;
  display: grid; gap: 2px; padding: 6px 12px; border-radius: 8px;
  background: rgba(8, 8, 8, 0.72); text-align: center;
  font-family: -apple-system, "Hiragino Sans", sans-serif; line-height: 1.35;
  font-size: clamp(15px, 2.3vw, 30px);
}
.vtdc-box[hidden] { display: none; }
.vtdc-original { color: #fff; font-weight: 600; }
.vtdc-ja { color: #ffe066; font-weight: 600; }
.vtdc-ja:empty { display: none; }
.vtdc-active .ytp-caption-window-container { opacity: 0 !important; }
`;

function ensureUi(player) {
  if (!document.getElementById("vtdc-style")) {
    const style = document.createElement("style");
    style.id = "vtdc-style";
    style.textContent = STYLE;
    (document.head || document.documentElement).append(style);
  }
  let box = player.querySelector(".vtdc-box");
  if (!box) {
    box = document.createElement("div");
    box.className = "vtdc-box";
    box.hidden = true;
    const original = document.createElement("div");
    original.className = "vtdc-original";
    const ja = document.createElement("div");
    ja.className = "vtdc-ja";
    ja.lang = "ja";
    box.append(original, ja);
    player.append(box);
  }
  return box;
}

// ---------------------------------------------------------------- 字幕の読み取り

function readCaption(player) {
  const parts = [...player.querySelectorAll(".ytp-caption-segment")].map((el) => el.textContent.trim());
  return parts.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}

function start() {
  const vote = new LangVote();
  let videoId = "";
  let shown = ""; // いま2行字幕に出している原文
  let pending = ""; // 訳す候補
  let changedAt = 0;
  let translatedAt = 0;
  let lastSeenAt = 0;
  let seq = 0;

  const show = (player, box, original, ja) => {
    box.children[0].textContent = original;
    if (ja !== undefined) box.children[1].textContent = ja;
    box.hidden = !original;
    player.classList.toggle("vtdc-active", Boolean(original));
  };

  const runTranslation = (player, box, text) => {
    const lang = vote.current;
    translatedAt = Date.now();
    shown = text;
    show(player, box, text);
    if (lang === "ja") {
      show(player, box, text, "");
      return;
    }
    const mine = ++seq;
    translate(text, lang)
      .then((ja) => {
        if (mine === seq) show(player, box, shown, ja);
      })
      .catch(() => {
        /* 訳せなかった行は原文だけ出す */
      });
  };

  setInterval(() => {
    const player = document.querySelector(".html5-video-player");
    if (!player) return;
    const id = new URLSearchParams(location.search).get("v") || location.pathname;
    if (id !== videoId) {
      videoId = id;
      vote.reset();
      shown = pending = "";
    }
    const box = ensureUi(player);
    const text = readCaption(player);
    const now = Date.now();

    if (!text) {
      if (shown && now - lastSeenAt > CLEAR_MS) {
        shown = pending = "";
        show(player, box, "", "");
      }
      return;
    }
    lastSeenAt = now;
    if (text !== pending) {
      pending = text;
      changedAt = now;
      vote.add(text);
    }
    if (vote.current === "ja") {
      // 日本語の動画は YouTube の字幕をそのまま見せる
      if (shown) show(player, box, "", "");
      shown = "";
      return;
    }
    if (pending === shown) return;
    // 書き換わり終わった、または書き換わり続けて一定時間たった → 訳す
    if (now - changedAt >= SETTLE_MS || now - translatedAt >= MAX_WAIT_MS) {
      runTranslation(player, box, pending);
    } else if (!shown) {
      show(player, box, pending); // 最初の行は訳を待たずに原文を出す
    }
  }, POLL_MS);
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { detectLang, LangVote }; // テスト用
} else {
  start();
}
