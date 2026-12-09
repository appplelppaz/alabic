// 再生中の動画の音声をマイクで聞き取って文字にし（元の言語）、同時に日本語へ訳す。
// 元の言語と日本語訳の2つを並行して流すため、話の途中（確定前）の文字も少しずつ訳す。
// ブラウザの音声認識は1回の聞き取りが途中で切れるので、字幕を出している間は自動でつなぎ直す。

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

const KEEP_SEGMENTS = 4; // 表示用に残す確定済みの文の数
const INTERIM_TRANSLATE_MS = 900; // 途中の文字を訳す間隔（翻訳APIの使いすぎを防ぐ）
const INTERIM_MIN_GROWTH = 4; // 前回訳したときから、これだけ文字が増えたら訳し直す

export class LiveCaptions {
  /**
   * @param {object} opts
   * @param {(text: string, from: string, to: string) => Promise<string>} opts.translate
   * @param {(view: { original: string, translated: string, active: boolean, lang: string }) => void} opts.render
   * @param {(message: string) => void} opts.onError
   * @param {boolean} [opts.translateToJapanese] false なら元の言語だけを出す（日本語は YouTube の字幕で出す場合）
   */
  constructor({ translate, render, onError, translateToJapanese = true }) {
    this.translateFn = translate;
    this.translateToJapanese = translateToJapanese;
    this.render = render;
    this.onError = onError;
    this.active = false;
    this.rec = null;
    this.lang = "ja";
    this.speech = "ja-JP";
    this.restartTimer = 0;
    this.failures = 0;
    this.cache = new Map();
    this.resetText();
  }

  static get supported() {
    return Boolean(Recognition);
  }

  resetText() {
    this.segments = []; // [{ original, translated }]
    this.interim = { original: "", translated: "", translatedFrom: "" };
    clearTimeout(this.interimTimer);
    this.interimTimer = 0;
    this.lastInterimTranslateAt = 0;
    this.generation = (this.generation ?? 0) + 1; // 古い翻訳の結果を捨てるため
  }

  /** @param {string} lang "ja" | "en" | "zh" | "es" | "fr"  @param {string} speech 音声認識の言語コード */
  start(lang, speech) {
    if (!Recognition) return false;
    if (this.active && this.lang === lang) return true;
    this.stop();
    if (this.lang !== lang) this.resetText();
    this.lang = lang;
    this.speech = speech;
    this.active = true;
    this.failures = 0;
    this.listen();
    return true;
  }

  stop() {
    this.active = false;
    clearTimeout(this.restartTimer);
    clearTimeout(this.interimTimer);
    const rec = this.rec;
    this.rec = null;
    if (rec) {
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        /* 止まっている */
      }
    }
    // 途中の文字は確定扱いにして残す
    if (this.interim.original) this.addSegment(this.interim.original, this.interim.translated);
    this.interim = { original: "", translated: "", translatedFrom: "" };
    this.emit();
  }

  clear() {
    this.resetText();
    this.emit();
  }

  listen() {
    if (!this.active) return;
    const rec = new Recognition();
    rec.lang = this.speech;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      this.failures = 0;
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const text = result[0].transcript.trim();
        if (!text) continue;
        if (result.isFinal) {
          // 途中で訳していた分を、確定した訳が届くまでの仮表示に使う
          this.addSegment(text, this.interim.translated);
          this.interim = { original: "", translated: "", translatedFrom: "" };
        } else {
          interim = joinText([interim, text], this.lang);
        }
      }
      this.interim.original = interim;
      if (!interim) this.interim.translated = "";
      this.scheduleInterimTranslation();
      this.emit();
    };
    rec.onerror = (event) => {
      if (["not-allowed", "service-not-allowed", "audio-capture"].includes(event.error)) {
        this.active = false;
        this.onError("字幕を出すにはマイクが必要です。「CC」ボタンを押すか、ブラウザの設定でマイクを許可してください。");
      } else if (!["no-speech", "aborted"].includes(event.error)) {
        this.failures += 1;
      }
    };
    rec.onend = () => {
      if (this.rec !== rec) return;
      this.rec = null;
      if (!this.active) return;
      if (this.failures >= 5) {
        this.active = false;
        this.onError("字幕の聞き取りが続けて失敗したため止めました。「CC」ボタンで再開できます。");
        return;
      }
      // 少し待ってから聞き取りを再開する
      this.restartTimer = setTimeout(() => this.listen(), 200);
    };

    this.rec = rec;
    try {
      rec.start();
    } catch (err) {
      this.rec = null;
      this.active = false;
      this.onError(`字幕の聞き取りを開始できませんでした（${err.message}）`);
    }
  }

  // ---------------------------------------------------------------- 翻訳

  get needsTranslation() {
    return this.translateToJapanese && this.lang !== "ja";
  }

  addSegment(original, provisional = "") {
    const segment = { original, translated: this.needsTranslation ? provisional : "" };
    this.segments = [...this.segments, segment].slice(-KEEP_SEGMENTS);
    if (!this.needsTranslation) return;
    const generation = this.generation;
    this.translate(original).then((text) => {
      if (generation !== this.generation) return;
      segment.translated = text;
      this.emit();
    });
  }

  /** 話の途中の文字も一定間隔で訳し、日本語訳が元の言語と一緒に流れるようにする。 */
  scheduleInterimTranslation() {
    if (!this.needsTranslation || !this.interim.original || this.interimTimer) return;
    const wait = Math.max(0, this.lastInterimTranslateAt + INTERIM_TRANSLATE_MS - Date.now());
    this.interimTimer = setTimeout(() => {
      this.interimTimer = 0;
      const text = this.interim.original;
      if (!text || text === this.interim.translatedFrom) return;
      if (text.length - this.interim.translatedFrom.length < INTERIM_MIN_GROWTH && this.interim.translated) {
        // 少ししか増えていなければ、次の変化を待つ
        if (text.startsWith(this.interim.translatedFrom)) return;
      }
      this.lastInterimTranslateAt = Date.now();
      const generation = this.generation;
      const interim = this.interim;
      this.translate(text).then((translated) => {
        // 訳している間に文が確定していたら、その文の仮表示として使われている
        if (generation !== this.generation || this.interim !== interim) return;
        interim.translated = translated;
        interim.translatedFrom = text;
        this.emit();
        if (this.interim.original !== text) this.scheduleInterimTranslation();
      });
    }, wait);
  }

  async translate(text) {
    const key = `${this.lang}:${text}`;
    if (!this.cache.has(key)) {
      this.cache.set(
        key,
        this.translateFn(text, this.lang, "ja").catch(() => {
          this.cache.delete(key);
          return "（翻訳できませんでした）";
        }),
      );
      if (this.cache.size > 300) this.cache.delete(this.cache.keys().next().value);
    }
    return this.cache.get(key);
  }

  // ---------------------------------------------------------------- 表示

  emit() {
    const originals = [...this.segments.map((s) => s.original), this.interim.original];
    const translations = [...this.segments.map((s) => s.translated), this.interim.translated];
    this.render({
      original: joinText(originals, this.lang),
      // 訳は文ごとに空白を入れて区切る（日本語の文が続けて読みにくくならないように）
      translated: this.needsTranslation ? translations.filter(Boolean).join(" ") : "",
      active: this.active,
      lang: this.lang,
    });
  }
}

/** 中国語・日本語は空白なしで、それ以外は空白でつなぐ。 */
export function joinText(parts, lang) {
  const sep = lang === "zh" || lang === "ja" ? "" : " ";
  return parts.filter(Boolean).join(sep);
}
