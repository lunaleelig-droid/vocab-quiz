/* somedaytalks 쉐도잉 — core logic + browser UI (no dependencies, no audio files)
 *
 * Core (text splitter, voice picker, shadowing engine) is exported as
 * `ShadowingCore` and via module.exports so it can be smoke-tested in QuickJS/Node.
 */
(function (global) {
  "use strict";

  /* ============================================================
   * 1. Text utilities
   * ============================================================ */

  var ABBREVIATIONS = {
    "mr": 1, "mrs": 1, "ms": 1, "dr": 1, "prof": 1, "sr": 1, "jr": 1, "st": 1, "vs": 1, "etc": 1,
    "e.g": 1, "i.e": 1, "u.s": 1, "u.k": 1, "a.m": 1, "p.m": 1, "no": 1, "vol": 1, "fig": 1, "approx": 1,
    "dept": 1, "est": 1, "inc": 1, "ltd": 1, "co": 1, "corp": 1, "mt": 1, "ft": 1, "rev": 1, "gen": 1,
    "gov": 1, "sen": 1, "rep": 1, "capt": 1, "col": 1, "sgt": 1, "lt": 1, "ph.d": 1,
    "jan": 1, "feb": 1, "mar": 1, "apr": 1, "jun": 1, "jul": 1, "aug": 1, "sep": 1, "sept": 1, "oct": 1, "nov": 1, "dec": 1
  };

  function normalizeSpace(text) {
    return String(text == null ? "" : text)
      .replace(/\u00a0/g, " ")
      .replace(/\r\n?/g, "\n")
      .replace(/[ \t]+/g, " ");
  }

  function splitSentences(paragraph) {
    var text = normalizeSpace(paragraph).replace(/\n+/g, " ").trim();
    if (!text) return [];
    var out = [];
    var start = 0;
    var len = text.length;
    for (var i = 0; i < len; i++) {
      var ch = text.charAt(i);
      if (ch !== "." && ch !== "!" && ch !== "?") continue;
      var j = i;
      while (j + 1 < len && /[.!?]/.test(text.charAt(j + 1))) j++;
      var end = j + 1;
      while (end < len && /["'\u2019\u201d)\]]/.test(text.charAt(end))) end++;
      if (end < len && !/\s/.test(text.charAt(end))) { i = j; continue; }
      if (text.charAt(j) === ".") {
        var before = text.slice(start, i);
        var m = before.match(/([A-Za-z0-9.]+)$/);
        var token = m ? m[1].toLowerCase().replace(/\.+$/, "") : "";
        if (token && ABBREVIATIONS[token]) { i = j; continue; }
        if (token && /^[a-z]$/.test(token)) { i = j; continue; }
        if (token && /^[0-9]+$/.test(token)) { i = j; continue; }
      }
      var k = end;
      while (k < len && /\s/.test(text.charAt(k))) k++;
      if (k < len) {
        var next = text.charAt(k);
        if (!/[A-Z0-9"\u201c'\u2018(\[]/.test(next)) { i = j; continue; }
      }
      var sentence = text.slice(start, end).trim();
      if (sentence) out.push(sentence);
      start = k;
      i = k - 1;
    }
    var tail = text.slice(start).trim();
    if (tail) out.push(tail);
    return out;
  }

  function parsePlainText(input) {
    var raw = normalizeSpace(input);
    var blocks = [];
    var para = [];
    var flush = function () {
      if (para.length) {
        blocks.push({ type: "p", text: para.join(" ").replace(/\s+/g, " ").trim() });
        para = [];
      }
    };
    var lines = raw.split("\n");
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) { flush(); continue; }
      var h = line.match(/^#{1,6}\s+(.+)$/);
      if (h) { flush(); blocks.push({ type: "h", text: h[1].trim() }); continue; }
      if (/^[-*_]{3,}$/.test(line)) { flush(); continue; }
      para.push(line);
    }
    flush();
    return blocks.filter(function (b) { return b.text; });
  }

  function getBlocks(article) {
    if (article && Array.isArray(article.blocks) && article.blocks.length) {
      return article.blocks.filter(function (b) { return b && typeof b.text === "string" && b.text.trim(); });
    }
    return parsePlainText(article && article.text ? article.text : "");
  }

  function buildSentenceList(article) {
    var blocks = getBlocks(article);
    var out = [];
    for (var bi = 0; bi < blocks.length; bi++) {
      var block = blocks[bi];
      var parts = splitSentences(block.text);
      for (var si = 0; si < parts.length; si++) {
        out.push({ text: parts[si], block: bi, type: block.type || "p", first: si === 0 });
      }
    }
    return out;
  }

  function wordCount(text) {
    var parts = String(text || "").trim().split(/\s+/);
    var n = 0;
    for (var i = 0; i < parts.length; i++) {
      if (/[A-Za-z0-9]/.test(parts[i])) n++;
    }
    return n;
  }

  function articleStats(article) {
    var list = buildSentenceList(article);
    var words = 0;
    for (var i = 0; i < list.length; i++) words += wordCount(list[i].text);
    return { sentences: list.length, words: words };
  }

  function articlePlainText(article) {
    return getBlocks(article).map(function (b) { return b.text; }).join("\n");
  }

  /* ============================================================
   * 2. Voice helpers
   * ============================================================ */

  function normalizeLang(lang) {
    return String(lang || "").toLowerCase().replace(/_/g, "-");
  }

  var NOVELTY_NAMES = [
    "bad news", "good news", "bahh", "bells", "boing", "bubbles", "cellos", "jester", "organ",
    "superstar", "trinoids", "whisper", "wobble", "zarvox", "albert", "fred", "junior", "kathy",
    "ralph", "eddy", "flo", "grandma", "grandpa", "reed", "rocko", "sandy", "shelley", "shelly"
  ];

  var ACCENT_FAVORITES = {
    "en-US": ["samantha", "alex", "ava", "allison", "susan", "tom", "aaron", "nicky", "zoe", "aria", "jenny", "guy", "andrew", "brian", "emma"],
    "en-GB": ["daniel", "kate", "serena", "oliver", "arthur", "stephanie", "martha", "libby", "sonia", "ryan", "hazel"]
  };

  function scoreVoice(voice, accent) {
    if (!voice) return -1000;
    var name = String(voice.name || "").toLowerCase();
    var score = 0;
    if (/premium/.test(name)) score += 120;
    if (/enhanced/.test(name)) score += 100;
    if (/natural|neural/.test(name)) score += 90;
    if (/siri/.test(name)) score += 70;
    if (/google/.test(name)) score += 60;
    if (/online/.test(name)) score += 20;
    for (var n = 0; n < NOVELTY_NAMES.length; n++) {
      var nov = NOVELTY_NAMES[n];
      if (name === nov || name.indexOf(nov + " ") === 0 || name.indexOf(nov + " (") === 0) { score -= 300; break; }
    }
    var fav = ACCENT_FAVORITES[accent] || [];
    for (var i = 0; i < fav.length; i++) {
      var f = fav[i];
      if (name === f || name.indexOf(f + " ") === 0 || name.indexOf(f + " (") === 0) {
        score += 30 - Math.min(i, 25);
        break;
      }
    }
    if (voice.default) score += 4;
    if (voice.localService) score += 2;
    return score;
  }

  function sortVoices(voices, accent) {
    return (voices || []).slice().sort(function (a, b) { return scoreVoice(b, accent) - scoreVoice(a, accent); });
  }

  function exactAccentVoices(voices, accent) {
    var target = normalizeLang(accent);
    return sortVoices((voices || []).filter(function (v) { return normalizeLang(v.lang) === target; }), accent);
  }

  function voicesForAccent(voices, accent) {
    var exact = exactAccentVoices(voices, accent);
    if (exact.length) return exact;
    var anyEnglish = (voices || []).filter(function (v) { return normalizeLang(v.lang).indexOf("en") === 0; });
    return sortVoices(anyEnglish, accent);
  }

  function pickBestVoice(voices, accent) {
    var list = voicesForAccent(voices, accent);
    if (!list.length) return null;
    for (var i = 0; i < list.length; i++) {
      if (scoreVoice(list[i], accent) > -100) return list[i];
    }
    return list[0];
  }

  /* ============================================================
   * 3. Shadowing engine (framework-free, timer/synth injectable)
   * ============================================================ */

  function estimateWaitMs(text, setting) {
    if (setting !== "auto" && setting != null) {
      var secs = Number(setting);
      if (Number.isFinite(secs) && secs > 0) return Math.round(secs * 1000);
    }
    var words = wordCount(text);
    var autoSecs = 0.8 + words * 0.42;
    return Math.round(Math.min(12000, Math.max(2000, autoSecs * 1000)));
  }

  function ShadowingEngine(options) {
    var o = options || {};
    this.synth = o.synth || null;
    this.Utterance = o.Utterance || null;
    this.schedule = o.schedule || function (fn, ms) { return setTimeout(fn, ms); };
    this.cancelScheduled = o.cancelScheduled || function (h) { clearTimeout(h); };
    this.now = o.now || function () { return Date.now(); };
    this.onChange = o.onChange || function () {};
    this.cancelDelayMs = typeof o.cancelDelayMs === "number" ? o.cancelDelayMs : 30;

    this.sentences = [];
    this.index = 0;
    this.rate = 1;
    this.accent = "en-US";
    this.voice = null;
    this.mode = "continuous";   // "continuous" | "shadow"
    this.waitSetting = "auto";  // "auto" | "2" | "4" | "6" | "8"
    this.repeat = 1;            // 1 | 2 | 3 | Infinity
    this.state = "idle";        // "idle" | "speaking" | "waiting" | "paused"
    this.finished = false;
    this.repeatDone = 0;
    this.lastError = "";

    this._token = 0;
    this._timer = null;
    this._waitDeadline = 0;
    this._waitRemaining = 0;
    this._waitTotal = 0;
    this._pausedFrom = null;
    this._utterance = null;
    this._canceledWhileBusy = false;
  }

  ShadowingEngine.prototype.load = function (sentences, startIndex) {
    this._stopAudio();
    this.sentences = Array.isArray(sentences) ? sentences.slice() : [];
    var last = Math.max(0, this.sentences.length - 1);
    var start = (typeof startIndex === "number" && Number.isFinite(startIndex)) ? Math.floor(startIndex) : 0;
    this.index = Math.max(0, Math.min(last, start));
    this.state = "idle";
    this.finished = false;
    this.repeatDone = 0;
    this._waitRemaining = 0;
    this._waitTotal = 0;
    this._pausedFrom = null;
    this.lastError = "";
    this._emit();
  };

  ShadowingEngine.prototype.snapshot = function () {
    return {
      state: this.state,
      index: this.index,
      total: this.sentences.length,
      repeatDone: this.repeatDone,
      repeat: this.repeat,
      remainingMs: this.state === "waiting" ? this._waitRemaining : 0,
      waitTotal: this._waitTotal,
      rate: this.rate,
      accent: this.accent,
      mode: this.mode,
      waitSetting: this.waitSetting,
      finished: this.finished,
      error: this.lastError
    };
  };

  ShadowingEngine.prototype._emit = function () {
    try { this.onChange(this.snapshot()); } catch (e) { /* UI must never break playback */ }
  };

  ShadowingEngine.prototype._clearTimer = function () {
    if (this._timer != null) { this.cancelScheduled(this._timer); this._timer = null; }
  };

  ShadowingEngine.prototype._stopAudio = function () {
    this._token++;
    this._clearTimer();
    this._utterance = null;
    var wasBusy = !!(this.synth && (this.synth.speaking || this.synth.pending));
    if (this.synth) { try { this.synth.cancel(); } catch (e) {} }
    this._canceledWhileBusy = wasBusy;
    return this._token;
  };

  ShadowingEngine.prototype._scheduleSpeak = function (token) {
    this._clearTimer();
    var self = this;
    var busy = this._canceledWhileBusy || !!(this.synth && (this.synth.speaking || this.synth.pending));
    this._canceledWhileBusy = false;
    if (busy && this.cancelDelayMs > 0) {
      // Safari/Chrome can drop an utterance queued in the same tick as cancel(); nudge it 30ms later.
      this._timer = this.schedule(function () { self._timer = null; self._speak(token); }, this.cancelDelayMs);
    } else {
      this._speak(token);
    }
  };

  ShadowingEngine.prototype._speak = function (token) {
    if (token !== this._token || this.state !== "speaking") return;
    var item = this.sentences[this.index];
    if (!item) { this.state = "idle"; this._emit(); return; }
    if (!this.synth || !this.Utterance) {
      this.lastError = "unsupported";
      this.state = "idle";
      this._emit();
      return;
    }
    var self = this;
    var utt;
    try {
      utt = new this.Utterance(item.text);
    } catch (e) {
      this.lastError = "utterance";
      this.state = "idle";
      this._emit();
      return;
    }
    utt.lang = this.accent || "en-US";
    if (this.voice) utt.voice = this.voice;
    utt.rate = this.rate;
    utt.pitch = 1;
    utt.volume = 1;
    utt.onend = function () {
      if (token !== self._token || self.state !== "speaking") return;
      self._afterSpoken(token);
    };
    utt.onerror = function (event) {
      if (token !== self._token || self.state !== "speaking") return;
      var err = event && event.error;
      if (err === "interrupted" || err === "canceled") return;
      self.lastError = err || "speech-error";
      self._afterSpoken(token);
    };
    this._utterance = utt;
    try { this.synth.speak(utt); } catch (e) { this.lastError = "speak-failed"; }
  };

  ShadowingEngine.prototype._afterSpoken = function (token) {
    this.repeatDone += 1;
    var moreRepeats = this.repeat === Infinity || this.repeatDone < this.repeat;
    if (moreRepeats) {
      this._emit();
      this._speak(token);
      return;
    }
    if (this.index >= this.sentences.length - 1) {
      this.finished = true;
      this.state = "idle";
      this._emit();
      return;
    }
    if (this.mode === "shadow") { this._startWaiting(); return; }
    this._playIndex(this.index + 1);
  };

  ShadowingEngine.prototype._playIndex = function (index) {
    var last = Math.max(0, this.sentences.length - 1);
    this.index = Math.max(0, Math.min(last, index));
    this.repeatDone = 0;
    this.finished = false;
    this._waitRemaining = 0;
    this._waitTotal = 0;
    this._pausedFrom = null;
    var token = this._stopAudio();
    this.state = "speaking";
    this._emit();
    this._scheduleSpeak(token);
  };

  ShadowingEngine.prototype._startWaiting = function () {
    var item = this.sentences[this.index];
    if (!item) return;
    var ms = estimateWaitMs(item.text, this.waitSetting);
    var token = this._stopAudio();
    this.state = "waiting";
    this._waitTotal = ms;
    this._waitRemaining = ms;
    this._waitDeadline = this.now() + ms;
    this._pausedFrom = null;
    this._emit();
    this._tickWait(token);
  };

  ShadowingEngine.prototype._tickWait = function (token) {
    this._clearTimer();
    if (token !== this._token || this.state !== "waiting") return;
    var remaining = this._waitDeadline - this.now();
    if (remaining <= 0) {
      this._waitRemaining = 0;
      if (this.index >= this.sentences.length - 1) {
        this.finished = true;
        this.state = "idle";
        this._emit();
        return;
      }
      this._playIndex(this.index + 1);
      return;
    }
    this._waitRemaining = remaining;
    this._emit();
    var self = this;
    this._timer = this.schedule(function () {
      self._timer = null;
      self._tickWait(token);
    }, Math.min(100, Math.max(15, remaining)));
  };

  ShadowingEngine.prototype.toggle = function () {
    if (this.state === "speaking" || this.state === "waiting") { this.pause(); return; }
    if (this.state === "paused") { this.resume(); return; }
    if (!this.sentences.length) return;
    if (this.finished) { this.index = 0; this.finished = false; }
    this._playIndex(this.index);
  };

  ShadowingEngine.prototype.pause = function () {
    if (this.state !== "speaking" && this.state !== "waiting") return;
    this._pausedFrom = this.state;
    if (this.state === "waiting") {
      this._waitRemaining = Math.max(0, this._waitDeadline - this.now());
    }
    this._stopAudio();
    this.state = "paused";
    this._emit();
  };

  ShadowingEngine.prototype.resume = function () {
    if (this.state !== "paused" || !this.sentences.length) return;
    var from = this._pausedFrom;
    this._pausedFrom = null;
    if (from === "waiting" && this.mode === "shadow" && this._waitRemaining > 0) {
      var waitToken = this._stopAudio();
      this.state = "waiting";
      this._waitDeadline = this.now() + this._waitRemaining;
      this._emit();
      this._tickWait(waitToken);
      return;
    }
    var token = this._stopAudio();
    this.state = "speaking";
    this._emit();
    this._scheduleSpeak(token);
  };

  ShadowingEngine.prototype.replay = function () {
    if (!this.sentences.length) return;
    this._playIndex(this.index);
  };

  ShadowingEngine.prototype.jump = function (index) {
    if (!this.sentences.length) return;
    this._playIndex(index);
  };

  ShadowingEngine.prototype.step = function (delta) {
    if (!this.sentences.length) return;
    var last = this.sentences.length - 1;
    var active = this.state === "speaking" || this.state === "waiting";
    var paused = this.state === "paused";
    if (delta > 0 && this.index >= last) {
      if (active) {
        this._stopAudio();
        this.finished = true;
        this.state = "idle";
        this._pausedFrom = null;
        this._emit();
      }
      return;
    }
    var target = Math.max(0, Math.min(last, this.index + delta));
    this.finished = false;
    if (active) { this._playIndex(target); return; }
    this._stopAudio();
    this.index = target;
    this.repeatDone = 0;
    this._waitRemaining = 0;
    this._waitTotal = 0;
    this._pausedFrom = null;
    this.state = paused ? "paused" : "idle";
    this._emit();
  };

  ShadowingEngine.prototype.setRate = function (rate) {
    var r = Math.max(0.4, Math.min(2, Number(rate)));
    if (!Number.isFinite(r) || Math.abs(r - this.rate) < 1e-9) return;
    this.rate = Math.round(r * 100) / 100;
    if (this.state === "speaking") {
      var token = this._stopAudio();
      this._emit();
      this._scheduleSpeak(token);
      return;
    }
    this._emit();
  };

  ShadowingEngine.prototype.setVoice = function (accent, voice) {
    var nextAccent = accent || "en-US";
    var nextVoice = voice || null;
    var changed = this.accent !== nextAccent || this.voice !== nextVoice;
    this.accent = nextAccent;
    this.voice = nextVoice;
    if (changed && this.state === "speaking") {
      var token = this._stopAudio();
      this._emit();
      this._scheduleSpeak(token);
      return;
    }
    if (changed) this._emit();
  };

  ShadowingEngine.prototype.setMode = function (mode) {
    var next = mode === "shadow" ? "shadow" : "continuous";
    if (next === this.mode) return;
    this.mode = next;
    if (next === "continuous" && this.state === "waiting") {
      if (this.index >= this.sentences.length - 1) {
        this.finished = true;
        this.state = "idle";
        this._emit();
      } else {
        this._playIndex(this.index + 1);
      }
      return;
    }
    this._emit();
  };

  ShadowingEngine.prototype.setWaitSetting = function (setting) {
    var next = setting === "auto" ? "auto" : String(setting);
    this.waitSetting = next;
    if (this.state === "waiting") {
      var item = this.sentences[this.index];
      var ms = estimateWaitMs(item ? item.text : "", next);
      this._waitTotal = ms;
      this._waitRemaining = ms;
      this._waitDeadline = this.now() + ms;
    }
    this._emit();
  };

  ShadowingEngine.prototype.setRepeat = function (value) {
    var v = (value === Infinity || value === "inf" || value === "Infinity") ? Infinity : Math.max(1, Math.floor(Number(value) || 1));
    this.repeat = v;
    this._emit();
  };

  /* ============================================================
   * 4. Core export
   * ============================================================ */

  var Core = {
    splitSentences: splitSentences,
    parsePlainText: parsePlainText,
    getBlocks: getBlocks,
    buildSentenceList: buildSentenceList,
    wordCount: wordCount,
    articleStats: articleStats,
    articlePlainText: articlePlainText,
    normalizeLang: normalizeLang,
    scoreVoice: scoreVoice,
    voicesForAccent: voicesForAccent,
    exactAccentVoices: exactAccentVoices,
    pickBestVoice: pickBestVoice,
    estimateWaitMs: estimateWaitMs,
    ShadowingEngine: ShadowingEngine
  };

  global.ShadowingCore = Core;
  if (typeof module !== "undefined" && module.exports) module.exports = Core;

  /* ============================================================
   * 5. Browser UI
   * ============================================================ */

  if (typeof document === "undefined") return;

  var ICON_PLAY = '<path d="M8 5.3v13.4L19 12z" fill="currentColor"/>';
  var ICON_PAUSE = '<path d="M7 5h3.8v14H7zM13.2 5H17v14h-3.8z" fill="currentColor"/>';

  var KEYS = {
    custom: "somedayShadowing.v1.customArticles",
    settings: "somedayShadowing.v1.settings",
    progress: "somedayShadowing.v1.progress"
  };

  function readJSON(key, fallback) {
    try {
      var raw = global.localStorage.getItem(key);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch (e) { return fallback; }
  }

  function writeJSON(key, value) {
    try { global.localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
  }

  function readFileText(file) {
    return new Promise(function (resolve, reject) {
      if (file && typeof file.text === "function") {
        file.text().then(resolve, reject);
        return;
      }
      try {
        var fr = new FileReader();
        fr.onload = function () { resolve(String(fr.result || "")); };
        fr.onerror = function () { reject(fr.error || new Error("read-error")); };
        fr.readAsText(file);
      } catch (e) { reject(e); }
    });
  }

  function initApp() {
    var doc = document;
    var builtin = Array.isArray(global.SOMEDAYTALKS_ARTICLES) ? global.SOMEDAYTALKS_ARTICLES.slice() : [];
    var synth = ("speechSynthesis" in global) ? global.speechSynthesis : null;
    var UtteranceCtor = ("SpeechSynthesisUtterance" in global) ? global.SpeechSynthesisUtterance : null;

    var $ = function (id) { return doc.getElementById(id); };
    var el = {
      articleMeta: $("articleMeta"), articleTitle: $("articleTitle"), articleSubtitle: $("articleSubtitle"),
      firstPlayHint: $("firstPlayHint"), hintClose: $("hintClose"), noTts: $("noTts"),
      reader: $("reader"),
      voiceSelect: $("voiceSelect"), voiceNote: $("voiceNote"),
      rateValue: $("rateValue"), rateSlider: $("rateSlider"),
      shadowOptions: $("shadowOptions"), shadowNote: $("shadowNote"),
      phaseLine: $("phaseLine"), waitTrack: $("waitTrack"), waitFill: $("waitFill"),
      btnPrev: $("btnPrev"), btnReplay: $("btnReplay"), btnPlay: $("btnPlay"), btnNext: $("btnNext"),
      playIcon: $("playIcon"), btnPlayLabel: $("btnPlayLabel"),
      btnLibrary: $("btnLibrary"), btnAdd: $("btnAdd"),
      sheetBackdrop: $("sheetBackdrop"), librarySheet: $("librarySheet"), sheetClose: $("sheetClose"),
      searchInput: $("searchInput"), articleList: $("articleList"),
      addBox: $("addBox"), addForm: $("addForm"), addTitle: $("addTitle"), addText: $("addText"),
      addFile: $("addFile"), addSubmit: $("addSubmit"), addStatus: $("addStatus"),
      btnExport: $("btnExport"), importFile: $("importFile"), sheetHint: $("sheetHint")
    };

    /* ---------- state ---------- */
    var DEFAULT_SETTINGS = {
      accent: "en-US", voiceByAccent: {}, rate: 1, mode: "continuous",
      waitSetting: "auto", repeat: 1, currentArticleId: "", hintDismissed: false
    };

    var savedSettings = readJSON(KEYS.settings, {});
    var settings = Object.assign({}, DEFAULT_SETTINGS, (savedSettings && typeof savedSettings === "object") ? savedSettings : {});
    if (!settings.voiceByAccent || typeof settings.voiceByAccent !== "object") settings.voiceByAccent = {};
    if (settings.accent !== "en-US" && settings.accent !== "en-GB") settings.accent = "en-US";
    if (settings.mode !== "shadow" && settings.mode !== "continuous") settings.mode = "continuous";
    if (!/^(auto|2|4|6|8)$/.test(String(settings.waitSetting))) settings.waitSetting = "auto";
    settings.waitSetting = String(settings.waitSetting);
    var savedRate = Number(settings.rate);
    settings.rate = Number.isFinite(savedRate) ? Math.max(0.5, Math.min(1.8, savedRate)) : 1;

    function repeatFromSetting(v) {
      if (v === "inf" || v === Infinity) return Infinity;
      var n = Math.floor(Number(v));
      return (n >= 1 && n <= 3) ? n : 1;
    }
    function repeatToSetting(v) { return v === Infinity ? "inf" : v; }

    var customArticles = readJSON(KEYS.custom, []);
    if (!Array.isArray(customArticles)) customArticles = [];
    customArticles = customArticles.filter(function (a) {
      return a && typeof a === "object" && typeof a.title === "string" &&
        ((typeof a.text === "string" && a.text.trim()) || (Array.isArray(a.blocks) && a.blocks.length));
    }).map(function (a) {
      return {
        id: String(a.id || ("custom-" + Math.random().toString(36).slice(2, 9))),
        builtin: false,
        title: String(a.title).slice(0, 200),
        subtitle: typeof a.subtitle === "string" ? a.subtitle : "",
        text: typeof a.text === "string" ? a.text : "",
        blocks: Array.isArray(a.blocks) ? a.blocks : undefined,
        createdAt: a.createdAt || new Date().toISOString()
      };
    });

    var progress = readJSON(KEYS.progress, {});
    if (!progress || typeof progress !== "object" || Array.isArray(progress)) progress = {};

    var voiceList = [];
    var sentences = [];
    var currentArticle = null;
    var activeRendered = -1;
    var lastSavedIndex = -1;
    var repeatRowTouched = false;

    /* ---------- helpers ---------- */
    function allArticles() { return builtin.concat(customArticles); }
    function findArticle(id) {
      var list = allArticles();
      for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
      return null;
    }
    function persistSettings() { writeJSON(KEYS.settings, settings); }
    function persistCustom() { writeJSON(KEYS.custom, customArticles); }
    function persistProgress() { writeJSON(KEYS.progress, progress); }

    /* ---------- engine ---------- */
    var engine = new ShadowingEngine({
      synth: synth,
      Utterance: UtteranceCtor,
      schedule: function (fn, ms) { return global.setTimeout(fn, ms); },
      cancelScheduled: function (h) { global.clearTimeout(h); },
      now: function () { return Date.now(); },
      onChange: handleEngineChange
    });
    engine.rate = Math.round(settings.rate * 100) / 100;
    engine.accent = settings.accent;
    engine.mode = settings.mode;
    engine.waitSetting = settings.waitSetting;
    engine.repeat = repeatFromSetting(settings.repeat);

    /* ---------- voices ---------- */
    function readVoices() {
      if (!synth || typeof synth.getVoices !== "function") return [];
      try { return Array.prototype.slice.call(synth.getVoices() || []); } catch (e) { return []; }
    }

    function resolveVoice() {
      if (!voiceList.length) return null;
      var uri = settings.voiceByAccent[settings.accent];
      if (uri) {
        for (var i = 0; i < voiceList.length; i++) {
          if (voiceList[i].voiceURI === uri) return voiceList[i];
        }
      }
      return pickBestVoice(voiceList, settings.accent);
    }

    function populateVoiceSelect() {
      var select = el.voiceSelect;
      if (!select) return;
      select.innerHTML = "";
      var accentName = settings.accent === "en-GB" ? "UK" : "US";
      var exact = exactAccentVoices(voiceList, settings.accent);
      var list = voicesForAccent(voiceList, settings.accent);
      var best = pickBestVoice(voiceList, settings.accent);

      var autoOpt = doc.createElement("option");
      autoOpt.value = "";
      autoOpt.textContent = best ? ("자동 추천 · " + best.name) : ("자동 추천 (" + accentName + ")");
      select.appendChild(autoOpt);

      var seen = {};
      for (var i = 0; i < list.length; i++) {
        var v = list[i];
        if (seen[v.voiceURI]) continue;
        seen[v.voiceURI] = true;
        var opt = doc.createElement("option");
        opt.value = v.voiceURI;
        opt.textContent = v.name + (v.localService ? "" : " · 온라인") +
          (exact.length && normalizeLang(v.lang) !== normalizeLang(settings.accent) ? " (" + v.lang + ")" : "");
        select.appendChild(opt);
      }

      var savedUri = settings.voiceByAccent[settings.accent] || "";
      var stillThere = !!(savedUri && list.some(function (x) { return x.voiceURI === savedUri; }));
      select.value = stillThere ? savedUri : "";
      // Only prune a saved choice after the device's voice list has actually loaded
      // (iOS Safari returns an empty list at first and fills it via voiceschanged).
      if (voiceList.length && savedUri && !stillThere) {
        delete settings.voiceByAccent[settings.accent];
        persistSettings();
      }

      // voice note
      var note = "";
      if (!synth) {
        note = "이 브라우저에서는 음성 합성을 지원하지 않아요.";
      } else if (!voiceList.length) {
        note = "기기 보이스 목록을 불러오는 중이에요… 잠시 후 자동으로 채워져요.";
      } else if (!exact.length) {
        note = accentName + " 보이스가 이 기기에 아직 없어요. 지금은 다른 영어 보이스로 대신 읽어요. " +
          "(iPhone: 설정 › 접근성 › 콘텐츠 읽기 › 음성 › 음성 › English에서 추가)";
      } else if (best && !/enhanced|premium|natural|neural|siri|google/i.test(best.name)) {
        note = "더 자연스러운 목소리를 쓰려면 iPhone 설정 › 접근성 › 콘텐츠 읽기 › 음성 › English에서 Enhanced/Premium 보이스를 내려받아 주세요. 지금은 “" + best.name + "”로 읽어요.";
      } else if (stillThere) {
        note = "직접 고른 보이스로 읽어요.";
      } else if (best) {
        note = "“" + best.name + "” 보이스로 읽어요. 드롭다운에서 다른 보이스를 고를 수 있어요.";
      }
      el.voiceNote.textContent = note;
    }

    function refreshVoices() {
      voiceList = readVoices();
      populateVoiceSelect();
      // keep the engine in sync without interrupting an utterance mid-sentence
      engine.accent = settings.accent;
      engine.voice = resolveVoice();
    }

    /* ---------- rendering ---------- */
    function renderArticle(article) {
      el.articleTitle.textContent = article.title || "제목 없는 기사";
      var sub = (article.subtitle || "").trim();
      el.articleSubtitle.textContent = sub;
      el.articleSubtitle.hidden = !sub;
      var stats = articleStats(article);
      el.articleMeta.textContent = (article.builtin ? "기본 기사" : "내 기사") + " · " + stats.sentences + "문장 · " + stats.words + "단어" +
        (article.source ? " · " + article.source : "");

      el.reader.innerHTML = "";
      var blocks = getBlocks(article);
      var idx = 0;
      for (var bi = 0; bi < blocks.length; bi++) {
        var block = blocks[bi];
        var parts = splitSentences(block.text);
        if (!parts.length) continue;
        var host;
        if (block.type === "h") { host = doc.createElement("h2"); host.className = "sec-head"; }
        else if (block.type === "li") { host = doc.createElement("p"); host.className = "para li"; }
        else { host = doc.createElement("p"); host.className = "para"; }
        for (var si = 0; si < parts.length; si++) {
          var span = doc.createElement("span");
          span.className = "sent";
          span.setAttribute("data-idx", String(idx));
          span.setAttribute("role", "button");
          span.setAttribute("tabindex", "0");
          span.textContent = parts[si];
          host.appendChild(span);
          if (si < parts.length - 1) host.appendChild(doc.createTextNode(" "));
          idx++;
        }
        el.reader.appendChild(host);
      }
      activeRendered = -1;
      el.reader.scrollTop = 0;
    }

    function scrollToSentence(node) {
      if (!node) return;
      var top = node.offsetTop - el.reader.clientHeight / 2 + node.offsetHeight / 2;
      var target = Math.max(0, top);
      if (typeof el.reader.scrollTo === "function") {
        try { el.reader.scrollTo({ top: target, behavior: "smooth" }); } catch (e) { el.reader.scrollTop = target; }
      } else {
        el.reader.scrollTop = target;
      }
    }

    function setActiveSentence(idx, waiting, forceScroll) {
      var spans = el.reader.querySelectorAll(".sent");
      if (activeRendered === idx && !forceScroll) {
        // only refresh the waiting tint
        for (var w = 0; w < spans.length; w++) {
          if (Number(spans[w].getAttribute("data-idx")) === idx) spans[w].classList.toggle("waiting", !!waiting);
        }
        return;
      }
      for (var i = 0; i < spans.length; i++) {
        var n = Number(spans[i].getAttribute("data-idx"));
        spans[i].classList.toggle("active", n === idx);
        spans[i].classList.toggle("done", n < idx);
        spans[i].classList.toggle("waiting", waiting && n === idx);
      }
      activeRendered = idx;
      var active = null;
      for (var j = 0; j < spans.length; j++) {
        if (Number(spans[j].getAttribute("data-idx")) === idx) { active = spans[j]; break; }
      }
      scrollToSentence(active);
    }

    /* ---------- settings → UI ---------- */
    function applyPrefsToUI() {
      var accentBtns = doc.querySelectorAll("[data-accent]");
      for (var i = 0; i < accentBtns.length; i++) {
        var on = accentBtns[i].getAttribute("data-accent") === settings.accent;
        accentBtns[i].classList.toggle("on", on);
        accentBtns[i].setAttribute("aria-pressed", on ? "true" : "false");
      }
      var rateBtns = doc.querySelectorAll("[data-rate]");
      for (var r = 0; r < rateBtns.length; r++) {
        var rv = Number(rateBtns[r].getAttribute("data-rate"));
        rateBtns[r].classList.toggle("on", Math.abs(rv - engine.rate) < 0.001);
      }
      el.rateSlider.value = String(engine.rate);
      el.rateValue.textContent = engine.rate.toFixed(2) + "×";

      var modeBtns = doc.querySelectorAll("[data-mode]");
      for (var m = 0; m < modeBtns.length; m++) {
        var mon = modeBtns[m].getAttribute("data-mode") === engine.mode;
        modeBtns[m].classList.toggle("on", mon);
        modeBtns[m].setAttribute("aria-pressed", mon ? "true" : "false");
      }
      el.shadowOptions.classList.toggle("is-dim", engine.mode !== "shadow");
      el.shadowNote.textContent = engine.mode === "shadow"
        ? "한 문장을 읽고 따라 말할 시간만큼 멈췄다가 다음 문장으로 넘어가요. 대기 중에도 다시 듣기·다음으로 바로 조작할 수 있어요."
        : "지금은 연속 읽기예요. 문장 반복은 그대로 적용되고, 따라 말하기 대기는 쉐도잉 모드에서 적용돼요.";

      var waitBtns = doc.querySelectorAll("[data-wait]");
      for (var w = 0; w < waitBtns.length; w++) {
        waitBtns[w].classList.toggle("on", waitBtns[w].getAttribute("data-wait") === String(engine.waitSetting));
      }
      var repBtns = doc.querySelectorAll("[data-repeat]");
      for (var p = 0; p < repBtns.length; p++) {
        var raw = repBtns[p].getAttribute("data-repeat");
        var val = raw === "inf" ? Infinity : Number(raw);
        repBtns[p].classList.toggle("on", val === engine.repeat);
      }
      el.firstPlayHint.hidden = !!settings.hintDismissed;
      populateVoiceSelect();
    }

    /* ---------- engine → UI ---------- */
    function repeatTag(snap) {
      if (snap.repeat === 1) return "";
      if (snap.repeat === Infinity) return " · 반복 " + Math.max(1, snap.repeatDone + 1) + "회째";
      return " · " + Math.min(snap.repeatDone + 1, snap.repeat) + "/" + snap.repeat + "회";
    }

    function handleEngineChange(snap) {
      var idx = snap.index;
      var total = snap.total;

      var speakingOrWaiting = snap.state === "speaking" || snap.state === "waiting";
      el.btnPlay.setAttribute("data-state", snap.state);
      el.btnPlay.setAttribute("aria-label", speakingOrWaiting ? "일시정지" : "재생");
      el.btnPlayLabel.textContent = snap.state === "waiting" ? "따라 말하기" : (snap.state === "speaking" ? "일시정지" : "재생");
      el.playIcon.innerHTML = speakingOrWaiting ? ICON_PAUSE : ICON_PLAY;

      el.btnPrev.disabled = !total || idx <= 0;
      el.btnNext.disabled = !total || (idx >= total - 1 && !speakingOrWaiting);
      el.btnReplay.disabled = !total;

      var phase;
      if (!total) phase = "문장이 없어요";
      else if (snap.state === "waiting") phase = "따라 말하기 · " + (Math.max(0, snap.remainingMs) / 1000).toFixed(1) + "초 남음";
      else if (snap.state === "speaking") phase = (idx + 1) + " / " + total + " · 재생 중" + repeatTag(snap);
      else if (snap.state === "paused") phase = (idx + 1) + " / " + total + " · 일시정지";
      else phase = snap.finished ? "마지막 문장까지 끝났어요 · 재생을 누르면 처음부터" : (idx + 1) + " / " + total + " · 멈춤";
      el.phaseLine.textContent = phase;
      el.phaseLine.classList.toggle("is-waiting", snap.state === "waiting");

      if (snap.state === "waiting" && snap.waitTotal > 0) {
        el.waitTrack.hidden = false;
        var pct = Math.max(0, Math.min(100, (snap.remainingMs / snap.waitTotal) * 100));
        el.waitFill.style.width = pct.toFixed(1) + "%";
      } else {
        el.waitTrack.hidden = true;
      }

      if (total) setActiveSentence(idx, snap.state === "waiting", false);

      if (currentArticle && idx !== lastSavedIndex) {
        lastSavedIndex = idx;
        progress[currentArticle.id] = idx;
        persistProgress();
      }
    }

    /* ---------- article switching ---------- */
    function openArticle(id, opts) {
      var article = findArticle(id);
      if (!article) article = builtin[0] || null;
      if (!article) return;
      currentArticle = article;
      settings.currentArticleId = article.id;
      persistSettings();
      sentences = buildSentenceList(article);
      renderArticle(article);
      var start = 0;
      if (!(opts && opts.fromTop)) {
        var saved = progress[article.id];
        if (typeof saved === "number" && Number.isInteger(saved) && saved >= 0 && saved < sentences.length) start = saved;
      }
      lastSavedIndex = -1;
      engine.load(sentences, start);
    }

    /* ---------- library sheet ---------- */
    function openSheet(focusAdd) {
      el.librarySheet.hidden = false;
      el.sheetBackdrop.hidden = false;
      doc.body.style.overflow = "hidden";
      if (focusAdd) {
        el.addBox.open = true;
        el.sheetHint.textContent = "";
        try { el.addTitle.focus({ preventScroll: true }); } catch (e) {}
      }
      renderLibrary();
    }

    function closeSheet() {
      el.librarySheet.hidden = true;
      el.sheetBackdrop.hidden = true;
      doc.body.style.overflow = "";
    }

    function makeArticleRow(article) {
      var stats = articleStats(article);
      var row = doc.createElement("div");
      row.className = "article-row" + (article.id === settings.currentArticleId ? " current" : "");
      row.setAttribute("data-id", article.id);

      var openBtn = doc.createElement("button");
      openBtn.type = "button";
      openBtn.className = "article-open";
      var titleEl = doc.createElement("span");
      titleEl.className = "a-title";
      titleEl.textContent = article.title;
      var metaEl = doc.createElement("span");
      metaEl.className = "a-meta";
      metaEl.textContent = (article.builtin ? "기본" : "내 기사") + " · " + stats.sentences + "문장 · " + stats.words + "단어" +
        (article.id === settings.currentArticleId ? " · 지금 보는 중" : "");
      openBtn.appendChild(titleEl);
      openBtn.appendChild(metaEl);
      openBtn.addEventListener("click", function () {
        openArticle(article.id);
        closeSheet();
      });
      row.appendChild(openBtn);

      if (!article.builtin) {
        var delBtn = doc.createElement("button");
        delBtn.type = "button";
        delBtn.className = "article-del";
        delBtn.setAttribute("aria-label", article.title + " 삭제");
        delBtn.textContent = "삭제";
        delBtn.addEventListener("click", function () { deleteCustom(article.id); });
        row.appendChild(delBtn);
      }
      return row;
    }

    function renderLibrary() {
      var q = String(el.searchInput.value || "").trim().toLowerCase();
      var list = allArticles().filter(function (a) {
        if (!q) return true;
        var hay = (a.title + " " + (a.subtitle || "") + " " + articlePlainText(a)).toLowerCase();
        return hay.indexOf(q) !== -1;
      });
      el.articleList.innerHTML = "";
      if (!list.length) {
        var empty = doc.createElement("p");
        empty.className = "empty";
        empty.textContent = q ? "‘" + el.searchInput.value.trim() + "’ 검색 결과가 없어요." : "기사가 없어요. 새 기사를 추가해 보세요.";
        el.articleList.appendChild(empty);
        return;
      }
      for (var i = 0; i < list.length; i++) el.articleList.appendChild(makeArticleRow(list[i]));
    }

    function deleteCustom(id) {
      var target = null;
      for (var i = 0; i < customArticles.length; i++) if (customArticles[i].id === id) target = customArticles[i];
      if (!target) return;
      if (!global.confirm('"' + target.title + '" 기사를 삭제할까요?')) return;
      customArticles = customArticles.filter(function (a) { return a.id !== id; });
      persistCustom();
      delete progress[id];
      persistProgress();
      if (currentArticle && currentArticle.id === id) openArticle(builtin[0] ? builtin[0].id : (customArticles[0] && customArticles[0].id), { fromTop: true });
      renderLibrary();
      el.sheetHint.textContent = "기사를 삭제했어요.";
    }

    function addArticleFromForm() {
      var title = String(el.addTitle.value || "").trim().slice(0, 200);
      var text = String(el.addText.value || "").replace(/\r\n?/g, "\n").trim();
      if (!text) {
        el.addStatus.textContent = "영어 본문을 붙여넣거나 .txt / .md 파일을 올려 주세요.";
        try { el.addText.focus(); } catch (e) {}
        return;
      }
      var blocks = parsePlainText(text);
      var list = buildSentenceList({ blocks: blocks });
      if (!list.length) {
        el.addStatus.textContent = "본문에서 문장을 찾지 못했어요. 영어 본문을 다시 확인해 주세요.";
        return;
      }
      if (!title) {
        var first = list[0].text.replace(/^[#\s]+/, "");
        title = first.length > 60 ? first.slice(0, 57) + "…" : first;
      }
      var article = {
        id: "custom-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
        builtin: false,
        title: title,
        subtitle: "",
        text: text,
        createdAt: new Date().toISOString()
      };
      customArticles.unshift(article);
      persistCustom();
      el.addForm.reset();
      el.addStatus.textContent = "";
      el.sheetHint.textContent = '“' + title + '” 기사를 추가했어요 · ' + list.length + "문장";
      openArticle(article.id, { fromTop: true });
      closeSheet();
    }

    function handleAddFile() {
      var file = el.addFile.files && el.addFile.files[0];
      if (!file) return;
      readFileText(file).then(function (text) {
        el.addText.value = text;
        if (!String(el.addTitle.value || "").trim()) {
          var md = text.match(/^\s*#\s+(.+)$/m);
          var base = file.name.replace(/\.(txt|md|markdown)$/i, "");
          el.addTitle.value = (md ? md[1].trim() : base).slice(0, 200);
        }
        var count = buildSentenceList({ text: text }).length;
        el.addStatus.textContent = "파일에서 " + text.length.toLocaleString() + "글자 · " + count + "문장을 불러왔어요. 제목을 확인하고 ‘기사 추가’를 눌러 주세요.";
      }, function () {
        el.addStatus.textContent = "파일을 읽지 못했어요. 다른 파일로 다시 시도해 주세요.";
      }).then(function () { el.addFile.value = ""; });
    }

    function exportBackup() {
      var payload = {
        app: "somedaytalks-shadowing",
        version: 1,
        exportedAt: new Date().toISOString(),
        settings: Object.assign({}, settings, { repeat: repeatToSetting(engine.repeat), rate: engine.rate, accent: settings.accent, mode: engine.mode, waitSetting: engine.waitSetting }),
        articles: customArticles
      };
      try {
        var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
        var url = URL.createObjectURL(blob);
        var d = new Date();
        var pad = function (n) { return (n < 10 ? "0" : "") + n; };
        var a = doc.createElement("a");
        a.href = url;
        a.download = "somedaytalks-shadowing-backup-" + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + ".json";
        doc.body.appendChild(a);
        a.click();
        a.remove();
        global.setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
        el.sheetHint.textContent = "내 기사 " + customArticles.length + "개와 설정을 JSON으로 백업했어요.";
      } catch (e) {
        el.sheetHint.textContent = "백업 파일을 만들지 못했어요.";
      }
    }

    function applyImportedSettings(s) {
      if (!s || typeof s !== "object") return;
      if (s.accent === "en-US" || s.accent === "en-GB") settings.accent = s.accent;
      if (s.voiceByAccent && typeof s.voiceByAccent === "object") settings.voiceByAccent = s.voiceByAccent;
      var r = Number(s.rate);
      if (Number.isFinite(r)) settings.rate = Math.max(0.5, Math.min(1.8, r));
      if (s.mode === "shadow" || s.mode === "continuous") settings.mode = s.mode;
      if (/^(auto|2|4|6|8)$/.test(String(s.waitSetting))) settings.waitSetting = String(s.waitSetting);
      settings.repeat = s.repeat === "inf" ? "inf" : repeatToSetting(repeatFromSetting(s.repeat));
      persistSettings();
      engine.rate = Math.round(settings.rate * 100) / 100;
      engine.mode = settings.mode;
      engine.waitSetting = settings.waitSetting;
      engine.repeat = repeatFromSetting(settings.repeat);
      engine.setVoice(settings.accent, resolveVoice());
      applyPrefsToUI();
    }

    function handleImportFile() {
      var file = el.importFile.files && el.importFile.files[0];
      if (!file) return;
      readFileText(file).then(function (raw) {
        var data;
        try { data = JSON.parse(raw); } catch (e) { throw new Error("json"); }
        var incoming = Array.isArray(data) ? data : (data && Array.isArray(data.articles) ? data.articles : null);
        if (!incoming) throw new Error("format");
        var added = 0, skipped = 0;
        var normalized = [];
        for (var i = 0; i < incoming.length; i++) {
          var item = incoming[i];
          if (!item || typeof item !== "object") { skipped++; continue; }
          var text = typeof item.text === "string" ? item.text : "";
          var blocks = Array.isArray(item.blocks) ? item.blocks.filter(function (b) { return b && typeof b.text === "string" && b.text.trim(); }) : null;
          if (!text.trim() && !(blocks && blocks.length)) { skipped++; continue; }
          var title = String(item.title || "가져온 기사").trim().slice(0, 200) || "가져온 기사";
          if (!text.trim() && blocks) text = blocks.map(function (b) { return b.text; }).join("\n\n");
          var dup = allArticles().some(function (a) {
            return (a.id && item.id && a.id === item.id) || (a.title === title && (a.text || "").trim() === text.trim());
          });
          if (dup) { skipped++; continue; }
          var art = {
            id: "custom-" + Date.now().toString(36) + "-" + i + "-" + Math.random().toString(36).slice(2, 5),
            builtin: false, title: title, subtitle: typeof item.subtitle === "string" ? item.subtitle : "",
            text: text, createdAt: new Date().toISOString()
          };
          if (blocks) art.blocks = blocks;
          if (!buildSentenceList(art).length) { skipped++; continue; }
          normalized.push(art);
          added++;
        }
        if (normalized.length) {
          customArticles = normalized.concat(customArticles);
          persistCustom();
        }
        if (data && data.settings) applyImportedSettings(data.settings);
        renderLibrary();
        el.sheetHint.textContent = "기사 " + added + "개를 불러왔어요" + (skipped ? " (이미 있거나 빈 항목 " + skipped + "개는 건너뜀)" : "") + ".";
      }).catch(function () {
        el.sheetHint.textContent = "불러오지 못했어요. 이 앱에서 저장한 JSON 백업인지 확인해 주세요.";
      }).then(function () { el.importFile.value = ""; });
    }

    /* ---------- event wiring ---------- */
    function bind() {
      // accent toggle
      var accentBtns = doc.querySelectorAll("[data-accent]");
      for (var i = 0; i < accentBtns.length; i++) {
        accentBtns[i].addEventListener("click", function () {
          var accent = this.getAttribute("data-accent");
          if (accent !== "en-US" && accent !== "en-GB") return;
          settings.accent = accent;
          persistSettings();
          engine.setVoice(settings.accent, resolveVoice());
          applyPrefsToUI();
        });
      }

      el.voiceSelect.addEventListener("change", function () {
        var uri = el.voiceSelect.value;
        if (uri) settings.voiceByAccent[settings.accent] = uri;
        else delete settings.voiceByAccent[settings.accent];
        persistSettings();
        engine.setVoice(settings.accent, resolveVoice());
        refreshVoices();
      });

      // speed
      function setRate(r) {
        engine.setRate(r);
        settings.rate = engine.rate;
        persistSettings();
        applyPrefsToUI();
      }
      var rateBtns = doc.querySelectorAll("[data-rate]");
      for (var r = 0; r < rateBtns.length; r++) {
        rateBtns[r].addEventListener("click", function () { setRate(Number(this.getAttribute("data-rate"))); });
      }
      el.rateSlider.addEventListener("input", function () { setRate(Number(el.rateSlider.value)); });
      el.rateSlider.addEventListener("change", function () { setRate(Number(el.rateSlider.value)); });

      // mode
      var modeBtns = doc.querySelectorAll("[data-mode]");
      for (var m = 0; m < modeBtns.length; m++) {
        modeBtns[m].addEventListener("click", function () {
          engine.setMode(this.getAttribute("data-mode"));
          settings.mode = engine.mode;
          persistSettings();
          applyPrefsToUI();
        });
      }

      var waitBtns = doc.querySelectorAll("[data-wait]");
      for (var w = 0; w < waitBtns.length; w++) {
        waitBtns[w].addEventListener("click", function () {
          engine.setWaitSetting(this.getAttribute("data-wait"));
          settings.waitSetting = engine.waitSetting;
          persistSettings();
          applyPrefsToUI();
        });
      }

      var repBtns = doc.querySelectorAll("[data-repeat]");
      for (var p = 0; p < repBtns.length; p++) {
        repBtns[p].addEventListener("click", function () {
          var raw = this.getAttribute("data-repeat");
          engine.setRepeat(raw === "inf" ? Infinity : Number(raw));
          settings.repeat = repeatToSetting(engine.repeat);
          persistSettings();
          applyPrefsToUI();
        });
      }

      // transport
      el.btnPlay.addEventListener("click", function () { engine.toggle(); });
      el.btnReplay.addEventListener("click", function () { engine.replay(); });
      el.btnPrev.addEventListener("click", function () { engine.step(-1); });
      el.btnNext.addEventListener("click", function () { engine.step(1); });

      // tap a sentence to jump & play
      el.reader.addEventListener("click", function (ev) {
        var node = ev.target && ev.target.closest ? ev.target.closest(".sent") : null;
        if (!node) return;
        engine.jump(Number(node.getAttribute("data-idx")));
      });
      el.reader.addEventListener("keydown", function (ev) {
        if (ev.key !== "Enter" && ev.key !== " ") return;
        var node = ev.target && ev.target.closest ? ev.target.closest(".sent") : null;
        if (!node) return;
        ev.preventDefault();
        engine.jump(Number(node.getAttribute("data-idx")));
      });

      // hint
      el.hintClose.addEventListener("click", function () {
        settings.hintDismissed = true;
        persistSettings();
        el.firstPlayHint.hidden = true;
      });

      // sheet
      el.btnLibrary.addEventListener("click", function () { openSheet(false); });
      el.btnAdd.addEventListener("click", function () { openSheet(true); });
      el.sheetClose.addEventListener("click", closeSheet);
      el.sheetBackdrop.addEventListener("click", closeSheet);
      el.searchInput.addEventListener("input", renderLibrary);
      el.addForm.addEventListener("submit", function (ev) { ev.preventDefault(); addArticleFromForm(); });
      el.addFile.addEventListener("change", handleAddFile);
      el.btnExport.addEventListener("click", exportBackup);
      el.importFile.addEventListener("change", handleImportFile);

      doc.addEventListener("keydown", function (ev) {
        if (ev.key === "Escape" && !el.librarySheet.hidden) { closeSheet(); return; }
        var tag = (ev.target && ev.target.tagName || "").toLowerCase();
        if (tag === "input" || tag === "textarea" || tag === "select" || ev.metaKey || ev.ctrlKey || ev.altKey) return;
        if (!el.librarySheet.hidden) return;
        if (ev.key === " ") { ev.preventDefault(); engine.toggle(); }
        else if (ev.key === "ArrowRight") { ev.preventDefault(); engine.step(1); }
        else if (ev.key === "ArrowLeft") { ev.preventDefault(); engine.step(-1); }
        else if (ev.key === "r" || ev.key === "R") { engine.replay(); }
      });

      global.addEventListener("pagehide", function () {
        try { engine.pause(); } catch (e) {}
      });
    }

    /* ---------- boot ---------- */
    function boot() {
      if (!synth || !UtteranceCtor) {
        el.noTts.hidden = false;
      }
      bind();

      // voices (iOS Safari fills the list asynchronously)
      refreshVoices();
      if (synth) {
        if (typeof synth.addEventListener === "function") {
          synth.addEventListener("voiceschanged", function () { refreshVoices(); });
        }
        synth.onvoiceschanged = function () { refreshVoices(); };
        [150, 500, 1200, 2500, 5000].forEach(function (ms) {
          global.setTimeout(function () { if (!voiceList.length || readVoices().length !== voiceList.length) refreshVoices(); }, ms);
        });
      }

      // open article
      var wanted = settings.currentArticleId || (builtin[0] && builtin[0].id) || (customArticles[0] && customArticles[0].id);
      openArticle(wanted);
      applyPrefsToUI();

      // service worker (scope ./ within /shadowing/)
      if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
        global.addEventListener("load", function () {
          navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(function () {});
        });
      }
    }

    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", boot);
    else boot();
  }

  if (typeof document !== "undefined") {
    initApp();
  }
})(typeof window !== "undefined" ? window : globalThis);
