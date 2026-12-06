/**
 * Shared LIVE-PREVIEW OAuth client (server-only — NEVER import from the client).
 *
 * The sandbox serves each live preview on a dynamic `https://*.grok-sandbox.com`
 * URL, which can't be pre-registered per app. The broker exposes one shared
 * "preview" client that accepts any
 * `https://*.grok-sandbox.com/api/auth/oauth2/callback/*`
 * (broker: `app-builder-deployer/auth/src/preview-oauth.ts`). When deployed the
 * deployer injects a per-app `GROK_AUTH_*` that overrides these (see `server.ts`).
 *
 * `PREVIEW_CLIENT_ID` must equal the broker's `GROK_PREVIEW_CLIENT_ID`.
 * The secret is read from `GROK_PREVIEW_CLIENT_SECRET` and must equal the
 * broker's env of the same name (the broker stores only the secret's
 * `base64url(SHA-256)` hash). Do not commit that value. This is a dedicated,
 * low-privilege client (preview-only, `*.grok-sandbox.com`) — rotate it by
 * regenerating the broker env var and the local env together.
 */
export const PREVIEW_CLIENT_ID = "grok_preview";

/** Live-preview OAuth client secret, or unset when the env var is missing. */
export function previewClientSecret(): string | undefined {
  const value = process.env.GROK_PREVIEW_CLIENT_SECRET?.trim();
  return value ? value : undefined;
}

/** The shared auth broker issuer (OIDC discovery lives under it). */
export const GROK_ISSUER_DEFAULT = "https://auth.grok.me";

/**
 * Host patterns whose callbacks the preview client accepts. Better Auth derives
 * the live preview's real origin from the request host and validates it against
 * this list (wildcard-matched), so the OAuth `redirect_uri` becomes the concrete
 * `https://<preview-host>/api/auth/oauth2/callback/...` the broker allows.
 */
export const PREVIEW_ALLOWED_HOSTS = ["*.grok-sandbox.com"] as const;
