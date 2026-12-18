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
    const ADMIN_EMAILS = ["smartelam@gmail.com", "smartelam12@gmail.com"];

    function isAdminEmail(email) {
        return ADMIN_EMAILS.includes(String(email || "").trim().toLowerCase());
    }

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

    async function loadReactionSummary(visitorId) {
        const sb = getClient();
        if (!sb) return null;
        try {
            const [aggRes, mineRes] = await Promise.all([
                sb.rpc("get_reaction_counts"),
                visitorId
                    ? sb.from("content_reactions").select("movie_id, reaction_type").eq("visitor_id", visitorId)
                    : Promise.resolve({ data: [], error: null })
            ]);
            if (aggRes.error) throw aggRes.error;
            return {
                aggregated: Array.isArray(aggRes.data) ? aggRes.data : [],
                mine: Array.isArray(mineRes.data) ? mineRes.data : []
            };
        } catch (e) {
            // Fallback to raw table if RPC is not deployed yet
            const raw = await loadAllReactions();
            if (!Array.isArray(raw)) return null;
            return { raw };
        }
    }

    async function resolveAdminEmail(identifier) {
        const clean = String(identifier || "").trim();
        if (!clean) return null;
        if (clean.includes("@")) return clean;
        const sb = getClient();
        if (!sb) return null;
        try {
            const { data, error } = await sb.rpc("resolve_admin_email", {
                p_identifier: clean
            });
            if (error || !data) return null;
            return String(data).trim() || null;
        } catch (_) {
            return null;
        }
    }

    async function hasRegisteredAdmin() {
        const sb = getClient();
        if (!sb) return false;
        try {
            const { data, error } = await sb.rpc("has_registered_admin");
            if (error) return false;
            return Boolean(data);
        } catch (_) {
            return false;
        }
    }

    async function registerAdmin({ email, password, username, name }) {
        const sb = getClient();
        if (!sb) throw new Error("Supabase client not loaded.");
        const { data, error } = await sb.auth.signUp({
            email: String(email || "").trim(),
            password: String(password || ""),
            options: {
                data: {
                    username: String(username || "").trim(),
                    name: String(name || "").trim(),
                    full_name: String(name || "").trim()
                },
                emailRedirectTo: window.location.origin + window.location.pathname
            }
        });
        if (error) throw error;
        return data;
    }

    async function signInAdmin(email, password) {
        const sb = getClient();
        if (!sb) throw new Error("Supabase client not loaded.");
        const { data, error } = await sb.auth.signInWithPassword({
            email: String(email || "").trim(),
            password: String(password || "")
        });
        if (error) throw error;
        return data;
    }

    async function signInWithGoogle(redirectTo) {
        const sb = getClient();
        if (!sb) throw new Error("Supabase client not loaded.");
        const targetUrl = redirectTo || (window.location.origin + window.location.pathname);
        const { data, error } = await sb.auth.signInWithOAuth({
            provider: "google",
            options: {
                redirectTo: targetUrl,
                queryParams: {
                    access_type: "offline",
                    prompt: "select_account"
                }
            }
        });
        if (error) throw error;
        return data;
    }

    async function signOutAdmin() {
        try {
            Object.keys(localStorage).forEach((k) => {
                if (k.startsWith("sb-") && k.endsWith("-auth-token")) {
                    localStorage.removeItem(k);
                }
            });
        } catch (_) {}
        const sb = getClient();
        if (!sb) return;
        try {
            await sb.auth.signOut();
        } catch (_) {}
    }

    async function updateAdminCredentials({ username, password }) {
        const sb = getClient();
        if (!sb) throw new Error("Supabase client not loaded.");
        const payload = {};
        if (username && String(username).trim()) {
            payload.data = { username: String(username).trim() };
        }
        if (password && String(password).length >= 6) {
            payload.password = String(password);
        }
        if (!payload.data && !payload.password) {
            throw new Error("Enter a new username or password (min 6 characters).");
        }
        const { data, error } = await sb.auth.updateUser(payload);
        if (error) throw error;
        return data;
    }

    async function getAdminSession() {
        const sb = getClient();
        if (!sb) return { authenticated: false, isAdmin: false, user: null };
        try {
            const { data, error } = await sb.auth.getSession();
            if (error || !data || !data.session) {
                return { authenticated: false, isAdmin: false, user: null };
            }
            const user = data.session.user;
            return { authenticated: true, isAdmin: isAdminEmail(user && user.email), user };
        } catch (_) {
            return { authenticated: false, isAdmin: false, user: null };
        }
    }

    async function loadAllReactions() {
        const sb = getClient();
        if (!sb) return null;
        try {
            const { data, error } = await sb
                .from("content_reactions")
                .select("movie_id, visitor_id, reaction_type");
            if (error) throw error;
            return Array.isArray(data) ? data : [];
        } catch (e) {
            console.warn("[SupabaseSync] loadAllReactions failed:", e.message);
            return null;
        }
    }

    async function setReaction(movieId, visitorId, reactionType) {
        const sb = getClient();
        if (!sb) return null;
        try {
            const mid = Number(movieId);
            if (!reactionType) {
                const { error } = await sb
                    .from("content_reactions")
                    .delete()
                    .eq("movie_id", mid)
                    .eq("visitor_id", visitorId);
                if (error) throw error;
                return { removed: true };
            }
            const { data, error } = await sb
                .from("content_reactions")
                .upsert(
                    { movie_id: mid, visitor_id: visitorId, reaction_type: reactionType },
                    { onConflict: "movie_id,visitor_id" }
                )
                .select()
                .single();
            if (error) throw error;
            return data;
        } catch (e) {
            console.warn("[SupabaseSync] setReaction failed:", e.message);
            return null;
        }
    }

    async function loadComments(movieId) {
        const sb = getClient();
        if (!sb) return null;
        try {
            const { data, error } = await sb
                .from("content_comments")
                .select("id, movie_id, author_name, comment_text, created_at")
                .eq("movie_id", Number(movieId))
                .order("created_at", { ascending: false })
                .limit(100);
            if (error) throw error;
            return Array.isArray(data) ? data : [];
        } catch (e) {
            console.warn("[SupabaseSync] loadComments failed:", e.message);
            return null;
        }
    }

    async function addComment(movieId, authorName, commentText, visitorId) {
        const sb = getClient();
        if (!sb) return null;
        try {
            const { data, error } = await sb
                .from("content_comments")
                .insert({
                    movie_id: Number(movieId),
                    author_name: (authorName || "Guest").trim().slice(0, 40) || "Guest",
                    comment_text: commentText.trim().slice(0, 1000),
                    visitor_id: visitorId || ""
                })
                .select("id, movie_id, author_name, comment_text, created_at")
                .single();
            if (error) throw error;
            return data;
        } catch (e) {
            console.warn("[SupabaseSync] addComment failed:", e.message);
            return null;
        }
    }

    async function getSiteViews() {
        const sb = getClient();
        if (!sb) return null;
        try {
            const { data, error } = await sb
                .from("site_stats")
                .select("total_views")
                .eq("id", "main")
                .single();
            if (error) throw error;
            return data ? Number(data.total_views) : null;
        } catch (e) {
            console.warn("[SupabaseSync] getSiteViews failed:", e.message);
            return null;
        }
    }

    async function incrementSiteViews() {
        const sb = getClient();
        if (!sb) return null;
        try {
            const { data, error } = await sb.rpc("increment_site_views");
            if (error) throw error;
            return typeof data === "number" ? data : Number(data);
        } catch (e) {
            console.warn("[SupabaseSync] incrementSiteViews failed:", e.message);
            return null;
        }
    }

    async function getUserAccessRequest(identifier) {
        const clean = String(identifier || "").trim().toLowerCase();
        if (!clean) return null;
        const sb = getClient();
        if (!sb) return null;
        try {
            const { data, error } = await sb
                .from("user_access_requests")
                .select("*")
                .or(`username.ilike.${clean},email.ilike.${clean}`)
                .limit(1)
                .maybeSingle();
            if (error) throw error;
            return data || null;
        } catch (e) {
            console.warn("[SupabaseSync] getUserAccessRequest failed:", e.message);
            return null;
        }
    }

    async function submitUserAccessRequest({ username, fullName, email, passwordHash, passwordSalt, note }) {
        const sb = getClient();
        if (!sb) throw new Error("Supabase client not loaded.");
        const cleanUser = String(username || "").trim().toLowerCase();
        const { data, error } = await sb
            .from("user_access_requests")
            .upsert(
                {
                    username: cleanUser,
                    full_name: String(fullName || "").trim().slice(0, 80),
                    email: String(email || "").trim().slice(0, 120),
                    password_hash: String(passwordHash || ""),
                    password_salt: String(passwordSalt || ""),
                    request_note: String(note || "").trim().slice(0, 240),
                    status: "pending",
                    updated_at: new Date().toISOString()
                },
                { onConflict: "username" }
            )
            .select("*")
            .single();
        if (error) throw error;
        return data;
    }

    async function listUserAccessRequests() {
        const sb = getClient();
        if (!sb) return [];
        try {
            const { data, error } = await sb
                .from("user_access_requests")
                .select("id, username, full_name, email, request_note, status, created_at, updated_at")
                .order("created_at", { ascending: false });
            if (error) throw error;
            return Array.isArray(data) ? data : [];
        } catch (e) {
            console.warn("[SupabaseSync] listUserAccessRequests failed:", e.message);
            return [];
        }
    }

    async function updateUserAccessStatus(id, status) {
        const sb = getClient();
        if (!sb) throw new Error("Supabase client not loaded.");
        const { data, error } = await sb
            .from("user_access_requests")
            .update({ status, updated_at: new Date().toISOString() })
            .eq("id", id)
            .select("id, username, full_name, email, status")
            .single();
        if (error) throw error;
        return data;
    }

    async function loadDirectMessages(userUsername) {
        const sb = getClient();
        if (!sb) return [];
        const cleanUser = String(userUsername || "").trim().toLowerCase();
        if (!cleanUser) return [];
        try {
            const { data, error } = await sb
                .from("admin_direct_messages")
                .select("id, user_username, sender_role, sender_name, message_text, created_at")
                .eq("user_username", cleanUser)
                .order("created_at", { ascending: true });
            if (error) throw error;
            return Array.isArray(data) ? data : [];
        } catch (e) {
            console.warn("[SupabaseSync] loadDirectMessages failed:", e.message);
            return [];
        }
    }

    async function sendDirectMessage({ userUsername, senderRole, senderName, messageText }) {
        const sb = getClient();
        if (!sb) throw new Error("Supabase client not loaded.");
        const { data, error } = await sb
            .from("admin_direct_messages")
            .insert({
                user_username: String(userUsername || "").trim().toLowerCase(),
                sender_role: senderRole === "admin" ? "admin" : "user",
                sender_name: String(senderName || "User").trim().slice(0, 60),
                message_text: String(messageText || "").trim().slice(0, 1000)
            })
            .select("id, user_username, sender_role, sender_name, message_text, created_at")
            .single();
        if (error) throw error;
        return data;
    }

    return {
        getConfig,
        setConfig,
        getClient,
        isAdminEmail,
        resolveAdminEmail,
        hasRegisteredAdmin,
        registerAdmin,
        signInAdmin,
        signInWithGoogle,
        signOutAdmin,
        updateAdminCredentials,
        getAdminSession,
        loadMovies,
        upsertMovie,
        saveAllMovies,
        deleteMovie,
        clearAllMovies,
        testConnection,
        loadReactionSummary,
        loadAllReactions,
        setReaction,
        loadComments,
        addComment,
        getSiteViews,
        incrementSiteViews,
        toDbRow,
        fromDbRow,
        getUserAccessRequest,
        submitUserAccessRequest,
        listUserAccessRequests,
        updateUserAccessStatus,
        loadDirectMessages,
        sendDirectMessage
    };
})();
