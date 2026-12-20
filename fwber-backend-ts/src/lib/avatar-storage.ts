/**
 * avatar-storage.ts — Stage 6 download-and-mirror (design §3 Stage 6).
 *
 * A provider result is ephemeral until mirrored: this module downloads it
 * server-side (or accepts provider bytes directly, for the local studio),
 * strips EXIF by re-encoding through sharp, probes the real dimensions,
 * records a SHA-256 of the stored bytes, generates the same 400×400 cover
 * JPEG thumbnail the upload pipeline makes, and writes both files under
 * the app's own upload tree. Only after file + thumbnail are confirmed on
 * disk does the caller create the `photos` row — a photo row never points
 * at a file that does not exist, and a provider URL is never persisted as
 * the photo's location for a new job.
 */
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import type { AvatarArtifact } from './avatar-providers.js';

const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || 'uploads');
const AVATAR_DIR = path.join(UPLOAD_DIR, 'avatars');
const THUMB_DIR = path.join(UPLOAD_DIR, 'thumbnails');
const MAX_OUTPUT_BYTES = 15 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 30_000;

export interface MirroredAvatarOutput {
  filename: string;
  originalFilename: string;
  /** Stored `photos.file_path` value, following the local studio's convention. */
  filePath: string;
  thumbnailPath: string;
  /** Public URL the profile/gallery serve the mirrored file from. */
  publicUrl: string;
  mimeType: string;
  fileSize: number;
  width: number;
  height: number;
  sha256: string;
}

type FetchFn = (url: string, init?: any) => Promise<any>;

async function downloadArtifact(artifact: AvatarArtifact, fetchFn: FetchFn): Promise<Buffer> {
  if (artifact.bytes) return Buffer.from(artifact.bytes);
  if (!artifact.url || !/^https?:\/\//i.test(artifact.url)) {
    throw new Error('Provider returned no downloadable output.');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
  timer.unref?.();
  try {
    const response = await fetchFn(artifact.url, { signal: controller.signal });
    if (!response?.ok) {
      throw new Error(`Output download failed with status ${response?.status ?? 'unknown'}.`);
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length === 0) throw new Error('Provider output was empty.');
    if (buffer.length > MAX_OUTPUT_BYTES) throw new Error('Provider output exceeded the size limit.');
    return buffer;
  } finally {
    clearTimeout(timer);
  }
}

function looksLikeSvg(bytes: Buffer, format?: string): boolean {
  if (format === 'svg') return true;
  const head = bytes.subarray(0, 256).toString('utf8').trimStart().toLowerCase();
  return head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'));
}

const FORMAT_TO_MIME: Record<string, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
};

const FORMAT_TO_EXT: Record<string, string> = {
  jpeg: 'jpg',
  png: 'png',
  webp: 'webp',
  gif: 'gif',
  svg: 'svg',
};

/**
 * Mirror one provider artifact into app storage. Throws on any failure —
 * the caller turns that into the job's visible failure state and no photo
 * row is created.
 */
export async function mirrorAvatarOutput(input: {
  userId: bigint;
  jobId: bigint;
  artifact: AvatarArtifact;
  fetchFn?: FetchFn;
}): Promise<MirroredAvatarOutput> {
  const raw = await downloadArtifact(input.artifact, input.fetchFn ?? (globalThis.fetch as any));
  if (raw.length > MAX_OUTPUT_BYTES) throw new Error('Provider output exceeded the size limit.');

  let stored: Buffer;
  let format: string;
  let width = 0;
  let height = 0;

  if (looksLikeSvg(raw, input.artifact.format)) {
    // The local studio's SVG is generated in-process; it carries no EXIF.
    // Dimensions come from sharp's probe; the thumbnail is a raster render.
    stored = raw;
    format = 'svg';
    const meta = await sharp(stored).metadata();
    width = meta.width || 0;
    height = meta.height || 0;
  } else {
    // Re-encode without metadata: sharp drops EXIF unless asked to keep
    // it, and .rotate() applies the EXIF orientation before it is dropped.
    const processed = await sharp(raw).rotate().toBuffer({ resolveWithObject: true });
    stored = Buffer.from(processed.data);
    format = processed.info.format;
    width = processed.info.width;
    height = processed.info.height;
  }

  const ext = FORMAT_TO_EXT[format] || 'png';
  const mimeType = FORMAT_TO_MIME[format] || 'image/png';
  const unique = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const filename = `avatar-${input.userId}-${input.jobId}-${unique}.${ext}`;
  const diskPath = path.join(AVATAR_DIR, filename);
  const thumbName = `thumb_${filename.replace(/\.[^.]+$/, '')}.jpg`;
  const thumbPath = path.join(THUMB_DIR, thumbName);

  await fs.mkdir(AVATAR_DIR, { recursive: true });
  await fs.mkdir(THUMB_DIR, { recursive: true });

  await fs.writeFile(diskPath, stored);
  try {
    await sharp(stored)
      .resize(400, 400, { fit: 'cover', withoutEnlargement: true })
      .jpeg({ quality: 80 })
      .toFile(thumbPath);
  } catch (err) {
    await fs.unlink(diskPath).catch(() => undefined);
    throw err;
  }

  // Confirm both files are really on disk before any DB row references them.
  const [fileStat, thumbStat] = await Promise.all([fs.stat(diskPath), fs.stat(thumbPath)]);
  if (!fileStat.isFile() || fileStat.size !== stored.length || !thumbStat.isFile()) {
    throw new Error('Stored output could not be confirmed on disk.');
  }

  return {
    filename,
    originalFilename: `ai-avatar.${ext}`,
    filePath: `avatars/${filename}`,
    thumbnailPath: thumbPath,
    publicUrl: `/uploads/avatars/${filename}`,
    mimeType,
    fileSize: stored.length,
    width,
    height,
    sha256: crypto.createHash('sha256').update(stored).digest('hex'),
  };
}

/** Remove a mirrored output's files (compensation when the DB write fails). */
export async function deleteMirroredAvatarOutput(mirrored: MirroredAvatarOutput): Promise<void> {
  await fs.unlink(path.join(AVATAR_DIR, mirrored.filename)).catch(() => undefined);
  await fs.unlink(mirrored.thumbnailPath).catch(() => undefined);
}
