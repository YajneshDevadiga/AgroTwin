/**
 * Resolves static assets inside `frontend/public/` against Vite's configured `BASE_URL`
 * so image and brand URLs resolve cleanly under `/` locally and `/AgroTwin/` on GitHub Pages.
 */
export function resolvePublicAsset(assetPath: string): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const cleanPath = assetPath.replace(/^\/+/, '');
  return `${normalizedBase}${cleanPath}`;
}
