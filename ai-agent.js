/**
 * Movie Time AI Agent — Floating Bottom-Right Assistant
 * Answers visitor questions with Movie Name, Year, Available Languages, and OTT Platform.
 */
document.addEventListener("DOMContentLoaded", () => {
    const TELEGRAM_URL = "https://t.me/+UhYwGzbl-mg1MzA1";

    const toggleBtn = document.getElementById("ai-agent-toggle");
    const panel = document.getElementById("ai-agent-panel");
    const closeBtn = document.getElementById("ai-agent-close");
    const messagesBox = document.getElementById("ai-agent-messages");
    const form = document.getElementById("ai-agent-form");
    const input = document.getElementById("ai-agent-input");
    const chips = document.querySelectorAll(".ai-agent-chips .ai-chip");

    if (!toggleBtn || !panel || !messagesBox || !form || !input) return;

    let greeted = false;

    function escapeHtml(str) {
        return String(str || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function getCatalogMovies() {
        if (typeof window.getPortalMovies === "function") {
            return window.getPortalMovies();
        }
        try {
            return JSON.parse(localStorage.getItem("movies_db") || "[]");
        } catch {
            return [];
        }
    }

    function detectOttPlatform(movie) {
        const cat = (movie.category || "").toLowerCase();
        const url = ((movie.stream_url || movie.streamUrl || "") + " " + (movie.trailer || "")).toLowerCase();

        if (cat === "primevideo" || url.includes("primevideo.com") || url.includes("amazon.")) {
            return "Amazon Prime Video";
        }
        if (cat === "mxplayer" || url.includes("mxplayer.in")) {
            return "MX Player";
        }
        if (url.includes("netflix.com")) return "Netflix";
        if (url.includes("hotstar.com")) return "Disney+ Hotstar";
        if (url.includes("jiocinema.com")) return "JioCinema";
        if (url.includes("zee5.com")) return "ZEE5";
        if (url.includes("sonyliv.com")) return "SonyLIV";
        if (url.includes("youtube.com") || url.includes("youtu.be")) return "YouTube / Movie Time";
        return "Movie Time Portal";
    }

    function formatLanguages(movie) {
        if (Array.isArray(movie.languages) && movie.languages.length > 0) {
            return movie.languages.join(", ");
        }
        if (typeof movie.languages === "string" && movie.languages.trim()) {
            return movie.languages.trim();
        }
        return "Multi-Language / Check Details";
    }

    function appendMessage(htmlContent, sender = "bot") {
        const div = document.createElement("div");
        div.className = `ai-msg ${sender}`;
        div.innerHTML = htmlContent;
        messagesBox.appendChild(div);
        messagesBox.scrollTop = messagesBox.scrollHeight;
        return div;
    }

    function cleanQuery(raw) {
        return raw
            .toLowerCase()
            .replace(/\b(tell me about|where can i watch|find|search|movie|movies|details|info|about|available|language|languages|ott|platform|please|in|on|the|for|is)\b/g, " ")
            .replace(/[?!.,]+/g, " ")
            .replace(/\s+/g, " ")
            .trim();
    }

    function searchCatalog(rawQuery) {
        const catalog = getCatalogMovies();
        const qLower = rawQuery.toLowerCase().trim();
        const cleaned = cleanQuery(rawQuery);

        if (qLower.includes("latest") || qLower.includes("new")) {
            return [...catalog]
                .sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0))
                .slice(0, 4);
        }

        const needle = cleaned || qLower;
        return catalog.filter(m => {
            const title = (m.title || "").toLowerCase();
            const year = String(m.year || "");
            const genre = (m.genre || "").toLowerCase();
            const langs = formatLanguages(m).toLowerCase();
            const ott = detectOttPlatform(m).toLowerCase();
            const cat = (m.category || "").toLowerCase();

            return title.includes(needle) ||
                year === needle ||
                genre.includes(needle) ||
                langs.includes(needle) ||
                ott.includes(needle) ||
                cat.includes(needle);
        }).slice(0, 4);
    }

    async function fetchExternalMovieInfo(query) {
        const cleaned = cleanQuery(query) || query.trim();
        if (!cleaned) return [];
        try {
            const resp = await fetch(`https://itunes.apple.com/search?media=movie&limit=3&term=${encodeURIComponent(cleaned)}`);
            if (!resp.ok) return [];
            const data = await resp.json();
            return (data.results || []).map(item => ({
                title: item.trackName || item.collectionName || cleaned,
                year: item.releaseDate ? item.releaseDate.slice(0, 4) : "—",
                genre: item.primaryGenreName || "Movie",
                language: item.country === "IND" ? "Hindi / Regional (India)" : "English / International",
                ott: "Check Prime Video / MX Player / Official OTT"
            }));
        } catch {
            return [];
        }
    }

    function renderCatalogCards(matches) {
        const cardsHtml = matches.map(m => {
            const ott = detectOttPlatform(m);
            const langs = formatLanguages(m);
            return `
                <div class="ai-movie-card">
                    <div class="ai-movie-card-title">${escapeHtml(m.title)} (${escapeHtml(m.year || "—")})</div>
                    <div class="ai-movie-card-meta">
                        <strong>Name:</strong> ${escapeHtml(m.title)}<br>
                        <strong>Year:</strong> ${escapeHtml(m.year || "—")}<br>
                        <strong>Available Languages:</strong> ${escapeHtml(langs)}<br>
                        <strong>OTT Platform:</strong> ${escapeHtml(ott)}
                    </div>
                    <button type="button" class="ai-movie-open-btn" data-movie-id="${escapeHtml(m.id)}">
                        <i class="fa-solid fa-play"></i> View / Watch Now
                    </button>
                </div>
            `;
        }).join("");

        const msgEl = appendMessage(
            `Here is what I found in our catalog:${cardsHtml}`,
            "bot"
        );

        msgEl.querySelectorAll(".ai-movie-open-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                const id = btn.getAttribute("data-movie-id");
                if (typeof window.openPortalMovieById === "function") {
                    window.openPortalMovieById(id);
                }
            });
        });
    }

    async function handleUserQuery(text) {
        const query = text.trim();
        if (!query) return;

        appendMessage(escapeHtml(query), "user");

        const matches = searchCatalog(query);
        if (matches.length > 0) {
            renderCatalogCards(matches);
            return;
        }

        const loadingEl = appendMessage(`<i class="fa-solid fa-spinner fa-spin"></i> Searching movie &amp; OTT info...`, "bot");
        const external = await fetchExternalMovieInfo(query);
        loadingEl.remove();

        if (external.length > 0) {
            const cardsHtml = external.map(item => `
                <div class="ai-movie-card">
                    <div class="ai-movie-card-title">${escapeHtml(item.title)} (${escapeHtml(item.year)})</div>
                    <div class="ai-movie-card-meta">
                        <strong>Name:</strong> ${escapeHtml(item.title)}<br>
                        <strong>Year:</strong> ${escapeHtml(item.year)}<br>
                        <strong>Available Languages:</strong> ${escapeHtml(item.language)}<br>
                        <strong>OTT Platform:</strong> ${escapeHtml(item.ott)}
                    </div>
                </div>
            `).join("");
            appendMessage(
                `Not in our local portal yet, but here is the movie info:${cardsHtml}
                <div style="margin-top:8px;font-size:0.78rem;color:#6b6875;">
                    Want us to add it? Request it on <a href="${TELEGRAM_URL}" target="_blank" rel="noopener noreferrer" style="color:#7c3aed;font-weight:700;">our Telegram channel</a>.
                </div>`,
                "bot"
            );
        } else {
            appendMessage(
                `I couldn't find "<strong>${escapeHtml(query)}</strong>" right now. You can request this movie directly on <a href="${TELEGRAM_URL}" target="_blank" rel="noopener noreferrer" style="color:#7c3aed;font-weight:700;">our Telegram channel</a>!`,
                "bot"
            );
        }
    }

    function openPanel() {
        panel.classList.add("open");
        panel.setAttribute("aria-hidden", "false");
        if (!greeted) {
            greeted = true;
            appendMessage(
                `<strong>Welcome to Movie Time!</strong> 👋<br>Ask me about any movie and I'll show its Name, Year, Available Languages, and OTT Platform.`,
                "bot"
            );

            const catalog = getCatalogMovies();
            if (catalog.length > 0) {
                const suggested = [...catalog].sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0))[0];
                const ott = detectOttPlatform(suggested);
                const langs = formatLanguages(suggested);
                const welcomeCard = document.createElement("div");
                welcomeCard.className = "ai-welcome-feature";
                welcomeCard.innerHTML = `
                    <img src="${escapeHtml(suggested.poster || 'logo.jpg')}" alt="${escapeHtml(suggested.title)}" class="ai-welcome-thumb" onerror="this.src='logo.jpg'">
                    <div style="min-width:0; flex:1;">
                        <div class="ai-welcome-title">Ask about this</div>
                        <div class="ai-welcome-sub"><strong>${escapeHtml(suggested.title)}</strong> (${escapeHtml(suggested.year || '—')}) • ${escapeHtml(langs)} • ${escapeHtml(ott)}</div>
                        <button type="button" class="ai-movie-open-btn" style="margin-top:6px;">
                            <i class="fa-solid fa-play"></i> View / Watch
                        </button>
                    </div>
                `;
                welcomeCard.querySelector(".ai-movie-open-btn").addEventListener("click", () => {
                    if (typeof window.openPortalMovieById === "function") {
                        window.openPortalMovieById(suggested.id);
                    }
                });
                messagesBox.appendChild(welcomeCard);
                messagesBox.scrollTop = messagesBox.scrollHeight;
            }
        }
        input.focus();
    }

    function closePanel() {
        panel.classList.remove("open");
        panel.setAttribute("aria-hidden", "true");
    }

    toggleBtn.addEventListener("click", () => {
        if (panel.classList.contains("open")) closePanel();
        else openPanel();
    });

    if (closeBtn) {
        closeBtn.addEventListener("click", closePanel);
    }

    form.addEventListener("submit", (e) => {
        e.preventDefault();
        const val = input.value;
        input.value = "";
        handleUserQuery(val);
    });

    chips.forEach(chip => {
        chip.addEventListener("click", () => {
            const q = chip.getAttribute("data-query");
            if (q) handleUserQuery(q);
        });
    });
});
