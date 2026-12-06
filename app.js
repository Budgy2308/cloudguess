(() => {
  const CLIP_STEPS = [0.1, 0.4, 1.5, 4, 6];
  const frame = document.getElementById("soundcloud-frame");
  const setForm = document.getElementById("set-form");
  const setUrlInput = document.getElementById("set-url");
  const loadButton = setForm.querySelector("button");
  const guessForm = document.getElementById("guess-form");
  const guessInput = document.getElementById("guess-input");
  const guessInputWrap = guessInput.closest(".guess-input-wrap");
  const trackOptions = document.getElementById("track-options");
  const guessButton = guessForm.querySelector("button");
  const playButton = document.getElementById("play-button");
  const playLabel = document.getElementById("play-label");
  const skipButton = document.getElementById("skip-button");
  const clipSegments = [...document.querySelectorAll(".clip-segment")];
  const feedback = document.getElementById("feedback");
  const trackTitle = document.getElementById("track-title");
  const trackArtist = document.getElementById("track-artist");
  const artworkWrap = document.getElementById("artwork-wrap");
  const artwork = document.getElementById("artwork");
  const gameCard = document.querySelector(".game-card");
  const resultsScreen = document.getElementById("results-screen");
  const resultsConfettiLayer = document.getElementById("results-confetti-layer");
  const resultsSummary = document.getElementById("results-summary");
  const resultBars = document.getElementById("result-bars");
  const shareScoreButton = document.getElementById("share-score-button");
  const continueButton = document.getElementById("continue-button");
  const resultShareStatus = document.getElementById("result-share-status");
  const confettiLayer = document.getElementById("confetti-layer");
  const volumeSlider = document.getElementById("volume-slider");
  const volumeValue = document.getElementById("volume-value");

  let widget = null;
  let sounds = [];
  let currentSound = null;
  let playedSounds = new Set();
  let resultCounts = CLIP_STEPS.map(() => 0);
  let correctGuessCount = 0;
  let skippedGuessCount = 0;
  let playCheckTimer = null;
  let loadCheckTimer = null;
  let trackResolutionTimer = null;
  let fadeOutTimer = null;
  let confettiTimer = null;
  let suggestionCloseTimer = null;
  let clipStage = 0;
  let wrongGuessCount = 0;
  let previewLimit = CLIP_STEPS[0];
  let isPlaying = false;
  let isRevealed = false;
  let fadeOnNext = false;
  let isFadingToNext = false;
  let isReady = false;
  let hasArtwork = false;
  let isResolvingTracks = false;
  let setGeneration = 0;
  let pendingInitialSetGeneration = null;

  const setFeedback = (message, type = "") => {
    feedback.textContent = message;
    feedback.className = `feedback${type ? ` ${type}` : ""}`;
  };

  const soundKey = (sound) => String(sound.playlistIndex ?? sound.id ?? sound.permalink_url);

  const formatDuration = (seconds) => seconds < 1
    ? `${Math.round(seconds * 1000)} ms`
    : `${seconds.toLocaleString("en-US")} s`;

  const getResultRows = () => {
    let totalDuration = 0;
    const rows = CLIP_STEPS.map((step, index) => {
      totalDuration += step;
      return {
        label: formatDuration(totalDuration),
        count: resultCounts[index],
        order: index
      };
    });
    rows.push({ label: "Missed", count: skippedGuessCount, order: rows.length });
    return rows
      .filter((row) => row.count > 0)
      .sort((a, b) => b.count - a.count || a.order - b.order);
  };

  const renderResults = () => {
    const rows = getResultRows();
    const maximum = Math.max(1, sounds.length);
    resultsSummary.textContent = `${correctGuessCount} of ${sounds.length} songs guessed correctly.`;
    resultBars.replaceChildren(...rows.map((result, index) => {
      const row = document.createElement("li");
      row.className = "result-bar-row";
      if (index === 0) row.classList.add("is-highest");
      row.setAttribute("aria-label", `${result.label}: ${result.count} tracks`);

      const label = document.createElement("span");
      label.className = "result-bar-label";
      label.textContent = result.label;

      const track = document.createElement("span");
      track.className = "result-bar-track";
      track.setAttribute("aria-hidden", "true");
      const fill = document.createElement("span");
      fill.className = "result-bar-fill";
      fill.style.width = `${(result.count / maximum) * 100}%`;
      track.append(fill);

      const count = document.createElement("span");
      count.className = "result-bar-count";
      count.textContent = String(result.count);
      row.append(label, track, count);
      return row;
    }));
  };

  const buildScoreText = () => {
    const breakdown = getResultRows()
      .filter((row) => row.count > 0)
      .map((row) => `${row.label}: ${row.count}`)
      .join("\n");
    return [`CloudGuess: ${correctGuessCount} of ${sounds.length} songs guessed correctly.`, breakdown]
      .filter(Boolean)
      .join("\n");
  };

  const copyScore = async (text) => {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }

    const copyInput = document.createElement("textarea");
    copyInput.value = text;
    copyInput.setAttribute("readonly", "");
    copyInput.style.position = "fixed";
    copyInput.style.opacity = "0";
    document.body.append(copyInput);
    copyInput.select();
    const copied = document.execCommand("copy");
    copyInput.remove();
    if (!copied) throw new Error("Clipboard copy command was rejected.");
  };

  const shareScore = async () => {
    const text = buildScoreText();
    const shareUrl = /^https?:$/.test(window.location.protocol) ? window.location.href : "";
    if (navigator.share) {
      const shareData = { title: "CloudGuess-Score", text };
      if (shareUrl) shareData.url = shareUrl;
      try {
        await navigator.share(shareData);
        resultShareStatus.textContent = "Score shared.";
        return;
      } catch (error) {
        if (error.name === "AbortError") return;
        console.error("Could not share the CloudGuess score.", error);
      }
    }

    try {
      await copyScore([text, shareUrl].filter(Boolean).join("\n"));
      resultShareStatus.textContent = "Score copied — you can paste it now.";
    } catch (error) {
      console.error("Could not copy the CloudGuess score.", error);
      resultShareStatus.textContent = "Could not copy the score.";
    }
  };

  const showResults = () => {
    pausePreview();
    renderResults();
    resultShareStatus.textContent = "";
    gameCard.hidden = true;
    resultsScreen.hidden = false;
    if (correctGuessCount > sounds.length / 2) {
      celebrate(resultsConfettiLayer, resultsScreen, { pieceCount: 48, duration: 2400 });
    }
  };

  const updateVolume = () => {
    const volume = Number(volumeSlider.value);
    volumeValue.textContent = `${volume}%`;
    volumeSlider.style.setProperty("--volume-level", `${volume}%`);
    if (widget) widget.setVolume(volume);
  };

  volumeSlider.addEventListener("input", updateVolume);
  updateVolume();
  shareScoreButton.addEventListener("click", shareScore);
  continueButton.addEventListener("click", () => {
    cleanupTimers();
    closeTrackOptions(true);
    sounds = [];
    playedSounds.clear();
    currentSound = null;
    isReady = false;
    isPlaying = false;
    isRevealed = false;
    wrongGuessCount = 0;
    resultCounts.fill(0);
    correctGuessCount = 0;
    skippedGuessCount = 0;
    window.clearTimeout(confettiTimer);
    confettiTimer = null;
    confettiLayer.replaceChildren();
    resultsConfettiLayer.replaceChildren();
    gameCard.classList.remove("is-missed");
    gameCard.classList.remove("is-revealed", "is-correct");
    resultsScreen.classList.remove("is-correct");
    document.getElementById("player-panel").classList.remove("is-revealed");
    trackTitle.textContent = "";
    trackArtist.textContent = "";
    guessInput.value = "";
    setFeedback("");
    artworkWrap.hidden = true;
    artwork.hidden = true;
    updateClipMeter();
    updateControls();
    resultsScreen.hidden = true;
    gameCard.hidden = false;
    setUrlInput.value = setUrlInput.defaultValue;
    setUrlInput.focus();
  });

  const setLoading = (loading) => {
    loadButton.disabled = loading;
    loadButton.querySelector("span").textContent = loading ? "Loading…" : "Load set";
  };

  const cleanupTimers = () => {
    window.clearTimeout(playCheckTimer);
    window.clearTimeout(loadCheckTimer);
    window.clearTimeout(trackResolutionTimer);
    window.clearTimeout(fadeOutTimer);
    playCheckTimer = null;
    loadCheckTimer = null;
    trackResolutionTimer = null;
    fadeOutTimer = null;
    isFadingToNext = false;
  };

  const updateControls = () => {
    const enabled = isReady && Boolean(currentSound);
    playButton.disabled = !enabled;
    playButton.hidden = isRevealed;
    guessInput.disabled = !enabled || isRevealed;
    guessButton.disabled = !enabled || isRevealed;
    skipButton.disabled = !enabled || isFadingToNext;
    skipButton.textContent = isRevealed ? "Continue" : "Skip";
    skipButton.setAttribute("aria-label", isRevealed ? "Go to the next song" : "Listen to more of the song");
    playButton.classList.toggle("is-playing", isPlaying);
    playLabel.textContent = isPlaying ? "Pause" : "Play";
  };

  const updateClipMeter = () => {
    clipSegments.forEach((segment, index) => {
      const active = index === clipStage;
      segment.classList.toggle("active", active);
      segment.classList.toggle("unlocked", index <= clipStage);
      if (active) segment.setAttribute("aria-current", "step");
      else segment.removeAttribute("aria-current");
    });
  };

  const pausePreview = () => {
    cleanupTimers();
    if (widget && isPlaying) widget.pause();
    isPlaying = false;
    updateControls();
  };

  const normalize = (text) => text
    .toLocaleLowerCase("de")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

  const closeTrackOptions = (immediate = false) => {
    window.clearTimeout(suggestionCloseTimer);
    suggestionCloseTimer = null;
    trackOptions.classList.remove("is-open");
    guessInput.setAttribute("aria-expanded", "false");
    if (trackOptions.hidden) return;
    if (immediate) {
      trackOptions.replaceChildren();
      trackOptions.hidden = true;
      return;
    }
    suggestionCloseTimer = window.setTimeout(() => {
      trackOptions.hidden = true;
      suggestionCloseTimer = null;
    }, 170);
  };

  const openTrackOptions = () => {
    window.clearTimeout(suggestionCloseTimer);
    suggestionCloseTimer = null;
    const query = normalize(guessInput.value);
    const matchingSounds = sounds.filter((sound) => {
      const title = normalize(sound.title || "");
      const artist = normalize(sound.user?.username || "");
      return title && (!query || title.includes(query) || artist.includes(query));
    });

    trackOptions.replaceChildren(...matchingSounds.map((sound) => {
      const option = document.createElement("button");
      option.className = "track-option";
      option.type = "button";
      option.setAttribute("role", "option");

      const title = document.createElement("span");
      title.className = "track-option-title";
      title.textContent = sound.title;
      option.append(title);

      const artistName = sound.user?.username;
      if (artistName) {
        const artist = document.createElement("span");
        artist.className = "track-option-artist";
        artist.textContent = artistName;
        option.append(artist);
      }

      option.addEventListener("pointerdown", (event) => event.preventDefault());
      option.addEventListener("click", () => {
        guessInput.value = sound.title;
        closeTrackOptions();
        if (feedback.classList.contains("error")) setFeedback("");
      });
      return option;
    }));

    if (!matchingSounds.length) {
      closeTrackOptions();
      return;
    }

    trackOptions.hidden = false;
    guessInput.setAttribute("aria-expanded", "true");
    window.requestAnimationFrame(() => trackOptions.classList.add("is-open"));
  };

  const celebrate = (layer, target, { pieceCount = 24, duration = 1200 } = {}) => {
    const colors = ["#ef4444", "#ff6868", "#c92f38"];
    layer.replaceChildren();
    for (let index = 0; index < pieceCount; index += 1) {
      const piece = document.createElement("span");
      piece.className = "confetti-piece";
      piece.style.left = `${Math.random() * 100}%`;
      piece.style.animationDuration = `${duration}ms`;
      piece.style.backgroundColor = colors[index % colors.length];
      piece.style.setProperty("--drift", `${Math.random() * 120 - 60}px`);
      piece.style.setProperty("--rotation", `${Math.random() * 540 - 270}deg`);
      piece.style.setProperty("--delay", `${Math.random() * 180}ms`);
      layer.append(piece);
    }
    target.classList.add("is-correct");
    window.clearTimeout(confettiTimer);
    confettiTimer = window.setTimeout(() => {
      layer.replaceChildren();
      target.classList.remove("is-correct");
    }, duration + 200);
  };

  const revealAnswer = (message, type = "", showCelebration = true) => {
    if (!currentSound || isRevealed) return;
    closeTrackOptions();
    const wasPlaying = isPlaying;
    isRevealed = true;
    fadeOnNext = true;
    cleanupTimers();
    widget?.seekTo(0);
    if (!wasPlaying) {
      widget?.play();
      playCheckTimer = window.setTimeout(() => {
        if (isRevealed && !isPlaying) {
          setFeedback("SoundCloud couldn't start playback.", "error");
        }
      }, 1500);
    }
    gameCard.classList.add("is-revealed");
    trackTitle.textContent = currentSound.title || "Unknown title";
    trackArtist.textContent = currentSound.user?.username || "Unknown artist";
    document.getElementById("player-panel").classList.add("is-revealed");
    artworkWrap.hidden = !hasArtwork;
    artworkWrap.href = currentSound.permalink_url;
    artwork.hidden = !hasArtwork;
    if (hasArtwork) artwork.classList.remove("guess-blur");
    if (showCelebration) celebrate(confettiLayer, gameCard);
    setFeedback(message, type);
    updateControls();
  };

  const loadSound = (sound) => {
    cleanupTimers();
    closeTrackOptions();
    currentSound = sound;
    isPlaying = false;
    isRevealed = false;
    fadeOnNext = false;
    isReady = false;
    wrongGuessCount = 0;
    document.getElementById("player-panel").classList.remove("is-revealed");
    gameCard.classList.remove("is-correct");
    gameCard.classList.remove("is-revealed");
    gameCard.classList.remove("is-missed");
    window.clearTimeout(confettiTimer);
    confettiLayer.replaceChildren();
    artworkWrap.hidden = true;
    artwork.hidden = true;
    clipStage = 0;
    previewLimit = CLIP_STEPS[0];
    updateClipMeter();
    trackTitle.textContent = "";
    trackArtist.textContent = "";
    guessInput.value = "";
    setFeedback("");
    updateControls();

    const coverUrl = sound.artwork_url
      ? sound.artwork_url.replace("-large", "-t500x500")
      : sound.user?.avatar_url?.replace("-large", "-t500x500");
    hasArtwork = Boolean(coverUrl);
    if (hasArtwork) {
      artwork.src = coverUrl;
      artwork.classList.add("guess-blur");
    }

    widget.load(sound.permalink_url, {
      auto_play: false,
      show_artwork: false,
      hide_related: true,
      show_comments: false,
      show_user: false,
      show_reposts: false,
      show_teaser: false,
      visual: false,
      callback: () => {
        if (currentSound === sound) {
          isReady = true;
          widget.setVolume(Number(volumeSlider.value));
          updateControls();
        }
      }
    });
  };

  const nextSound = () => {
    if (!sounds.length) return;
    const remaining = sounds.filter((sound) => !playedSounds.has(soundKey(sound)));
    if (!remaining.length) {
      showResults();
      return;
    }
    const next = remaining[Math.floor(Math.random() * remaining.length)];
    playedSounds.add(soundKey(next));
    loadSound(next);
  };

  const fadeOutAndNext = () => {
    const startVolume = Number(volumeSlider.value);
    if (!widget || !isReady || isFadingToNext) return;
    if (startVolume <= 0) {
      nextSound();
      return;
    }

    isFadingToNext = true;
    updateControls();
    const startedAt = performance.now();
    const fadeDuration = 800;
    const fadeStep = () => {
      const progress = Math.min((performance.now() - startedAt) / fadeDuration, 1);
      const easedProgress = progress * progress * (3 - 2 * progress);
      widget.setVolume(Math.round(startVolume * (1 - easedProgress)));
      if (progress === 1) {
        fadeOutTimer = null;
        isFadingToNext = false;
        fadeOnNext = false;
        nextSound();
        return;
      }
      fadeOutTimer = window.setTimeout(fadeStep, 40);
    };

    fadeStep();
  };

  const markSoundMissed = () => {
    if (!currentSound || isRevealed) return;
    pausePreview();
    skippedGuessCount += 1;
    gameCard.classList.add("is-missed");
    revealAnswer("Not guessed.", "error", false);
  };

  const resolvePlaylistSounds = (loadedSounds, generation) => {
    const candidates = (loadedSounds || [])
      .map((sound, playlistIndex) => sound && (sound.id || sound.permalink_url)
        ? { ...sound, playlistIndex }
        : null)
      .filter(Boolean);
    const resolvedSounds = [];
    let candidateIndex = 0;
    isResolvingTracks = true;

    const finish = () => {
      if (generation !== setGeneration) return;
      isResolvingTracks = false;
      sounds = resolvedSounds;
      playedSounds.clear();
      resultCounts.fill(0);
      correctGuessCount = 0;
      skippedGuessCount = 0;
      setLoading(false);
      if (!sounds.length) {
        setFeedback("No playable tracks were found in this link. Check that the set is public.", "error");
        return;
      }
      nextSound();
    };

    const resolveNext = () => {
      if (generation !== setGeneration) {
        isResolvingTracks = false;
        return;
      }
      if (candidateIndex >= candidates.length) {
        finish();
        return;
      }

      const candidate = candidates[candidateIndex];
      candidateIndex += 1;
      if (candidate.title && candidate.permalink_url) {
        if (candidate.playable !== false && candidate.policy !== "BLOCK") resolvedSounds.push(candidate);
        resolveNext();
        return;
      }
      if (!candidate.id || candidate.playable === false || candidate.policy === "BLOCK") {
        resolveNext();
        return;
      }

      setFeedback(`Loading track title ${candidateIndex} / ${candidates.length}…`);
      let settled = false;
      const settle = (sound) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(trackResolutionTimer);
        trackResolutionTimer = null;
        if (generation !== setGeneration) return;
        if (
          sound
          && String(sound.id) === String(candidate.id)
          && sound.title
          && sound.permalink_url
          && sound.playable !== false
          && sound.policy !== "BLOCK"
        ) {
          resolvedSounds.push({ ...candidate, ...sound, playlistIndex: candidate.playlistIndex });
        }
        resolveNext();
      };

      trackResolutionTimer = window.setTimeout(() => settle(null), 3000);
      widget.load(`https://api.soundcloud.com/tracks/${candidate.id}`, {
        auto_play: false,
        show_artwork: false,
        hide_related: true,
        show_comments: false,
        show_user: false,
        show_reposts: false,
        show_teaser: false,
        visual: false,
        callback: () => widget.getCurrentSound(settle)
      });
    };

    resolveNext();
  };

  const loadPlaylistSounds = (generation) => {
    if (!widget || generation !== setGeneration) return;
    widget.getSounds((loadedSounds) => {
      if (generation !== setGeneration) return;
      window.clearTimeout(loadCheckTimer);
      loadCheckTimer = null;
      resolvePlaylistSounds(loadedSounds, generation);
    });
  };

  const startPlayback = () => {
    if (!widget || !isReady) return;
    if (!isRevealed) widget.seekTo(0);
    widget.play();
    updateControls();
    window.clearTimeout(playCheckTimer);
    playCheckTimer = window.setTimeout(() => {
      if (!isPlaying) {
        setFeedback("SoundCloud couldn't start playback.", "error");
      }
    }, 1500);
  };

  const bindWidgetEvents = () => {
    widget.bind(SC.Widget.Events.READY, () => {
      if (pendingInitialSetGeneration === null) return;
      const generation = pendingInitialSetGeneration;
      pendingInitialSetGeneration = null;
      loadPlaylistSounds(generation);
    });
    widget.bind(SC.Widget.Events.PLAY, () => {
      window.clearTimeout(playCheckTimer);
      playCheckTimer = null;
      isPlaying = true;
      updateControls();
    });
    widget.bind(SC.Widget.Events.PLAY_PROGRESS, (event) => {
      if (
        isPlaying
        && !isRevealed
        && Number.isFinite(event?.currentPosition)
        && event.currentPosition >= previewLimit * 1000
      ) {
        pausePreview();
      }
    });
    widget.bind(SC.Widget.Events.PAUSE, () => {
      isPlaying = false;
      updateControls();
    });
    widget.bind(SC.Widget.Events.FINISH, pausePreview);
    widget.bind(SC.Widget.Events.ERROR, () => {
      if (isResolvingTracks) return;
      pausePreview();
      window.clearTimeout(loadCheckTimer);
      loadCheckTimer = null;
      setLoading(false);
      setFeedback("SoundCloud can't play this track right now.", "error");
    });
  };

  const loadPlaylist = (url) => {
    const generation = ++setGeneration;
    const options = {
      auto_play: false,
      show_artwork: false,
      hide_related: true,
      show_comments: false,
      show_user: false,
      show_reposts: false,
      show_teaser: false,
      visual: false
    };

    window.clearTimeout(loadCheckTimer);
    loadCheckTimer = window.setTimeout(() => {
      if (generation !== setGeneration) return;
      loadCheckTimer = null;
      setLoading(false);
      setFeedback("SoundCloud couldn't load the set. Check the link and try again.", "error");
    }, 12000);

    if (!widget) {
      pendingInitialSetGeneration = generation;
      frame.src = `https://w.soundcloud.com/player/?url=${encodeURIComponent(url)}&auto_play=false&hide_related=true&show_comments=false&show_user=false&show_reposts=false&visual=false`;
      widget = SC.Widget(frame);
      bindWidgetEvents();
      return;
    }

    pendingInitialSetGeneration = null;
    widget.load(url, {
      ...options,
      callback: () => loadPlaylistSounds(generation)
    });
  };

  setForm.addEventListener("submit", (event) => {
    event.preventDefault();
    resultsScreen.hidden = true;
    gameCard.hidden = false;
    const url = setUrlInput.value.trim();
    if (!/^https?:\/\/(www\.)?soundcloud\.com\//i.test(url)) {
      setFeedback("Please enter a valid SoundCloud link.", "error");
      return;
    }
    if (!window.SC?.Widget) {
      setFeedback("SoundCloud is unavailable right now. Reload the page and try again.", "error");
      return;
    }
    if (loadButton.disabled) return;
    cleanupTimers();
    closeTrackOptions();
    sounds = [];
    isResolvingTracks = false;
    pendingInitialSetGeneration = null;
    currentSound = null;
    isReady = false;
    isPlaying = false;
    isRevealed = false;
    wrongGuessCount = 0;
    gameCard.classList.remove("is-revealed", "is-correct");
    gameCard.classList.remove("is-missed");
    document.getElementById("player-panel").classList.remove("is-revealed");
    trackTitle.textContent = "";
    trackArtist.textContent = "";
    artwork.hidden = true;
    artworkWrap.hidden = true;
    updateControls();
    setFeedback("");
    setLoading(true);
    try {
      loadPlaylist(url);
    } catch (error) {
      setLoading(false);
      setFeedback(error.message, "error");
    }
  });

  playButton.addEventListener("click", () => {
    if (!widget || !isReady) return;
    if (isPlaying) {
      pausePreview();
      return;
    }
    startPlayback();
  });

  skipButton.addEventListener("click", () => {
    if (!widget || !isReady) return;
    if (isRevealed) {
      if (fadeOnNext) fadeOutAndNext();
      else nextSound();
      return;
    }
    if (clipStage >= CLIP_STEPS.length - 1) {
      markSoundMissed();
      return;
    }

    clipStage += 1;
    previewLimit += CLIP_STEPS[clipStage];
    updateClipMeter();
    setFeedback("");
    if (isPlaying) {
      widget.seekTo(0);
    } else {
      startPlayback();
    }
  });
  guessForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!currentSound || isRevealed) return;
    const guess = normalize(guessInput.value);
    const answer = normalize(currentSound.title || "");
    if (!guess) {
      setFeedback("Enter a guess first.", "error");
      return;
    }
    if (answer && (guess === answer || answer.includes(guess) || guess.includes(answer))) {
      correctGuessCount += 1;
      resultCounts[clipStage] += 1;
      revealAnswer(`Correct! The track is “${currentSound.title}.”`, "success");
    } else {
      pausePreview();
      wrongGuessCount += 1;
      if (wrongGuessCount >= 6) {
        markSoundMissed();
        return;
      }
      if (clipStage < CLIP_STEPS.length - 1) {
        clipStage += 1;
        previewLimit += CLIP_STEPS[clipStage];
        updateClipMeter();
        setFeedback("Wrong — the next clip is unlocked.", "error");
      } else {
        setFeedback("Not quite — try again.", "error");
      }
        widget?.seekTo(0);
      guessInput.select();
    }
  });

  guessInput.addEventListener("input", () => {
    if (feedback.classList.contains("error")) setFeedback("");
    openTrackOptions();
  });

  guessInput.addEventListener("focus", openTrackOptions);
  guessInput.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeTrackOptions();
  });
  guessInputWrap.addEventListener("focusout", (event) => {
    if (!guessInputWrap.contains(event.relatedTarget)) closeTrackOptions();
  });
  document.addEventListener("pointerdown", (event) => {
    if (!guessInputWrap.contains(event.target)) closeTrackOptions();
  });

  artworkWrap.addEventListener("pointermove", (event) => {
    const bounds = artworkWrap.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width - 0.5;
    const y = (event.clientY - bounds.top) / bounds.height - 0.5;
    artworkWrap.style.setProperty("--tilt-x", `${-y * 12}deg`);
    artworkWrap.style.setProperty("--tilt-y", `${x * 12}deg`);
  });

  artworkWrap.addEventListener("pointerleave", () => {
    artworkWrap.style.setProperty("--tilt-x", "0deg");
    artworkWrap.style.setProperty("--tilt-y", "0deg");
  });
})();
