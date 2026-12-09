/**
 * MX Player Page — Algorithm Implementation:
 * Enter Title, Year, Poster -> Paste Authorized Video URL -> Validate URL
 *   -> Invalid: Show Error (loop back to URL input)
 *   -> Valid: Detect Video Format
 *       -> MP4 / WebM -> HTML5 Video Player -> Select Quality if Supported -> Play Video
 *       -> HLS M3U8  -> HLS Player         -> Select Quality if Supported -> Play Video
 *       -> Official Embed -> Embedded Player -> Play Video
 *   -> Download Allowed?
 *       -> Yes, Direct MP4 -> Download Video
 *       -> No              -> Disable Download
 */
document.addEventListener("DOMContentLoaded", () => {
    const form = document.getElementById("mx-player-form");
    const titleInput = document.getElementById("mx-title");
    const yearInput = document.getElementById("mx-year");
    const posterInput = document.getElementById("mx-poster");
    const videoUrlInput = document.getElementById("mx-video-url");

    const errorBox = document.getElementById("mx-url-error");
    const errorText = document.getElementById("mx-url-error-text");

    const placeholder = document.getElementById("mx-player-placeholder");
    const html5Video = document.getElementById("mx-html5-video");
    const embedIframe = document.getElementById("mx-embed-iframe");
    const platformCard = document.getElementById("mx-platform-card");
    const platformName = document.getElementById("mx-platform-name");
    const platformTitle = document.getElementById("mx-platform-title");
    const platformOpenBtn = document.getElementById("mx-platform-open-btn");
    const adblockToggle = document.getElementById("mx-adblock-toggle");

    const qualitySelect = document.getElementById("mx-quality-select");
    const downloadBtn = document.getElementById("mx-download-btn");
    const downloadStatus = document.getElementById("mx-download-status");

    const posterPreview = document.getElementById("mx-poster-preview");
    const displayTitle = document.getElementById("mx-display-title");
    const displayYear = document.getElementById("mx-display-year");
    const displayFormat = document.getElementById("mx-display-format");
    const displayPlayer = document.getElementById("mx-display-player");

    const tracePills = document.querySelectorAll("#mx-algo-trace .mx-step-pill");

    let hlsInstance = null;
    let activeDirectMp4Url = null;

    // Live metadata preview updates
    function syncMetadataPreview() {
        const title = titleInput.value.trim() || "Untitled Video";
        const year = yearInput.value.trim() || "—";
        const poster = posterInput.value.trim();

        displayTitle.textContent = title;
        displayYear.textContent = `Year: ${year}`;
        if (poster) {
            posterPreview.src = poster;
        } else {
            posterPreview.src = "logo.jpg";
        }
    }

    posterPreview.addEventListener("error", () => {
        posterPreview.src = "logo.jpg";
    });
    titleInput.addEventListener("input", syncMetadataPreview);
    yearInput.addEventListener("input", syncMetadataPreview);
    posterInput.addEventListener("input", syncMetadataPreview);

    // Algorithm trace helper
    function setTraceState(activeSteps = [], errorStep = null) {
        tracePills.forEach(pill => {
            const step = pill.getAttribute("data-step");
            pill.classList.remove("active", "error");
            if (errorStep === step) {
                pill.classList.add("error");
            } else if (activeSteps.includes(step)) {
                pill.classList.add("active");
            }
        });
    }

    function showUrlError(message) {
        errorText.textContent = message;
        errorBox.classList.add("visible");
        setTraceState([], "validate");
        videoUrlInput.focus();
    }

    function clearUrlError() {
        errorBox.classList.remove("visible");
    }

    function cleanupPlayers() {
        if (hlsInstance) {
            hlsInstance.destroy();
            hlsInstance = null;
        }
        html5Video.pause();
        html5Video.removeAttribute("src");
        html5Video.load();
        html5Video.style.display = "none";

        embedIframe.removeAttribute("src");
        embedIframe.style.display = "none";

        if (platformCard) platformCard.classList.remove("visible");
        placeholder.style.display = "none";
    }

    function applyAdblockShield() {
        if (!embedIframe) return;
        if (adblockToggle && adblockToggle.checked) {
            embedIframe.setAttribute("sandbox", "allow-scripts allow-same-origin allow-presentation allow-forms");
        } else {
            embedIframe.removeAttribute("sandbox");
        }
    }

    if (adblockToggle) {
        adblockToggle.addEventListener("change", () => {
            applyAdblockShield();
            if (embedIframe.style.display === "block" && embedIframe.src) {
                const current = embedIframe.src;
                embedIframe.src = current;
            }
        });
    }

    /**
     * Step: Validate URL
     */
    function validateAuthorizedUrl(rawUrl) {
        const trimmed = (rawUrl || "").trim();
        if (!trimmed) {
            return { valid: false, reason: "Please paste an authorized video URL." };
        }
        let parsed;
        try {
            parsed = new URL(trimmed);
        } catch {
            return { valid: false, reason: "Invalid URL format. Include http:// or https://." };
        }
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
            return { valid: false, reason: "Only http:// and https:// video URLs are allowed." };
        }
        const host = parsed.hostname;
        if (!host || (!host.includes(".") && host !== "localhost")) {
            return { valid: false, reason: "Invalid hostname in URL." };
        }
        return { valid: true, url: parsed.href, parsed };
    }

    /**
     * Normalize official embed URLs (YouTube, Vimeo, Google Drive, etc.)
     */
    function toOfficialEmbedUrl(urlObj) {
        const href = urlObj.href;
        const host = urlObj.hostname.toLowerCase();

        // YouTube watch / shorts / youtu.be -> embed
        const ytMatch = href.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
        if (ytMatch) {
            return `https://www.youtube.com/embed/${ytMatch[1]}?autoplay=1&rel=0`;
        }

        // Vimeo -> player.vimeo.com/video/ID
        const vimeoMatch = href.match(/vimeo\.com\/(?:video\/)?(\d+)/);
        if (vimeoMatch && !host.includes("player.vimeo.com")) {
            return `https://player.vimeo.com/video/${vimeoMatch[1]}?autoplay=1`;
        }

        // Google Drive -> /preview
        const gdMatch = href.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?id=)([a-zA-Z0-9_-]+)/);
        if (gdMatch) {
            return `https://drive.google.com/file/d/${gdMatch[1]}/preview`;
        }

        return href;
    }

    /**
     * Detect OTT platforms that block cross-origin iframe embedding (X-Frame-Options / DRM)
     */
    function detectRestrictedOttPlatform(urlObj) {
        const host = urlObj.hostname.toLowerCase();
        const href = urlObj.href.toLowerCase();
        if (host.includes("mxplayer.in")) return "MX Player";
        if (host.includes("primevideo.com") || (host.includes("amazon.") && href.includes("/gp/video"))) return "Prime Video";
        if (host.includes("netflix.com")) return "Netflix";
        if (host.includes("hotstar.com")) return "Disney+ Hotstar";
        if (host.includes("jiocinema.com")) return "JioCinema";
        if (host.includes("zee5.com")) return "ZEE5";
        if (host.includes("sonyliv.com")) return "SonyLIV";
        return null;
    }

    /**
     * Step: Detect Video Format
     * Returns { format: "HLS M3U8" | "MP4 / WebM" | "Official Embed" | "Official Platform", platformName?: string, isDirectMp4: boolean, playUrl: string }
     */
    function detectVideoFormat(urlObj) {
        const pathname = urlObj.pathname.toLowerCase();
        const hrefLower = urlObj.href.toLowerCase();

        if (pathname.endsWith(".m3u8") || hrefLower.includes(".m3u8?")) {
            return { format: "HLS M3U8", isDirectMp4: false, playUrl: urlObj.href };
        }

        if (/\.(mp4|webm|m4v|mov)$/i.test(pathname)) {
            return {
                format: "MP4 / WebM",
                isDirectMp4: pathname.endsWith(".mp4"),
                playUrl: urlObj.href
            };
        }

        const ottPlatform = detectRestrictedOttPlatform(urlObj);
        if (ottPlatform) {
            return {
                format: "Official Platform",
                platformName: ottPlatform,
                isDirectMp4: false,
                playUrl: urlObj.href
            };
        }

        return {
            format: "Official Embed",
            isDirectMp4: false,
            playUrl: toOfficialEmbedUrl(urlObj)
        };
    }

    /**
     * Step: Download Allowed? (Yes, Direct MP4 -> Download Video | No -> Disable Download)
     */
    function updateDownloadPermission(isDirectMp4, playUrl) {
        activeDirectMp4Url = isDirectMp4 ? playUrl : null;
        if (isDirectMp4) {
            downloadBtn.disabled = false;
            downloadStatus.textContent = "Download: Allowed (Direct MP4)";
            downloadStatus.className = "mx-badge";
        } else {
            downloadBtn.disabled = true;
            downloadStatus.textContent = "Download: Disabled (Direct MP4 Only)";
            downloadStatus.className = "mx-badge muted";
        }
    }

    function setStaticQualityOption(label) {
        qualitySelect.innerHTML = "";
        const opt = document.createElement("option");
        opt.value = "-1";
        opt.textContent = label;
        qualitySelect.appendChild(opt);
        qualitySelect.disabled = true;
    }

    /**
     * Step: Route to Player + Select Quality if Supported + Play Video
     */
    function startPlayback(detection) {
        cleanupPlayers();
        displayFormat.textContent = `Format: ${detection.format}`;

        if (detection.format === "MP4 / WebM") {
            displayPlayer.textContent = "Player: HTML5 Video Player";
            setStaticQualityOption("Source Quality (Auto)");
            html5Video.src = detection.playUrl;
            html5Video.style.display = "block";
            html5Video.play().catch(() => { /* User may need to click play if autoplay is blocked */ });
            setTraceState(["validate", "detect", "player", "quality", "play", "download"]);
        } else if (detection.format === "HLS M3U8") {
            displayPlayer.textContent = "Player: HLS Player";
            html5Video.style.display = "block";

            if (typeof Hls !== "undefined" && Hls.isSupported()) {
                hlsInstance = new Hls({ enableWorker: true });
                hlsInstance.loadSource(detection.playUrl);
                hlsInstance.attachMedia(html5Video);

                hlsInstance.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
                    qualitySelect.innerHTML = "";
                    const autoOpt = document.createElement("option");
                    autoOpt.value = "-1";
                    autoOpt.textContent = "Auto (Adaptive)";
                    qualitySelect.appendChild(autoOpt);

                    if (data.levels && data.levels.length > 0) {
                        data.levels.forEach((lvl, idx) => {
                            const opt = document.createElement("option");
                            opt.value = String(idx);
                            const res = lvl.height ? `${lvl.height}p` : `Level ${idx + 1}`;
                            const kbps = lvl.bitrate ? ` (${Math.round(lvl.bitrate / 1000)} kbps)` : "";
                            opt.textContent = `${res}${kbps}`;
                            qualitySelect.appendChild(opt);
                        });
                        qualitySelect.disabled = false;
                    } else {
                        qualitySelect.disabled = true;
                    }
                    html5Video.play().catch(() => {});
                });

                hlsInstance.on(Hls.Events.ERROR, (_event, data) => {
                    if (data.fatal) {
                        showUrlError("Failed to load HLS stream. Check if the URL is accessible and CORS-enabled.");
                    }
                });
            } else if (html5Video.canPlayType("application/vnd.apple.mpegurl")) {
                setStaticQualityOption("Native HLS (Auto)");
                html5Video.src = detection.playUrl;
                html5Video.play().catch(() => {});
            } else {
                showUrlError("HLS playback is not supported in this browser.");
                return;
            }
            setTraceState(["validate", "detect", "player", "quality", "play", "download"]);
        } else if (detection.format === "Official Platform") {
            displayPlayer.textContent = `Player: ${detection.platformName} (External)`;
            setStaticQualityOption(`Managed by ${detection.platformName}`);
            if (platformCard) {
                platformName.textContent = `${detection.platformName} Official Stream`;
                platformTitle.textContent = titleInput.value.trim() || `Watch on ${detection.platformName}`;
                platformOpenBtn.href = detection.playUrl;
                platformOpenBtn.innerHTML = `<i class="fa-solid fa-up-right-from-square"></i> Watch on ${detection.platformName}`;
                platformCard.classList.add("visible");
            }
            setTraceState(["validate", "detect", "player", "play", "download"]);
        } else {
            // Official Embed -> Embedded Player (with AdBlock Shield)
            displayPlayer.textContent = "Player: Embedded Player";
            setStaticQualityOption("Managed by Embedded Player");
            applyAdblockShield();
            embedIframe.src = detection.playUrl;
            embedIframe.style.display = "block";
            setTraceState(["validate", "detect", "player", "play", "download"]);
        }

        updateDownloadPermission(detection.isDirectMp4, detection.playUrl);
    }

    qualitySelect.addEventListener("change", () => {
        if (hlsInstance) {
            hlsInstance.currentLevel = parseInt(qualitySelect.value, 10);
        }
    });

    downloadBtn.addEventListener("click", () => {
        if (!activeDirectMp4Url) return;
        const fileName = (titleInput.value.trim() || "video").replace(/[^a-z0-9_-]+/gi, "_") + ".mp4";
        const a = document.createElement("a");
        a.href = activeDirectMp4Url;
        a.download = fileName;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        document.body.appendChild(a);
        a.click();
        a.remove();
    });

    form.addEventListener("submit", (e) => {
        e.preventDefault();
        clearUrlError();
        syncMetadataPreview();

        const validation = validateAuthorizedUrl(videoUrlInput.value);
        if (!validation.valid) {
            showUrlError(validation.reason);
            return;
        }

        const detection = detectVideoFormat(validation.parsed);
        startPlayback(detection);
    });

    // Quick sample buttons for easy testing
    const SAMPLES = {
        mp4: {
            title: "Big Buck Bunny",
            year: "2008",
            poster: "https://peach.blender.org/wp-content/uploads/title_anouncement.jpg?x11217",
            url: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4"
        },
        hls: {
            title: "Mux Test Stream (HLS)",
            year: "2026",
            poster: "logo.jpg",
            url: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8"
        },
        embed: {
            title: "Blender Open Movie Showcase",
            year: "2024",
            poster: "logo.jpg",
            url: "https://www.youtube.com/watch?v=aqz-KE-bpKQ"
        },
        mxplayer: {
            title: "I Know I Love You",
            year: "2010",
            poster: "logo.jpg",
            url: "https://www.mxplayer.in/"
        },
        primevideo: {
            title: "Prime Video Showcase",
            year: "2026",
            poster: "logo.jpg",
            url: "https://www.primevideo.com/"
        },
        invalid: {
            title: "Invalid URL Test",
            year: "2026",
            poster: "",
            url: "not-a-valid-url"
        }
    };

    document.querySelectorAll(".mx-chip[data-sample]").forEach(btn => {
        btn.addEventListener("click", () => {
            const sample = SAMPLES[btn.getAttribute("data-sample")];
            if (!sample) return;
            titleInput.value = sample.title;
            yearInput.value = sample.year;
            posterInput.value = sample.poster;
            videoUrlInput.value = sample.url;
            syncMetadataPreview();
            form.dispatchEvent(new Event("submit", { cancelable: true }));
        });
    });

    // Auto online watch when opened via storage payload or query parameters
    let payload = null;
    try {
        const rawSession = sessionStorage.getItem("mxPlayerPayload");
        if (rawSession) {
            payload = JSON.parse(rawSession);
        } else {
            const rawLocal = localStorage.getItem("mxPlayerPayload");
            if (rawLocal) {
                payload = JSON.parse(rawLocal);
                localStorage.removeItem("mxPlayerPayload");
            }
        }
    } catch (_) {
        payload = null;
    }

    const params = new URLSearchParams(window.location.search);
    const paramUrl = (payload && payload.url) || params.get("url");
    if (paramUrl) {
        const paramTitle = (payload && payload.title) || params.get("title");
        const paramYear = (payload && payload.year) || params.get("year");
        const paramPoster = (payload && payload.poster) || params.get("poster");
        if (paramTitle) titleInput.value = paramTitle;
        if (paramYear) yearInput.value = paramYear;
        if (paramPoster) posterInput.value = paramPoster;
        videoUrlInput.value = paramUrl;
        syncMetadataPreview();
        form.dispatchEvent(new Event("submit", { cancelable: true }));
    }
});
