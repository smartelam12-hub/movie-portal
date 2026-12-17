/**
 * Movie Time - Shared Security & Sanitization Utilities
 * Production mode: debug logging disabled.
 */
const SecurityUtils = (() => {
    const DEBUG = false;
    const memoryBuckets = new Map();

    function escapeHtml(value) {
        return String(value ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;")
            .replace(/`/g, "&#96;");
    }

    function sanitizeText(value, maxLen = 500, multiline = false) {
        let s = String(value ?? "");
        s = multiline
            ? s.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
            : s.replace(/[\x00-\x1F\x7F]/g, " ");
        s = s.trim();
        if (maxLen > 0 && s.length > maxLen) {
            s = s.slice(0, maxLen);
        }
        return s;
    }

    function sanitizeUrl(rawUrl, { allowMagnet = false, allowDataImage = true, fallback = "" } = {}) {
        const trimmed = String(rawUrl ?? "").trim();
        if (!trimmed) return fallback;
        // Allow safe raster base64 data images (blocks data:image/svg+xml and data:text/html)
        if (allowDataImage && /^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=\s]+$/i.test(trimmed)) {
            return trimmed;
        }
        // Allow safe relative asset paths (e.g. logo.jpg, posters/x.png)
        if (/^[a-zA-Z0-9_\-./]+(\?[a-zA-Z0-9_\-=&%+.]+)?$/.test(trimmed) && !trimmed.startsWith("//")) {
            return trimmed;
        }
        if (allowMagnet && /^magnet:\?xt=urn:[a-z0-9]+:[a-zA-Z0-9]+/i.test(trimmed)) {
            return trimmed;
        }
        try {
            const parsed = new URL(trimmed);
            if (parsed.protocol === "https:" || parsed.protocol === "http:") {
                return parsed.href;
            }
        } catch (_) {
            // Invalid URL
        }
        return fallback;
    }

    async function hashPassword(password, existingSalt = null) {
        const saltBytes = new Uint8Array(16);
        let saltHex = existingSalt;
        if (!saltHex) {
            crypto.getRandomValues(saltBytes);
            saltHex = Array.from(saltBytes, b => b.toString(16).padStart(2, "0")).join("");
        }
        const data = new TextEncoder().encode(`${saltHex}:${String(password)}`);
        const digest = await crypto.subtle.digest("SHA-256", data);
        const hashHex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
        return { salt: saltHex, hash: hashHex };
    }

    async function verifyPassword(password, salt, expectedHash) {
        if (!salt || !expectedHash) return false;
        const { hash } = await hashPassword(password, salt);
        if (hash.length !== expectedHash.length) return false;
        let diff = 0;
        for (let i = 0; i < hash.length; i++) {
            diff |= hash.charCodeAt(i) ^ expectedHash.charCodeAt(i);
        }
        return diff === 0;
    }

    function checkRateLimit(bucket, maxRequests, windowMs) {
        const now = Date.now();
        const storageKey = `mt_rl_${bucket}`;
        let timestamps = memoryBuckets.get(bucket) || [];
        try {
            const stored = localStorage.getItem(storageKey);
            if (stored) {
                const parsed = JSON.parse(stored);
                if (Array.isArray(parsed)) timestamps = parsed;
            }
        } catch (_) {}

        timestamps = timestamps.filter(ts => typeof ts === "number" && now - ts < windowMs);
        if (timestamps.length >= maxRequests) {
            const retryAfterMs = Math.max(1000, windowMs - (now - timestamps[0]));
            return { allowed: false, retryAfterSec: Math.ceil(retryAfterMs / 1000) };
        }

        timestamps.push(now);
        memoryBuckets.set(bucket, timestamps);
        try {
            localStorage.setItem(storageKey, JSON.stringify(timestamps));
        } catch (_) {}
        return { allowed: true, retryAfterSec: 0 };
    }

    function logDebug(...args) {
        if (DEBUG) console.log(...args);
    }

    return {
        DEBUG,
        escapeHtml,
        sanitizeText,
        sanitizeUrl,
        hashPassword,
        verifyPassword,
        checkRateLimit,
        logDebug
    };
})();
