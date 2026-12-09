import { LANGUAGES, parseRequest } from "./query.js";
import { LiveCaptions } from "./captions.js";

const $ = (selector) => document.querySelector(selector);
const els = {
  home: $("#home"),
  status: $("#status"),
  transcript: $("#transcript"),
  mic: $("#mic"),
  form: $("#search-form"),
  input: $("#q"),
  stage: $("#stage"),
  spinner: $("#spinner"),
  controls: $("#controls"),
  close: $("#close"),
  again: $("#again"),
  toggleList: $("#toggle-list"),
  nowTitle: $("#now-title"),
  unmute: $("#unmute"),
  toast: $("#toast"),
  drawer: $("#drawer"),
  candidates: $("#candidates"),
  captions: $("#captions"),
  captionOriginal: $("#caption-original"),
  captionJa: $("#caption-ja"),
  captionsToggle: $("#toggle-captions"),
};

const state = {
  results: [],
  index: 0,
  player: null,
  playerReady: null,
  watchdog: 0,
  toastTimer: 0,
  idleTimer: 0,
  lang: "ja", // 今の動画の言語（「英語で〇〇」で選ぶ）
  captionsOn: true, // 字幕（文字起こし＋日本語訳）を出すか
  captionTimer: 0,
  useKeyboard: false, // マイクの音声認識が使えなかったら、キーボードの音声入力に切り替える
};

// ---------------------------------------------------------------- 全画面

const isFullscreen = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement);

/** ユーザーのタップの中で呼ぶ（ブラウザはタップ以外からの全画面化を許さない）。
 *  iPhone の Safari / Brave は要素の全画面化に未対応なので、その場合は何もしない
 *  （プレイヤーは CSS で画面いっぱいに広がる。ホーム画面に追加すればアドレスバーも消える）。 */
function enterFullscreen() {
  if (isFullscreen()) return;
  const el = document.documentElement;
  const request = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!request) return;
  try {
    request.call(el)?.catch?.(() => {});
  } catch {
    /* 未対応 */
  }
}

function exitFullscreen() {
  if (!isFullscreen()) return;
  const exit = document.exitFullscreen || document.webkitExitFullscreen;
  try {
    exit?.call(document)?.catch?.(() => {});
  } catch {
    /* 未対応 */
  }
}

// ---------------------------------------------------------------- 表示

function setStatus(message, kind = "") {
  els.status.textContent = message;
  els.status.className = `status ${kind}`;
  if (!els.stage.hidden) toast(message);
}

function toast(message, ms = 2600) {
  clearTimeout(state.toastTimer);
  els.toast.textContent = message;
  els.toast.hidden = false;
  if (ms) state.toastTimer = setTimeout(() => (els.toast.hidden = true), ms);
}

function showStage() {
  els.stage.hidden = false;
  document.body.style.overflow = "hidden";
  wakeControls();
}

function closeStage() {
  clearTimeout(state.watchdog);
  clearInterval(state.captionTimer);
  captions.stop();
  captions.clear();
  state.player?.stopVideo?.();
  els.stage.hidden = true;
  els.drawer.hidden = true;
  els.unmute.hidden = true;
  els.toast.hidden = true;
  document.body.style.overflow = "";
  exitFullscreen();
  setStatus("");
  els.transcript.textContent = "";
}

/** 操作ボタンは3秒さわらないと薄くなる（動画のじゃまをしない）。 */
function wakeControls() {
  els.controls.classList.remove("idle");
  clearTimeout(state.idleTimer);
  state.idleTimer = setTimeout(() => els.controls.classList.add("idle"), 3000);
}

// ---------------------------------------------------------------- 翻訳・字幕

