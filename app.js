// Safe storage fallbacks to prevent DOMException when local files block safeStorage/safeSession
const safeStorage = {
    _fallback: {},
    getItem(key) {
        try { return window.localStorage.getItem(key); } catch (e) { return this._fallback[key] || null; }
    },
    setItem(key, val) {
        try { window.localStorage.setItem(key, val); } catch (e) { this._fallback[key] = String(val); }
    },
    removeItem(key) {
        try { window.localStorage.removeItem(key); } catch (e) { delete this._fallback[key]; }
    }
};

const safeSession = {
    _fallback: {},
    getItem(key) {
        try { return window.sessionStorage.getItem(key); } catch (e) { return this._fallback[key] || null; }
    },
    setItem(key, val) {
        try { window.sessionStorage.setItem(key, val); } catch (e) { this._fallback[key] = String(val); }
    },
    removeItem(key) {
        try { window.sessionStorage.removeItem(key); } catch (e) { delete this._fallback[key]; }
    }
};

document.addEventListener("DOMContentLoaded", () => {
    // -------------------------------------------------------------
    // DATABASE INITIALIZATION (LOCAL STORAGE)
    // -------------------------------------------------------------
    let movies = [];
    let users = [];
    let currentUser = null;
    let currentCaptcha = "";
    
    function initDatabase() {
        const stored = safeStorage.getItem("movies_db");
        // One-time clean startup: If old 1TamilBlasters data exists, clear it to start empty
        if (stored && stored.includes("idhayam-murali")) {
            safeStorage.removeItem("movies_db");
            movies = [];
            safeStorage.setItem("movies_db", JSON.stringify(movies));
        } else if (stored) {
            try {
                const rawMovies = JSON.parse(stored);
                // De-duplicate database entries on load
                movies = [];
                const seenIds = new Set();
                rawMovies.forEach(m => {
                    if (m && m.id && !seenIds.has(m.id)) {
                        seenIds.add(m.id);
                        movies.push(m);
                    }
                });
                safeStorage.setItem("movies_db", JSON.stringify(movies));
            } catch (e) {
                console.error("Failed to parse movies_db:", e);
                movies = [];
                safeStorage.setItem("movies_db", JSON.stringify(movies));
            }
        } else {
            movies = INITIAL_MOVIES;
            safeStorage.setItem("movies_db", JSON.stringify(movies));
        }

        // Initialize Users DB (no hardcoded credentials; admin authenticates via Supabase Auth)
        const storedUsers = safeStorage.getItem("users_db");
        if (storedUsers) {
            try {
                const parsed = JSON.parse(storedUsers) || [];
                // Purge any legacy hardcoded plaintext admin entry from localStorage
                users = parsed.filter(u => !(u && u.username === "ElamparithiS" && typeof u.password === "string" && !u.passwordHash));
                if (users.length !== parsed.length) {
                    safeStorage.setItem("users_db", JSON.stringify(users));
                }
            } catch (e) {
                users = [];
            }
        } else {
            users = [];
        }

        // Restore logged in user session safely
        const sessionUser = safeSession.getItem("current_user") || safeStorage.getItem("current_user");
        if (sessionUser) {
            try {
                const parsedUser = JSON.parse(sessionUser);
                // Strip any legacy plaintext password from stored session object
                if (parsedUser && "password" in parsedUser) {
                    delete parsedUser.password;
                    safeSession.setItem("current_user", JSON.stringify(parsedUser));
                }
                currentUser = parsedUser;
            } catch (e) {
                currentUser = null;
            }
        }
    }
    
    initDatabase();

    // -------------------------------------------------------------
    // DOM ELEMENTS
    // -------------------------------------------------------------
    const movieGrid = document.getElementById("movie-grid-container");
    const resultsCount = document.getElementById("results-count");
    const searchInput = document.getElementById("search-input");
    const sortSelect = document.getElementById("sort-select");
    const categoryFilters = document.getElementById("category-filters");
    const languageFilters = document.getElementById("language-filters");
    const qualityFilters = document.getElementById("quality-filters");

    // Modal elements
    const movieDetailsModal = document.getElementById("movie-details-modal");
    // admin-modal removed — admin portal lives at admin.html
    const toast = document.getElementById("copy-toast");
    
    // Video elements
    const playerStartOverlay = document.getElementById("player-start-overlay");
    const playerSpinner = document.getElementById("player-spinner");
    const onlineVideo = document.getElementById("online-video");
    const onlineIframe = document.getElementById("online-iframe");

    // -------------------------------------------------------------
    // STATE VARIABLES
    // -------------------------------------------------------------
    let activeCategory = "all";
    let activeLanguage = "all";
    let activeQuality = "all";
    let searchQuery = "";
    let activeSort = "latest";
    let torrentClient = null;
    let hlsPlayer = null;
    let activeMovie = null;

        // -------------------------------------------------------------
    // RENDER CATALOG GRID
    // -------------------------------------------------------------
    function renderCatalog() {
        // Render hero banner dynamically
        renderHero();
        // Apply Search and Filters
        let filtered = movies.filter(movie => {
            // Text Search Match
            const matchesSearch = searchQuery === "" || 
                movie.title.toLowerCase().includes(searchQuery) ||
                movie.cast.toLowerCase().includes(searchQuery) ||
                movie.director.toLowerCase().includes(searchQuery) ||
                movie.genre.toLowerCase().includes(searchQuery);

            // Category Match (Movies vs Web Series)
            const cat = (movie.category || "movie").toLowerCase();
            const isSeriesItem = cat === "series";
            const matchesCategory = activeCategory === "all" ||
                (activeCategory === "series" && isSeriesItem) ||
                (activeCategory === "movies" && !isSeriesItem);

            // Language Tag Match
            const matchesLang = activeLanguage === "all" || 
                movie.languages.some(lang => lang.toLowerCase() === activeLanguage.toLowerCase());

            // Quality Format Match
            const isMovieLive = Boolean(movie.is_live || movie.isLive || (movie.type && movie.type.toUpperCase() === "LIVE"));
            const matchesQual = activeQuality === "all" || 
                (activeQuality === "LIVE" ? isMovieLive : (movie.type || "").toLowerCase() === activeQuality.toLowerCase());

            return matchesSearch && matchesCategory && matchesLang && matchesQual;
        });

        // Apply Sorting
        if (activeSort === "latest") {
            // Sort by Year descending (newest first)
            filtered.sort((a, b) => b.year - a.year || String(b.id).localeCompare(String(a.id)));
        } else if (activeSort === "rating") {
            filtered.sort((a, b) => parseFloat(b.rating) - parseFloat(a.rating));
        } else if (activeSort === "title") {
            filtered.sort((a, b) => a.title.localeCompare(b.title));
        }

        // Display results counter
        resultsCount.textContent = `Showing ${filtered.length} movie${filtered.length === 1 ? '' : 's'}`;

        // Clear Grid
        movieGrid.innerHTML = "";

        if (filtered.length === 0) {
            movieGrid.innerHTML = `
                <div class="no-results span-2" style="grid-column: 1 / -1; text-align: center; padding: 3rem; color: var(--text-muted);">
                    <i class="fa-solid fa-face-frown" style="font-size: 3rem; margin-bottom: 1rem; color: var(--accent-cyan);"></i>
                    <h3>No Movies Found</h3>
                    <p>Try adjusting your search filters or add a new movie using the Admin Panel.</p>
                </div>
            `;
            return;
        }

        // Render Cards in a single DocumentFragment to avoid repeated layout reflows
        const fragment = document.createDocumentFragment();
        filtered.forEach(movie => {
            const card = document.createElement("div");
            card.classList.add("movie-card");
            card.setAttribute("data-id", movie.id);

            // Map quality tag to badge style
            const isLive = Boolean(movie.is_live || movie.isLive || (movie.type && movie.type.toUpperCase() === "LIVE"));
            const streamLink = (movie.stream_url || movie.streamUrl || "").trim();
            const hasPlayableStream = Boolean(isLive && streamLink);

            let badgeClass = "badge-uhd-card";
            if (isLive) badgeClass = "badge-live-card";
            else if (movie.type === "WEB-HD") badgeClass = "badge-web-card";
            else if (movie.type === "PreDVD") badgeClass = "badge-predvd-card";
            else if (movie.type === "HDTS") badgeClass = "badge-hdts-card";

            const safeTitle = SecurityUtils.escapeHtml(movie.title);
            const safeYear = SecurityUtils.escapeHtml(movie.year);
            const safeType = SecurityUtils.escapeHtml(movie.type);
            const safeRating = SecurityUtils.escapeHtml(movie.rating);
            const safeGenre = SecurityUtils.escapeHtml(movie.genre);
            const safeDesc = SecurityUtils.escapeHtml(movie.description);
            const safeLangs = SecurityUtils.escapeHtml((movie.languages || []).join(" + "));
            const safePoster = SecurityUtils.sanitizeUrl(movie.poster);

            // Use poster if available, else show a gradient placeholder
            const posterHtml = safePoster
                ? `<img src="${safePoster}" alt="${safeTitle}" loading="lazy" decoding="async" style="width:100%;height:100%;object-fit:cover;display:block;">`
                : `<div style="width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;background:linear-gradient(135deg,#0d1b2a,#1a2a3a);color:var(--text-muted);"><i class="fa-solid fa-film" style="font-size:2.5rem;margin-bottom:8px;"></i><span style="font-size:0.7rem;">${safeTitle}</span></div>`;

            const resLabel = isLive
                ? "LIVE STREAM"
                : SecurityUtils.escapeHtml((movie.downloads && movie.downloads[0]) ? movie.downloads[0].resolution : (movie.episodes && movie.episodes.length ? movie.episodes.length + " Episodes" : "HD"));

            card.innerHTML = `
                <div class="movie-poster-box">
                    ${posterHtml}
                    <div class="card-badges">
                        <span class="card-badge ${badgeClass}">${isLive ? '<span class="live-pulse-dot"></span> LIVE' : safeType}</span>
                    </div>
                    ${hasPlayableStream ? `<div class="poster-stream-cta"><i class="fa-solid ${isLive ? 'fa-tower-broadcast' : 'fa-circle-play'}"></i> ${isLive ? 'Watch Live Stream' : 'Watch Stream'}</div>` : ''}
                    <div class="movie-card-overlay">
                        <span class="overlay-rating"><i class="fa-solid fa-star"></i> ${safeRating}</span>
                        <div class="overlay-genres">${safeGenre}</div>
                        <p class="overlay-synopsis">${safeDesc}</p>
                        <button class="overlay-details-btn"><i class="fa-solid ${hasPlayableStream ? 'fa-play' : 'fa-circle-info'}"></i> ${hasPlayableStream ? (isLive ? 'Watch Live' : 'Play Stream') : 'More Details'}</button>
                    </div>
                </div>
                <div class="movie-card-info">
                    <h3 class="movie-card-title">${safeTitle} (${safeYear})</h3>
                    <div class="movie-card-meta">
                        <span class="card-meta-lang">${safeLangs}</span>
                        <span>${resLabel}</span>
                    </div>
                    <div class="card-engagement-row" data-card-engagement="${SecurityUtils.escapeHtml(movie.id)}">${getCardEngagementHtml(movie.id)}</div>
                </div>
            `;

            // Open Detail Modal & auto-play stream when poster/card is clicked
            card.addEventListener("click", () => openMovieDetails(movie, { autoPlayStream: true }));

            fragment.appendChild(card);
        });
        movieGrid.appendChild(fragment);
    }

    // -------------------------------------------------------------
    // SEARCH & FILTER LISTENERS
    // -------------------------------------------------------------
    searchInput.addEventListener("input", (e) => {
        searchQuery = e.target.value.toLowerCase().trim();
        renderCatalog();
    });
    searchInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            const q = searchInput.value.trim();
            if (q) {
                let searches = [];
                try { searches = JSON.parse(safeStorage.getItem("recent_searches") || "[]"); } catch(e){}
                searches = searches.filter(s => s !== q);
                searches.unshift(q);
                searches = searches.slice(0, 8);
                safeStorage.setItem("recent_searches", JSON.stringify(searches));
            }
        }
    });

    sortSelect.addEventListener("change", (e) => {
        activeSort = e.target.value;
        renderCatalog();
    });

    // Category selector tags
    if (categoryFilters) {
        categoryFilters.addEventListener("click", (e) => {
            const btn = e.target.closest("button.filter-tag[data-cat]");
            if (btn) {
                categoryFilters.querySelectorAll("button.filter-tag").forEach(b => b.classList.remove("active"));
                btn.classList.add("active");
                activeCategory = btn.getAttribute("data-cat");
                renderCatalog();
            }
        });
    }

    // Language selector tags
    languageFilters.addEventListener("click", (e) => {
        if (e.target.classList.contains("filter-tag")) {
            // Update Active class
            Array.from(languageFilters.children).forEach(btn => btn.classList.remove("active"));
            e.target.classList.add("active");
            activeLanguage = e.target.getAttribute("data-lang");
            renderCatalog();
        }
    });

    // Quality selector tags
    qualityFilters.addEventListener("click", (e) => {
        if (e.target.classList.contains("filter-tag")) {
            // Update Active class
            Array.from(qualityFilters.children).forEach(btn => btn.classList.remove("active"));
            e.target.classList.add("active");
            activeQuality = e.target.getAttribute("data-qual");
            renderCatalog();
        }
    });

    // Setup shortcuts in footer
    document.querySelectorAll(".filter-shortcut").forEach(link => {
        link.addEventListener("click", (e) => {
            e.preventDefault();
            const targetLang = link.getAttribute("data-lang");
            const filterBtn = languageFilters.querySelector(`[data-lang="${targetLang}"]`);
            if (filterBtn) {
                filterBtn.click();
                window.scrollTo({ top: filterBtn.offsetTop - 150, behavior: 'smooth' });
            }
        });
    });

    document.querySelectorAll(".quality-shortcut").forEach(link => {
        link.addEventListener("click", (e) => {
            e.preventDefault();
            const targetQual = link.getAttribute("data-qual");
            const filterBtn = qualityFilters.querySelector(`[data-qual="${targetQual}"]`);
            if (filterBtn) {
                filterBtn.click();
                window.scrollTo({ top: filterBtn.offsetTop - 150, behavior: 'smooth' });
            }
        });
    });

    // -------------------------------------------------------------
    // MOVIE DETAILS DIALOG
    // -------------------------------------------------------------
    function getYouTubeId(url) {
        if (!url) return null;
        url = url.trim();
        if (/^[a-zA-Z0-9_-]{11}$/.test(url)) {
            return url;
        }
        let match = url.match(/(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?|live|shorts)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/ ]{11})/);
        return match ? match[1] : null;
    }

    function normalizeStreamUrl(url) {
        if (!url) return "";
        let u = url.trim();
        // Google Drive share link -> embeddable preview player
        const gdMatch = u.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?id=)([a-zA-Z0-9_-]+)/);
        if (gdMatch) {
            return `https://drive.google.com/file/d/${gdMatch[1]}/preview`;
        }
        // Dropbox link -> raw direct video
        if (u.includes("dropbox.com/")) {
            u = u.replace(/[?&]dl=[01]/, "?raw=1");
            if (!u.includes("raw=1")) u += (u.includes("?") ? "&" : "?") + "raw=1";
            return u;
        }
        // Pixeldrain -> direct file stream
        const pdMatch = u.match(/pixeldrain\.com\/u\/([a-zA-Z0-9_-]+)/);
        if (pdMatch) {
            return `https://pixeldrain.com/api/file/${pdMatch[1]}`;
        }
        // LuluStream / LuluVdo watch URL -> /e/ embed URL
        const luluMatch = u.match(/^https?:\/\/(lulustream\.com|luluvdo\.com|lulu\.st)\/([a-zA-Z0-9_-]+)\/?$/i);
        if (luluMatch) {
            return `https://${luluMatch[1]}/e/${luluMatch[2]}`;
        }
        return u;
    }

    function isDirectVideoUrl(url) {
        if (!url) return false;
        const clean = url.split("?")[0].toLowerCase();
        if (/\.(mp4|webm|ogg|m4v|mov|mkv|avi)$/i.test(clean)) return true;
        if (url.includes("supabase.co/storage/") || url.includes("videoplayback") || url.includes("pixeldrain.com/api/file/") || (url.includes("dropbox.com/") && url.includes("raw=1"))) return true;
        return false;
    }

    function isHlsUrl(url) {
        if (!url) return false;
        return url.split("?")[0].toLowerCase().endsWith(".m3u8") || url.toLowerCase().includes(".m3u8?");
    }

    function openMovieDetails(movie, options = {}) {
        activeMovie = movie;
        // Reset player & cleanup WebTorrent / HLS active processes
        cleanupPlayer();
        onlineVideo.style.display = "none";
        if (onlineIframe) onlineIframe.style.display = "none";
        playerSpinner.style.display = "none";
        playerStartOverlay.style.display = "flex";

        const isLive = Boolean(movie.is_live || movie.isLive || (movie.type && movie.type.toUpperCase() === "LIVE"));
        const watchTabBtn = document.getElementById("tab-btn-watch-online") || document.querySelector('.modal-tab[data-tab="watch-online"]');
        if (watchTabBtn) {
            watchTabBtn.innerHTML = isLive
                ? `<span class="live-pulse-dot" style="background:#f43f5e;margin-right:4px;"></span> Watch Live`
                : `<i class="fa-solid fa-circle-play"></i> Watch Stream`;
        }

        let streamSrc = "";
        let streamLabel = "";
        let isMagnet = "false";
        let isYouTube = "false";
        let isHls = "false";
        let isEmbed = "false";
        let youtubeId = "";

        const isSeries = movie.category === "series";

        // For Movies: resolve admin-pasted stream_url first, then trailer / direct / magnet stream
        const rawPastedStream = (movie.stream_url || movie.streamUrl || "").trim();
        const pastedStream = normalizeStreamUrl(rawPastedStream);
        if (!isSeries) {
            if (pastedStream) {
                const ytId = getYouTubeId(pastedStream);
                if (ytId) {
                    isYouTube = "true";
                    youtubeId = ytId;
                    streamSrc = `https://www.youtube.com/embed/${ytId}?autoplay=1&rel=0`;
                    streamLabel = isLive ? "Live Stream (YouTube)" : "Stream (YouTube)";
                } else if (isHlsUrl(pastedStream)) {
                    isHls = "true";
                    streamSrc = pastedStream;
                    streamLabel = isLive ? "HLS Live Stream (.m3u8)" : "HLS Stream (.m3u8)";
                } else if (isDirectVideoUrl(pastedStream)) {
                    streamSrc = pastedStream;
                    streamLabel = isLive ? "Live Video Stream" : "Direct Video Stream";
                } else {
                    isEmbed = "true";
                    streamSrc = pastedStream;
                    streamLabel = isLive ? "Live Stream Player" : "Embedded Stream";
                }
            }
            // 1. Fall back to Trailer
            if (!streamSrc && movie.trailer && movie.trailer.trim()) {
                const t = movie.trailer.trim();
                const ytId = getYouTubeId(t);
                if (ytId) {
                    isYouTube = "true";
                    youtubeId = ytId;
                    streamSrc = `https://www.youtube.com/embed/${ytId}?autoplay=1`;
                    streamLabel = "Official Trailer (YouTube)";
                } else if (isHlsUrl(t)) {
                    isHls = "true";
                    streamSrc = t;
                    streamLabel = "HLS Stream";
                } else if (t.includes("http") || t.includes(".mp4") || t.includes(".webm") || t.includes(".mkv")) {
                    streamSrc = t;
                    streamLabel = "Official Trailer";
                }
            }
            // 2. Fall back to direct link
            if (!streamSrc && movie.downloads && movie.downloads.length > 0) {
                const resOrder = ["2160p", "4k", "1080p", "720p", "480p", "360p"];
                let best = null, bestScore = 999;
                movie.downloads.forEach(dl => {
                    if (dl.directLink && dl.directLink.trim() && dl.directLink.trim().startsWith("http")) {
                        const res = (dl.resolution || "").toLowerCase();
                        let score = resOrder.findIndex(r => res.includes(r));
                        if (score === -1) score = 50;
                        if (!best || score < bestScore) { best = dl; bestScore = score; }
                    }
                });
                if (best) {
                    streamSrc = best.directLink.trim();
                    if (isHlsUrl(streamSrc)) isHls = "true";
                    streamLabel = `Direct Movie Stream (${best.resolution || "HD"})`;
                }
            }
            playerStartOverlay.dataset.isMagnet = "false";
            playerStartOverlay.dataset.isYouTube = isYouTube;
            playerStartOverlay.dataset.isHls = isHls;
            playerStartOverlay.dataset.isEmbed = isEmbed;
            playerStartOverlay.dataset.youtubeId = youtubeId;
            playerStartOverlay.dataset.streamSrc = streamSrc;
            playerStartOverlay.dataset.mxTitle = movie.title || "";
            playerStartOverlay.dataset.mxYear = movie.year || "";
            playerStartOverlay._mxPoster = movie.poster || "";

            if (streamSrc) {
                playerStartOverlay.dataset.canPlay = "true";
                playerStartOverlay.innerHTML = `
                    <i class="fa-solid ${isLive ? 'fa-tower-broadcast' : 'fa-circle-play'}" style="font-size: 3rem; color: ${isLive ? '#f43f5e' : 'var(--accent-cyan)'};"></i>
                    <span style="font-size: 1.1rem; font-weight: 600; color: #fff; margin-top: 10px;">${isLive ? 'Watch Live Stream' : 'Play Stream'}</span>
                    <small style="font-size:0.75rem;color:rgba(255,255,255,.55);margin-top:4px;">${streamLabel}</small>
                `;
                if (isMagnet === "false" && isYouTube === "false" && isHls === "false" && isEmbed === "false") {
                    onlineVideo.innerHTML = `<source src="${streamSrc}" type="video/mp4">Your browser does not support HTML5 video.`;
                    onlineVideo.load();
                } else {
                    onlineVideo.innerHTML = "";
                }
            } else {
                playerStartOverlay.dataset.canPlay = "false";
                playerStartOverlay.innerHTML = `
                    <i class="fa-solid fa-circle-exclamation" style="font-size: 2.5rem; color:#f59e0b;"></i>
                    <span style="font-size:0.9rem; margin-top: 8px;">No stream source available</span>
                    <small style="font-size:0.7rem;color:rgba(255,255,255,.4);margin-top:4px;">Paste a Streaming Link or Download Link in Admin Upload</small>
                `;
            }
        } 

        // Backdrop & Poster
        document.getElementById("modal-bg-blur").style.backgroundImage = `url('${movie.backdrop}')`;
        document.getElementById("modal-poster").src = movie.poster;
        document.getElementById("modal-poster").alt = `${movie.title} Poster`;
        
        // Metadata fields
        document.getElementById("modal-title-text").textContent = `${movie.title} (${movie.year})`;
        document.getElementById("modal-year").innerHTML = `<i class="fa-solid fa-calendar"></i> ${movie.year}`;
        document.getElementById("modal-duration").innerHTML = `<i class="fa-solid fa-clock"></i> ${movie.duration}`;
        document.getElementById("modal-rating").innerHTML = `<i class="fa-solid fa-star"></i> ${movie.rating}`;

        // Dynamic info grid
        document.getElementById("modal-genre").textContent = movie.genre;
        document.getElementById("modal-director").textContent = movie.director;
        document.getElementById("modal-cast").textContent = movie.cast;
        document.getElementById("modal-description").textContent = movie.description;

        // Render reactions & comments for this content
        renderModalReactions(movie.id);
        loadAndRenderComments(movie.id);

        // Badges mapping
        const badgeContainer = document.getElementById("modal-badge-container");
        badgeContainer.innerHTML = "";
        
        // Dynamic quality type badge
        let typeBadge = document.createElement("span");
        typeBadge.classList.add("badge", "badge-uhd");
        typeBadge.textContent = movie.type;
        badgeContainer.appendChild(typeBadge);
        
        // Language badge
        let langBadge = document.createElement("span");
        langBadge.classList.add("badge", "badge-lang");
        langBadge.textContent = movie.languages.join(" + ");
        badgeContainer.appendChild(langBadge);

        // Quality details label badge
        let qualBadge = document.createElement("span");
        qualBadge.classList.add("badge", "badge-lang");
        qualBadge.textContent = movie.quality;
        badgeContainer.appendChild(qualBadge);

        // Category Badge
        let catBadge = document.createElement("span");
        catBadge.classList.add("badge");
        catBadge.style.cssText = isSeries ? "background: rgba(255, 179, 0, 0.15); border: 1px solid #ffb300; color: #ffb300;" : "background: rgba(0, 240, 255, 0.1); border: 1px solid var(--accent-cyan); color: var(--accent-cyan);";
        catBadge.innerHTML = isSeries ? `<i class="fa-solid fa-rectangle-list"></i> Series` : `<i class="fa-solid fa-film"></i> Movie`;
        badgeContainer.appendChild(catBadge);

        // Render download rows / Series Episodes
        const dlList = document.getElementById("modal-downloads-list");
        const seriesSelector = document.getElementById("modal-series-selector");
        dlList.innerHTML = "";

        const hasEpisodes = isSeries || (Array.isArray(movie.episodes) && movie.episodes.length > 0);
        if (hasEpisodes) {
            seriesSelector.style.display = "block";
            const seasonSelect = document.getElementById("modal-season-select");
            const episodesList = document.getElementById("modal-episodes-list");
            seasonSelect.innerHTML = "";
            episodesList.innerHTML = "";

            const episodes = movie.episodes || [];
            
            // Find unique seasons
            const seasons = [...new Set(episodes.map(ep => ep.season))].sort((a, b) => a - b);
            seasons.forEach(s => {
                const option = document.createElement("option");
                option.value = s;
                option.textContent = `Season ${s}`;
                seasonSelect.appendChild(option);
            });

            // Function to render episodes for selected season
            function renderEpisodesForSeason(seasonNum) {
                episodesList.innerHTML = "";
                const filtered = episodes.filter(ep => ep.season === parseInt(seasonNum)).sort((a, b) => a.episode - b.episode);
                
                filtered.forEach((ep, i) => {
                    const div = document.createElement("div");
                    div.className = "episode-list-item";
                    div.style.cssText = "display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 10px 14px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.06); border-radius: 6px; cursor: pointer; transition: background 0.2s, border 0.2s;";

                    div.innerHTML = `
                        <div>
                            <strong style="color: #fff; font-size: 0.85rem;">S${ep.season} • Ep ${ep.episode}: ${ep.title || 'Episode ' + ep.episode}</strong>
                        </div>
                        <div style="display: flex; align-items: center; gap: 10px;">
                            <span style="font-size: 0.72rem; color: var(--text-muted);">
                                <i class="fa-solid fa-cloud-arrow-down" style="color: var(--accent-cyan);"></i> Links
                            </span>
                        </div>
                    `;
                    
                    div.addEventListener("click", () => {
                        // Highlight active episode
                        episodesList.querySelectorAll(".episode-list-item").forEach(el => {
                            el.style.background = "rgba(255,255,255,0.03)";
                            el.style.borderColor = "rgba(255,255,255,0.06)";
                        });
                        div.style.background = "rgba(0, 240, 255, 0.08)";
                        div.style.borderColor = "var(--accent-cyan)";
                        
                        // Show downloads for this episode
                        renderEpisodeDownloads(ep);
                        
                        // Setup player for this episode
                        setupPlayerForEpisode(ep);
                    });
                    
                    episodesList.appendChild(div);
                    
                    // Auto-select first episode
                    if (i === 0) {
                        div.click();
                    }
                });
            }

            function renderEpisodeDownloads(ep) {
                dlList.innerHTML = "";
                const downloads = ep.downloads || [];
                if (downloads.length === 0) {
                    dlList.innerHTML = `<tr><td colspan="5" style="text-align:center;">No downloads available for this episode.</td></tr>`;
                } else {
                    downloads.forEach(dl => {
                        const tr = document.createElement("tr");
                        const hasDirect = dl.directLink && dl.directLink.trim();
                        tr.innerHTML = `
                            <td><strong>${dl.resolution}</strong></td>
                            <td><span class="type-pill">${dl.codec}</span></td>
                            <td><span class="type-pill">${dl.audio || movie.languages.join(" + ")}</span></td>
                            <td><strong>${dl.size}</strong></td>
                            <td style="white-space: nowrap;">
                                ${hasDirect ? `<button class="direct-dl-btn" data-link="${dl.directLink}" style="background: rgba(10,255,235,0.12); color: var(--accent-cyan); border: 1px solid rgba(10,255,235,0.3); padding: 5px 12px; border-radius: 6px; font-size: 0.78rem; font-weight: 700; cursor: pointer; transition: background 0.2s;"><i class="fa-solid fa-download"></i> Direct</button>` : ""}
                            </td>
                        `;
                        dlList.appendChild(tr);
                    });
                }
            }

            function setupPlayerForEpisode(ep) {
                let epStreamSrc = "";
                let epStreamLabel = "";
                let epIsMagnet = "false";
                let epIsYouTube = "false";
                let epYoutubeId = "";

                // 1. Check direct link
                const resOrder = ["2160p", "4k", "1080p", "720p", "480p", "360p"];
                let best = null;
                let bestScore = 999;
                const downloads = ep.downloads || [];
                downloads.forEach(dl => {
                    if (dl.directLink && dl.directLink.trim() && dl.directLink.trim().startsWith("http")) {
                        const res = (dl.resolution || "").toLowerCase();
                        let score = resOrder.findIndex(r => res.includes(r));
                        if (score === -1) score = 50;
                        if (!best || score < bestScore) {
                            best = dl;
                            bestScore = score;
                        }
                    }
                });
                
                if (best) {
                    epStreamSrc = best.directLink.trim();
                    epStreamLabel = `Episode Stream (${best.resolution || "HD"})`;
                }
                
                // If no stream link, check YouTube trailer
                if (!epStreamSrc && movie.trailer && movie.trailer.trim()) {
                    const t = movie.trailer.trim();
                    const ytId = getYouTubeId(t);
                    if (ytId) {
                        epIsYouTube = "true";
                        epYoutubeId = ytId;
                        epStreamSrc = `https://www.youtube.com/embed/${ytId}?autoplay=1`;
                        epStreamLabel = "Official Trailer (YouTube)";
                    } else if (t.includes("http") || t.includes(".mp4") || t.includes(".webm") || t.includes(".mkv")) {
                        epStreamSrc = t;
                        epStreamLabel = "Official Trailer";
                    }
                }
                
                playerStartOverlay.dataset.isMagnet = epIsMagnet;
                playerStartOverlay.dataset.isYouTube = epIsYouTube;
                playerStartOverlay.dataset.youtubeId = epYoutubeId;
                playerStartOverlay.dataset.streamSrc = epStreamSrc;
                playerStartOverlay.dataset.mxTitle = `${movie.title} - S${ep.season}E${ep.episode}${ep.title ? ': ' + ep.title : ''}`;
                playerStartOverlay.dataset.mxYear = movie.year || "";
                playerStartOverlay._mxPoster = movie.poster || "";
                
                if (epStreamSrc) {
                    playerStartOverlay.dataset.canPlay = "true";
                    playerStartOverlay.innerHTML = `
                        <i class="fa-solid fa-circle-play" style="font-size: 3rem; color: var(--accent-cyan);"></i>
                        <span style="font-size: 1.1rem; font-weight: 600; color: #fff; margin-top: 10px;">Play Episode</span>
                        <small style="font-size:0.75rem;color:rgba(255,255,255,.5);margin-top:4px;">${epStreamLabel}</small>
                    `;
                    if (epIsMagnet === "false" && epIsYouTube === "false") {
                        onlineVideo.innerHTML = `<source src="${epStreamSrc}" type="video/mp4">Your browser does not support HTML5 video.`;
                        onlineVideo.load();
                    } else {
                        onlineVideo.innerHTML = "";
                    }
                } else {
                    playerStartOverlay.dataset.canPlay = "false";
                    playerStartOverlay.innerHTML = `
                        <i class="fa-solid fa-circle-exclamation" style="font-size: 2.5rem; color:#f59e0b;"></i>
                        <span style="font-size:0.9rem; margin-top: 8px;">No stream source available</span>
                        <small style="font-size:0.7rem;color:rgba(255,255,255,.4);margin-top:4px;">Provide an Episode Stream Link or Torrent to play</small>
                    `;
                }
            }

            seasonSelect.addEventListener("change", () => {
                renderEpisodesForSeason(seasonSelect.value);
            });
            
            if (seasons.length > 0) {
                renderEpisodesForSeason(seasons[0]);
            } else {
                episodesList.innerHTML = `<div style="text-align:center; color:var(--text-muted); font-size:0.8rem; padding: 10px;">No episodes uploaded yet.</div>`;
                dlList.innerHTML = `<tr><td colspan="5" style="text-align:center;">No downloads available for this series.</td></tr>`;
            }
        } else {
            seriesSelector.style.display = "none";
            const downloads = movie.downloads || [];
            if (downloads.length === 0) {
                dlList.innerHTML = `<tr><td colspan="5" style="text-align:center;">No downloads available for this release.</td></tr>`;
            } else {
                downloads.forEach(dl => {
                    const tr = document.createElement("tr");
                    const hasDirect = dl.directLink && dl.directLink.trim();
                    tr.innerHTML = `
                        <td><strong>${dl.resolution}</strong></td>
                        <td><span class="type-pill">${dl.codec}</span></td>
                        <td><span class="type-pill">${dl.audio || movie.audio || "—"}</span></td>
                        <td><strong>${dl.size}</strong></td>
                        <td style="white-space: nowrap;">
                            ${hasDirect ? `<button class="direct-dl-btn" data-link="${dl.directLink}" style="background: rgba(10,255,235,0.12); color: var(--accent-cyan); border: 1px solid rgba(10,255,235,0.3); padding: 5px 12px; border-radius: 6px; font-size: 0.78rem; font-weight: 700; cursor: pointer; transition: background 0.2s;"><i class="fa-solid fa-download"></i> Direct</button>` : ""}
                        </td>
                    `;
                    dlList.appendChild(tr);
                });
            }
        }

        // Show Watch Stream tab ONLY when Live Stream Mode is ON (is_live === true);
        // when Live Stream is OFF, hide Watch Stream and show only Downloads.
        const hasUploadedStream = Boolean(isLive);
        const hasDownloads = isSeries
            ? (movie.episodes && movie.episodes.some(ep => ep.downloads && ep.downloads.length > 0))
            : (movie.downloads && movie.downloads.length > 0);
        const hideDownloads = Boolean(hasUploadedStream && !hasDownloads);
        const tabBtnDownloads = document.getElementById("tab-btn-downloads") || document.querySelector('.modal-tab[data-tab="downloads"]');
        const tabDownloadsPane = document.getElementById("tab-downloads");
        const tabWatchPane = document.getElementById("tab-watch-online");

        if (watchTabBtn) watchTabBtn.style.display = hasUploadedStream ? "" : "none";
        if (tabWatchPane && !hasUploadedStream) tabWatchPane.classList.remove("active");
        if (tabBtnDownloads) tabBtnDownloads.style.display = hideDownloads ? "none" : "";
        if (tabDownloadsPane && hideDownloads) tabDownloadsPane.classList.remove("active");

        // Update player controls bar metadata
        const controlsBar = document.getElementById("player-controls-bar");
        const sourceLabelEl = document.getElementById("player-source-label");
        const seekRow = document.getElementById("player-seek-row");
        const btnPlayPause = document.getElementById("btn-player-playpause");
        const btnMute = document.getElementById("btn-player-mute");
        if (controlsBar) controlsBar.style.display = (hasUploadedStream && playerStartOverlay.dataset.canPlay === "true") ? "flex" : "none";
        if (sourceLabelEl) sourceLabelEl.textContent = streamLabel || (isLive ? "Live Stream" : "Online Stream");
        const isVideoTag = isMagnet === "true" || isHls === "true" || (isYouTube === "false" && isEmbed === "false");
        if (seekRow) seekRow.style.display = isVideoTag ? "flex" : "none";
        if (btnPlayPause) btnPlayPause.style.display = isVideoTag ? "inline-flex" : "none";
        if (btnMute) btnMute.style.display = isVideoTag ? "inline-flex" : "none";

        // Open Watch Stream tab when a stream link is uploaded; user clicks Play to launch player
        if (hasUploadedStream && playerStartOverlay.dataset.canPlay === "true") {
            const watchTab = document.querySelector('.modal-tab[data-tab="watch-online"]');
            if (watchTab) watchTab.click();
            movieDetailsModal.classList.add("show");
            document.body.style.overflow = "hidden";
        } else if (hideDownloads) {
            const watchTab = document.querySelector('.modal-tab[data-tab="watch-online"]');
            if (watchTab) watchTab.click();
            movieDetailsModal.classList.add("show");
            document.body.style.overflow = "hidden";
        } else {
            // Select "Downloads" tab by default
            if (tabBtnDownloads) tabBtnDownloads.click();
            // Show Modal
            movieDetailsModal.classList.add("show");
            document.body.style.overflow = "hidden"; // Disable background scrolling
        }
    }

    function cleanupPlayer() {
        if (hlsPlayer) {
            try { hlsPlayer.destroy(); } catch(e){}
            hlsPlayer = null;
        }
        if (onlineVideo) {
            try {
                onlineVideo.pause();
                onlineVideo.src = "";
                onlineVideo.innerHTML = "";
                onlineVideo.load();
                onlineVideo.style.display = "none";
            } catch(e){}
        }
        if (onlineIframe) {
            try {
                onlineIframe.style.display = "none";
                onlineIframe.src = "";
            } catch(e){}
        }
        const placeholder = document.getElementById("yt-local-placeholder");
        if (placeholder) {
            placeholder.remove();
        }
        if (torrentClient) {
            try {
                torrentClient.destroy();
            } catch(e){}
            torrentClient = null;
        }
        const playerStatusText = document.getElementById("player-status-text");
        if (playerStatusText) {
            playerStatusText.textContent = "Analyzing stream source...";
        }
    }

    // Modal Tabs logic
    const modalTabs = document.querySelectorAll(".modal-tab");
    modalTabs.forEach(tab => {
        tab.addEventListener("click", () => {
            // Remove active classes
            modalTabs.forEach(t => t.classList.remove("active"));
            document.querySelectorAll(".tab-content").forEach(tc => tc.classList.remove("active"));
            
            // Add active classes
            tab.classList.add("active");
            const targetTab = tab.getAttribute("data-tab");
            document.getElementById(`tab-${targetTab}`).classList.add("active");

            // Pause video if switching away
            if (targetTab !== "watch-online") {
                cleanupPlayer();
            }
        });
    });

    // Close Modals
    document.querySelectorAll(".modal-close, .modal-overlay").forEach(closeBtn => {
        closeBtn.addEventListener("click", () => {
            movieDetailsModal.classList.remove("show");
            document.body.style.overflow = "auto";
            cleanupPlayer();
        });
    });

    // Handle clicks inside download table (Direct Download)
    document.getElementById("modal-downloads-list").addEventListener("click", (e) => {
        const target = e.target;

        // Direct Download button — opens URL in new tab
        if (target.classList.contains("direct-dl-btn") || target.closest(".direct-dl-btn")) {
            const btn = target.classList.contains("direct-dl-btn") ? target : target.closest(".direct-dl-btn");
            const link = btn.getAttribute("data-link");
            if (link) {
                if (activeMovie) {
                    let dlHistory = [];
                    try { dlHistory = JSON.parse(safeStorage.getItem("downloads_history") || "[]"); } catch(e){}
                    if (!dlHistory.some(d => d.id === activeMovie.id)) {
                        dlHistory.push({ id: activeMovie.id, title: activeMovie.title, year: activeMovie.year, poster: activeMovie.poster, timestamp: new Date().toISOString() });
                        safeStorage.setItem("downloads_history", JSON.stringify(dlHistory));
                    }
                }
                window.open(link, "_blank", "noopener,noreferrer");
                showToast("Opening direct download link...");
            }
        }
    });

    // Show toast helper
    function showToast(message) {
        toast.textContent = message;
        toast.classList.add("show");
        setTimeout(() => {
            toast.classList.remove("show");
        }, 3000);
    }

    // Render Hero Section dynamically
    const heroBanner = document.getElementById("hero-banner");

    function renderHero() {
        if (movies.length === 0) {
            heroBanner.style.display = "none";
            return;
        }

        // Featured is the latest release (newest year and ID/timestamp first)
        const featured = [...movies].sort((a, b) => b.year - a.year || String(b.id).localeCompare(String(a.id)))[0];
        heroBanner.style.display = "flex";
        
        // Use backdrop if available, fall back to poster image, then a pure gradient
        const bgImage = (featured.backdrop && featured.backdrop.trim())
            ? featured.backdrop
            : (featured.poster && featured.poster.trim() ? featured.poster : "");
        const backdropStyle = bgImage
            ? `background-image: linear-gradient(to right, rgba(10, 15, 29, 0.97) 30%, rgba(10, 15, 29, 0.55) 70%, rgba(10, 15, 29, 0.97) 100%), url('${bgImage}'); background-size: cover; background-position: center top;`
            : `background: linear-gradient(135deg, #0a0f1d 0%, #0d1b2a 40%, #0a1628 100%);`;

        heroBanner.innerHTML = `
            <div class="hero-backdrop" style="${backdropStyle}"></div>
            <div class="hero-content">
                <div class="movie-badges">
                    <span class="badge badge-featured"><i class="fa-solid fa-star"></i> Latest Release</span>
                    <span class="badge badge-lang">${featured.languages.join(" + ")}</span>
                    <span class="badge badge-uhd">${featured.type}</span>
                </div>
                <h1 class="hero-title">${featured.title} (${featured.year})</h1>
                <p class="hero-meta">
                    <span><i class="fa-solid fa-calendar"></i> ${featured.year}</span>
                    <span><i class="fa-solid fa-clock"></i> ${featured.duration}</span>
                    <span><i class="fa-solid fa-video"></i> ${featured.quality}</span>
                    <span><i class="fa-solid fa-volume-high"></i> ${featured.audio || featured.languages.join(" + ")}</span>
                </p>
                <p class="hero-description">${featured.description}</p>
                <div class="hero-ctas">
                    <button class="btn btn-primary btn-glowing" id="btn-hero-downloads">
                        <i class="fa-solid fa-download"></i> Get Downloads
                    </button>
                    <button class="btn btn-secondary" id="btn-hero-play">
                        <i class="fa-solid fa-circle-play"></i> Watch Trailer
                    </button>
                </div>
            </div>
            <div class="hero-poster-container">
                <img src="${featured.poster}" alt="${featured.title} Poster" class="hero-poster">
            </div>
        `;
    }

    // Event delegation for Hero Banner action clicks
    heroBanner.addEventListener("click", (e) => {
        const downloadBtn = e.target.closest("#btn-hero-downloads");
        const playBtn = e.target.closest("#btn-hero-play");
        
        if (movies.length === 0) return;
        const latestMovie = [...movies].sort((a, b) => b.year - a.year || String(b.id).localeCompare(String(a.id)))[0];
        
        if (downloadBtn) {
            openMovieDetails(latestMovie, { autoPlayStream: Boolean(latestMovie.is_live || latestMovie.stream_url) });
        } else if (playBtn) {
            openMovieDetails(latestMovie, { autoPlayStream: true });
        }
    });

    // Custom Video Controller Bar (Play/Pause, Mute, Seek, Fullscreen)
    const btnPlayerPlayPause = document.getElementById("btn-player-playpause");
    const btnPlayerMute = document.getElementById("btn-player-mute");
    const playerSeekBar = document.getElementById("player-seek-bar");
    const playerTimeDisplay = document.getElementById("player-time-display");

    function fmtSec(sec) {
        if (!isFinite(sec) || sec < 0) return "00:00";
        const m = Math.floor(sec / 60);
        const s = Math.floor(sec % 60);
        return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    }

    if (onlineVideo) {
        onlineVideo.addEventListener("play", () => {
            if (btnPlayerPlayPause) btnPlayerPlayPause.innerHTML = `<i class="fa-solid fa-pause"></i>`;
        });
        onlineVideo.addEventListener("pause", () => {
            if (btnPlayerPlayPause) btnPlayerPlayPause.innerHTML = `<i class="fa-solid fa-play"></i>`;
        });
        onlineVideo.addEventListener("volumechange", () => {
            if (btnPlayerMute) {
                btnPlayerMute.innerHTML = onlineVideo.muted || onlineVideo.volume === 0
                    ? `<i class="fa-solid fa-volume-xmark"></i>`
                    : `<i class="fa-solid fa-volume-high"></i>`;
            }
        });
        onlineVideo.addEventListener("timeupdate", () => {
            if (playerSeekBar && isFinite(onlineVideo.duration) && onlineVideo.duration > 0) {
                playerSeekBar.value = String((onlineVideo.currentTime / onlineVideo.duration) * 100);
            }
            if (playerTimeDisplay) {
                const dur = isFinite(onlineVideo.duration) ? fmtSec(onlineVideo.duration) : "LIVE";
                playerTimeDisplay.textContent = `${fmtSec(onlineVideo.currentTime)} / ${dur}`;
            }
        });
    }

    if (btnPlayerPlayPause && onlineVideo) {
        btnPlayerPlayPause.addEventListener("click", () => {
            if (onlineVideo.paused) onlineVideo.play().catch(() => {});
            else onlineVideo.pause();
        });
    }

    if (btnPlayerMute && onlineVideo) {
        btnPlayerMute.addEventListener("click", () => {
            onlineVideo.muted = !onlineVideo.muted;
        });
    }

    if (playerSeekBar && onlineVideo) {
        playerSeekBar.addEventListener("input", () => {
            if (isFinite(onlineVideo.duration) && onlineVideo.duration > 0) {
                onlineVideo.currentTime = (parseFloat(playerSeekBar.value) / 100) * onlineVideo.duration;
            }
        });
    }

    // Fullscreen controller button
    const btnPlayerFullscreen = document.getElementById("btn-player-fullscreen");
    if (btnPlayerFullscreen) {
        btnPlayerFullscreen.addEventListener("click", () => {
            const targetEl = (onlineVideo && onlineVideo.style.display !== "none")
                ? onlineVideo
                : ((onlineIframe && onlineIframe.style.display !== "none")
                    ? onlineIframe
                    : document.getElementById("video-player-container"));
            if (!targetEl) return;
            if (document.fullscreenElement) {
                document.exitFullscreen().catch(() => {});
            } else if (targetEl.requestFullscreen) {
                targetEl.requestFullscreen().catch(() => showToast("Use the player's fullscreen icon."));
            } else if (targetEl.webkitEnterFullscreen) {
                targetEl.webkitEnterFullscreen();
            }
        });
    }

    // Watch Online Player Simulation
    playerStartOverlay.addEventListener("click", () => {
        if (playerStartOverlay.dataset.canPlay !== "true") {
            showToast("No streamable source available.");
            return;
        }
        playerStartOverlay.style.display = "none";
        playerSpinner.style.display = "flex";

        const isMagnet = playerStartOverlay.dataset.isMagnet === "true";
        const streamSrc = playerStartOverlay.dataset.streamSrc;
        const youtubeId = playerStartOverlay.dataset.youtubeId;
        const playerStatusText = document.getElementById("player-status-text");

        if (isMagnet) {
            if (playerStatusText) playerStatusText.textContent = "Initializing WebTorrent client...";
            
            // Check if WebTorrent is loaded
            if (typeof WebTorrent === "undefined") {
                if (playerStatusText) playerStatusText.textContent = "WebTorrent library loading...";
                // Load it dynamically just in case
                const script = document.createElement("script");
                script.src = "https://cdn.jsdelivr.net/npm/webtorrent@1/webtorrent.min.js";
                script.onload = () => startTorrentStream(streamSrc);
                script.onerror = () => fallbackMockStream("Could not load WebTorrent. Proxy streaming instead...");
                document.head.appendChild(script);
            } else {
                startTorrentStream(streamSrc);
            }
        } else if (playerStartOverlay.dataset.isYouTube === "true" || playerStartOverlay.dataset.isEmbed === "true") {
            const isRestrictedOtt = /netflix\.com|hotstar\.com|jiocinema\.com|zee5\.com|sonyliv\.com/i.test(streamSrc);
            if (isRestrictedOtt) {
                playerSpinner.style.display = "none";
                if (onlineIframe) onlineIframe.style.display = "none";
                showToast("Opening Official Platform in a new tab (platform blocks iframe embedding).");
                window.open(streamSrc, "_blank", "noopener,noreferrer");
                return;
            }

            if (playerStatusText) playerStatusText.textContent = "Loading live stream player...";
            setTimeout(() => {
                playerSpinner.style.display = "none";
                if (onlineIframe) {
                    const isLulu = /lulustream\.com|luluvdo\.com|lulu\.st/i.test(streamSrc);
                    if (isLulu) {
                        onlineIframe.removeAttribute("sandbox");
                    } else {
                        // AdBlock / Popup Shield: block popups and top-level redirects from third-party embeds
                        onlineIframe.setAttribute("sandbox", "allow-scripts allow-same-origin allow-presentation allow-forms");
                    }
                    onlineIframe.setAttribute("referrerpolicy", "no-referrer");
                    onlineIframe.src = streamSrc;
                    onlineIframe.style.display = "block";
                }
            }, 300);
        } else if (playerStartOverlay.dataset.isHls === "true") {
            if (playerStatusText) playerStatusText.textContent = "Connecting to HLS live stream...";
            if (typeof Hls !== "undefined" && Hls.isSupported()) {
                if (hlsPlayer) { try { hlsPlayer.destroy(); } catch(e){} }
                hlsPlayer = new Hls();
                hlsPlayer.loadSource(streamSrc);
                hlsPlayer.attachMedia(onlineVideo);
                hlsPlayer.on(Hls.Events.MANIFEST_PARSED, () => {
                    playerSpinner.style.display = "none";
                    onlineVideo.style.display = "block";
                    onlineVideo.play().catch(() => showToast("Playback ready — press play."));
                });
                hlsPlayer.on(Hls.Events.ERROR, (_ev, data) => {
                    if (data.fatal) {
                        playerSpinner.style.display = "none";
                        showToast("Stream unavailable or blocked by CORS.");
                    }
                });
            } else if (onlineVideo.canPlayType("application/vnd.apple.mpegurl")) {
                onlineVideo.src = streamSrc;
                playerSpinner.style.display = "none";
                onlineVideo.style.display = "block";
                onlineVideo.play().catch(() => showToast("Playback ready — press play."));
            } else {
                playerSpinner.style.display = "none";
                showToast("HLS playback is not supported in this browser.");
            }
        } else {
            if (playerStatusText) playerStatusText.textContent = "Connecting to direct streaming source...";
            setTimeout(() => {
                playerSpinner.style.display = "none";
                onlineVideo.style.display = "block";
                onlineVideo.play().catch(() => {
                    playerSpinner.style.display = "none";
                    onlineVideo.style.display = "block";
                    showToast("Playback started — use the player controls.");
                });
            }, 1200);
        }

        function startTorrentStream(magnetLink) {
            try {
                if (torrentClient) torrentClient.destroy();
                torrentClient = new WebTorrent();

                // Setup fallback timeout in case seed connection takes too long
                const fallbackTimeout = setTimeout(() => {
                    fallbackMockStream("Connecting to fallback proxy cache stream...");
                }, 6000);

                if (playerStatusText) playerStatusText.textContent = "Resolving torrent metadata & WebRTC peers...";

                torrentClient.add(magnetLink, (torrent) => {
                    // Metadata resolved! Clear fallback timeout
                    clearTimeout(fallbackTimeout);

                    if (playerStatusText) playerStatusText.textContent = "Metadata resolved! Finding video file...";

                    // Find largest video file
                    const file = torrent.files.find(f => 
                        f.name.endsWith(".mp4") || 
                        f.name.endsWith(".mkv") || 
                        f.name.endsWith(".webm") ||
                        f.name.endsWith(".avi")
                    ) || torrent.files[0];

                    if (!file) {
                        fallbackMockStream("Torrent empty. Using proxy backup stream...");
                        return;
                    }

                    if (playerStatusText) playerStatusText.textContent = `Streaming: ${file.name} (${Math.round(file.length / (1024*1024))} MB)...`;

                    file.renderTo("video#online-video", { autoplay: true, controls: true }, (err, elem) => {
                        playerSpinner.style.display = "none";
                        onlineVideo.style.display = "block";
                        if (err) {
                            console.error(err);
                            fallbackMockStream("Render error. Switched to backup cache stream.");
                        } else {
                            showToast("WebTorrent streaming started!");
                        }
                    });
                });

                torrentClient.on("error", (err) => {
                    console.error("WebTorrent error:", err);
                    clearTimeout(fallbackTimeout);
                    fallbackMockStream("Torrent engine error. Switching to fallback...");
                });

            } catch (err) {
                console.error("WebTorrent initialization error:", err);
                clearTimeout(fallbackTimeout);
                fallbackMockStream("WebTorrent engine error. Switching to fallback...");
            }
        }

        function fallbackMockStream(msg) {
            if (playerStatusText) playerStatusText.textContent = msg;
            showToast("WebRTC seeds offline. Streaming proxy backup...");
            
            setTimeout(() => {
                playerSpinner.style.display = "none";
                onlineVideo.style.display = "block";
                
                // Load default streamable sample video
                onlineVideo.innerHTML = `<source src="https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/Sintel.mp4" type="video/mp4">Your browser does not support HTML5 video.`;
                onlineVideo.load();
                onlineVideo.play().catch(() => {
                    showToast("Playback started — use player controls.");
                });
            }, 1500);
        }
    });

    // -------------------------------------------------------------
    // ADMIN PANEL LOGIC & MOVIE CREATION
    // -------------------------------------------------------------
    // Toggle Admin Panel modal
    const btnAdminToggle = document.getElementById("btn-admin-toggle");
    const btnAdminToggleMobile = document.getElementById("btn-admin-toggle-mobile");
    const mobileDrawer = document.querySelector(".mobile-drawer");
    const drawerOverlay = document.querySelector(".drawer-overlay");

    // Admin Panel and movie creation has been migrated to upload.html and management.html dedicated pages
    
    // Mobile nav drawers
    const mobileNavBtn = document.querySelector(".mobile-nav-toggle");
    const drawerCloseBtn = document.querySelector(".drawer-close");

    if (mobileNavBtn && mobileDrawer && drawerOverlay) {
        mobileNavBtn.addEventListener("click", () => {
            mobileDrawer.classList.add("open");
            drawerOverlay.classList.add("show");
        });
    }

    if (drawerCloseBtn && mobileDrawer && drawerOverlay) {
        drawerCloseBtn.addEventListener("click", () => {
            mobileDrawer.classList.remove("open");
            drawerOverlay.classList.remove("show");
        });
        drawerOverlay.addEventListener("click", () => {
            mobileDrawer.classList.remove("open");
            drawerOverlay.classList.remove("show");
        });
    }

    // -------------------------------------------------------------
    // USER PORTAL AUTHENTICATION, MANAGEMENT & PROFILES
    // -------------------------------------------------------------
    const authModal = document.getElementById("auth-modal");
    const profileModal = document.getElementById("profile-modal");
    const signinForm = document.getElementById("signin-form");
    const signupForm = document.getElementById("signup-form");

    if (authModal && signinForm) {
    
    // Captcha Generator
    function generateCaptcha() {
        const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // clear readable chars
        let code = "";
        for (let i = 0; i < 5; i++) {
            code += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        currentCaptcha = code;
        
        const display = document.getElementById("signin-captcha-code-display") || document.getElementById("captcha-code-display");
        if (display) display.textContent = code;
        
        const input = document.getElementById("signin-captcha-input") || document.getElementById("signup-captcha-input");
        if (input) input.value = "";
    }

    // Refresh Captcha click
    const btnCaptchaRefresh = document.getElementById("btn-signin-captcha-refresh") || document.getElementById("btn-captcha-refresh");
    if (btnCaptchaRefresh) {
        btnCaptchaRefresh.addEventListener("click", () => {
            btnCaptchaRefresh.style.transform = `rotate(${parseInt(btnCaptchaRefresh.style.transform || 0) + 360}deg)`;
            generateCaptcha();
        });
    }

    // Auth Tabs switcher
    const authTabs = document.querySelectorAll(".auth-tab");
    authTabs.forEach(tab => {
        tab.addEventListener("click", () => {
            authTabs.forEach(t => {
                t.classList.remove("active");
                t.style.color = "var(--text-muted)";
                t.style.borderBottomColor = "transparent";
            });
            tab.classList.add("active");
            tab.style.color = "#fff";
            tab.style.borderBottomColor = "var(--accent-cyan)";
            
            const target = tab.getAttribute("data-auth-tab");
            document.getElementById("auth-signin-content").style.display = target === "signin" ? "block" : "none";
            document.getElementById("auth-signup-content").style.display = target === "signup" ? "block" : "none";
            
            if (target === "signup") {
                generateCaptcha();
            }
        });
    });

    // Close Modals Helper
    document.querySelectorAll(".modal-close, .modal-overlay").forEach(el => {
        el.addEventListener("click", (e) => {
            const modal = el.closest(".modal");
            if (modal) {
                // If details modal video is playing, pause it
                if (modal.id === "movie-details-modal") {
                    onlineVideo.pause();
                }
                modal.classList.remove("show");
                document.body.style.overflow = "auto";
            }
        });
    });

    // Open Sign In Modals
    const openSigninModal = (e) => {
        if (e) e.preventDefault();
        mobileDrawer.classList.remove("open");
        drawerOverlay.classList.remove("show");
        
        authModal.classList.add("show");
        document.body.style.overflow = "hidden";
        // Reset tabs to signin by default
        if (authTabs[0]) authTabs[0].click();
        
        // Generate captcha on modal open
        generateCaptcha();
    };

    // Open Sign Up Modals
    const openSignupModal = (e) => {
        if (e) e.preventDefault();
        mobileDrawer.classList.remove("open");
        drawerOverlay.classList.remove("show");
        
        authModal.classList.add("show");
        document.body.style.overflow = "hidden";
        // Reset tabs to signup
        authTabs[1].click();
    };

    // Admin Login links now navigate to admin.html via href — no JS click handlers needed here.

    // Switch links inside modal
    const lnkGoToSignup = document.getElementById("link-go-to-signup");
    if (lnkGoToSignup) {
        lnkGoToSignup.addEventListener("click", (e) => {
            e.preventDefault();
            if (authTabs[1]) authTabs[1].click();
        });
    }
    const lnkGoToSignin = document.getElementById("link-go-to-signin");
    if (lnkGoToSignin) {
        lnkGoToSignin.addEventListener("click", (e) => {
            e.preventDefault();
            if (authTabs[0]) authTabs[0].click();
        });
    }

    // Sign Up Submission
    signupForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const name = SecurityUtils.sanitizeText(document.getElementById("signup-name").value, 60);
        const username = SecurityUtils.sanitizeText(document.getElementById("signup-username").value, 40);
        const email = SecurityUtils.sanitizeText(document.getElementById("signup-email").value, 100);
        const password = document.getElementById("signup-password").value.trim();
        const captchaInput = document.getElementById("signup-captcha-input").value.trim().toUpperCase();
        
        if (password.length < 8) {
            alert("Password must be at least 8 characters.");
            return;
        }

        if (captchaInput !== currentCaptcha) {
            alert("Invalid security captcha code. Please try again.");
            generateCaptcha();
            return;
        }

        // Check if username exists
        const exists = users.some(u => u.username.toLowerCase() === username.toLowerCase());
        if (exists) {
            alert("Username already exists. Please choose a different username.");
            return;
        }

        const { salt, hash } = await SecurityUtils.hashPassword(password);

        // Create Member Object (password is hashed, never stored in plaintext)
        const newMember = {
            name,
            username,
            passwordSalt: salt,
            passwordHash: hash,
            email,
            status: "pending",
            role: "member"
        };

        users.push(newMember);
        safeStorage.setItem("users_db", JSON.stringify(users));

        signupForm.reset();
        alert("Registration successful! Your account is pending approval by the admin. You can log in once approved.");
        
        // Switch back to Sign In tab
        authTabs[0].click();
    });

    // Sign In Submission
    signinForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const rl = SecurityUtils.checkRateLimit("member_signin", 5, 300000);
        if (!rl.allowed) {
            alert(`Too many login attempts. Please wait ${rl.retryAfterSec}s before trying again.`);
            return;
        }

        const username = SecurityUtils.sanitizeText(document.getElementById("signin-username").value, 60);
        const password = document.getElementById("signin-password").value.trim();

        // Verify Captcha
        const captchaInputEl = document.getElementById("signin-captcha-input") || document.getElementById("signup-captcha-input");
        const captchaInput = captchaInputEl ? captchaInputEl.value.trim().toUpperCase() : "";
        if (captchaInput !== currentCaptcha) {
            alert("Invalid security captcha code. Please try again.");
            generateCaptcha();
            return;
        }

        // Check Credentials using salted SHA-256 verification
        const user = users.find(u => u.username.toLowerCase() === username.toLowerCase());
        const valid = user && await SecurityUtils.verifyPassword(password, user.passwordSalt, user.passwordHash);
        if (!valid) {
            alert("Invalid username or password.");
            generateCaptcha();
            return;
        }

        if (user.status !== "approved") {
            alert("Your account is pending approval by the admin. Please try again later.");
            return;
        }

        // Login Success (never store passwordHash/salt in session)
        const safeUser = { name: user.name, username: user.username, email: user.email, status: user.status, role: user.role };
        currentUser = safeUser;
        safeSession.setItem("current_user", JSON.stringify(safeUser));
        safeStorage.setItem("current_user", JSON.stringify(safeUser));
        
        if (signinForm) signinForm.reset();
        if (authModal) authModal.classList.remove("show");
        document.body.style.overflow = "auto";
        
        updateAuthUI();
        renderCatalog();
        alert(`Welcome back, ${safeUser.name}!`);
    });
    } // End of authModal && signinForm safeguard block

    // User Menu dropdown toggle
    const userMenuTrigger = document.getElementById("user-menu-trigger");
    const userDropdownMenu = document.getElementById("user-dropdown-menu");
    userMenuTrigger.addEventListener("click", (e) => {
        e.stopPropagation();
        userDropdownMenu.classList.toggle("show");
    });

    document.addEventListener("click", () => {
        userDropdownMenu.classList.remove("show");
    });

    // Sign Out trigger
    const signout = (e) => {
        e.preventDefault();
        currentUser = null;
        safeSession.removeItem("current_user");
        safeSession.removeItem("local_admin_verified");
        safeStorage.removeItem("current_user");
        if (typeof SupabaseSync !== "undefined" && typeof SupabaseSync.signOutAdmin === "function") {
            SupabaseSync.signOutAdmin();
        }
        updateAuthUI();
        renderCatalog();
        alert("You have successfully signed out.");
    };

    document.getElementById("dropdown-btn-signout").addEventListener("click", signout);
    document.getElementById("dropdown-btn-signout-mobile").addEventListener("click", signout);

    // Home Page Links click (resets all filter tags)
    const resetFiltersToHome = (e) => {
        e.preventDefault();
        activeLanguage = "all";
        activeQuality = "all";
        searchQuery = "";
        searchInput.value = "";
        
        // Reset active filter buttons classes in UI
        Array.from(languageFilters.children).forEach(btn => btn.classList.remove("active"));
        languageFilters.children[0].classList.add("active");
        Array.from(qualityFilters.children).forEach(btn => btn.classList.remove("active"));
        qualityFilters.children[0].classList.add("active");
        
        renderCatalog();
        
        // Close mobile drawer
        mobileDrawer.classList.remove("open");
        drawerOverlay.classList.remove("show");
    };

    document.getElementById("nav-btn-home").addEventListener("click", resetFiltersToHome);
    document.getElementById("nav-btn-home-mobile").addEventListener("click", resetFiltersToHome);

    // Upload Movie and Management Panel now navigate via href to upload.html / management.html — no JS click overrides needed.
    // Ensure mobile drawer closes when these links are clicked
    const btnUploadLink = document.getElementById("btn-upload-toggle");
    const btnUploadLinkMobile = document.getElementById("btn-upload-toggle-mobile");
    const btnAdminLink = document.getElementById("btn-admin-toggle");
    const btnAdminLinkMobile = document.getElementById("btn-admin-toggle-mobile");

    [btnUploadLink, btnUploadLinkMobile, btnAdminLink, btnAdminLinkMobile].forEach(el => {
        if (el) {
            el.addEventListener("click", () => {
                mobileDrawer.classList.remove("open");
                drawerOverlay.classList.remove("show");
            });
        }
    });

    // Member management is now handled in management.html — renderMembersList removed from index.js

    // Helper: render genre tag pills
    function renderGenreTags(genreArr) {
        const container = document.getElementById("profile-genre-tags");
        if (!container) return;
        container.innerHTML = "";
        if (!genreArr || genreArr.length === 0) {
            container.innerHTML = `<span style="color: var(--text-muted); font-size: 0.82rem; font-style: italic;">No genres set</span>`;
            return;
        }
        genreArr.forEach(g => {
            const tag = document.createElement("span");
            tag.className = "profile-genre-tag";
            tag.innerHTML = `<i class="fa-solid fa-tag" style="font-size: 0.65rem;"></i>${g}`;
            container.appendChild(tag);
        });
    }

    // Helper: apply membership badge style
    function applyMembershipBadge(membership) {
        const badge = document.getElementById("profile-membership-badge");
        if (!badge) return;
        const isPremium = (membership || "Basic").toLowerCase() === "premium";
        badge.className = isPremium ? "membership-premium" : "membership-basic";
        badge.style.display = "inline-flex";
        badge.style.alignItems = "center";
        badge.style.gap = "5px";
        badge.style.padding = "2px 10px";
        badge.style.borderRadius = "20px";
        badge.style.fontSize = "0.7rem";
        badge.style.fontWeight = "800";
        badge.style.textTransform = "uppercase";
        badge.style.letterSpacing = "0.5px";
        badge.innerHTML = isPremium
            ? `<i class="fa-solid fa-crown"></i> Premium`
            : `<i class="fa-solid fa-circle-user"></i> Basic`;
    }

    // Helper: format join date
    function formatJoinDate(isoDate) {
        if (!isoDate) return "Joined recently";
        try {
            const d = new Date(isoDate);
            return "Joined " + d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
        } catch(e) {
            return "Joined recently";
        }
    }





    // Dynamic Auth UI syncing function
    function updateAuthUI() {
        const btnNavSignin = document.getElementById("btn-nav-signin");
        const btnNavSignup = document.getElementById("btn-nav-signup");
        const userMenuContainer = document.getElementById("user-menu-container");
        const userDisplayName = document.getElementById("user-display-name");
        
        const btnNavSigninMobile = document.getElementById("btn-nav-signin-mobile");
        const btnNavSignupMobile = document.getElementById("btn-nav-signup-mobile");
        const mobileUserInfo = document.getElementById("mobile-user-info");
        const mobileUserDisplayName = document.getElementById("mobile-user-display-name");
        
                const btnUploadToggle = document.getElementById("btn-upload-toggle");
        const btnUploadToggleMobile = document.getElementById("btn-upload-toggle-mobile");
        const btnAdminToggle = document.getElementById("btn-admin-toggle");
        const btnAdminToggleMobile = document.getElementById("btn-admin-toggle-mobile");
        const btnAdminClear = null; // Removed — Clear Catalog now lives in management.html

        const btnUserAccessOpen = document.getElementById("btn-user-access-open");
        const btnUserAccessOpenMobile = document.getElementById("btn-user-access-open-mobile");
        const btnUserChatOpen = document.getElementById("btn-user-chat-open");
        const btnUserChatOpenMobile = document.getElementById("btn-user-chat-open-mobile");
        const dropdownAdminChat = document.getElementById("dropdown-btn-admin-chat");

        if (currentUser) {
            const username = currentUser.username;
            const isAllowedAdminEmail =
                typeof SupabaseSync !== "undefined" &&
                typeof SupabaseSync.isAdminEmail === "function" &&
                SupabaseSync.isAdminEmail(currentUser.email);
            const isAdmin = currentUser.role === "admin" && isAllowedAdminEmail;
            const isApprovedUser = !isAdmin && currentUser.status === "approved";
            
            // Desktop Navbar
            if (btnNavSignin) btnNavSignin.style.display = "none";
            if (btnNavSignup) btnNavSignup.style.display = "none";
            if (btnUserAccessOpen) btnUserAccessOpen.style.display = "none";
            userMenuContainer.style.display = "inline-block";
            userDisplayName.textContent = currentUser.name || username;
            if (btnUserChatOpen) btnUserChatOpen.style.display = isApprovedUser ? "inline-block" : "none";
            if (dropdownAdminChat) dropdownAdminChat.style.display = isApprovedUser ? "block" : "none";
            
            // Mobile Drawer
            if (btnNavSigninMobile) btnNavSigninMobile.style.display = "none";
            if (btnNavSignupMobile) btnNavSignupMobile.style.display = "none";
            if (btnUserAccessOpenMobile) btnUserAccessOpenMobile.style.display = "none";
            mobileUserInfo.style.display = "block";
            mobileUserDisplayName.textContent = currentUser.name || username;
            if (btnUserChatOpenMobile) btnUserChatOpenMobile.style.display = isApprovedUser ? "block" : "none";
            
            // Upload button privileges (Admin ONLY!)
            if (isAdmin) {
                if (btnUploadToggle) btnUploadToggle.style.display = "inline-block";
                if (btnUploadToggleMobile) btnUploadToggleMobile.style.display = "block";
            } else {
                if (btnUploadToggle) btnUploadToggle.style.display = "none";
                if (btnUploadToggleMobile) btnUploadToggleMobile.style.display = "none";
            }
            
            // Management panel trigger (Admin ONLY!)
            if (isAdmin) {
                if (btnAdminToggle) btnAdminToggle.style.display = "inline-block";
                if (btnAdminToggleMobile) btnAdminToggleMobile.style.display = "block";
            } else {
                if (btnAdminToggle) btnAdminToggle.style.display = "none";
                if (btnAdminToggleMobile) btnAdminToggleMobile.style.display = "none";
            }

            // Management panel and upload page are now dedicated pages — no in-page tab bars needed
        } else {
            // Guest mode - hide all member controls
            if (btnNavSignin) btnNavSignin.style.display = "inline-block";
            if (btnNavSignup) btnNavSignup.style.display = "inline-block";
            if (btnUserAccessOpen) btnUserAccessOpen.style.display = "inline-block";
            if (btnUserChatOpen) btnUserChatOpen.style.display = "none";
            if (dropdownAdminChat) dropdownAdminChat.style.display = "none";
            userMenuContainer.style.display = "none";
            
            if (btnNavSigninMobile) btnNavSigninMobile.style.display = "block";
            if (btnNavSignupMobile) btnNavSignupMobile.style.display = "block";
            if (btnUserAccessOpenMobile) btnUserAccessOpenMobile.style.display = "flex";
            if (btnUserChatOpenMobile) btnUserChatOpenMobile.style.display = "none";
            mobileUserInfo.style.display = "none";
            
            if (btnUploadToggle) btnUploadToggle.style.display = "none";
            if (btnUploadToggleMobile) btnUploadToggleMobile.style.display = "none";
            if (btnAdminToggle) btnAdminToggle.style.display = "none";
            if (btnAdminToggleMobile) btnAdminToggleMobile.style.display = "none";
            if (btnAdminClear) btnAdminClear.style.display = "none";
        }
    }

    // Initial Auth State sync
    updateAuthUI();

    // -------------------------------------------------------------
    // GITHUB CLOUD SYNC — auto-load for ALL visitors (no login)
    // -------------------------------------------------------------
    async function loadFromGitHub() {
        if (typeof GitHubSync === "undefined") return;

        // If admin just uploaded a movie, skip overwrite for 2 minutes
        // so the newly uploaded movie shows immediately and CDN cache can catch up
        const justUploaded = safeStorage.getItem("gh_just_uploaded");
        if (justUploaded && (Date.now() - parseInt(justUploaded) < 120000)) {
            console.log("[GitHub] Skipping cloud overwrite — fresh local upload/change detected within 2 mins.");
            return;
        }

        try {
            const cloudMovies = await GitHubSync.loadMovies();
            if (!cloudMovies) return;

            // Get current local movies
            let localMovies = [];
            try { localMovies = JSON.parse(safeStorage.getItem("movies_db") || "[]"); } catch(_) {}

            const isLocalDefault = localMovies.length === 16 && localMovies.some(m => m.id === 1);
            const isAdmin = typeof GitHubSync !== "undefined" && GitHubSync.hasToken;

            // Overwrite if visitor, or local database is mock seed, or cloud has more/same movies
            if (!isAdmin || isLocalDefault || (cloudMovies.length >= localMovies.length && cloudMovies.length > 0)) {
                safeStorage.setItem("movies_db", JSON.stringify(cloudMovies));
                movies.length = 0;
                movies.push(...cloudMovies);
                renderCatalog();
                console.log("[GitHub] Catalog loaded from cloud — " + cloudMovies.length + " movies.");
            } else if (isAdmin && localMovies.length > cloudMovies.length) {
                // Local has more — keep local, push it to cloud to sync
                console.log("[GitHub] Local has more movies (" + localMovies.length + " vs " + cloudMovies.length + "). Keeping local.");
                GitHubSync.saveMovies(localMovies).catch(e => console.warn("[GitHub] Auto-push failed:", e.message));
            }
        } catch(e) {
            console.warn("[GitHub] Could not load cloud catalog:", e.message);
        }
    }

    // -------------------------------------------------------------
    // SUPABASE CLOUD SYNC — SWR cached for 10,000+ concurrent visitors
    // -------------------------------------------------------------
    async function loadFromSupabase(forceRefresh = false) {
        if (typeof SupabaseSync === "undefined") return false;
        const cacheTs = parseInt(safeStorage.getItem("mt_movies_cache_ts") || "0", 10);
        if (!forceRefresh && movies.length > 0 && cacheTs && Date.now() - cacheTs < 60000) {
            return true;
        }
        try {
            const sbMovies = await SupabaseSync.loadMovies();
            if (sbMovies && sbMovies.length > 0) {
                safeStorage.setItem("movies_db", JSON.stringify(sbMovies));
                safeStorage.setItem("mt_movies_cache_ts", String(Date.now()));
                movies.length = 0;
                movies.push(...sbMovies);
                renderCatalog();
                return true;
            }
        } catch (_) {}
        return false;
    }

    // -------------------------------------------------------------
    // SITE VIEWS, CONTENT REACTIONS & COMMENTS
    // -------------------------------------------------------------
    const REACTION_TYPES = [
        { key: "like", emoji: "👍" },
        { key: "love", emoji: "❤️" },
        { key: "fire", emoji: "🔥" },
        { key: "wow", emoji: "😮" },
        { key: "haha", emoji: "😂" }
    ];

    function escapeHtml(str) {
        return SecurityUtils.escapeHtml(str);
    }

    function getVisitorId() {
        let vid = safeStorage.getItem("mt_visitor_id");
        if (!vid) {
            vid = "v_" + Math.random().toString(36).slice(2, 10) + "_" + Date.now().toString(36);
            safeStorage.setItem("mt_visitor_id", vid);
        }
        return vid;
    }

    const visitorId = getVisitorId();
    const reactionsMap = {}; // movieId -> { counts: { like, love, fire, wow, haha }, userReaction: string|null }

    function ensureReactionEntry(movieId) {
        const key = String(movieId);
        if (!reactionsMap[key]) {
            reactionsMap[key] = {
                counts: { like: 0, love: 0, fire: 0, wow: 0, haha: 0 },
                userReaction: null
            };
        }
        return reactionsMap[key];
    }

    function getCardEngagementHtml(movieId) {
        const entry = ensureReactionEntry(movieId);
        const total = Object.values(entry.counts).reduce((sum, n) => sum + n, 0);
        const topEmojis = REACTION_TYPES
            .filter(r => entry.counts[r.key] > 0)
            .sort((a, b) => entry.counts[b.key] - entry.counts[a.key])
            .slice(0, 3)
            .map(r => r.emoji)
            .join("");

        if (total > 0) {
            return `<span class="card-react-pill">${topEmojis} ${total}</span><span class="card-comment-hint"><i class="fa-regular fa-comment"></i> Comment</span>`;
        }
        return `<span class="card-react-hint"><i class="fa-regular fa-face-smile"></i> React</span><span class="card-comment-hint"><i class="fa-regular fa-comment"></i> Comment</span>`;
    }

    function updateCardEngagementBadge(movieId) {
        const el = document.querySelector(`.card-engagement-row[data-card-engagement="${movieId}"]`);
        if (el) el.innerHTML = getCardEngagementHtml(movieId);
    }

    function saveLocalReactions() {
        try {
            safeStorage.setItem("mt_reactions_local", JSON.stringify(reactionsMap));
        } catch (_) {}
    }

    function loadLocalReactions() {
        try {
            const raw = safeStorage.getItem("mt_reactions_local");
            if (!raw) return;
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === "object") {
                Object.keys(parsed).forEach(k => {
                    reactionsMap[k] = parsed[k];
                });
            }
        } catch (_) {}
    }

    async function loadAllReactions() {
        loadLocalReactions();
        if (typeof SupabaseSync !== "undefined") {
            const summary = await SupabaseSync.loadReactionSummary(visitorId);
            if (summary) {
                Object.keys(reactionsMap).forEach(k => delete reactionsMap[k]);
                if (Array.isArray(summary.aggregated)) {
                    summary.aggregated.forEach(row => {
                        const entry = ensureReactionEntry(row.movie_id);
                        if (entry.counts[row.reaction_type] !== undefined) {
                            entry.counts[row.reaction_type] = Number(row.reaction_count) || 0;
                        }
                    });
                    (summary.mine || []).forEach(row => {
                        const entry = ensureReactionEntry(row.movie_id);
                        entry.userReaction = row.reaction_type;
                    });
                } else if (Array.isArray(summary.raw)) {
                    summary.raw.forEach(row => {
                        const entry = ensureReactionEntry(row.movie_id);
                        if (entry.counts[row.reaction_type] !== undefined) {
                            entry.counts[row.reaction_type] += 1;
                        }
                        if (row.visitor_id === visitorId) {
                            entry.userReaction = row.reaction_type;
                        }
                    });
                }
                saveLocalReactions();
            }
        }
        document.querySelectorAll(".card-engagement-row[data-card-engagement]").forEach(el => {
            el.innerHTML = getCardEngagementHtml(el.getAttribute("data-card-engagement"));
        });
        if (activeMovie) renderModalReactions(activeMovie.id);
    }

    function renderModalReactions(movieId) {
        const entry = ensureReactionEntry(movieId);
        const total = Object.values(entry.counts).reduce((sum, n) => sum + n, 0);
        const totalEl = document.getElementById("modal-reactions-total");
        if (totalEl) {
            totalEl.textContent = `${total} reaction${total === 1 ? "" : "s"}`;
        }
        document.querySelectorAll("#modal-reactions-bar .reaction-btn").forEach(btn => {
            const type = btn.getAttribute("data-reaction");
            const countEl = btn.querySelector(`.reaction-count[data-count-for="${type}"]`);
            if (countEl) countEl.textContent = entry.counts[type] || 0;
            btn.classList.toggle("active", entry.userReaction === type);
        });
    }

    const reactionsBar = document.getElementById("modal-reactions-bar");
    if (reactionsBar) {
        reactionsBar.addEventListener("click", async (e) => {
            const btn = e.target.closest(".reaction-btn");
            if (!btn || !activeMovie) return;

            const rl = SecurityUtils.checkRateLimit("reactions", 20, 60000);
            if (!rl.allowed) {
                showToast(`Slow down! Try again in ${rl.retryAfterSec}s.`);
                return;
            }

            const clickedType = btn.getAttribute("data-reaction");
            const entry = ensureReactionEntry(activeMovie.id);
            const prevType = entry.userReaction;
            const nextType = prevType === clickedType ? null : clickedType;

            if (prevType && entry.counts[prevType] > 0) {
                entry.counts[prevType] -= 1;
            }
            if (nextType) {
                entry.counts[nextType] = (entry.counts[nextType] || 0) + 1;
            }
            entry.userReaction = nextType;

            saveLocalReactions();
            renderModalReactions(activeMovie.id);
            updateCardEngagementBadge(activeMovie.id);

            if (typeof SupabaseSync !== "undefined") {
                await SupabaseSync.setReaction(activeMovie.id, visitorId, nextType);
            }
        });
    }

    function formatCommentTime(iso) {
        if (!iso) return "Just now";
        const diffSec = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
        if (Number.isNaN(diffSec) || diffSec < 60) return "Just now";
        if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
        if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
        if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
        return new Date(iso).toLocaleDateString();
    }

    function getLocalComments(movieId) {
        try {
            const raw = safeStorage.getItem(`mt_comments_local_${movieId}`);
            return raw ? JSON.parse(raw) : [];
        } catch (_) {
            return [];
        }
    }

    function saveLocalComments(movieId, list) {
        try {
            safeStorage.setItem(`mt_comments_local_${movieId}`, JSON.stringify(list));
        } catch (_) {}
    }

    function renderCommentsList(comments) {
        const listEl = document.getElementById("modal-comments-list");
        const countEl = document.getElementById("modal-comments-count");
        if (countEl) countEl.textContent = String(comments.length);
        if (!listEl) return;

        if (!comments.length) {
            listEl.innerHTML = `<div class="comments-empty">No comments yet. Be the first to comment!</div>`;
            return;
        }

        listEl.innerHTML = comments.map(c => `
            <div class="comment-item">
                <div class="comment-item-header">
                    <span class="comment-author"><i class="fa-solid fa-circle-user"></i> ${escapeHtml(c.author_name || "Guest")}</span>
                    <span class="comment-time">${escapeHtml(formatCommentTime(c.created_at))}</span>
                </div>
                <p class="comment-body">${escapeHtml(c.comment_text)}</p>
            </div>
        `).join("");
    }

    async function loadAndRenderComments(movieId) {
        const authorInput = document.getElementById("comment-author-input");
        if (authorInput && !authorInput.value.trim()) {
            const savedAuthor = safeStorage.getItem("mt_comment_author") || (currentUser && currentUser.name) || "";
            if (savedAuthor) authorInput.value = savedAuthor;
        }

        const listEl = document.getElementById("modal-comments-list");
        if (listEl) listEl.innerHTML = `<div class="comments-empty">Loading comments...</div>`;

        let comments = null;
        if (typeof SupabaseSync !== "undefined") {
            comments = await SupabaseSync.loadComments(movieId);
        }
        if (Array.isArray(comments)) {
            saveLocalComments(movieId, comments);
        } else {
            comments = getLocalComments(movieId);
        }
        renderCommentsList(comments);
    }

    const commentForm = document.getElementById("modal-comment-form");
    if (commentForm) {
        commentForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            if (!activeMovie) return;

            const rl = SecurityUtils.checkRateLimit("comments", 5, 60000);
            if (!rl.allowed) {
                showToast(`Comment rate limit reached. Wait ${rl.retryAfterSec}s.`);
                return;
            }

            const authorInput = document.getElementById("comment-author-input");
            const textInput = document.getElementById("comment-text-input");
            const submitBtn = document.getElementById("comment-submit-btn");

            const commentText = SecurityUtils.sanitizeText(textInput ? textInput.value : "", 1000, true);
            if (!commentText) return;
            const authorName = SecurityUtils.sanitizeText(authorInput ? authorInput.value : "", 40) || "Guest";
            if (authorName !== "Guest") {
                safeStorage.setItem("mt_comment_author", authorName);
            }

            if (submitBtn) submitBtn.disabled = true;

            let newComment = null;
            if (typeof SupabaseSync !== "undefined") {
                newComment = await SupabaseSync.addComment(activeMovie.id, authorName, commentText, visitorId);
            }
            if (!newComment) {
                newComment = {
                    id: Date.now(),
                    movie_id: activeMovie.id,
                    author_name: authorName,
                    comment_text: commentText,
                    created_at: new Date().toISOString()
                };
            }

            const current = getLocalComments(activeMovie.id);
            const updated = [newComment, ...current.filter(c => c.id !== newComment.id)];
            saveLocalComments(activeMovie.id, updated);
            renderCommentsList(updated);

            if (textInput) textInput.value = "";
            if (submitBtn) submitBtn.disabled = false;
        });
    }

    async function initSiteViews() {
        const viewsValueEl = document.getElementById("site-views-value");
        if (!viewsValueEl) return;

        const alreadyCounted = safeSession.getItem("mt_site_visit_counted") === "1";
        let views = null;

        if (typeof SupabaseSync !== "undefined") {
            views = alreadyCounted
                ? await SupabaseSync.getSiteViews()
                : await SupabaseSync.incrementSiteViews();
        }

        if (typeof views === "number" && !Number.isNaN(views) && views > 0) {
            safeStorage.setItem("mt_site_views_fallback", String(views));
            safeSession.setItem("mt_site_visit_counted", "1");
        } else {
            let localViews = parseInt(safeStorage.getItem("mt_site_views_fallback") || "0", 10);
            if (Number.isNaN(localViews) || localViews < 0) localViews = 0;
            if (!alreadyCounted) {
                localViews += 1;
                safeStorage.setItem("mt_site_views_fallback", String(localViews));
                safeSession.setItem("mt_site_visit_counted", "1");
            }
            views = localViews;
        }

        viewsValueEl.textContent = views.toLocaleString();
    }

    // Expose catalog helpers for the AI Movie Agent
    window.getPortalMovies = () => movies.slice();
    window.openPortalMovieById = (movieId) => {
        const target = movies.find(m => String(m.id) === String(movieId));
        if (target) openMovieDetails(target);
    };

    // -------------------------------------------------------------
    // USER LOGIN REQUEST & APPROVED DIRECT ADMIN CHAT ONLY
    // -------------------------------------------------------------
    const userAccessModal = document.getElementById("user-access-modal");
    const userAccessClose = document.getElementById("user-access-close");
    const uaTabLogin = document.getElementById("ua-tab-login");
    const uaTabRequest = document.getElementById("ua-tab-request");
    const uaLoginForm = document.getElementById("ua-login-form");
    const uaRequestForm = document.getElementById("ua-request-form");
    const uaStatusBanner = document.getElementById("ua-status-banner");

    function showUaStatus(msg, isSuccess = false) {
        if (!uaStatusBanner) return;
        uaStatusBanner.textContent = msg;
        uaStatusBanner.style.display = "block";
        uaStatusBanner.style.background = isSuccess ? "rgba(10,255,235,0.12)" : "rgba(255,68,102,0.14)";
        uaStatusBanner.style.border = isSuccess ? "1px solid rgba(10,255,235,0.4)" : "1px solid rgba(255,68,102,0.4)";
        uaStatusBanner.style.color = isSuccess ? "var(--accent-cyan)" : "#ff8fa3";
    }

    function switchUaTab(mode) {
        if (!uaLoginForm || !uaRequestForm) return;
        const isReq = mode === "request";
        if (uaStatusBanner) uaStatusBanner.style.display = "none";
        uaLoginForm.style.display = isReq ? "none" : "block";
        uaRequestForm.style.display = isReq ? "block" : "none";
        uaTabLogin.style.background = isReq ? "transparent" : "rgba(10,255,235,0.14)";
        uaTabLogin.style.color = isReq ? "var(--text-muted)" : "var(--accent-cyan)";
        uaTabLogin.style.borderColor = isReq ? "transparent" : "rgba(10,255,235,0.35)";
        uaTabRequest.style.background = isReq ? "rgba(10,255,235,0.14)" : "transparent";
        uaTabRequest.style.color = isReq ? "var(--accent-cyan)" : "var(--text-muted)";
        uaTabRequest.style.borderColor = isReq ? "rgba(10,255,235,0.35)" : "transparent";
    }

    function openUserAccessModal(e) {
        if (e) e.preventDefault();
        if (!userAccessModal) return;
        if (mobileDrawer) mobileDrawer.classList.remove("open");
        if (drawerOverlay) drawerOverlay.classList.remove("open");
        switchUaTab("login");
        userAccessModal.style.display = "flex";
    }

    [document.getElementById("btn-user-access-open"), document.getElementById("btn-user-access-open-mobile")].forEach(el => {
        if (el) el.addEventListener("click", openUserAccessModal);
    });
    if (userAccessClose && userAccessModal) {
        userAccessClose.addEventListener("click", () => { userAccessModal.style.display = "none"; });
    }
    if (uaTabLogin) uaTabLogin.addEventListener("click", () => switchUaTab("login"));
    if (uaTabRequest) uaTabRequest.addEventListener("click", () => switchUaTab("request"));

    if (uaRequestForm) {
        uaRequestForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            if (typeof SupabaseSync === "undefined" || typeof SecurityUtils === "undefined") return;
            const fullName = SecurityUtils.sanitizeText(document.getElementById("ua-req-name").value, 80);
            const username = SecurityUtils.sanitizeText(document.getElementById("ua-req-username").value, 40).replace(/\s+/g, "").toLowerCase();
            const email = SecurityUtils.sanitizeText(document.getElementById("ua-req-email").value, 120);
            const password = document.getElementById("ua-req-pw").value;
            const note = SecurityUtils.sanitizeText(document.getElementById("ua-req-note").value, 200);
            const btn = document.getElementById("ua-req-btn");

            if (!username || username.length < 3) {
                showUaStatus("Username must be at least 3 characters.");
                return;
            }
            btn.disabled = true;
            btn.textContent = "Sending Request...";
            try {
                const { salt, hash } = await SecurityUtils.hashPassword(password);
                await SupabaseSync.submitUserAccessRequest({
                    username,
                    fullName,
                    email,
                    passwordHash: hash,
                    passwordSalt: salt,
                    note
                });
                showUaStatus("Login request sent to Admin! You can log in for Direct Admin Chat once accepted.", true);
                uaRequestForm.reset();
            } catch (err) {
                showUaStatus(err && err.message ? err.message : "Failed to submit login request.");
            } finally {
                btn.disabled = false;
                btn.textContent = "Send Login Request to Admin";
            }
        });
    }

    // Direct Admin Chat Modal (Approved Users ONLY)
    const userChatModal = document.getElementById("user-direct-chat-modal");
    const userChatClose = document.getElementById("user-chat-close");
    const userChatMessages = document.getElementById("user-chat-messages");
    const userChatForm = document.getElementById("user-chat-form");
    const userChatInput = document.getElementById("user-chat-input");
    let userChatTimer = null;

    async function refreshUserDirectChat() {
        if (!userChatMessages || !currentUser || currentUser.role !== "user" || currentUser.status !== "approved") return;
        if (typeof SupabaseSync === "undefined") return;
        const rows = await SupabaseSync.loadDirectMessages(currentUser.username);
        if (!rows.length) {
            userChatMessages.innerHTML = '<div style="text-align:center; color:var(--text-muted); font-size:0.84rem; margin:auto;">No messages yet. Say hello to the Admin!</div>';
            return;
        }
        userChatMessages.innerHTML = rows.map(m => {
            const isMine = m.sender_role === "user";
            const align = isMine ? "flex-end" : "flex-start";
            const bg = isMine ? "rgba(10,255,235,0.16)" : "rgba(255,255,255,0.08)";
            const border = isMine ? "rgba(10,255,235,0.38)" : "rgba(255,255,255,0.14)";
            const label = isMine ? "You" : "Admin";
            const safeText = typeof SecurityUtils !== "undefined" ? SecurityUtils.escapeHTML(m.message_text) : m.message_text;
            return `<div style="align-self:${align}; max-width:82%; padding:9px 12px; border-radius:10px; background:${bg}; border:1px solid ${border};">
                <div style="font-size:0.7rem; color:var(--accent-cyan); font-weight:700; margin-bottom:3px;">${label}</div>
                <div style="font-size:0.86rem; color:#fff; word-break:break-word;">${safeText}</div>
            </div>`;
        }).join("");
        userChatMessages.scrollTop = userChatMessages.scrollHeight;
    }

    function openUserDirectChat(e) {
        if (e) e.preventDefault();
        if (!currentUser || currentUser.role !== "user" || currentUser.status !== "approved") {
            openUserAccessModal();
            return;
        }
        if (!userChatModal) return;
        if (mobileDrawer) mobileDrawer.classList.remove("open");
        if (drawerOverlay) drawerOverlay.classList.remove("open");
        userChatModal.style.display = "flex";
        refreshUserDirectChat();
        if (userChatTimer) clearInterval(userChatTimer);
        userChatTimer = setInterval(refreshUserDirectChat, 5000);
    }

    [
        document.getElementById("btn-user-chat-open"),
        document.getElementById("btn-user-chat-open-mobile"),
        document.getElementById("dropdown-btn-admin-chat")
    ].forEach(el => {
        if (el) el.addEventListener("click", openUserDirectChat);
    });

    if (userChatClose && userChatModal) {
        userChatClose.addEventListener("click", () => {
            userChatModal.style.display = "none";
            if (userChatTimer) { clearInterval(userChatTimer); userChatTimer = null; }
        });
    }

    if (userChatForm) {
        userChatForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            if (!currentUser || currentUser.role !== "user" || currentUser.status !== "approved") return;
            const text = (userChatInput.value || "").trim();
            if (!text) return;
            userChatInput.value = "";
            try {
                await SupabaseSync.sendDirectMessage({
                    userUsername: currentUser.username,
                    senderRole: "user",
                    senderName: currentUser.name || currentUser.username,
                    messageText: text
                });
                await refreshUserDirectChat();
            } catch (err) {
                alert("Could not send message. Please try again.");
            }
        });
    }

    if (uaLoginForm) {
        uaLoginForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            if (typeof SupabaseSync === "undefined" || typeof SecurityUtils === "undefined") return;
            const identifier = SecurityUtils.sanitizeText(document.getElementById("ua-login-id").value, 120);
            const password = document.getElementById("ua-login-pw").value;
            const btn = document.getElementById("ua-login-btn");

            btn.disabled = true;
            btn.textContent = "Checking Approval...";
            try {
                const req = await SupabaseSync.getUserAccessRequest(identifier);
                if (!req) {
                    showUaStatus("No account found. Please submit a Request Access form first for Admin approval.");
                    return;
                }
                if (req.status === "pending") {
                    showUaStatus("Your login request is still pending. Please wait for the Admin to accept your request.");
                    return;
                }
                if (req.status === "rejected") {
                    showUaStatus("Your login request was rejected by the Admin.");
                    return;
                }
                const valid = await SecurityUtils.verifyPassword(password, req.password_salt, req.password_hash);
                if (!valid) {
                    showUaStatus("Invalid username/email or password.");
                    return;
                }

                // Approved user gets ONLY Direct Admin Chat (never upload or management!)
                currentUser = {
                    name: req.full_name || req.username,
                    username: req.username,
                    email: req.email,
                    status: "approved",
                    role: "user"
                };
                safeSession.setItem("current_user", JSON.stringify(currentUser));
                updateAuthUI();
                userAccessModal.style.display = "none";
                openUserDirectChat();
            } catch (err) {
                showUaStatus("Unable to verify login right now.");
            } finally {
                btn.disabled = false;
                btn.textContent = "Log In (Approved Users)";
            }
        });
    }

    const uaGoogleBtn = document.getElementById("ua-google-btn");
    if (uaGoogleBtn) {
        uaGoogleBtn.addEventListener("click", async () => {
            if (typeof SupabaseSync === "undefined") return;
            uaGoogleBtn.disabled = true;
            try {
                await SupabaseSync.signInWithGoogle(window.location.origin + window.location.pathname);
            } catch (err) {
                showUaStatus(err && err.message ? err.message : "Google sign-in failed.");
                uaGoogleBtn.disabled = false;
            }
        });
    }

    // Sync Google OAuth session on index.html load (non-admin emails get User + Chat + Profile ONLY)
    (async function syncSupabaseOAuthOnHome() {
        if (typeof SupabaseSync === "undefined" || typeof SupabaseSync.getAdminSession !== "function") return;
        try {
            const sess = await SupabaseSync.getAdminSession();
            if (sess && sess.authenticated && sess.user) {
                const email = sess.user.email || "";
                const uname = email.includes("@") ? email.split("@")[0] : (sess.user.id || "user");
                const dname = (sess.user.user_metadata && (sess.user.user_metadata.full_name || sess.user.user_metadata.name)) || uname;
                currentUser = {
                    id: sess.user.id,
                    name: dname,
                    username: uname,
                    email: email,
                    status: "approved",
                    role: sess.isAdmin ? "admin" : "user"
                };
                safeSession.setItem("current_user", JSON.stringify(currentUser));
                updateAuthUI();
            }
        } catch (_) {}
    })();

    // Render initial catalog after all helpers/state are initialized
    renderCatalog();

    // Initialize site views & reactions, and load Supabase catalog
    initSiteViews();
    loadAllReactions();
    loadFromSupabase().then(loaded => {
        if (!loaded) loadFromGitHub();
    });
});

