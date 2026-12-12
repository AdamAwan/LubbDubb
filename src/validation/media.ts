import type { ValidationMediaKind } from '../types.js';

// → docs/spec/validation.md#local-validation-in-the-cockpit, docs/spec/remote-validation.md#the-runs-recording

const IMAGE = /\.(png|jpe?g|gif|webp|avif)$/i;
const VIDEO = /\.(webm|mp4)$/i;

export function mediaKind(name: string): ValidationMediaKind | null {
  if (IMAGE.test(name)) return 'image';
  if (VIDEO.test(name)) return 'video';
  return null;
}