async function translateText(text, from, to) {
  const params = new URLSearchParams({ text, from, to });
  const res = await fetch(`api/translate?${params}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data.text;
}

// 原文（元の言語）はマイクで聞き取って画面上部に出す。日本語は YouTube プレーヤーの字幕で出す。
const captions = new LiveCaptions({
  translate: translateText,
  translateToJapanese: false,
  render: renderCaptions,
  onError: (message) => {
    toast(message, 5000);
    updateCaptionsButton();
  },
});

/** マイクで聞き取った原文（新しい文字が下から流れてくる）。聞き取り中で文字がまだ無ければ、その旨を薄く出す。 */
function renderCaptions({ original, translated, active, lang }) {
  els.captionOriginal.textContent = original || (active ? "（原文を聞き取っています…）" : "");
  els.captionOriginal.classList.toggle("waiting", !original);
  els.captionOriginal.lang = { en: "en", zh: "zh-CN", es: "es", fr: "fr", ja: "ja" }[lang] ?? "";
  els.captionJa.textContent = translated;
  els.captionJa.parentElement.hidden = !translated;
  els.captions.hidden = !original && !active;
}

function updateCaptionsButton() {
  els.captionsToggle.setAttribute("aria-pressed", String(state.captionsOn));
}

/** 原文をマイクで聞き取る必要があるか（日本語の動画なら、YouTube の日本語字幕がそのまま原文なので不要）。 */
const needsMicCaptions = () => state.lang !== "ja" && LiveCaptions.supported && !state.useKeyboard;

/** 動画が再生中なら字幕を出す（話しかけ中は動画の声と混ざるのでマイクは始めない）。 */
function startCaptionsIfPlaying() {
  const YT = window.YT;
  const playing = state.player && YT && state.player.getPlayerState?.() === YT.PlayerState.PLAYING;
  if (state.captionsOn && playing) {
    watchPlayerCaptions();
    if (needsMicCaptions() && !recognizer) captions.start(state.lang, LANGUAGES[state.lang].speech);
  }
  updateCaptionsButton();
}

const isJapaneseTrack = (t) =>
  (t?.translationLanguage?.languageCode || t?.languageCode || "").startsWith("ja");

/**
 * YouTube プレーヤー自身の字幕を日本語で出す。
 * 動画に日本語の字幕があればそれを、無ければ元の言語の字幕（自動生成を含む）を YouTube の自動翻訳で日本語にする。
 * 戻り値: "set"（日本語になっている）/ "trying"（切り替えを頼んだ）/ "pending"（字幕の一覧がまだ無い）/ "off"
 */
function applyPlayerCaptions() {
  const player = state.player;
  if (!player?.setOption) return "pending";
  try {
    if (!state.captionsOn) {
      player.unloadModule("captions");
      return "off";
    }
    player.loadModule("captions");
    if (isJapaneseTrack(player.getOption("captions", "track"))) return "set";
    const list = player.getOption("captions", "tracklist") || [];
    if (!list.length) return "pending"; // まだ読み込まれていない（または字幕の無い動画）
    const lang = (t) => t.languageCode || "";
    const want = state.lang;

    let track = list.find((t) => lang(t).startsWith("ja") && t.kind !== "asr") || list.find((t) => lang(t).startsWith("ja"));
    if (!track) {
      const source =
        list.find((t) => lang(t).startsWith(want) && t.kind !== "asr") ||
        list.find((t) => lang(t).startsWith(want)) ||
        list.find((t) => t.kind !== "asr") ||
        list[0];
      track = { ...source, translationLanguage: { languageCode: "ja", languageName: "日本語" } };
    }
    player.setOption("captions", "track", track);
    return isJapaneseTrack(player.getOption("captions", "track")) ? "set" : "trying";
  } catch {
    return "pending";
  }
}

/** 再生が始まったら、日本語字幕になるまで1秒ごとに確かめる。12秒たってもだめなら理由を出す。 */
function watchPlayerCaptions() {
  clearInterval(state.captionTimer);
  let tries = 0;
  let sawList = false;
  state.captionTimer = setInterval(() => {
    tries += 1;
    const result = applyPlayerCaptions();
    if (result === "set" || result === "off") {
      clearInterval(state.captionTimer);
      return;
    }
    if (result === "trying") sawList = true;
    if (tries >= 12) {
      clearInterval(state.captionTimer);
      toast(
        sawList
          ? "日本語字幕に切り替えられませんでした。動画の ⚙️（設定）→ 字幕 で日本語を選んでください"
          : "この動画には字幕が無いため、日本語字幕を出せません。☰ で別の動画を選べます",
        7000,
      );
    }
  }, 1000);
}

// ---------------------------------------------------------------- 音声認識

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognizer = null;

function setListening(on) {
  els.mic.classList.toggle("listening", on);
  els.again.classList.toggle("listening", on);
  els.mic.setAttribute("aria-label", on ? "聞き取りを終える" : "話しかける");
}

/** マイクの音声認識が使えないとき: 入力欄を出し、キーボードの音声入力（🎤）で話してもらう。 */
function openKeyboardInput(message = "") {
  closeStageIfOpen();
  els.form.hidden = false;
  els.input.focus(); // タップの中なら、そのままキーボードが開く
  setStatus(message);
}

function startListening({ retry = false } = {}) {
  if (!Recognition || state.useKeyboard) {
    openKeyboardInput(state.useKeyboard ? "入力欄のキーボードの🎤を押して話してください" : "");
    return;
  }
  if (recognizer) {
    recognizer.stop();
    return;
  }
  // 字幕の聞き取りと同時には使えないので止める。止めた直後はマイクが空かないので少し待つ
  const busy = captions.active;
  captions.stop();
  updateCaptionsButton();
  if (busy && !retry) {
    setStatus("聞く準備をしています…", "busy");
    setTimeout(() => startListening({ retry: true }), 600);
    return;
  }

  const rec = new Recognition();
  rec.lang = "ja-JP";
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;

  let finalText = "";
  let latest = "";
  let failed = false;
  let retryCapture = false;

  rec.onstart = () => {
    setListening(true);
    els.transcript.textContent = "";
    setStatus("聞いています…", "busy");
  };
  rec.onresult = (event) => {
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      if (result.isFinal) finalText += result[0].transcript;
      else interim += result[0].transcript;
    }
    latest = finalText + interim;
    els.transcript.textContent = latest;
    if (!els.stage.hidden) toast(latest, 0);
  };
  rec.onerror = (event) => {
    failed = true;
    if (event.error === "audio-capture" && !retry) {
      retryCapture = true; // マイクがまだ他で使われていることがあるので、1回だけやり直す
    } else if (["not-allowed", "service-not-allowed", "audio-capture"].includes(event.error)) {
      // このブラウザ（ホーム画面のアプリなど）では音声認識が使えない → キーボードの音声入力に切り替える
      state.useKeyboard = true;
      captions.stop();
      openKeyboardInput("マイクが使えないため、入力欄のキーボードの🎤で話してください");
    } else if (event.error === "no-speech") {
      setStatus("聞き取れませんでした。もう一度マイクを押してください。");
    } else if (event.error !== "aborted") {
      setStatus(`音声認識でエラーが起きました（${event.error}）`, "error");
    }
  };
  rec.onend = () => {
    recognizer = null;
    setListening(false);
    if (retryCapture) {
      setTimeout(() => startListening({ retry: true }), 700);
      return;
    }
    const text = (finalText || latest).trim();
    if (text) {
      search(text);
      return;
    }
    if (!failed) setStatus("聞き取れませんでした。もう一度マイクを押してください。");
    startCaptionsIfPlaying(); // 何も言わなかったら、止めていた字幕を再開する
  };

  recognizer = rec;
  try {
    rec.start();
  } catch (err) {
    recognizer = null;
    setStatus(`音声認識を開始できませんでした（${err.message}）`, "error");
  }
}

function closeStageIfOpen() {
  if (!els.stage.hidden) closeStage();
}

// ---------------------------------------------------------------- 検索

async function search(raw) {
  const { lang, query } = parseRequest(raw);
  if (!query) return;
  els.input.value = "";
  els.input.blur();

  showStage();
  els.drawer.hidden = true;
  els.unmute.hidden = true;
  els.spinner.hidden = false;
  els.nowTitle.textContent = `「${query}」を探しています…`;
  setStatus(`「${query}」を探しています…`, "busy");

  try {
    // 「英語で〇〇」なら〇〇をその言語に訳してから、その言語の YouTube で探す
    let searchQuery = query;
    if (lang !== "ja") {
      const name = LANGUAGES[lang].name;
      els.nowTitle.textContent = `「${query}」を${name}にしています…`;
      try {
        searchQuery = await translateText(query, "ja", lang);
      } catch {
        toast(`${name}に訳せなかったので、日本語のまま探します`);
      }
      els.nowTitle.textContent = `${name}:「${searchQuery}」を探しています…`;
      toast(`${name}:「${searchQuery}」`, 3000);
    }
    state.lang = lang;
    captions.stop();
    captions.clear();

    const params = new URLSearchParams({ q: searchQuery, lang });
    const res = await fetch(`api/search?${params}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    if (!data.results?.length) throw new Error("見つかりませんでした");
    state.results = data.results;
    renderCandidates();
    await play(0);
  } catch (err) {
    els.spinner.hidden = true;
    closeStage();
    setStatus(`「${query}」の動画を出せませんでした（${err.message}）`, "error");
  }
}

