/* ════════════════════════════════════════════════════════════
   Vidaur — Universal Video Player Engine
   ════════════════════════════════════════════════════════════ */

;(function () {
  'use strict';

  // ─── State ────────────────────────────────────────────────
  const state = {
    sourceType: null,       // 'native' | 'hls' | 'dash' | 'youtube' | 'file'
    sourceUrl: null,
    sourceName: null,
    isPlaying: false,
    isMuted: false,
    volume: 1,
    playbackRate: 1,
    isFullscreen: false,
    isFloating: false,
    rotation: 0,  // 0 | 90 | 180 | 270
    controlsVisible: true,
    controlsTimer: null,
    isSeeking: false,
    hlsInstance: null,
    dashInstance: null,
    // Drag & float state
    floatDrag: { active: false, startX: 0, startY: 0, origX: 0, origY: 0 },
    floatResize: { active: false, dir: '', startX: 0, startY: 0, origW: 0, origH: 0, origX: 0, origY: 0 },
    floatBaseW: 420,  // natural width when not portrait-rotated
    floatBaseH: 300,  // natural height when not portrait-rotated
  };

  // ─── DOM Cache ────────────────────────────────────────────
  const $ = (id) => document.getElementById(id);
  const qs = (sel, ctx = document) => ctx.querySelector(sel);
  const qsa = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];

  const dom = {};
  const IDs = [
    'drop-zone', 'source-panel', 'player-container',
    'video', 'controls', 'big-play', 'spinner',
    'error-banner', 'error-text', 'error-dismiss',
    'source-icon', 'source-label', 'close-player',
    'play-btn', 'play-icon', 'skip-back-btn', 'skip-fwd-btn',
    'mute-btn', 'volume-icon', 'volume',
    'time-display',
    'progress', 'progress-track', 'progress-buffered',
    'progress-played', 'progress-tooltip',
    'speed-btn', 'speed-menu',
    'rotate-btn', 'float-btn', 'pip-btn', 'fullscreen-btn', 'fullscreen-icon',
    'info-btn', 'info-modal', 'modal-close', 'modal-body',
    'info-source', 'info-duration', 'info-resolution',
    'info-codec', 'info-type',
    'url-input', 'load-url-btn', 'file-picker', 'file-btn',
    'visible-drop-zone', 'sample-links',
  ];

  // Convert hyphenated IDs to camelCase for JS access
  // e.g. 'play-btn' → dom.playBtn, 'player-container' → dom.playerContainer
  function toCamel(id) {
    return id.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  }
  IDs.forEach((id) => { dom[toCamel(id)] = $(id); });

  // Also keep hyphenated keys as fallback
  IDs.forEach((id) => { dom[id] = $(id); });

  // Safe event binding — logs error instead of crashing
  function on(el, event, handler) {
    if (!el) {
      console.error('❌ Cannot bind ' + event + ' — element is null');
      return;
    }
    el.addEventListener(event, handler);
  }

  // Additional refs
  const speedOpts = () => qsa('.speed-opt', dom.speedMenu);

  // ─── Utility ──────────────────────────────────────────────
  function formatTime(seconds) {
    if (!isFinite(seconds) || seconds < 0) return '0:00';
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function clamp(v, min, max) {
    return Math.min(max, Math.max(min, v));
  }

  function basename(path) {
    return path.split('/').pop().split('\\').pop();
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error(`Failed to load ${src}`));
      document.head.appendChild(s);
    });
  }

  // ─── Player Core ──────────────────────────────────────────
  const player = {
    get video() { return dom.video; },

    play() {
      return dom.video.play().catch((e) => {
        if (e.name !== 'AbortError') {
          // Detect if this is an unsupported container
          const ext = state.sourceName ? state.sourceName.split('.').pop().toLowerCase() : '';
          const isContainer = /^(mkv|avi|wmv|flv|vob|mts|m2ts|mov)$/i.test(ext);
          let msg = `Playback failed: ${e.message}`;
          if (isContainer) {
            msg = ext.toUpperCase() + ' files need conversion to play. ' +
                  (window.location.protocol === 'file:'
                    ? 'Use a local server: npx serve /path/to/folder'
                    : 'Auto-converting with FFmpeg... (try again in a moment)');
            // On http://, trigger FFmpeg conversion
            if (window.location.protocol !== 'file:') {
              this.showError('⏳ Converting ' + ext.toUpperCase() + ' to MP4...');
              // The loadFile function should have already started this
            }
          }
          this.showError(msg);
        }
      });
    },

    pause() {
      dom.video.pause();
    },

    togglePlay() {
      if (dom.video.paused) return this.play();
      this.pause();
    },

    seek(percent) {
      if (isFinite(dom.video.duration)) {
        dom.video.currentTime = percent * dom.video.duration;
      }
    },

    setVolume(v) {
      state.volume = clamp(v, 0, 1);
      dom.video.volume = state.volume;
      dom.volume.value = state.volume;
      state.isMuted = state.volume === 0;
      this.updateVolumeIcon();
    },

    toggleMute() {
      if (state.isMuted) {
        this.setVolume(state.volume || 0.5);
        state.isMuted = false;
      } else {
        dom.video.volume = 0;
        dom.volume.value = 0;
        state.isMuted = true;
      }
      this.updateVolumeIcon();
    },

    updateVolumeIcon() {
      const icon = dom.volumeIcon;
      const vol = state.isMuted ? 0 : dom.video.volume;
      if (vol === 0 || state.isMuted) {
        icon.innerHTML = '<path d="M3 9v6h4l5 5V4L7 9H3zm13 0l-2-2-2 2-1.5-1.5L12.5 7l-2-2 2-2L16 6.5 19.5 3l2 2L18 7.5 21.5 11l-2 2L16 10.5 12.5 14l-2-2L14 9.5 16 7.5z"/>';
      } else if (vol < 0.5) {
        icon.innerHTML = '<path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0014 8.5v7a4.47 4.47 0 002.5-3.5z"/>';
      } else {
        icon.innerHTML = '<path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0014 8.5v7a4.47 4.47 0 002.5-3.5zm2.5 0A7.5 7.5 0 0016 5.5v2a5.49 5.49 0 012.5 4.5 5.49 5.49 0 01-2.5 4.5v2A7.5 7.5 0 0019 12z"/>';
      }
    },

    setSpeed(rate) {
      state.playbackRate = rate;
      dom.video.playbackRate = rate;
      dom.speedBtn.textContent = rate + '×';
      speedOpts().forEach((opt) => {
        opt.classList.toggle('active', parseFloat(opt.dataset.speed) === rate);
      });
    },

    toggleFullscreen() {
      const el = dom.playerContainer;
      if (!document.fullscreenElement) {
        // Exit floating before fullscreen
        if (state.isFloating) this.toggleFloat();
        el.requestFullscreen?.() || el.webkitRequestFullscreen?.();
      } else {
        document.exitFullscreen?.() || document.webkitExitFullscreen?.();
      }
    },

    toggleFloat() {
      const el = dom.playerContainer;
      state.isFloating = !state.isFloating;

      if (state.isFloating) {
        // Exit fullscreen first
        if (document.fullscreenElement) {
          document.exitFullscreen?.() || document.webkitExitFullscreen?.();
        }

        // Capture current size as base (and reset rotation swap)
        const w = Math.min(420, window.innerWidth - 48);
        state.floatBaseW = w;
        // Derive initial height from video aspect ratio or default 16:9
        const v = dom.video;
        const ar = v.videoWidth && v.videoHeight ? v.videoHeight / v.videoWidth : 9/16;
        state.floatBaseH = Math.round(w * ar);
        // Reset rotation swap tracking (rotation CSS stays on video)
        el.style.height = '';

        el.classList.add('floating');

        // Default: bottom-right corner
        el.style.width = w + 'px';
        el.style.left = Math.max(8, window.innerWidth - w - 24) + 'px';
        el.style.top = Math.max(8, window.innerHeight - 300 - 24) + 'px';
        el.style.bottom = 'auto';
        el.style.right = 'auto';

        dom.floatBtn.style.color = 'var(--accent)';
        player.showControls(true);
      } else {
        el.classList.remove('floating', 'portrait');
        el.style.height = '';
        el.style.width = '';
        el.style.left = '';
        el.style.top = '';
        el.style.bottom = '';
        el.style.right = '';
        dom.floatBtn.style.color = '';
      }
    },

    // ─── Float drag handlers ────────────────────────────────
    startDrag(e) {
      if (!state.isFloating) return;
      const rect = dom.playerContainer.getBoundingClientRect();
      state.floatDrag = {
        active: true,
        startX: e.clientX,
        startY: e.clientY,
        origX: rect.left,
        origY: rect.top,
      };
    },

    onDrag(e) {
      if (!state.floatDrag.active) return;
      const dx = e.clientX - state.floatDrag.startX;
      const dy = e.clientY - state.floatDrag.startY;
      let x = state.floatDrag.origX + dx;
      let y = state.floatDrag.origY + dy;
      // Constrain to viewport
      const rect = dom.playerContainer.getBoundingClientRect();
      // Relaxed clamping — allow up to 60% off-screen so user can
      // park the float window at the edge like Chrome PiP
      x = clamp(x, -rect.width * 0.6, window.innerWidth - rect.width * 0.4);
      y = clamp(y, -40, window.innerHeight - 40);
      dom.playerContainer.style.left = x + 'px';
      dom.playerContainer.style.top = y + 'px';
    },

    stopDrag() {
      state.floatDrag.active = false;
    },

    // ─── Float resize handlers ──────────────────────────────
    startResize(e, dir) {
      if (!state.isFloating) return;
      e.preventDefault();
      const rect = dom.playerContainer.getBoundingClientRect();
      state.floatResize = {
        active: true,
        dir: dir,
        startX: e.clientX,
        startY: e.clientY,
        origW: rect.width,
        origH: rect.height,
        origX: rect.left,
        origY: rect.top,
      };
    },

    onResize(e) {
      if (!state.floatResize.active) return;
      const r = state.floatResize;
      const dx = e.clientX - r.startX;
      const dy = e.clientY - r.startY;
      const el = dom.playerContainer;
      let newW = r.origW, newH = r.origH;
      let newX = r.origX, newY = r.origY;

      // Horizontal
      if (r.dir.includes('e')) {
        newW = Math.max(280, r.origW + dx);
      }
      if (r.dir.includes('w')) {
        newW = Math.max(280, r.origW - dx);
        newX = r.origX + (r.origW - newW);
      }

      // Vertical
      if (r.dir.includes('s')) {
        newH = Math.max(160, r.origH + dy);
      }
      if (r.dir.includes('n')) {
        newH = Math.max(160, r.origH - dy);
        newY = r.origY + (r.origH - newH);
      }

      // Clamp to viewport
      newW = Math.min(newW, window.innerWidth * 0.9);
      newH = Math.min(newH, window.innerHeight * 0.9);

      el.style.width = newW + 'px';
      el.style.height = newH + 'px';
      el.style.left = newX + 'px';

      const isPortrait = state.rotation === 90 || state.rotation === 270;

      // Save base dimensions (swapped when portrait, so restoring landscape works)
      if (isPortrait) {
        state.floatBaseW = newH;
        state.floatBaseH = newW;
      } else {
        state.floatBaseW = newW;
        state.floatBaseH = newH;
      }

      el.style.top = newY + 'px';
    },

    stopResize() {
      state.floatResize.active = false;
    },

    cycleRotation() {
      const angles = [0, 90, 180, 270];
      const idx = angles.indexOf(state.rotation);
      state.rotation = angles[(idx + 1) % angles.length];

      const isYouTube = ytPlayer && ytPlayer.tagName === 'IFRAME';
      const rotEl = isYouTube ? null : dom.video;

      // For native video: apply CSS rotation transform
      if (rotEl) {
        rotEl.classList.remove('rot-90', 'rot-180', 'rot-270');
        if (state.rotation !== 0) {
          rotEl.classList.add('rot-' + state.rotation);
        }
      }

      const isPortrait = state.rotation === 90 || state.rotation === 270;
      const wasPortrait = angles[(idx + 3) % 4] === 90 || angles[(idx + 3) % 4] === 270;

      // For YouTube: swap the video-wrapper orientation (landscape ↔ portrait).
      // No CSS transform on the iframe — YouTube's responsive player adapts to
      // the new container shape. Force a reflow so the iframe picks it up.
      if (isYouTube) {
        const wrapper = dom.playerContainer.querySelector('.video-wrapper');
        if (wrapper) {
          if (isPortrait && !wasPortrait) {
            wrapper.style.aspectRatio = '9/16';
          } else if (!isPortrait && wasPortrait) {
            wrapper.style.aspectRatio = '';
          }
          // Force YouTube iframe to re-layout to the new container size
          if (ytPlayer) {
            ytPlayer.style.width = '99.9%';
            requestAnimationFrame(() => { ytPlayer.style.width = '100%'; });
          }
        }
      }

      // In floating mode, swap container dimensions for portrait rotation
      if (state.isFloating) {
        const el = dom.playerContainer;

        // Moving into portrait: swap width/height
        if (isPortrait && !wasPortrait) {
          const curH = el.offsetHeight || state.floatBaseH;
          state.floatBaseW = el.offsetWidth || state.floatBaseW;
          state.floatBaseH = curH;
          el.style.width = curH + 'px';
          el.style.height = state.floatBaseW + 'px';
          el.classList.add('portrait');
        } else if (!isPortrait && wasPortrait) {
          // Moving back to landscape: restore base dimensions
          el.style.width = state.floatBaseW + 'px';
          el.style.height = state.floatBaseH + 'px';
          el.classList.remove('portrait');
        }
      }

      // Update button tooltip
      dom.rotateBtn.title = 'Rotated ' + state.rotation + '° — click to cycle';
    },

    async togglePip() {
      try {
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
        } else if (dom.video !== document.pictureInPictureElement) {
          await dom.video.requestPictureInPicture();
        }
      } catch (e) {
        if (e.name !== 'NotAllowedError') {
          this.showError(`PiP failed: ${e.message}`);
        }
      }
    },

    skip(seconds) {
      const t = (dom.video.currentTime || 0) + seconds;
      dom.video.currentTime = clamp(t, 0, dom.video.duration || Infinity);
    },

    showError(msg) {
      dom.errorText.textContent = msg;
      dom.errorBanner.classList.remove('hidden');
    },

    hideError() {
      dom.errorBanner.classList.add('hidden');
    },

    showSpinner() {
      dom.spinner.classList.remove('hidden');
    },

    hideSpinner() {
      dom.spinner.classList.add('hidden');
    },

    showBigPlay() {
      dom.bigPlay.classList.remove('hidden');
    },

    hideBigPlay() {
      dom.bigPlay.classList.add('hidden');
    },

    showControls(show = true) {
      state.controlsVisible = show;
      dom.controls.classList.toggle('visible', show);
      if (show) this.resetControlsTimer();
    },

    resetControlsTimer() {
      clearTimeout(state.controlsTimer);
      const delay = state.isFloating ? 2000 : 5000;
      state.controlsTimer = setTimeout(() => {
        if (state.isPlaying && !state.isSeeking) {
          this.showControls(false);
        }
      }, delay);
    },

    destroy() {
      if (state.hlsInstance) {
        state.hlsInstance.destroy();
        state.hlsInstance = null;
      }
      if (state.dashInstance) {
        state.dashInstance.reset();
        state.dashInstance = null;
      }
      dom.video.removeAttribute('src');
      dom.video.load();
      state.sourceType = null;
      state.sourceUrl = null;
      // Reset rotation
      state.rotation = 0;
      dom.video.classList.remove('rot-90', 'rot-180', 'rot-270');
      dom.rotateBtn.title = 'Rotate video (cycle 0°→90°→180°→270°)';
      // Cleanup YouTube
      cleanupYouTube();
    },
  };

  // ─── Source Detection ─────────────────────────────────────
  function detectSource(input) {
    const s = input.trim();
    if (!s) return null;

    // YouTube
    const ytMatch = s.match(
      /(?:youtube\.com\/(?:watch\?v=|embed\/|v\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
    );
    if (ytMatch) {
      return { type: 'youtube', url: s, videoId: ytMatch[1] };
    }

    // Vimeo
    const vimeoMatch = s.match(/vimeo\.com\/(\d+)/);
    if (vimeoMatch) {
      return { type: 'vimeo', url: s, videoId: vimeoMatch[1] };
    }

    // HLS
    if (s.includes('.m3u8') || s.match(/\/m3u8\/?\??/i)) {
      return { type: 'hls', url: s };
    }

    // DASH
    if (s.includes('.mpd')) {
      return { type: 'dash', url: s };
    }

    // Common video extensions
    const videoExt = /\.(mp4|webm|ogg|ogv|mkv|mov|avi|wmv|flv|m4v|3gp|ts|mts)$/i;
    if (videoExt.test(s)) {
      return { type: 'native', url: s };
    }

    // Generic URL — mark for page analysis
    if (s.startsWith('http://') || s.startsWith('https://')) {
      return { type: 'analyze', url: s };
    }

    return null;
  }

  // ─── Source Loading ───────────────────────────────────────
  async function loadSource(source, name) {
    player.hideError();
    player.showSpinner();
    player.destroy();

    state.sourceUrl = source.url;
    state.sourceName = name || basename(source.url) || 'Unknown source';

    // Update info bar
    const typeIcons = {
      native: '🎬', hls: '📺', dash: '📊', youtube: '▶️', file: '📁',
    };
    dom.sourceIcon.textContent = typeIcons[source.type] || '🎬';
    dom.sourceLabel.textContent = state.sourceName;
    dom.controls.classList.remove('hidden');
    // Show controls immediately so users can discover buttons
    player.showControls(true);

    try {
      switch (source.type) {
        case 'native':
        case 'file':
          dom.video.src = source.url;
          state.sourceType = source.type;
          break;

        case 'hls':
          await loadScript('https://cdn.jsdelivr.net/npm/hls.js@latest');
          if (typeof Hls === 'undefined') throw new Error('HLS.js failed to load');
          if (Hls.isSupported()) {
            state.hlsInstance = new Hls({
              enableWorker: true,
              lowLatencyMode: true,
            });
            state.hlsInstance.loadSource(source.url);
            state.hlsInstance.attachMedia(dom.video);
            state.sourceType = 'hls';
          } else if (dom.video.canPlayType('application/vnd.apple.mpegurl')) {
            // Native HLS (Safari)
            dom.video.src = source.url;
            state.sourceType = 'hls';
          } else {
            throw new Error('HLS is not supported in this browser');
          }
          break;

        case 'dash':
          await loadScript('https://cdn.jsdelivr.net/npm/dashjs@latest');
          if (typeof dashjs === 'undefined') throw new Error('DASH.js failed to load');
          state.dashInstance = dashjs.MediaPlayer().create();
          state.dashInstance.initialize(dom.video, source.url, true);
          state.sourceType = 'dash';
          break;

        case 'youtube':
          await loadYouTube(source.videoId);
          state.sourceType = 'youtube';
          break;

        case 'vimeo':
          loadVimeo(source.videoId);
          state.sourceType = 'vimeo';
          break;
      }

      dom.sourcePanel.classList.add('hidden');
      dom.playerContainer.classList.remove('hidden');
    } catch (e) {
      player.hideSpinner();
      player.showError(`Failed to load source: ${e.message}`);
    }
  }

  // ─── YouTube Adapter ──────────────────────────────────────
  let ytPlayer = null;

  // ─── URL Video Extraction ────────────────────────────────
  // CORS proxies to try (in order). Free tier may be slow/rate-limited.
  const CORS_PROXIES = [
    'https://api.allorigins.win/raw?url=',
    'https://corsproxy.io/?url=',
    'https://api.codetabs.com/v1/proxy/?quest=',
  ];

  async function extractVideoFromPage(url) {
    // Try each CORS proxy until one works
    for (const proxy of CORS_PROXIES) {
      try {
        const resp = await fetch(proxy + encodeURIComponent(url), {
          signal: AbortSignal.timeout(8000),
        });
        if (!resp.ok) continue;
        const html = await resp.text();

        // Find video URLs in the HTML
        const found = [];

        // 1) og:video meta tag
        const ogMatch = html.match(
          /<meta\s+property=["']og:video["']\s+content=["']([^"']+)["']/i
        );
        if (ogMatch) found.push({ url: ogMatch[1], source: 'og:video' });

        // 2) og:video:url meta tag
        const ogUrlMatch = html.match(
          /<meta\s+property=["']og:video:url["']\s+content=["']([^"']+)["']/i
        );
        if (ogUrlMatch) found.push({ url: ogUrlMatch[1], source: 'og:video:url' });

        // 3) twitter:player meta (used by many sites for video embeds)
        const twMatch = html.match(
          /<meta\s+name=["']twitter:player["']\s+content=["']([^"']+)["']/i
        );
        if (twMatch) found.push({ url: twMatch[1], source: 'twitter:player' });

        // 4) <video> <source> tags
        const srcRegex = /<source[^>]+src=["']([^"']+)["']/gi;
        let m;
        while ((m = srcRegex.exec(html)) !== null) {
          const srcUrl = m[1];
          if (srcUrl.match(/\.(mp4|webm|ogg|m3u8|mpd)/i)) {
            found.push({ url: srcUrl, source: 'video-source' });
          }
        }

        // 5) <video> src attribute directly
        const vidSrc = html.match(/<video[^>]+src=["']([^"']+)["']/i);
        if (vidSrc) found.push({ url: vidSrc[1], source: 'video-src' });

        // 6) JSON-LD with video content
        const jsonLdRegex = /<script[^>]+type=["']application\/ld\+json["']>([^<]+)<\/script>/gi;
        let jm;
        while ((jm = jsonLdRegex.exec(html)) !== null) {
          try {
            const data = JSON.parse(jm[1]);
            const videoData = data?.video || data?.['@graph']?.find?.(g => g?.['@type'] === 'VideoObject');
            if (videoData?.contentUrl) {
              found.push({ url: videoData.contentUrl, source: 'jsonld' });
            }
            if (videoData?.embedUrl) {
              found.push({ url: videoData.embedUrl, source: 'jsonld-embed' });
            }
          } catch (_) {}
        }

        if (found.length > 0) return found;
      } catch (_) {
        continue; // try next proxy
      }
    }
    return []; // nothing found
  }

  // ─── YouTube Adapter ──────────────────────────────────────
  function cleanupYouTube() {
    if (ytPlayer) {
      if (ytPlayer.destroy) {
        try { ytPlayer.destroy(); } catch (e) {}
      } else {
        try { ytPlayer.remove(); } catch (e) {}
      }
      ytPlayer = null;
    }
    const placeholders = document.querySelectorAll('[id^="yt-player-"]');
    placeholders.forEach((el) => el.remove());
    dom.video.style.display = '';
    // Restore default aspect ratio
    const wrapper = dom.playerContainer.querySelector('.video-wrapper');
    if (wrapper) wrapper.style.aspectRatio = '';
  }

  function showYouTubeUI() {
    // Hide our custom controls (can't control YouTube iframe)
    dom.controls.classList.add('hidden');
    // Remove 'hidden' from big-play and spinner too
    dom.bigPlay.classList.add('hidden');
    dom.spinner.classList.add('hidden');
    player.hideSpinner();
  }

  function loadYouTube(videoId) {
    return new Promise((resolve, reject) => {
      cleanupYouTube();

      const container = dom.video.parentElement;

      // Hide native video element
      dom.video.style.display = 'none';

      // Let the wrapper adapt to the video's actual aspect ratio
      container.style.aspectRatio = 'auto';

      // Create our own iframe (avoids YT.Player API which can't carry
      // credentialless attribute needed under COEP).
      const iframe = document.createElement('iframe');
      iframe.style.cssText = 'width:100%;height:100%;border:0;';
      iframe.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
      iframe.allowFullscreen = true;
      // credentialless lets the iframe load under COEP without its own policy
      iframe.setAttribute('credentialless', '');
      iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-forms allow-presentation');
      iframe.src = 'https://www.youtube-nocookie.com/embed/' + videoId +
        '?autoplay=1&controls=1&modestbranding=1&rel=0&enablejsapi=0';
      container.appendChild(iframe);
      ytPlayer = iframe;
      showYouTubeUI();
      player.hideSpinner();
      resolve();
    });
  }

  // ─── Vimeo Adapter ────────────────────────────────────────
  function loadVimeo(videoId) {
    const container = dom.video.parentElement;
    dom.video.style.display = 'none';

    // Hide our controls, Vimeo has its own
    dom.controls.classList.add('hidden');
    dom.bigPlay.classList.add('hidden');
    dom.spinner.classList.add('hidden');
    player.hideSpinner();

    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'width:100%;height:100%;border:0;';
    iframe.allow = 'autoplay; encrypted-media; fullscreen';
    iframe.allowFullscreen = true;
    iframe.src = 'https://player.vimeo.com/video/' + videoId + '?autoplay=1&title=0&byline=0&portrait=0';
    container.appendChild(iframe);
  }

  // ─── FFmpeg.wasm Transcoding (http:// only; blocked on file://) ─
  let dragUrlObject = null; // track last object URL for cleanup
  let ffmpegLoaded = false;
  let ffmpegInstance = null;

  function canUseFFmpeg() {
    // SharedArrayBuffer (via crossOriginIsolated) is required by FFmpeg.wasm
    // for its threaded WASM core. file:// never has it; http:// needs COOP/COEP
    // headers (use `node server.js`).
    return window.crossOriginIsolated === true;
  }

  async function ensureFFmpeg() {
    if (ffmpegLoaded && ffmpegInstance) return ffmpegInstance;
    // Load ffmpeg.wasm v0.9.7 via script tag (no SharedArrayBuffer needed)
    await new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.9.7/dist/ffmpeg.min.js';
      s.onload = resolve;
      s.onerror = () => reject(new Error('Failed to load ffmpeg script'));
      document.head.appendChild(s);
    });
    if (typeof FFmpeg === 'undefined' || !FFmpeg.createFFmpeg) {
      throw new Error('FFmpeg not available after script load');
    }
    ffmpegInstance = FFmpeg.createFFmpeg({ log: false });
    await ffmpegInstance.load();
    ffmpegLoaded = true;
    return ffmpegInstance;
  }

  function needsTranscoding(file) {
    return /\.(mkv|avi|wmv|flv|vob|mts|m2ts|mov)$/i.test(file.name);
  }

  async function transcodeFile(file) {
    player.showError('⏳ Converting ' + file.name + ' to MP4...');
    const ffmpeg = await ensureFFmpeg();
    const inputName = 'input' + (file.name.match(/\.[^.]+$/)?.[0] || '.mkv');
    const outputName = 'output.mp4';

    // Write file using FFmpeg.wasm 0.9.x API
    ffmpeg.FS('writeFile', inputName, await FFmpeg.fetchFile(file));

    // Try fast remux first (copy codecs, change container — no re-encode)
    player.showError('⏳ Remuxing container (fast)...');
    await ffmpeg.run('-i', inputName, '-c', 'copy', '-movflags', '+faststart', outputName);
    let data = ffmpeg.FS('readFile', outputName);

    // If remux produced empty output, try full transcode
    if (!data || data.length < 1000) {
      player.showError('⏳ Transcoding to H.264 (may be slow)...');
      await ffmpeg.run(
        '-i', inputName,
        '-c:v', 'libx264', '-preset', 'fast', '-crf', '23',
        '-c:a', 'aac', '-b:a', '128k',
        '-movflags', '+faststart',
        outputName
      );
      data = ffmpeg.FS('readFile', outputName);
    }

    if (!data || data.length < 1000) throw new Error('Empty output from FFmpeg');

    const blob = new Blob([data.buffer || data], { type: 'video/mp4' });
    if (dragUrlObject) URL.revokeObjectURL(dragUrlObject);
    dragUrlObject = URL.createObjectURL(blob);
    player.hideError();
    return dragUrlObject;
  }

  // ─── File Loading ─────────────────────────────────────────
  async function loadFile(file) {
    console.log('[debug] loadFile called, name:', file.name, 'size:', file.size, 'type:', file.type);
    if (dragUrlObject) URL.revokeObjectURL(dragUrlObject);

    const isUnsupportedContainer = needsTranscoding(file);
    console.log('[debug] isUnsupportedContainer:', isUnsupportedContainer, 'canUseFFmpeg:', canUseFFmpeg());

    // On http:// with FFmpeg: transcode FIRST, then play
    if (isUnsupportedContainer && canUseFFmpeg()) {
      player.showError('⏳ Converting ' + file.name + ' to MP4...');
      try {
        const mp4Url = await transcodeFile(file);
        dragUrlObject = mp4Url;
        await loadSource({ type: 'file', url: mp4Url },
          file.name.replace(/\.[^.]+$/, '.mp4'));
        return;
      } catch (e) {
        console.warn('FFmpeg failed:', e.message);
        // Fall through to native
      }
    }

    // On file:// or FFmpeg unavailable: try native playback
    dragUrlObject = URL.createObjectURL(file);
    loadSource({ type: 'file', url: dragUrlObject }, file.name);

    // If FFmpeg was needed but missing, the native play() will fail silently.
    // Show a specific error so the user knows what to do.
    if (isUnsupportedContainer && !canUseFFmpeg()) {
      player.showError(
        'This video format (MKV/AVI/etc.) needs transcoding, which requires ' +
        'SharedArrayBuffer. Run <code>node server.js</code> from the project ' +
        'directory and open <a href="http://localhost:3300">localhost:3300</a>.'
      );
    }
  }

  // ─── UI Event Bindings ────────────────────────────────────
  try {

  // Helper: bind if element exists, warn if not
  function bind(el, event, handler) {
    if (!el) {
      console.warn('⚠️ Skipping ' + event + ' — element not found');
      return;
    }
    el.addEventListener(event, handler);
  }

  // Play/Pause
  bind(dom.playBtn, 'click', () => player.togglePlay());
  bind(dom.bigPlay, 'click', () => {
    player.togglePlay();
    player.hideBigPlay();
  });

  // Video events
  bind(dom.video, 'play', () => {
    state.isPlaying = true;
    dom.playIcon.setAttribute('d', 'M6 19h4V5H6v14zm8-14v14h4V5h-4z');
    player.hideBigPlay();
    player.showControls(true);
  });

  bind(dom.video, 'pause', () => {
    state.isPlaying = false;
    dom.playIcon.setAttribute('d', 'M8 5v14l11-7z');
    if (dom.video.currentTime > 0) player.showBigPlay();
    player.showControls(true);
  });

  bind(dom.video, 'timeupdate', () => {
    if (!state.isSeeking) updateProgress();
  });

  bind(dom.video, 'loadedmetadata', () => {
    updateProgress();
    player.hideSpinner();
  });

  bind(dom.video, 'waiting', () => player.showSpinner());
  bind(dom.video, 'canplay', () => player.hideSpinner());
  bind(dom.video, 'playing', () => player.hideSpinner());

  bind(dom.video, 'error', () => {
    const err = dom.video.error;
    if (err) {
      const ext = state.sourceName ? state.sourceName.split('.').pop().toLowerCase() : '';
      const isContainer = /^(mkv|avi|wmv|flv|vob|mts|m2ts|mov)$/i.test(ext);
      const messages = {
        1: 'Video loading aborted',
        2: 'Network error — check your connection',
        3: 'Video decoding failed — the format may not be supported',
        4: 'Video format not supported or the URL is invalid',
      };
      let msg = messages[err.code] || `Media error (code ${err.code})`;
      if (isContainer && (err.code === 3 || err.code === 4)) {
        const cmd = 'node server.js';
        msg = ext.toUpperCase() + ' files need the correct server.\n' +
              'In the video-player folder, run:\n\n' +
              '  ' + cmd + '\n\n' +
              'Then open http://localhost:3300';
        if (navigator.clipboard) navigator.clipboard.writeText(cmd).catch(() => {});
      }
      player.showError(msg);
    }
    player.hideSpinner();
  });

  bind(dom.video, 'volumechange', () => {
    player.updateVolumeIcon();
  });

  bind(dom.video, 'enterpictureinpicture', () => {
    dom.pipBtn.style.color = 'var(--accent)';
  });

  bind(dom.video, 'leavepictureinpicture', () => {
    dom.pipBtn.style.color = '';
  });

  // Progress bar
  function updateProgress() {
    const v = dom.video;
    const duration = v.duration || 0;
    const current = v.currentTime || 0;
    const played = duration > 0 ? (current / duration) * 1000 : 0;

    dom.progress.value = played;
    dom.progressPlayed.style.width = `${(played / 1000) * 100}%`;

    // Buffered
    if (v.buffered.length > 0) {
      const bufEnd = v.buffered.end(v.buffered.length - 1);
      const bufPct = duration > 0 ? (bufEnd / duration) * 100 : 0;
      dom.progressBuffered.style.width = `${bufPct}%`;
    }

    dom.timeDisplay.textContent = `${formatTime(current)} / ${formatTime(duration)}`;
  }

  bind(dom.progress, 'input', (e) => {
    state.isSeeking = true;
    const pct = parseFloat(e.target.value) / 1000;
    const duration = dom.video.duration || 0;
    dom.progressPlayed.style.width = `${pct * 100}%`;
    dom.progressTooltip.textContent = formatTime(pct * duration);
  });

  bind(dom.progress, 'change', (e) => {
    state.isSeeking = false;
    player.seek(parseFloat(e.target.value) / 1000);
  });

  // Progress track click (for when thumb is hidden)
  bind(dom.progressTrack, 'click', (e) => {
    const rect = dom.progressTrack.getBoundingClientRect();
    const pct = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    dom.progress.value = pct * 1000;
    player.seek(pct);
  });

  // Progress track hover tooltip
  bind(dom.progressTrack, 'mousemove', (e) => {
    const rect = dom.progressTrack.getBoundingClientRect();
    const pct = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    const duration = dom.video.duration || 0;
    dom.progressTooltip.textContent = formatTime(pct * duration);
    dom.progressTooltip.style.left = `${pct * 100}%`;
  });

  // Volume
  bind(dom.volume, 'input', (e) => {
    player.setVolume(parseFloat(e.target.value));
  });

  bind(dom.muteBtn, 'click', () => player.toggleMute());

  // Skip buttons
  bind(dom.skipBackBtn, 'click', () => player.skip(-10));
  bind(dom.skipFwdBtn, 'click', () => player.skip(10));

  // Speed
  bind(dom.speedBtn, 'click', (e) => {
    e.stopPropagation();
    dom.speedMenu.classList.toggle('hidden');
  });

  speedOpts().forEach((opt) => {
    opt.addEventListener('click', () => {
      player.setSpeed(parseFloat(opt.dataset.speed));
      dom.speedMenu.classList.add('hidden');
    });
  });

  // Close speed menu on click outside
  document.addEventListener('click', (e) => {
    if (!dom.speedMenu.classList.contains('hidden') &&
        !dom.speedBtn.contains(e.target)) {
      dom.speedMenu.classList.add('hidden');
    }
  });

  // Fullscreen
  bind(dom.fullscreenBtn, 'click', () => player.toggleFullscreen());
  document.addEventListener('fullscreenchange', () => {
    state.isFullscreen = !!document.fullscreenElement;
    const icon = dom.fullscreenIcon;
    if (state.isFullscreen) {
      icon.innerHTML = '<path d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z"/>';
    } else {
      icon.innerHTML = '<path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/>';
    }
  });

  // ─── Floating mode (custom in-browser float window) ───
  bind(dom.floatBtn, 'click', () => player.toggleFloat());

  // Native PiP (outside browser)
  bind(dom.pipBtn, 'click', () => player.togglePip());

  // ─── Rotate ─────────────────────────────────────────────
  bind(dom.rotateBtn, 'click', () => player.cycleRotation());

  // Drag via info bar
  const infoBar = dom.playerContainer.querySelector('.info-bar');

  function dragStart(e) {
    // Don't drag when clicking a button
    if (e.target.closest('button')) return;
    e.preventDefault();
    const pt = e.touches ? e.touches[0] : e;
    player.startDrag(pt);
  }

  infoBar.addEventListener('mousedown', dragStart);
  infoBar.addEventListener('touchstart', dragStart, { passive: false });

  function moveHandler(e) {
    // Get the event coordinates (mouse or touch)
    const ev = e.touches ? e.touches[0] || e.changedTouches[0] : e;
    player.onDrag(ev);
    player.onResize(ev);
  }

  document.addEventListener('mousemove', moveHandler);
  document.addEventListener('touchmove', moveHandler, { passive: false });

  function endHandler() {
    player.stopDrag();
    player.stopResize();
  }

  document.addEventListener('mouseup', endHandler);
  document.addEventListener('touchend', endHandler);

  // Resize handles
  dom.playerContainer.querySelectorAll('.resize-handle').forEach((handle) => {
    function resizeStart(e) {
      e.preventDefault();
      const dir = handle.dataset.dir;
      const pt = e.touches ? e.touches[0] : e;
      player.startResize(pt, dir);
    }
    handle.addEventListener('mousedown', resizeStart);
    handle.addEventListener('touchstart', resizeStart, { passive: false });
  });

  // Info modal
  bind(dom.infoBtn, 'click', () => {
    const v = dom.video;
    dom.infoSource.textContent = state.sourceName;
    dom.infoDuration.textContent = formatTime(v.duration || 0);
    dom.infoResolution.textContent = v.videoWidth && v.videoHeight
      ? `${v.videoWidth} × ${v.videoHeight}`
      : '—';
    dom.infoCodec.textContent = '—'; // Not easily exposed in JS
    dom.infoType.textContent = state.sourceType || '—';
    dom.infoModal.classList.remove('hidden');
  });

  bind(dom.modalClose, 'click', () => dom.infoModal.classList.add('hidden'));
  dom.infoModal.querySelector('.modal-backdrop').addEventListener('click', () => {
    dom.infoModal.classList.add('hidden');
  });

  // Error dismiss
  bind(dom.errorDismiss, 'click', () => player.hideError());

  // Close player
  bind(dom.closePlayer, 'click', () => {
    // Exit floating mode first
    if (state.isFloating) player.toggleFloat();
    player.destroy();
    dom.playerContainer.classList.add('hidden');
    dom.controls.classList.add('hidden');
    dom.sourcePanel.classList.remove('hidden');
    // Restore video display if YouTube
    cleanupYouTube();
  });

  // ─── URL Input ────────────────────────────────────────────
  async function loadUrl() {
    const input = dom.urlInput.value.trim();
    if (!input) return;

    const source = detectSource(input);

    // URL analysis: fetch the page and look for embedded videos
    if (source && source.type === 'analyze') {
      player.showError('🔍 Analyzing page for video content...');
      try {
        const videos = await extractVideoFromPage(source.url);
        if (videos.length === 0) {
          player.showError('No video found on this page. Try a direct video URL (MP4, .m3u8, etc.)');
          return;
        }
        // Use the first video found
        const video = videos[0];
        const detected = detectSource(video.url);
        if (detected) {
          await loadSource(detected);
        } else {
          await loadSource({ type: 'native', url: video.url });
        }
      } catch (e) {
        player.showError('Could not analyze page: ' + e.message);
      }
      return;
    }

    if (!source) {
      player.showError('Could not detect a valid video URL. Try a direct link to an MP4, .m3u8 (HLS), .mpd (DASH), or a YouTube URL.');
      return;
    }

    loadSource(source).catch(() => {});
  }

  bind(dom.loadUrlBtn, 'click', loadUrl);
  bind(dom.urlInput, 'keydown', (e) => {
    if (e.key === 'Enter') loadUrl();
  });

  // ─── Example buttons ──────────────────────────────────────
  qsa('.example-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      dom.urlInput.value = btn.dataset.url;
      loadUrl();
    });
  });

  // ─── File picker ──────────────────────────────────────────
  bind(dom.fileBtn, 'click', () => {
    console.log('[debug] fileBtn clicked, triggering filePicker.click()');
    dom.filePicker.click();
  });
  bind(dom.filePicker, 'change', (e) => {
    const file = dom.filePicker.files[0];
    console.log('[debug] filePicker change, file:', file ? file.name : 'null');
    if (file) loadFile(file);
  });

  // ─── Visible drop zone (in the source panel) ────────────
  // Click to browse
  bind(dom.visibleDropZone, 'click', () => {
    dom.visibleDropZone.classList.add('drag-over');
    setTimeout(() => dom.visibleDropZone.classList.remove('drag-over'), 200);
    dom.filePicker.click();
  });

  // Drag-over highlight
  bind(dom.visibleDropZone, 'dragenter', (e) => {
    console.log('[debug] visibleDropZone dragenter');
    e.preventDefault();
    e.stopPropagation();
    dom.visibleDropZone.classList.add('drag-over');
  });

  bind(dom.visibleDropZone, 'dragleave', (e) => {
    console.log('[debug] visibleDropZone dragleave');
    e.preventDefault();
    e.stopPropagation();
    dom.visibleDropZone.classList.remove('drag-over');
  });

  bind(dom.visibleDropZone, 'dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
  });

  bind(dom.visibleDropZone, 'drop', (e) => {
    console.log('[debug] visibleDropZone drop, files:', e.dataTransfer.files.length);
    e.preventDefault();
    e.stopPropagation();
    dom.visibleDropZone.classList.remove('drag-over');
    processDrop(e);
  });

  // ─── Drag & Drop (full-page overlay) ─────────────────────
  // Track active drags so we only dismiss the overlay when all leave
  let dragCounter = 0;

  // ─── Helper: extract files or URLs from a drop event ─────
  function processDrop(e) {
    const files = e.dataTransfer.files;
    const items = e.dataTransfer.items;

    // 1) Try file drops first
    if (files && files.length > 0) {
      // Revoke previous object URL if any
      if (dragUrlObject) { URL.revokeObjectURL(dragUrlObject); dragUrlObject = null; }

      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const isVideo = f.type.startsWith('video/') ||
          /\.(mp4|webm|ogg|mkv|mov|avi|wmv|flv|m4v|3gp|mts|ts|f4v|mpeg)$/i.test(f.name);
        const isUrl = f.type === 'text/plain' || f.type === 'text/uri-list';
        if (isVideo) {
          loadFile(f);
          return true;
        }
      }
      // If we got files but none matched, don't fall through to text
      return false;
    }

    // 2) Try URL/text drops (browser tabs, links, etc.)
    if (items && items.length > 0) {
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.kind === 'string') {
          const types = ['text/uri-list', 'text/plain'];
          for (const t of types) {
            if (item.type === t) {
              item.getAsString((text) => {
                if (text && text.trim()) {
                  const url = text.trim().split('\n')[0].split('\r')[0]; // first URL only
                  dom.urlInput.value = url;
                  loadUrl();
                }
              });
              return true;
            }
          }
        }
      }
    }

    return false;
  }

  // ─── Check if a drag event carries something we can handle ─
  function isDroppableDrag(e) {
    const types = e.dataTransfer.types;
    if (!types) return false;
    // String array vs DOMStringList — both support index/length
    const typeList = [];
    for (let i = 0; i < types.length; i++) typeList.push(types[i]);
    return typeList.some((t) =>
      t === 'Files' ||
      t === 'text/uri-list' ||
      t === 'text/plain'
    );
  }

  // ─── Document-wide drag enter: show the overlay ──────────
  document.addEventListener('dragenter', (e) => {
    if (!isDroppableDrag(e)) return;
    e.preventDefault();
    dragCounter++;
    if (dragCounter === 1) {
      dom.dropZone.classList.remove('hidden');
      dom.dropZone.classList.add('drag-over');
    }
  });

  document.addEventListener('dragleave', (e) => {
    e.preventDefault();
    dragCounter--;
    if (dragCounter <= 0) {
      dragCounter = 0;
      dom.dropZone.classList.add('hidden');
      dom.dropZone.classList.remove('drag-over');
    }
  });

  document.addEventListener('dragover', (e) => {
    if (!isDroppableDrag(e)) return;
    e.preventDefault();
    if (dragCounter > 0) {
      dom.dropZone.classList.add('drag-over');
    }
  });

  // ─── Drop on the full-viewport overlay ───────────────────
  bind(dom.dropZone, 'drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter = 0;
    dom.dropZone.classList.add('hidden');
    dom.dropZone.classList.remove('drag-over');
    processDrop(e);
  });

  // ─── Also allow drops directly on the player (when playing) ─
  bind(dom.playerContainer, 'dragenter', (e) => {
    e.preventDefault();
    e.stopPropagation();
    // Show a subtle visual cue on the player
    dom.playerContainer.style.outline = '3px solid var(--accent)';
    dom.playerContainer.style.outlineOffset = '-3px';
  });

  bind(dom.playerContainer, 'dragleave', (e) => {
    e.preventDefault();
    e.stopPropagation();
    dom.playerContainer.style.outline = '';
  });

  bind(dom.playerContainer, 'dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
  });

  bind(dom.playerContainer, 'drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    dom.playerContainer.style.outline = '';
    // Reset the overlay in case it was also showing
    dragCounter = 0;
    dom.dropZone.classList.add('hidden');
    dom.dropZone.classList.remove('drag-over');
    processDrop(e);
  });

  // ─── Keyboard Shortcuts ───────────────────────────────────
  document.addEventListener('keydown', (e) => {
    // Don't trigger when typing in input
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') {
      if (e.key === 'Enter' && e.target === dom.urlInput) {
        loadUrl();
      }
      return;
    }

    // Only when player is active
    if (dom.playerContainer.classList.contains('hidden')) return;

    switch (e.key) {
      case ' ':
      case 'k':
        e.preventDefault();
        player.togglePlay();
        break;
      case 'f':
        e.preventDefault();
        player.toggleFullscreen();
        break;
      case 'm':
        e.preventDefault();
        player.toggleMute();
        break;
      case 'p':
        e.preventDefault();
        player.togglePip();
        break;
      case 'r':
        e.preventDefault();
        player.cycleRotation();
        break;
      case 'ArrowLeft':
        e.preventDefault();
        player.skip(-10);
        break;
      case 'ArrowRight':
        e.preventDefault();
        player.skip(10);
        break;
      case 'ArrowUp':
        e.preventDefault();
        player.setVolume(dom.video.volume + 0.1);
        break;
      case 'ArrowDown':
        e.preventDefault();
        player.setVolume(dom.video.volume - 0.1);
        break;
      case 'Escape':
        if (!dom.infoModal.classList.contains('hidden')) {
          dom.infoModal.classList.add('hidden');
        } else if (state.isFloating) {
          player.toggleFloat();
        } else if (document.fullscreenElement) {
          document.exitFullscreen();
        } else {
          dom.closePlayer.click();
        }
        break;
    }
  });

  // ─── Mouse idle → hide controls ──────────────────────────
  // Show controls when mouse moves anywhere over the player
  bind(dom.playerContainer, 'mousemove', () => {
    player.showControls(true);
  });

  // When mouse leaves the entire player container, hide only if playing
  bind(dom.playerContainer, 'mouseleave', () => {
    if (state.isPlaying) {
      // Don't hide immediately — wait a beat so user can come back
      clearTimeout(state.controlsTimer);
      const delay = state.isFloating ? 800 : 2000;
      state.controlsTimer = setTimeout(() => {
        if (state.isPlaying) player.showControls(false);
      }, delay);
    }
  });

  bind(dom.controls, 'mousemove', () => {
    if (state.isPlaying) player.resetControlsTimer();
  });

  // ─── Touch / mobile: tap to toggle controls ──────────────
  bind(dom.video, 'click', () => {
    if (state.isPlaying) {
      player.showControls(!state.controlsVisible);
    } else {
      player.togglePlay();
    }
  });

  // ─── Init ─────────────────────────────────────────────────
  console.log('🎬 Vidaur — Universal Video Player loaded');
  console.log('📖 Keyboard: Space=play/pause  F=fullscreen  M=mute  P=PiP  R=rotate  ←→=skip  ↑↓=volume  Esc=close');

  // Detect file:// and suggest local server
  if (window.location.protocol === 'file:') {
    console.warn('⚠️  file:// — MKV/AVI/WMV and YouTube blocked. Use a local server:');
    console.warn('   npx serve /path/to/folder  or  python3 -m http.server');
    console.warn('   Then open http://localhost:3300');
    // Show warning banner
    const warnEl = document.getElementById('file-warning');
    if (warnEl) warnEl.classList.remove('hidden');
    // Wire guide link
    const guideLink = document.getElementById('server-guide-link');
    if (guideLink) {
      guideLink.addEventListener('click', (e) => {
        e.preventDefault();
        player.showError(
          'To play MKV/AVI files and YouTube, serve the folder with a local server:\n\n' +
          '1. Open terminal in this folder\n' +
          '2. Run:  npx serve .   or   python3 -m http.server 8000\n' +
          '3. Open http://localhost:3300 (serve) or http://localhost:8000 (python)\n\n' +
          'All formats will work from a local server!'
        );
      });
    }
  }
  } catch (e) {
    console.error('❌ Init error:', e.message, e.stack);
  }
})();
