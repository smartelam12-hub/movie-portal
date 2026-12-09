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

        // Initialize Users DB (Seed main admin ElamparithiS)
        const storedUsers = safeStorage.getItem("users_db");
        if (storedUsers) {
            try {
                users = JSON.parse(storedUsers) || [];
            } catch (e) {
                console.error("Failed to parse users_db:", e);
                users = [];
            }
            
            // Ensure main admin ElamparithiS always exists with correct credentials
            let adminUser = users.find(u => u.username === "ElamparithiS");
            if (!adminUser) {
                adminUser = {
                    name: "Elamparithi S",
                    username: "ElamparithiS",
                    password: "Elampreethi0515@",
                    email: "smartelam12@gmail.com",
                    status: "approved",
                    role: "admin",
                    membership: "Premium",
                    country: "India",
                    preferredLanguage: "Tamil",
                    genres: "Action, Thriller, Drama",
                    bio: "Cinema enthusiast and the main admin of Movie Time. Curating the best releases for you.",
                    joinDate: "2026-01-01T00:00:00.000Z"
                };
                users.push(adminUser);
                safeStorage.setItem("users_db", JSON.stringify(users));
            } else {
                // Keep admin credentials and email correct/restored
                let updated = false;
                if (adminUser.email !== "smartelam12@gmail.com") {
                    adminUser.email = "smartelam12@gmail.com";
                    updated = true;
                }
                if (adminUser.password !== "Elampreethi0515@") {
                    adminUser.password = "Elampreethi0515@";
                    updated = true;
                }
                if (adminUser.status !== "approved") {
                    adminUser.status = "approved";
                    updated = true;
                }
                if (adminUser.role !== "admin") {
                    adminUser.role = "admin";
                    updated = true;
                }
                if (updated) {
                    safeStorage.setItem("users_db", JSON.stringify(users));
                }
            }
        } else {
            users = [
                {
                    name: "Elamparithi S",
                    username: "ElamparithiS",
                    password: "Elampreethi0515@",
                    email: "smartelam12@gmail.com",
                    status: "approved",
                    role: "admin"
                }
            ];
            safeStorage.setItem("users_db", JSON.stringify(users));
        }

        // Restore logged in user session safely
        const sessionUser = safeSession.getItem("current_user") || safeStorage.getItem("current_user");
        if (sessionUser) {
            try {
                currentUser = JSON.parse(sessionUser);
            } catch (e) {
                console.error("Failed to parse current_user session:", e);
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

    function openInMxPlayer({ url, title, year, poster }) {
        if (!url) return;
        const payload = {
            url: String(url),
            title: title ? String(title) : "",
            year: year ? String(year) : "",
            poster: poster ? String(poster) : ""
        };
        const writePayload = (data) => {
            const json = JSON.stringify(data);
            try { sessionStorage.setItem("mxPlayerPayload", json); } catch (_) {}
            try { localStorage.setItem("mxPlayerPayload", json); } catch (_) {}
        };
        try {
            writePayload(payload);
        } catch (_) {
            writePayload({ ...payload, poster: "" });
        }
        window.location.href = "mx-player.html";
    }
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

            // Category Match (Movies vs Web Series vs MX Player vs Prime Video)
            const cat = (movie.category || "movie").toLowerCase();
            const isSeriesItem = cat === "series";
            const matchesCategory = activeCategory === "all" ||
                (activeCategory === "series" && isSeriesItem) ||
                (activeCategory === "mxplayer" && cat === "mxplayer") ||
                (activeCategory === "primevideo" && cat === "primevideo") ||
                (activeCategory === "movies" && cat !== "series" && cat !== "mxplayer" && cat !== "primevideo");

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

        // Render Cards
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

            // Use poster if available, else show a gradient placeholder
            const posterHtml = (movie.poster && movie.poster.trim())
                ? `<img src="${movie.poster}" alt="${movie.title}" loading="lazy" style="width:100%;height:100%;object-fit:cover;display:block;">`
                : `<div style="width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;background:linear-gradient(135deg,#0d1b2a,#1a2a3a);color:var(--text-muted);"><i class="fa-solid fa-film" style="font-size:2.5rem;margin-bottom:8px;"></i><span style="font-size:0.7rem;">${movie.title}</span></div>`;

            card.innerHTML = `
                <div class="movie-poster-box">
                    ${posterHtml}
                    <div class="card-badges">
                        <span class="card-badge ${badgeClass}">${isLive ? '<span class="live-pulse-dot"></span> LIVE' : movie.type}</span>
                    </div>
                    ${hasPlayableStream ? `<div class="poster-stream-cta"><i class="fa-solid ${isLive ? 'fa-tower-broadcast' : 'fa-circle-play'}"></i> ${isLive ? 'Watch Live Stream' : 'Watch Stream'}</div>` : ''}
                    <div class="movie-card-overlay">
                        <span class="overlay-rating"><i class="fa-solid fa-star"></i> ${movie.rating}</span>
                        <div class="overlay-genres">${movie.genre}</div>
                        <p class="overlay-synopsis">${movie.description}</p>
                        <button class="overlay-details-btn"><i class="fa-solid ${hasPlayableStream ? 'fa-play' : 'fa-circle-info'}"></i> ${hasPlayableStream ? (isLive ? 'Watch Live' : 'Play Stream') : 'More Details'}</button>
                    </div>
                </div>
                <div class="movie-card-info">
                    <h3 class="movie-card-title">${movie.title} (${movie.year})</h3>
                    <div class="movie-card-meta">
                        <span class="card-meta-lang">${movie.languages.join(" + ")}</span>
                        <span>${isLive ? 'LIVE STREAM' : ((movie.downloads && movie.downloads[0]) ? movie.downloads[0].resolution : (movie.episodes && movie.episodes.length ? movie.episodes.length + ' Episodes' : 'HD'))}</span>
                    </div>
                </div>
            `;

            // Open Detail Modal & auto-play stream when poster/card is clicked
            card.addEventListener("click", () => openMovieDetails(movie, { autoPlayStream: true }));

            movieGrid.appendChild(card);
        });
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
            // 3. Fall back to magnet
            if (!streamSrc && movie.downloads && movie.downloads.length > 0) {
                const magnetRow = movie.downloads.find(dl => dl.link && dl.link.trim().startsWith("magnet:"));
                if (magnetRow) {
                    streamSrc = magnetRow.link.trim();
                    streamLabel = `Torrent Movie Stream (${magnetRow.resolution || "HD"})`;
                    isMagnet = "true";
                }
            }

            playerStartOverlay.dataset.isMagnet = isMagnet;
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
        const cat = (movie.category || "movie").toLowerCase();
        if (cat === "mxplayer") {
            catBadge.style.cssText = "background: rgba(0, 136, 255, 0.16); border: 1px solid #00aaff; color: #5cc8ff;";
            catBadge.innerHTML = `<i class="fa-solid fa-circle-play"></i> MX Player`;
        } else if (cat === "primevideo") {
            catBadge.style.cssText = "background: rgba(0, 168, 225, 0.16); border: 1px solid #00a8e1; color: #38c6ff;";
            catBadge.innerHTML = `<i class="fa-brands fa-amazon"></i> Prime Video`;
        } else {
            catBadge.style.cssText = isSeries ? "background: rgba(255, 179, 0, 0.15); border: 1px solid #ffb300; color: #ffb300;" : "background: rgba(0, 240, 255, 0.1); border: 1px solid var(--accent-cyan); color: var(--accent-cyan);";
            catBadge.innerHTML = isSeries ? `<i class="fa-solid fa-rectangle-list"></i> Series` : `<i class="fa-solid fa-film"></i> Movie`;
        }
        badgeContainer.appendChild(catBadge);

        // Render download rows / Series Episodes
        const dlList = document.getElementById("modal-downloads-list");
        const seriesSelector = document.getElementById("modal-series-selector");
        dlList.innerHTML = "";

        const hasEpisodes = isSeries || ((cat === "mxplayer" || cat === "primevideo") && Array.isArray(movie.episodes) && movie.episodes.length > 0);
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

                    const epPlayUrl = ep.streamUrl || (ep.downloads && ep.downloads[0] && (ep.downloads[0].directLink || ep.downloads[0].link)) || movie.stream_url || movie.streamUrl || "";
                    const epTitle = `${movie.title} - S${ep.season}E${ep.episode}${ep.title ? ': ' + ep.title : ''}`;

                    div.innerHTML = `
                        <div>
                            <strong style="color: #fff; font-size: 0.85rem;">S${ep.season} • Ep ${ep.episode}: ${ep.title || 'Episode ' + ep.episode}</strong>
                        </div>
                        <div style="display: flex; align-items: center; gap: 10px;">
                            ${epPlayUrl ? `<a href="mx-player.html" class="ep-play-server-btn" style="padding: 5px 11px; border-radius: 6px; background: linear-gradient(135deg, #00f0ff, #0088ff); color: #04101c; font-size: 0.74rem; font-weight: 700; text-decoration: none; display: inline-flex; align-items: center; gap: 5px;"><i class="fa-solid fa-play"></i> Play on Server</a>` : ""}
                            <span style="font-size: 0.72rem; color: var(--text-muted);">
                                <i class="fa-solid fa-cloud-arrow-down" style="color: var(--accent-cyan);"></i> Links
                            </span>
                        </div>
                    `;

                    const playServerLink = div.querySelector(".ep-play-server-btn");
                    if (playServerLink) {
                        playServerLink.addEventListener("click", (ev) => {
                            ev.preventDefault();
                            ev.stopPropagation();
                            openInMxPlayer({
                                url: epPlayUrl,
                                title: epTitle,
                                year: movie.year || "",
                                poster: movie.poster || ""
                            });
                        });
                    }
                    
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
                    const epUrl = ep.streamUrl || movie.stream_url || movie.streamUrl || "";
                    if (epUrl) {
                        const epTitle = `${movie.title} - S${ep.season}E${ep.episode}${ep.title ? ': ' + ep.title : ''}`;
                        dlList.innerHTML = `
                            <tr>
                                <td><strong>Auto / HD</strong></td>
                                <td><span class="type-pill">${cat === "primevideo" ? "Prime Video" : (cat === "mxplayer" ? "MX Player" : "Stream")}</span></td>
                                <td><span class="type-pill">${(movie.languages || []).join(" + ") || "—"}</span></td>
                                <td><strong>Online</strong></td>
                                <td><a href="mx-player.html" class="direct-dl-btn mx-server-play-btn" style="text-decoration: none; background: linear-gradient(135deg, #00f0ff, #0088ff); color: #04101c; padding: 6px 14px; border-radius: 6px; font-size: 0.78rem; font-weight: 700; display: inline-flex; align-items: center; gap: 6px;"><i class="fa-solid fa-play"></i> Play on Server</a></td>
                            </tr>
                        `;
                        const playBtn = dlList.querySelector(".mx-server-play-btn");
                        if (playBtn) {
                            playBtn.addEventListener("click", (ev) => {
                                ev.preventDefault();
                                openInMxPlayer({
                                    url: epUrl,
                                    title: epTitle,
                                    year: movie.year || "",
                                    poster: movie.poster || ""
                                });
                            });
                        }
                    } else {
                        dlList.innerHTML = `<tr><td colspan="5" style="text-align:center;">No downloads available for this episode.</td></tr>`;
                    }
                } else {
                    downloads.forEach(dl => {
                        const tr = document.createElement("tr");
                        const hasMagnet = dl.link && dl.link.trim();
                        const hasDirect = dl.directLink && dl.directLink.trim();
                        tr.innerHTML = `
                            <td><strong>${dl.resolution}</strong></td>
                            <td><span class="type-pill">${dl.codec}</span></td>
                            <td><span class="type-pill">${dl.audio || movie.languages.join(" + ")}</span></td>
                            <td><strong>${dl.size}</strong></td>
                            <td style="white-space: nowrap;">
                                ${hasMagnet ? `<button class="dl-btn" data-link="${dl.link}" style="margin-right: 6px;"><i class="fa-solid fa-magnet"></i> Magnet</button>` : ""}
                                ${hasDirect ? `<button class="direct-dl-btn" data-link="${dl.directLink}" style="background: rgba(10,255,235,0.12); color: var(--accent-cyan); border: 1px solid rgba(10,255,235,0.3); padding: 5px 12px; border-radius: 6px; font-size: 0.78rem; font-weight: 700; cursor: pointer; transition: background 0.2s;"><i class="fa-solid fa-download"></i> Direct</button>` : ""}
                                ${hasMagnet ? `<button class="copy-btn" data-link="${dl.link}" style="margin-left: 4px;"><i class="fa-solid fa-link"></i></button>` : ""}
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
                
                // 0. Check direct episode streamUrl (MX Player / Prime Video / HLS / MP4)
                if (ep.streamUrl && ep.streamUrl.trim().startsWith("http")) {
                    epStreamSrc = normalizeStreamUrl(ep.streamUrl.trim());
                    epStreamLabel = `S${ep.season}E${ep.episode} • Stream Server`;
                    const ytId = getYouTubeId(epStreamSrc);
                    if (ytId) {
                        epIsYouTube = "true";
                        epYoutubeId = ytId;
                    }
                }

                // 1. Check direct link
                const resOrder = ["2160p", "4k", "1080p", "720p", "480p", "360p"];
                let best = null;
                let bestScore = 999;
                const downloads = ep.downloads || [];
                if (!epStreamSrc) downloads.forEach(dl => {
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
                } else {
                    // Fallback to magnet
                    const magnetRow = downloads.find(dl => dl.link && dl.link.trim().startsWith("magnet:"));
                    if (magnetRow) {
                        epStreamSrc = magnetRow.link.trim();
                        epStreamLabel = `Torrent Episode Stream (${magnetRow.resolution || "HD"})`;
                        epIsMagnet = "true";
                    }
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
                const directStream = movie.stream_url || movie.streamUrl || "";
                if (directStream) {
                    dlList.innerHTML = `
                        <tr>
                            <td><strong>Auto / HD</strong></td>
                            <td><span class="type-pill">${cat === "primevideo" ? "Prime Video" : (cat === "mxplayer" ? "MX Player" : "Stream")}</span></td>
                            <td><span class="type-pill">${(movie.languages || []).join(" + ") || "—"}</span></td>
                            <td><strong>Online</strong></td>
                            <td><a href="mx-player.html" class="direct-dl-btn mx-server-play-btn" style="text-decoration: none; background: linear-gradient(135deg, #00f0ff, #0088ff); color: #04101c; padding: 6px 14px; border-radius: 6px; font-size: 0.78rem; font-weight: 700; display: inline-flex; align-items: center; gap: 6px;"><i class="fa-solid fa-play"></i> Play on Server</a></td>
                        </tr>
                    `;
                    const playBtn = dlList.querySelector(".mx-server-play-btn");
                    if (playBtn) {
                        playBtn.addEventListener("click", (ev) => {
                            ev.preventDefault();
                            openInMxPlayer({
                                url: directStream,
                                title: movie.title || "",
                                year: movie.year || "",
                                poster: movie.poster || ""
                            });
                        });
                    }
                } else {
                    dlList.innerHTML = `<tr><td colspan="5" style="text-align:center;">No downloads available for this release.</td></tr>`;
                }
            } else {
                downloads.forEach(dl => {
                    const tr = document.createElement("tr");
                    const hasMagnet = dl.link && dl.link.trim();
                    const hasDirect = dl.directLink && dl.directLink.trim();
                    tr.innerHTML = `
                        <td><strong>${dl.resolution}</strong></td>
                        <td><span class="type-pill">${dl.codec}</span></td>
                        <td><span class="type-pill">${dl.audio || movie.audio || "—"}</span></td>
                        <td><strong>${dl.size}</strong></td>
                        <td style="white-space: nowrap;">
                            ${hasMagnet ? `<button class="dl-btn" data-link="${dl.link}" style="margin-right: 6px;"><i class="fa-solid fa-magnet"></i> Magnet</button>` : ""}
                            ${hasDirect ? `<button class="direct-dl-btn" data-link="${dl.directLink}" style="background: rgba(10,255,235,0.12); color: var(--accent-cyan); border: 1px solid rgba(10,255,235,0.3); padding: 5px 12px; border-radius: 6px; font-size: 0.78rem; font-weight: 700; cursor: pointer; transition: background 0.2s;"><i class="fa-solid fa-download"></i> Direct</button>` : ""}
                            ${hasMagnet ? `<button class="copy-btn" data-link="${dl.link}" style="margin-left: 4px;"><i class="fa-solid fa-link"></i></button>` : ""}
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

    // Handle clicks inside download table (Magnet / Copy)
    document.getElementById("modal-downloads-list").addEventListener("click", (e) => {
        const target = e.target;
        
        // Magnet Button Simulation
        if (target.classList.contains("dl-btn") || target.closest(".dl-btn")) {
            const btn = target.classList.contains("dl-btn") ? target : target.closest(".dl-btn");
            const originalText = btn.innerHTML;
            btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Downloading...`;
            btn.disabled = true;

            if (activeMovie) {
                let dlHistory = [];
                try { dlHistory = JSON.parse(safeStorage.getItem("downloads_history") || "[]"); } catch(e){}
                if (!dlHistory.some(d => d.id === activeMovie.id)) {
                    dlHistory.push({ id: activeMovie.id, title: activeMovie.title, year: activeMovie.year, poster: activeMovie.poster, timestamp: new Date().toISOString() });
                    safeStorage.setItem("downloads_history", JSON.stringify(dlHistory));
                }
            }

            setTimeout(() => {
                btn.innerHTML = `<i class="fa-solid fa-circle-check"></i> Torrent Added`;
                btn.style.background = "var(--accent-cyan)";
                btn.style.boxShadow = "0 0 10px var(--accent-cyan-glow)";
                
                // Copy magnet link anyway to clipboard
                const link = btn.getAttribute("data-link");
                navigator.clipboard.writeText(link);
                
                // Show notification toast
                showToast("Torrent added! Magnet link copied to clipboard.");
                
                setTimeout(() => {
                    btn.innerHTML = originalText;
                    btn.style.background = "var(--accent-green)";
                    btn.style.boxShadow = "none";
                    btn.disabled = false;
                }, 3000);
            }, 1200);
        }

        // Copy button Link
        if (target.classList.contains("copy-btn") || target.closest(".copy-btn")) {
            const btn = target.classList.contains("copy-btn") ? target : target.closest(".copy-btn");
            const link = btn.getAttribute("data-link");
            
            navigator.clipboard.writeText(link).then(() => {
                showToast("Magnet link copied to clipboard!");
            });
        }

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

        if (!isMagnet && streamSrc && /^https?:\/\//i.test(streamSrc)) {
            openInMxPlayer({
                url: streamSrc,
                title: playerStartOverlay.dataset.mxTitle || (activeMovie && activeMovie.title) || "",
                year: playerStartOverlay.dataset.mxYear || (activeMovie && activeMovie.year) || "",
                poster: playerStartOverlay._mxPoster || (activeMovie && activeMovie.poster) || ""
            });
            return;
        }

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
            const isRestrictedOtt = /mxplayer\.in|primevideo\.com|amazon\.[^/]+\/gp\/video|netflix\.com|hotstar\.com|jiocinema\.com|zee5\.com|sonyliv\.com/i.test(streamSrc);
            if (isRestrictedOtt) {
                playerSpinner.style.display = "none";
                if (onlineIframe) onlineIframe.style.display = "none";
                const platformLabel = /primevideo|amazon/i.test(streamSrc) ? "Prime Video" : (/mxplayer/i.test(streamSrc) ? "MX Player" : "Official Platform");
                showToast(`Opening ${platformLabel} in a new tab (platform blocks iframe embedding).`);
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
    signupForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const name = document.getElementById("signup-name").value.trim();
        const username = document.getElementById("signup-username").value.trim();
        const email = document.getElementById("signup-email").value.trim();
        const password = document.getElementById("signup-password").value.trim();
        const captchaInput = document.getElementById("signup-captcha-input").value.trim().toUpperCase();
        
        if (password.length < 6) {
            alert("Password must be at least 6 characters.");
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

        // Create Member Object
        const newMember = {
            name,
            username,
            password,
            email,
            status: "pending",
            role: "member"
        };

        users.push(newMember);
        safeStorage.setItem("users_db", JSON.stringify(users));

        // Sync registration to GDrive
        if (window.GDriveSync && GDriveSync.isAuthorized) {
            GDriveSync.uploadFile("users_db.json", JSON.stringify(users)).catch(console.error);
        }

        signupForm.reset();
        alert("Registration successful! Your account is pending approval by the admin. You can log in once approved.");
        
        // Switch back to Sign In tab
        authTabs[0].click();
    });

    // Sign In Submission
    signinForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const username = document.getElementById("signin-username").value.trim();
        const password = document.getElementById("signin-password").value.trim();

        // Verify Captcha
        const captchaInputEl = document.getElementById("signin-captcha-input") || document.getElementById("signup-captcha-input");
        const captchaInput = captchaInputEl ? captchaInputEl.value.trim().toUpperCase() : "";
        if (captchaInput !== currentCaptcha) {
            alert("Invalid security captcha code. Please try again.");
            generateCaptcha();
            return;
        }

        // Check Credentials
        const user = users.find(u => u.username.toLowerCase() === username.toLowerCase());
        if (!user || user.password !== password) {
            alert("Invalid username or password.");
            generateCaptcha(); // refresh captcha on failed attempt
            return;
        }

        if (user.status !== "approved") {
            alert("Your account is pending approval by the admin. Please try again later.");
            return;
        }

        // Login Success
        currentUser = user;
        safeSession.setItem("current_user", JSON.stringify(user));
        safeStorage.setItem("current_user", JSON.stringify(user));
        
        if (signinForm) signinForm.reset();
        if (authModal) authModal.classList.remove("show");
        document.body.style.overflow = "auto";
        
        updateAuthUI();
        renderCatalog();
        alert(`Welcome back, ${user.name}!`);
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
        safeStorage.removeItem("current_user");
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

        if (currentUser) {
            const username = currentUser.username;
            const isAdmin = currentUser.role === "admin";
            
            // Desktop Navbar
            btnNavSignin.style.display = "none";
            if (btnNavSignup) btnNavSignup.style.display = "none";
            userMenuContainer.style.display = "inline-block";
            userDisplayName.textContent = currentUser.name || username;
            
            // Mobile Drawer
            btnNavSigninMobile.style.display = "none";
            if (btnNavSignupMobile) btnNavSignupMobile.style.display = "none";
            mobileUserInfo.style.display = "block";
            mobileUserDisplayName.textContent = currentUser.name || username;
            
            // Upload button privileges (Admin ONLY!)
            if (isAdmin) {
                if (btnUploadToggle) btnUploadToggle.style.display = "inline-block";
                if (btnUploadToggleMobile) btnUploadToggleMobile.style.display = "block";
            } else {
                if (btnUploadToggle) btnUploadToggle.style.display = "none";
                if (btnUploadToggleMobile) btnUploadToggleMobile.style.display = "none";
            }
            
            // Management panel trigger (only for ElamparithiS admin to manage, or members to open upload)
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
            btnNavSignin.style.display = "inline-block";
            if (btnNavSignup) btnNavSignup.style.display = "inline-block";
            userMenuContainer.style.display = "none";
            
            btnNavSigninMobile.style.display = "block";
            if (btnNavSignupMobile) btnNavSignupMobile.style.display = "block";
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
    // INITIAL PAGE LOAD RENDERING
    // -------------------------------------------------------------
    renderCatalog();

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
    // SUPABASE CLOUD SYNC — auto-load & realtime for ALL visitors
    // -------------------------------------------------------------
    async function loadFromSupabase() {
        if (typeof SupabaseSync === "undefined") return false;
        try {
            const sbMovies = await SupabaseSync.loadMovies();
            if (sbMovies && sbMovies.length > 0) {
                safeStorage.setItem("movies_db", JSON.stringify(sbMovies));
                movies.length = 0;
                movies.push(...sbMovies);
                renderCatalog();
                console.log("[Supabase] Catalog loaded — " + sbMovies.length + " releases.");
                return true;
            }
        } catch (e) {
            console.warn("[Supabase] Could not load catalog:", e.message);
        }
        return false;
    }

    function subscribeSupabaseRealtime() {
        if (typeof SupabaseSync === "undefined") return;
        const sb = SupabaseSync.getClient();
        if (!sb) return;
        try {
            sb.channel("public:movies")
                .on("postgres_changes", { event: "*", schema: "public", table: "movies" }, () => {
                    loadFromSupabase();
                })
                .subscribe();
        } catch (e) {
            console.warn("[Supabase] Realtime subscription skipped:", e.message);
        }
    }

    // Expose catalog helpers for the AI Movie Agent
    window.getPortalMovies = () => movies.slice();
    window.openPortalMovieById = (movieId) => {
        const target = movies.find(m => String(m.id) === String(movieId));
        if (target) openMovieDetails(target);
    };

    // Run Supabase load first, fall back to GitHubSync if Supabase has no rows yet
    loadFromSupabase().then(loaded => {
        subscribeSupabaseRealtime();
        if (!loaded) loadFromGitHub();
    });
});