// ---------------------------------------------------------------- 再生

let apiPromise = null;
function loadYouTubeApi() {
  apiPromise ??= new Promise((resolve) => {
    if (window.YT?.Player) return resolve(window.YT);
    window.onYouTubeIframeAPIReady = () => resolve(window.YT);
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    document.head.append(script);
  });
  return apiPromise;
}

async function play(index) {
  const item = state.results[index];
  if (!item) return;
  state.index = index;
  highlightCandidate();
  els.nowTitle.textContent = item.title || "再生中";
  els.spinner.hidden = false;
  els.unmute.hidden = true;

  const YT = await loadYouTubeApi();
  if (!state.player) {
    state.playerReady = new Promise((resolve) => {
      state.player = new YT.Player("player", {
        width: "100%",
        height: "100%",
        videoId: item.id,
        playerVars: {
          autoplay: 1,
          playsinline: 1,
          cc_load_policy: 1, // YouTube の字幕を最初から出す
          cc_lang_pref: "ja",
          hl: "ja",
          rel: 0,
          fs: 1,
          iv_load_policy: 3,
          origin: location.origin,
        },
        events: {
          onReady: (event) => {
            resolve();
            event.target.unMute();
            event.target.playVideo();
          },
          onStateChange,
          onError,
          onApiChange: applyPlayerCaptions, // 字幕モジュールが読み込まれたら日本語字幕を選ぶ
        },
      });
    });
    await state.playerReady;
  } else {
    await state.playerReady;
    state.player.loadVideoById(item.id);
  }
  armWatchdog();
}

