import { cleanQuery } from "./query.js";

const $ = (selector) => document.querySelector(selector);
const els = {
  home: $("#home"),
  status: $("#status"),
  transcript: $("#transcript"),
  mic: $("#mic"),
  form: $("#search-form"),
  input: $("#q"),
  historySection: $("#history-section"),
  history: $("#history"),
  clearHistory: $("#clear-history"),
  installHint: $("#install-hint"),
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
};

const state = {
  results: [],
  index: 0,
  player: null,
  playerReady: null,
  watchdog: 0,
  toastTimer: 0,
  idleTimer: 0,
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
  state.player?.stopVideo?.();
  els.stage.hidden = true;
  els.drawer.hidden = true;
  els.unmute.hidden = true;
  els.toast.hidden = true;
  document.body.style.overflow = "";
  exitFullscreen();
  setStatus("マイクを押して、見たい動画を話してください");
  els.transcript.textContent = "";
}

/** 操作ボタンは3秒さわらないと薄くなる（動画のじゃまをしない）。 */
function wakeControls() {
  els.controls.classList.remove("idle");
  clearTimeout(state.idleTimer);
  state.idleTimer = setTimeout(() => els.controls.classList.add("idle"), 3000);
}

// ---------------------------------------------------------------- 音声認識

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognizer = null;

function setListening(on) {
  els.mic.classList.toggle("listening", on);
  els.again.classList.toggle("listening", on);
  els.mic.setAttribute("aria-label", on ? "聞き取りを終える" : "話しかける");
}

function startListening() {
  if (!Recognition) {
    // 音声認識が使えないブラウザ: キーボードの音声入力（🎤）で話してもらう
    closeStageIfOpen();
    els.input.focus();
    setStatus("キーボードの🎤（音声入力）で話して、▶ を押してください");
    return;
  }
  if (recognizer) {
    recognizer.stop();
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
    if (event.error === "not-allowed" || event.error === "service-not-allowed") {
      setStatus("マイクが許可されていません。ブラウザの設定でこのサイトのマイクを許可してください。", "error");
    } else if (event.error === "no-speech") {
      setStatus("聞き取れませんでした。もう一度マイクを押してください。");
    } else if (event.error !== "aborted") {
      setStatus(`音声認識でエラーが起きました（${event.error}）`, "error");
    }
  };
  rec.onend = () => {
    recognizer = null;
    setListening(false);
    const text = (finalText || latest).trim();
    if (text) search(text);
    else if (!failed) setStatus("聞き取れませんでした。もう一度マイクを押してください。");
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
  const query = cleanQuery(raw);
  if (!query) return;
  remember(query);
  els.input.value = "";
  els.input.blur();

  showStage();
  els.drawer.hidden = true;
  els.unmute.hidden = true;
  els.spinner.hidden = false;
  els.nowTitle.textContent = `「${query}」を探しています…`;
  setStatus(`「${query}」を探しています…`, "busy");

  try {
    const res = await fetch(`api/search?q=${encodeURIComponent(query)}`);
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
  } else if (event.data === YT.PlayerState.ENDED) {
    els.drawer.hidden = false;
    wakeControls();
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

// ---------------------------------------------------------------- 履歴

const HISTORY_KEY = "voicetube.history";

function loadHistory() {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY)) ?? [];
  } catch {
    return [];
  }
}

function remember(query) {
  const list = [query, ...loadHistory().filter((q) => q !== query)].slice(0, 20);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
  renderHistory();
}

function renderHistory() {
  const list = loadHistory();
  els.historySection.hidden = list.length === 0;
  els.history.replaceChildren(
    ...list.map((query) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = query;
      button.addEventListener("click", () => {
        enterFullscreen();
        search(query);
      });
      return button;
    }),
  );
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
  setTimeout(() => {
    if (player.isMuted?.()) toast("動画の🔇ボタンをタップして音を出してください", 4000);
  }, 800);
});

els.controls.addEventListener("pointerdown", wakeControls);

els.clearHistory.addEventListener("click", () => {
  localStorage.removeItem(HISTORY_KEY);
  renderHistory();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !els.stage.hidden) closeStage();
});

// ---------------------------------------------------------------- 起動

const isStandalone =
  window.matchMedia("(display-mode: fullscreen)").matches ||
  window.matchMedia("(display-mode: standalone)").matches ||
  navigator.standalone === true;
const isIPhone = /iPhone|iPod/.test(navigator.userAgent);
els.installHint.hidden = !(isIPhone && !isStandalone);

if (!Recognition) {
  els.status.textContent = "▶ の横の入力欄で、キーボードの🎤（音声入力）を使って話してください";
}

renderHistory();
loadYouTubeApi();

// ?q=猫 で開くと、すぐに検索して再生する（iOS ショートカット・Siri 用）
const initial = new URLSearchParams(location.search).get("q");
if (initial) {
  history.replaceState(null, "", location.pathname);
  search(initial);
}
