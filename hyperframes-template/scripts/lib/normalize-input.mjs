/**
 * Normalizes raw Groq Whisper output + optional AI instructions into the
 * deterministic timeline structure consumed by the HyperFrames template.
 */

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

export function normalizeWords(rawWords) {
  if (!Array.isArray(rawWords)) return [];
  return rawWords
    .map((w, idx) => {
      const text = String(w.word ?? w.text ?? "").trim();
      const start = Number(w.start ?? 0);
      const end = Math.max(start + 0.05, Number(w.end ?? start + 0.2));
      return {
        id: w.id || `w${idx}`,
        word: text,
        start: round3(Math.max(0, start)),
        end: round3(end),
        emphasis: Boolean(w.emphasis),
        color: w.color === "red" ? "red" : "white",
      };
    })
    .filter((w) => w.word.length > 0);
}

/**
 * Auto-groups Groq Whisper word timestamps into kinetic phrases when the AI
 * did not explicitly provide `captions.phrases`.
 */
export function buildPhrasesFromWords(words, opts = {}) {
  const maxWords = opts.maxWords || 3;
  const pauseGap = opts.pauseThresholdSec ?? 0.18;
  const phrases = [];
  let buf = [];

  const flush = (nextStart) => {
    if (buf.length === 0) return;
    const start = buf[0].start;
    const rawEnd = buf[buf.length - 1].end;
    const end =
      nextStart !== null && nextStart - rawEnd < 0.22
        ? Math.max(start + 0.18, nextStart)
        : rawEnd + 0.16;

    const cleanWords = buf.map((w) => w.word.replace(/[.,!?;:]+$/g, ""));
    const fullUpper = cleanWords.join(" ").toUpperCase();
    const hasAccentWord = buf.some((w) => w.color === "red" || w.emphasis);
    const hasDigitOrKey = /\d|%|\$|RP|JUTA|MILIAR|SULIT|MAHAL|BAHAYA|KAYA|PELUANG|VALUE|LEVERAGE/i.test(
      fullUpper
    );

    let setup = "";
    let hero = fullUpper;
    if (cleanWords.length >= 3) {
      setup = cleanWords.slice(0, Math.ceil(cleanWords.length / 2)).join(" ").toUpperCase();
      hero = cleanWords.slice(Math.ceil(cleanWords.length / 2)).join(" ").toUpperCase();
    } else if (cleanWords.length === 2 && !hasAccentWord && phrases.length % 2 === 0) {
      setup = fullUpper;
      hero = "";
    }

    const isRed = hasAccentWord || (hasDigitOrKey && hero.length > 0);

    phrases.push({
      id: `p${phrases.length}`,
      start: round3(start),
      end: round3(end),
      setup,
      hero,
      heroColor: isRed ? "red" : "white",
      emphasis: isRed,
      note: "",
      zone: "bottom",
      animation: isRed ? "slam" : "pop",
      words: buf.map((w) => ({
        text: w.word.toUpperCase(),
        start: w.start,
        end: w.end,
      })),
    });
    buf = [];
  };

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    buf.push(w);
    const next = i + 1 < words.length ? words[i + 1] : null;
    const gap = next ? next.start - w.end : 999;
    const endsSentence = /[.!?]$/.test(w.word);
    if (buf.length >= maxWords || endsSentence || gap >= pauseGap || !next) {
      flush(next ? next.start : null);
    }
  }

  return phrases;
}

export function buildDefaultCamera(duration, phrases) {
  const cues = [];
  const step = Math.max(3.2, Math.min(5.0, duration / Math.max(1, Math.round(duration / 4))));
  let t = 0;
  let idx = 0;

  while (t < duration - 0.5) {
    let nextT = Math.min(duration, round3(t + step));
    // Snap cut to nearest phrase start if close
    if (nextT < duration - 0.5 && phrases.length > 0) {
      const near = phrases.find((p) => Math.abs(p.start - nextT) < 0.45);
      if (near && near.start > t + 1.2) nextT = near.start;
    }

    const pattern = idx % 4;
    if (pattern === 0) {
      cues.push({
        start: round3(t),
        end: nextT,
        type: "wide",
        fromScale: 1.0,
        toScale: 1.03,
        x: 0,
        y: 0,
        duration: round3(nextT - t),
        ease: "none",
        defocus: false,
        transition: "cut",
      });
    } else if (pattern === 1) {
      cues.push({
        start: round3(t),
        end: nextT,
        type: "punch-in",
        fromScale: 1.03,
        toScale: 1.14,
        x: 0,
        y: -24,
        duration: 0.24,
        ease: "power3.out",
        defocus: true,
        transition: "punch",
      });
    } else if (pattern === 2) {
      cues.push({
        start: round3(t),
        end: nextT,
        type: "creep",
        fromScale: 1.14,
        toScale: 1.20,
        x: 0,
        y: -28,
        duration: round3(nextT - t),
        ease: "none",
        defocus: false,
        transition: "cut",
      });
    } else {
      cues.push({
        start: round3(t),
        end: nextT,
        type: "pull-out",
        fromScale: 1.20,
        toScale: 1.0,
        x: 0,
        y: 0,
        duration: 0.32,
        ease: "power2.inOut",
        defocus: false,
        transition: "dip",
      });
    }

    t = nextT;
    idx++;
  }
  return cues;
}