/** 音つきの自動再生をブラウザに止められたら、消音で再生して「タップで音を出す」を出す。 */
function armWatchdog() {
  clearTimeout(state.watchdog);
  state.watchdog = setTimeout(() => {
    const YT = window.YT;
    const player = state.player;
    if (!player || !YT) return;
    const st = player.getPlayerState();
    if (st !== YT.PlayerState.PLAYING && st !== YT.PlayerState.BUFFERING) {
      player.mute();
      player.playVideo();
      els.unmute.hidden = false;
    }
  }, 2500);
}

function onStateChange(event) {
  const YT = window.YT;
  if (event.data === YT.PlayerState.PLAYING) {
    els.spinner.hidden = true;
    clearTimeout(state.watchdog);
    if (state.player.isMuted()) els.unmute.hidden = false;
    startCaptionsIfPlaying(); // 日本語字幕を確かめ、必要なら原文の聞き取りを始める
  } else if (event.data === YT.PlayerState.PAUSED || event.data === YT.PlayerState.ENDED) {
    captions.stop();
    updateCaptionsButton();
    if (event.data === YT.PlayerState.ENDED) {
      els.drawer.hidden = false;
      wakeControls();
    }
  }
}

function onError(event) {
  // 101 / 150: 埋め込み再生が許可されていない動画。2 / 5 / 100: 再生できない動画
  clearTimeout(state.watchdog);
  const next = state.index + 1;
  if (next < state.results.length) {
    toast("この動画はここでは再生できないため、次の候補を再生します");
    play(next);
  } else {
    els.spinner.hidden = true;
    toast(`再生できる動画が見つかりませんでした（コード ${event.data}）`, 4000);
    els.drawer.hidden = false;
  }
}

