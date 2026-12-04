/**
 * Movie Time - Supabase Cloud Sync Engine
 * ------------------------------------------------------------------
 * Uses Supabase REST / @supabase/supabase-js for real-time catalog
 * storage (movies, web series, and live stream links).
 * Falls back gracefully to localStorage when offline or before
 * the `public.movies` table is initialized.
 */

const SupabaseSync = (() => {
    const DEFAULT_URL = "https://safcctkdzqvvbfeiybdk.supabase.co";
    const DEFAULT_KEY = "sb_publishable_bFHLLRwlAHw6RXtMVWLgyg_mxrQE3sk";

    let client = null;

    function getConfig() {
        const url = (localStorage.getItem("sb_url") || DEFAULT_URL).trim();
        const key = (localStorage.getItem("sb_key") || DEFAULT_KEY).trim();
        return { url, key };
    }

    function setConfig({ url, key }) {
        if (url) localStorage.setItem("sb_url", url.trim());
        if (key) localStorage.setItem("sb_key", key.trim());
        client = null;
    }

    function getClient() {
        if (client) return client;
        if (typeof window.supabase !== "undefined" && typeof window.supabase.createClient === "function") {
            const { url, key } = getConfig();
            client = window.supabase.createClient(url, key);
            return client;
        }
        return null;
    }

    function toDbRow(m) {
        return {
            id: Number(m.id) || Date.now(),
            title: m.title || "",
            year: Number(m.year) || new Date().getFullYear(),
            genre: m.genre || "",
            type: m.type || "WEB-HD",
            quality: m.quality || "1080p",
            languages: Array.isArray(m.languages) ? m.languages : [],
            rating: Number(m.rating) || 7.5,
            director: m.director || "",
            cast: m.cast || "",
            duration: m.duration || "",
            poster: m.poster || "",
            banner: m.banner || m.poster || "",
            backdrop: m.backdrop || m.banner || m.poster || "",
            trailer: m.trailer || "",
            stream_url: m.stream_url || m.streamUrl || "",
            is_live: Boolean(m.is_live ?? m.isLive),
            description: m.description || "",
            downloads: Array.isArray(m.downloads) ? m.downloads : [],
            category: m.category || "movie",
            episodes: Array.isArray(m.episodes) ? m.episodes : [],
            uploaded_by: m.uploadedBy || m.uploaded_by || "admin",
            updated_at: new Date().toISOString()
        };
    }

    function fromDbRow(row) {
        return {
            id: Number(row.id),
            title: row.title,
            year: Number(row.year),
            genre: row.genre || "",
            type: row.type || "WEB-HD",
            quality: row.quality || "1080p",
            languages: Array.isArray(row.languages) ? row.languages : [],
            rating: Number(row.rating) || 7.5,
            director: row.director || "",
            cast: row.cast || "",
            duration: row.duration || "",
            poster: row.poster || "",
            banner: row.banner || row.poster || "",
            backdrop: row.backdrop || row.banner || row.poster || "",
            trailer: row.trailer || "",
            stream_url: row.stream_url || "",
            streamUrl: row.stream_url || "",
            is_live: Boolean(row.is_live),
            isLive: Boolean(row.is_live),
            description: row.description || "",
            downloads: Array.isArray(row.downloads) ? row.downloads : [],
            category: row.category || "movie",
            episodes: Array.isArray(row.episodes) ? row.episodes : [],
            uploadedBy: row.uploaded_by || "admin",
            timestamp: row.created_at || new Date().toISOString()
        };
    }

    async function loadMovies() {
        const sb = getClient();
        if (!sb) return null;
        try {
            const { data, error } = await sb
                .from("movies")
                .select("*")
                .order("is_live", { ascending: false })
                .order("created_at", { ascending: false });
            if (error) throw error;
            return Array.isArray(data) ? data.map(fromDbRow) : [];
        } catch (e) {
            console.warn("[SupabaseSync] loadMovies failed:", e.message);
            return null;
        }
    }

    async function upsertMovie(movie) {
        const sb = getClient();
        if (!sb) throw new Error("Supabase client not loaded.");
        const row = toDbRow(movie);
        const { data, error } = await sb
            .from("movies")
            .upsert(row, { onConflict: "id" })
            .select()
            .single();
        if (error) throw error;
        return fromDbRow(data);
    }

    async function saveAllMovies(moviesArray) {
        const sb = getClient();
        if (!sb) throw new Error("Supabase client not loaded.");
        if (!Array.isArray(moviesArray) || moviesArray.length === 0) return true;
        const rows = moviesArray.map(toDbRow);
        const { error } = await sb
            .from("movies")
            .upsert(rows, { onConflict: "id" });
        if (error) throw error;
        return true;
    }

    async function deleteMovie(id) {
        const sb = getClient();
        if (!sb) throw new Error("Supabase client not loaded.");
        const { error } = await sb
            .from("movies")
            .delete()
            .eq("id", Number(id));
        if (error) throw error;
        return true;
    }

    async function clearAllMovies() {
        const sb = getClient();
        if (!sb) throw new Error("Supabase client not loaded.");
        const { error } = await sb
            .from("movies")
            .delete()
            .neq("id", -1);
        if (error) throw error;
        return true;
    }

    async function testConnection() {
        const sb = getClient();
        if (!sb) return { ok: false, error: "Supabase JS SDK not loaded." };
        try {
            const { count, error } = await sb
                .from("movies")
                .select("id", { count: "exact", head: true });
            if (error) return { ok: false, error: error.message };
            return { ok: true, count: count ?? 0 };
        } catch (e) {
            return { ok: false, error: e.message };
        }
    }

    return {
        getConfig,
        setConfig,
        getClient,
        loadMovies,
        upsertMovie,
        saveAllMovies,
        deleteMovie,
        clearAllMovies,
        testConnection,
        toDbRow,
        fromDbRow
    };
})();
