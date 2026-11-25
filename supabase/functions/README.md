# SnapFind Edge Functions

Supabase Edge Functions (Deno / TypeScript) for the SnapFind photo-sharing
feature.

## Functions

| Function         | Path                        | Purpose                                                        |
| ---------------- | --------------------------- | -------------------------------------------------------------- |
| `track-visit`    | `/functions/v1/track-visit` | POST; records visitor activity, rate-limit abuse detection     |
| `gallery`        | `/functions/v1/gallery`     | GET `?slug=...`; renders the public mobile gallery page         |
| `select-photo`   | `/functions/v1/select-photo`| POST; records a visitor's photo selection                      |

## Prerequisites

1. **Apply the migrations first** — the functions depend on the tables and
   storage buckets created by `supabase/migrations/0001_init.sql` … `0004_triggers.sql`.
   Run `supabase db push` (or `supabase migration up`) before deploying.
2. The Supabase CLI (`supabase`), logged in and linked to your project.

## Deploy

```bash
supabase functions deploy track-visit
supabase functions deploy gallery
supabase functions deploy select-photo
```

Or deploy all at once:

```bash
supabase functions deploy
```

The config in `supabase/config.toml` sets `verify_jwt = false` for these
three functions so they are publicly invokable (no JWT required).

## Secrets

No custom environment variables are required. Supabase automatically injects:

- `SUPABASE_URL` — the project URL
- `SUPABASE_SERVICE_ROLE_KEY` — the service role key (admin client)

The functions use the service role to bypass RLS for `abuse_events` /
`selections` writes and to read gallery data for the public page. The service
role key is never returned to clients.

## Notes

- `_shared/cors.ts` contains the shared CORS headers used by all functions.
- `gallery` renders a self-contained page (inline CSS/JS, no external assets)
  and never exposes the service role key.
