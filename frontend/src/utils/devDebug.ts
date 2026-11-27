import type { ProfilerOnRenderCallback } from 'react';

export type CatalogueRequestOutcome =
  | 'success'
  | 'fallback'
  | 'failed'
  | 'cancelled'
  | 'superseded';

function isDevelopmentBrowser(): boolean {
  return (
    typeof window !== 'undefined' &&
    process.env.NODE_ENV === 'development'
  );
}

function redactCatalogueUrl(url: string): string {
  if (!url.startsWith('/api/books')) return url;

  const [path, query = ''] = url.split('?');
  if (!query) return path;

  const params = new URLSearchParams(query);
  if (params.has('search')) {
    params.set(
      'search',
      params.get('search')?.trim() ? '[provided]' : '[empty]'
    );
  }
  return `${path}?${params.toString()}`;
}

export function logCatalogueRequest(
  sequenceId: number,
  url: string,
  startedAt: number,
  status: number | null,
  outcome: CatalogueRequestOutcome
): void {
  if (!isDevelopmentBrowser()) return;

  const durationMs = Math.round(performance.now() - startedAt);
  console.debug('[catalogue request]', {
    sequenceId,
    url: redactCatalogueUrl(url),
    durationMs,
    status,
    outcome,
  });
}

export const homepageProfilerCallback: ProfilerOnRenderCallback = (
  id,
  phase,
  actualDuration,
  baseDuration,
  startTime,
  commitTime
) => {
  if (!isDevelopmentBrowser()) return;

  console.debug('[react profiler]', {
    id,
    phase,
    actualDurationMs: Math.round(actualDuration * 100) / 100,
    baseDurationMs: Math.round(baseDuration * 100) / 100,
    startTimeMs: Math.round(startTime * 100) / 100,
    commitTimeMs: Math.round(commitTime * 100) / 100,
  });
};