export function normalizeTemplateInput(rawInput, opts = {}) {
  // Support raw array of Groq Whisper words directly
  const input = Array.isArray(rawInput)
    ? { captions: { words: rawInput } }
    : rawInput && typeof rawInput === "object"
      ? { ...rawInput }
      : {};

  // Support Groq Whisper root-level `{ words: [...], text: "..." }`
  const rawWords = input.captions?.words || input.words || [];
  const words = normalizeWords(rawWords);

  const rawPhrases = Array.isArray(input.captions?.phrases)
    ? input.captions.phrases
    : Array.isArray(input.phrases)
      ? input.phrases
      : [];

  let phrases =
    rawPhrases.length > 0
      ? rawPhrases.map((p, idx) => ({
          id: p.id || `p${idx}`,
          start: round3(Math.max(0, Number(p.start ?? 0))),
          end: round3(Math.max(0.15, Number(p.end ?? Number(p.start ?? 0) + 1.0))),
          setup: String(p.setup || "").trim(),
          hero: String(p.hero || "").trim(),
          heroColor: p.heroColor === "red" ? "red" : "white",
          emphasis: Boolean(p.emphasis || p.heroColor === "red" || p.animation === "slam"),
          note: String(p.note || "").trim(),
          zone: ["bottom", "auto", "top", "behind"].includes(p.zone) ? p.zone : "bottom",
          animation: ["pop", "slam", "blur-snap", "slide-up"].includes(p.animation)
            ? p.animation
            : "pop",
          words: Array.isArray(p.words) ? p.words : [],
        }))
      : buildPhrasesFromWords(words, input.captions?.autoGroup);

  const lastWordEnd = words.length ? words[words.length - 1].end : 0;
  const lastPhraseEnd = phrases.length ? phrases[phrases.length - 1].end : 0;
  const explicitDur = Number(opts.duration || input.video?.duration || 0);
  const measuredDur = Number(opts.measuredDuration || 0);
  const duration = round3(
    Math.max(
      1.0,
      explicitDur > 0
        ? explicitDur
        : measuredDur > 0
          ? measuredDur
          : Math.max(lastWordEnd, lastPhraseEnd, 10.0)
    )
  );

  // Clamp all timings to [0, duration]
  phrases = phrases
    .filter((p) => p.start < duration - 0.04)
    .map((p) => ({
      ...p,
      start: round3(clamp(p.start, 0, duration - 0.1)),
      end: round3(clamp(p.end, p.start + 0.1, duration)),
    }));

  // Avoid overlap between consecutive phrases
  for (let i = 0; i < phrases.length - 1; i++) {
    if (phrases[i].end > phrases[i + 1].start) {
      phrases[i].end = round3(Math.max(phrases[i].start + 0.08, phrases[i + 1].start));
    }
  }

  // Camera stays stable (scale: 1) unless explicitly provided; no auto zoom-in/out.
  const rawCamera = Array.isArray(input.camera) ? input.camera : Array.isArray(input.zooms) ? input.zooms : [];
  const camera =
    rawCamera.length > 0
      ? rawCamera
          .filter((c) => Number(c.start ?? 0) < duration - 0.05)
          .map((c) => {
            const s = round3(clamp(Number(c.start ?? 0), 0, duration - 0.05));
            const e = round3(clamp(Number(c.end ?? duration), s + 0.05, duration));
            return {
              start: s,
              end: e,
              type: c.type || "wide",
              fromScale: Number(c.fromScale ?? 1.0),
              toScale: Number(c.toScale ?? 1.0),
              x: Number(c.x ?? 0),
              y: Number(c.y ?? 0),
              tilt: Number(c.tilt ?? 0),
              pan: Number(c.pan ?? 0),
              duration: round3(Math.min(e - s, Number(c.duration ?? 0.25))),
              ease: c.ease || "none",
              defocus: Boolean(c.defocus),
              transition: c.transition || "cut",
            };
          })
      : [];

  const rawOverlays = Array.isArray(input.overlays) ? input.overlays : [];
  const overlays = rawOverlays
    .filter((o) => Number(o.start ?? 0) < duration - 0.05)
    .map((o, idx) => {
      const s = round3(clamp(Number(o.start ?? 0), 0, duration - 0.05));
      const e = round3(clamp(Number(o.end ?? Math.min(duration, s + 3.0)), s + 0.1, duration));
      return {
        id: o.id || `ov${idx}`,
        start: s,
        end: e,
        type: o.type || "callout-pill",
        text: String(o.text || "").trim(),
        subtext: String(o.subtext || "").trim(),
        color: o.color || "",
      };
    });

  if (input.hook_text && !overlays.some((o) => o.type === "hook-badge")) {
    overlays.unshift({
      id: "ov_hook",
      start: 0.1,
      end: round3(Math.min(duration, 3.5)),
      type: "hook-badge",
      text: String(input.hook_text).trim().toUpperCase(),
      subtext: "",
      color: "",
    });
  }

  return {
    version: "1.0",
    style: opts.style || (input.style === "impact-clean" ? "impact-clean" : "editorial-mixed"),
    palette: {
      textColor: input.palette?.textColor || "#E5E4E2",
      accentColor: input.palette?.accentColor || "#D40103",
      shadowColor: input.palette?.shadowColor || "rgba(0, 0, 0, 0.68)",
    },
    video: {
      src: opts.videoSrc || input.video?.src || "assets/speaker.mp4",
      cutoutSrc: opts.cutoutSrc !== undefined ? opts.cutoutSrc : input.video?.cutoutSrc || "",
      duration,
      fps: Number(input.video?.fps || 30),
      width: Number(input.video?.width || 1080),
      height: Number(input.video?.height || 1920),
    },
    captions: {
      words,
      phrases,
    },
    camera,
    overlays,
  };
}
