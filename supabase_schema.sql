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
    TO anon, authenticated
    WITH CHECK (true);

DROP POLICY IF EXISTS "Allow catalog updates" ON public.movies;
CREATE POLICY "Allow catalog updates"
    ON public.movies FOR UPDATE
    TO anon, authenticated
    USING (true)
    WITH CHECK (true);

DROP POLICY IF EXISTS "Allow catalog deletes" ON public.movies;
CREATE POLICY "Allow catalog deletes"
    ON public.movies FOR DELETE
    TO anon, authenticated
    USING (true);
