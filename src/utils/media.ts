/**
 * Deterministic organic hash in [-1, 1] for micro-tilt rotations.
 */
export function getNormalizedTilt(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  return ((Math.abs(hash) % 1000) / 1000) * 2 - 1;
}