function renderCandidates() {
  els.candidates.replaceChildren(
    ...state.results.map((item, i) => {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.index = String(i);

      const img = document.createElement("img");
      img.src = item.thumbnail;
      img.alt = "";
      img.loading = "lazy";

      const meta = document.createElement("div");
      meta.className = "meta";
      const title = document.createElement("div");
      title.className = "title";
      title.textContent = item.title || item.id;
      const channel = document.createElement("div");
      channel.className = "channel";
      channel.textContent = [item.channel, item.duration].filter(Boolean).join(" · ");
      meta.append(title, channel);

      button.append(img, meta);
      li.append(button);
      return li;
    }),
  );
}

function highlightCandidate() {
  for (const button of els.candidates.querySelectorAll("button")) {
    button.setAttribute("aria-current", String(Number(button.dataset.index) === state.index));
  }
}

// ---------------------------------------------------------------- 操作

els.mic.addEventListener("click", () => {
  enterFullscreen();
  startListening();
});

els.form.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = els.input.value.trim();
  if (!text) return;
  enterFullscreen();
  search(text);
});

els.again.addEventListener("click", () => {
  wakeControls();
  state.player?.pauseVideo?.();
  startListening();
});

els.close.addEventListener("click", closeStage);

els.toggleList.addEventListener("click", () => {
  wakeControls();
  els.drawer.hidden = !els.drawer.hidden;
});

els.candidates.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-index]");
  if (!button) return;
  enterFullscreen();
  els.drawer.hidden = true;
  play(Number(button.dataset.index));
});

els.unmute.addEventListener("click", () => {
  enterFullscreen();
  const player = state.player;
  els.unmute.hidden = true;
  if (!player) return;
  player.unMute();
  player.setVolume(100);
  player.playVideo();
  // タップの中で始めると、iOS でもマイクの聞き取りが許可されやすい
  setTimeout(startCaptionsIfPlaying, 300);
  setTimeout(() => {
    if (player.isMuted?.()) toast("動画の🔇ボタンをタップして音を出してください", 4000);
  }, 800);
});

els.captionsToggle.addEventListener("click", () => {
  wakeControls();
  const lang = LANGUAGES[state.lang];
  if (!state.captionsOn) {
    state.captionsOn = true;
    watchPlayerCaptions();
    // マイクはタップの中で始める必要がある（iPhone / iPad）
    if (needsMicCaptions()) captions.start(state.lang, lang.speech);
    toast(needsMicCaptions() ? `字幕オン：上に${lang.name}（原文）、下に日本語` : "字幕をオンにしました");
  } else if (needsMicCaptions() && !captions.active) {
    // 日本語字幕は出ているが、原文の聞き取りが止まっている → 聞き取りだけやり直す
    captions.start(state.lang, lang.speech);
    toast(`${lang.name}（原文）の聞き取りを再開しました`);
  } else {
    state.captionsOn = false;
    clearInterval(state.captionTimer);
    captions.stop();
    captions.clear();
    applyPlayerCaptions();
    toast("字幕をオフにしました");
  }
  updateCaptionsButton();
});

els.controls.addEventListener("pointerdown", wakeControls);

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !els.stage.hidden) closeStage();
});

// ---------------------------------------------------------------- 起動

loadYouTubeApi();

// ?q=猫 で開くと、すぐに検索して再生する（iOS ショートカット・Siri 用）
const initial = new URLSearchParams(location.search).get("q");
if (initial) {
  history.replaceState(null, "", location.pathname);
  search(initial);
}
