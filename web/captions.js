// 再生中の動画の音声をマイクで聞き取って文字にし（元の言語）、日本語に訳して返す。
// ブラウザの音声認識は1回の聞き取りが途中で切れるので、字幕を出している間は自動でつなぎ直す。

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export class LiveCaptions {
  /**
   * @param {object} opts
   * @param {(text: string, from: string, to: string) => Promise<string>} opts.translate
   * @param {(view: { lines: {original: string, translated: string}[], interim: string }) => void} opts.render
   * @param {(message: string) => void} opts.onError
   */
  constructor({ translate, render, onError }) {
    this.translateFn = translate;
    this.render = render;
    this.onError = onError;
    this.active = false;
    this.rec = null;
    this.lines = [];
    this.interim = "";
    this.lang = "ja";
    this.speech = "ja-JP";
    this.restartTimer = 0;
    this.failures = 0;
  }

  static get supported() {
    return Boolean(Recognition);
  }

  /** @param {string} lang "ja" | "en" | "zh" | "es" | "fr"  @param {string} speech 音声認識の言語コード */
  start(lang, speech) {
    if (!Recognition) return false;
    if (this.active && this.lang === lang) return true;
    this.stop();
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
    this.interim = "";
    this.emit();
  }

  clear() {
    this.lines = [];
    this.interim = "";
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
        if (result.isFinal) this.addLine(text);
        else interim += text;
      }
      this.interim = interim;
      this.emit();
    };
    rec.onerror = (event) => {
      if (["not-allowed", "service-not-allowed", "audio-capture"].includes(event.error)) {
        this.active = false;
        this.onError("字幕を出すにはマイクが必要です。「字」ボタンを押すか、ブラウザの設定でマイクを許可してください。");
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
        this.onError("字幕の聞き取りが続けて失敗したため止めました。「字」ボタンで再開できます。");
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

  addLine(original) {
    const line = { original, translated: this.lang === "ja" ? "" : "…" };
    this.lines = [...this.lines, line].slice(-2);
    this.interim = "";
    this.emit();
    if (this.lang === "ja") return;

    const lang = this.lang;
    this.translateFn(original, lang, "ja")
      .then((text) => (line.translated = text))
      .catch(() => (line.translated = "（翻訳できませんでした）"))
      .finally(() => {
        if (this.lang === lang) this.emit();
      });
  }

  emit() {
    this.render({ lines: this.lines, interim: this.interim, active: this.active, lang: this.lang });
  }
}
