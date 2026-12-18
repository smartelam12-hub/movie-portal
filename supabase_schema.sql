-- Movie Time - Supabase Postgres Schema
-- Run this once in your Supabase SQL Editor:
-- https://supabase.com/dashboard/project/safcctkdzqvvbfeiybdk/sql/new

CREATE TABLE IF NOT EXISTS public.movies (
    id BIGINT PRIMARY KEY,
    title TEXT NOT NULL,
    year INTEGER NOT NULL,
    genre TEXT NOT NULL DEFAULT '',
    type TEXT NOT NULL DEFAULT 'WEB-HD',
    quality TEXT NOT NULL DEFAULT '1080p',
    languages JSONB NOT NULL DEFAULT '[]'::jsonb,
    rating NUMERIC(3,1) NOT NULL DEFAULT 7.5,
    director TEXT DEFAULT '',
    "cast" TEXT DEFAULT '',
    duration TEXT DEFAULT '',
    poster TEXT DEFAULT '',
    banner TEXT DEFAULT '',
    backdrop TEXT DEFAULT '',
    trailer TEXT DEFAULT '',
    stream_url TEXT DEFAULT '',
    is_live BOOLEAN NOT NULL DEFAULT false,
    description TEXT DEFAULT '',
    downloads JSONB NOT NULL DEFAULT '[]'::jsonb,
    category TEXT NOT NULL DEFAULT 'movie',
    episodes JSONB NOT NULL DEFAULT '[]'::jsonb,
    uploaded_by TEXT DEFAULT 'admin',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_movies_created_at ON public.movies (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_movies_is_live ON public.movies (is_live) WHERE is_live = true;

ALTER TABLE public.movies ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.movies TO anon, authenticated;

DROP POLICY IF EXISTS "Public can view movies" ON public.movies;
CREATE POLICY "Public can view movies"
    ON public.movies FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS "Allow catalog writes" ON public.movies;
CREATE POLICY "Allow catalog writes"
    ON public.movies FOR INSERT
    TO authenticated
    WITH CHECK (true);

DROP POLICY IF EXISTS "Allow catalog updates" ON public.movies;
CREATE POLICY "Allow catalog updates"
    ON public.movies FOR UPDATE
    TO authenticated
    USING (true)
    WITH CHECK (true);

DROP POLICY IF EXISTS "Allow catalog deletes" ON public.movies;
CREATE POLICY "Allow catalog deletes"
    ON public.movies FOR DELETE
    TO authenticated
    USING (true);

-- ============================================================================
-- Content Reactions (per-movie/series emoji reactions)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.content_reactions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    movie_id BIGINT NOT NULL,
    visitor_id TEXT NOT NULL,
    reaction_type TEXT NOT NULL CHECK (reaction_type IN ('like', 'love', 'fire', 'wow', 'haha')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (movie_id, visitor_id)
);

CREATE INDEX IF NOT EXISTS idx_content_reactions_movie_id
    ON public.content_reactions (movie_id);

ALTER TABLE public.content_reactions ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.content_reactions TO anon, authenticated;

DROP POLICY IF EXISTS "Public can view reactions" ON public.content_reactions;
CREATE POLICY "Public can view reactions"
    ON public.content_reactions FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS "Public can add reactions" ON public.content_reactions;
CREATE POLICY "Public can add reactions"
    ON public.content_reactions FOR INSERT
    TO anon, authenticated
    WITH CHECK (true);

DROP POLICY IF EXISTS "Public can update reactions" ON public.content_reactions;
CREATE POLICY "Public can update reactions"
    ON public.content_reactions FOR UPDATE
    TO anon, authenticated
    USING (true)
    WITH CHECK (true);

DROP POLICY IF EXISTS "Public can delete reactions" ON public.content_reactions;
CREATE POLICY "Public can delete reactions"
    ON public.content_reactions FOR DELETE
    TO anon, authenticated
    USING (true);

-- ============================================================================
-- Content Comments (per-movie/series comment box)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.content_comments (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    movie_id BIGINT NOT NULL,
    author_name TEXT NOT NULL DEFAULT 'Guest',
    comment_text TEXT NOT NULL CHECK (char_length(trim(comment_text)) BETWEEN 1 AND 1000),
    visitor_id TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_content_comments_movie_created
    ON public.content_comments (movie_id, created_at DESC);

ALTER TABLE public.content_comments ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON TABLE public.content_comments TO anon, authenticated;

DROP POLICY IF EXISTS "Public can view comments" ON public.content_comments;
CREATE POLICY "Public can view comments"
    ON public.content_comments FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS "Public can post comments" ON public.content_comments;
CREATE POLICY "Public can post comments"
    ON public.content_comments FOR INSERT
    TO anon, authenticated
    WITH CHECK (true);

-- ============================================================================
-- Website Views Counter
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.site_stats (
    id TEXT PRIMARY KEY,
    total_views BIGINT NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.site_stats (id, total_views)
VALUES ('main', 1)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.site_stats ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON TABLE public.site_stats TO anon, authenticated;

DROP POLICY IF EXISTS "Public can view site stats" ON public.site_stats;
CREATE POLICY "Public can view site stats"
    ON public.site_stats FOR SELECT
    TO anon, authenticated
    USING (true);

CREATE OR REPLACE FUNCTION public.increment_site_views()
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    new_count BIGINT;
BEGIN
    INSERT INTO public.site_stats (id, total_views, updated_at)
    VALUES ('main', 1, now())
    ON CONFLICT (id) DO UPDATE
        SET total_views = public.site_stats.total_views + 1,
            updated_at = now()
    RETURNING total_views INTO new_count;

    RETURN new_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.increment_site_views() TO anon, authenticated;

-- Aggregated reaction counts for fast high-concurrency reads (10k+ visitors)
CREATE OR REPLACE FUNCTION public.get_reaction_counts()
RETURNS TABLE (
    movie_id BIGINT,
    reaction_type TEXT,
    reaction_count BIGINT
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT movie_id, reaction_type, COUNT(*)::BIGINT AS reaction_count
    FROM public.content_reactions
    GROUP BY movie_id, reaction_type;
$$;

GRANT EXECUTE ON FUNCTION public.get_reaction_counts() TO anon, authenticated;

-- Resolve admin email from username or email prefix for login
CREATE OR REPLACE FUNCTION public.resolve_admin_email(p_identifier TEXT)
RETURNS TEXT
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, auth
AS $$
    SELECT email
    FROM auth.users
    WHERE deleted_at IS NULL
      AND (
          lower(email) = lower(trim(p_identifier))
          OR lower(split_part(email, '@', 1)) = lower(trim(p_identifier))
          OR lower(coalesce(raw_user_meta_data->>'username', '')) = lower(trim(p_identifier))
      )
    LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.resolve_admin_email(TEXT) TO anon, authenticated;

-- Check if an admin account is already registered in auth.users
CREATE OR REPLACE FUNCTION public.has_registered_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, auth
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM auth.users
        WHERE deleted_at IS NULL
    );
$$;

GRANT EXECUTE ON FUNCTION public.has_registered_admin() TO anon, authenticated;

-- ============================================================================
-- User Login Requests (Admin Accept/Reject gate; approved = Admin Chat ONLY)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.user_access_requests (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL DEFAULT '',
    password_salt TEXT NOT NULL DEFAULT '',
    request_note TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_access_requests_status
    ON public.user_access_requests (status, created_at DESC);

ALTER TABLE public.user_access_requests ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_access_requests TO anon, authenticated;

DROP POLICY IF EXISTS "Allow read user access requests" ON public.user_access_requests;
CREATE POLICY "Allow read user access requests"
    ON public.user_access_requests FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS "Allow insert user access requests" ON public.user_access_requests;
CREATE POLICY "Allow insert user access requests"
    ON public.user_access_requests FOR INSERT
    TO anon, authenticated
    WITH CHECK (true);

DROP POLICY IF EXISTS "Allow update user access requests" ON public.user_access_requests;
CREATE POLICY "Allow update user access requests"
    ON public.user_access_requests FOR UPDATE
    TO anon, authenticated
    USING (true)
    WITH CHECK (true);

DROP POLICY IF EXISTS "Allow delete user access requests" ON public.user_access_requests;
CREATE POLICY "Allow delete user access requests"
    ON public.user_access_requests FOR DELETE
    TO anon, authenticated
    USING (true);

-- ============================================================================
-- Direct Admin Chat Messages (only for Admin-approved users)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.admin_direct_messages (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_username TEXT NOT NULL,
    sender_role TEXT NOT NULL CHECK (sender_role IN ('user', 'admin')),
    sender_name TEXT NOT NULL DEFAULT '',
    message_text TEXT NOT NULL CHECK (char_length(trim(message_text)) BETWEEN 1 AND 1000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_direct_messages_user_created
    ON public.admin_direct_messages (user_username, created_at ASC);

ALTER TABLE public.admin_direct_messages ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON TABLE public.admin_direct_messages TO anon, authenticated;

DROP POLICY IF EXISTS "Allow read admin direct messages" ON public.admin_direct_messages;
CREATE POLICY "Allow read admin direct messages"
    ON public.admin_direct_messages FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS "Allow insert admin direct messages" ON public.admin_direct_messages;
CREATE POLICY "Allow insert admin direct messages"
    ON public.admin_direct_messages FOR INSERT
    TO anon, authenticated
    WITH CHECK (true);
