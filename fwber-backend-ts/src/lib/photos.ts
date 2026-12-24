import fs from 'fs';
import path from 'path';

const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || 'uploads');

/** Base URL for serving uploaded files (e.g. https://api.fwber.online) */
const API_BASE = process.env.API_BASE_URL || '';

/**
 * Convert a filesystem path stored in the database to a full URL
 * suitable for returning in API responses.
 *
 * e.g. "/var/www/fwber/repo/fwber-backend-ts/uploads/1777435104230-hdia7o.jpg"
 *   → "https://api.fwber.online/uploads/1777435104230-hdia7o.jpg"
 *
 * If the path is already a relative URL (starts with "/uploads"), prepend API_BASE.
 * If empty/null, return empty string.
 */
export function filePathToUrl(filePath: string | null | undefined): string {
  if (!filePath) return '';

  // Already a full URL (http:// or https://) — return as-is
  if (filePath.startsWith('http://') || filePath.startsWith('https://')) {
    return filePath;
  }

  let relativePath: string;

  // Already a relative URL path (e.g. "/uploads/...")
  if (filePath.startsWith('/uploads')) {
    relativePath = filePath;
  } else {
    // Preserve everything from the uploads/ segment onward. F5
    // (2026-12-23): this used to reduce the path to its basename,
    // flattening subdirectories — avatar pipeline files live in
    // uploads/avatars/ and are stored as "avatars/<file>" or as absolute
    // disk paths, so their URLs lost the avatars/ segment and served the
    // missing-upload placeholder instead of the image. A relative path
    // with no uploads/ segment is relative to the uploads root.
    const normalized = filePath.replace(/\\/g, '/');
    const uploadsIdx = normalized.indexOf('/uploads/');
    if (uploadsIdx >= 0) {
      relativePath = normalized.slice(uploadsIdx);
    } else if (normalized.startsWith('uploads/')) {
      relativePath = `/${normalized}`;
    } else if (normalized.includes('/')) {
      relativePath = `/uploads/${normalized.replace(/^\/+/, '')}`;
    } else {
      relativePath = `/uploads/${normalized}`;
    }
  }

  // Prepend API base URL if configured
  if (API_BASE) {
    return `${API_BASE}${relativePath}`;
  }
  return relativePath;
}

/**
 * Resolve a stored photo path (file_path / original_path / thumbnail_path)
 * to the absolute disk path of the uploaded file, or null when the value
 * does not name a local file under UPLOAD_DIR.
 *
 * Stored shapes seen in production:
 *   "avatars/<file>"                       (avatar pipeline, UPLOAD_DIR-relative)
 *   "/uploads/avatars/<file>"              (public URL path)
 *   "https://api.fwber.online/uploads/…"   (full serving URL)
 *   "/abs/disk/path/…/uploads/<file>"      (multer disk path)
 * External URLs with no /uploads/ segment (e.g. DiceBear avatars) have no
 * local file and resolve to null, as does anything that would escape the
 * uploads root.
 */
export function uploadedFileDiskPath(stored: string | null | undefined): string | null {
  if (!stored) return null;

  const normalized = stored.replace(/\\/g, '/');

  if (normalized.startsWith('http://') || normalized.startsWith('https://')) {
    const idx = normalized.indexOf('/uploads/');
    if (idx < 0) return null; // external file — nothing on this disk
    const rel = normalized.slice(idx + '/uploads/'.length);
    const resolved = path.resolve(UPLOAD_DIR, rel);
    return resolved.startsWith(UPLOAD_DIR + path.sep) ? resolved : null;
  }

  // URL-shaped paths first: "/uploads/…" is POSIX-absolute, so this must
  // be checked before the disk-path branch below.
  if (normalized.startsWith('/uploads/') || normalized.startsWith('uploads/')) {
    const rel = normalized.replace(/^\/?uploads\//, '');
    const resolved = path.resolve(UPLOAD_DIR, rel);
    return resolved.startsWith(UPLOAD_DIR + path.sep) ? resolved : null;
  }

  if (path.isAbsolute(normalized)) {
    const resolved = path.resolve(normalized);
    return resolved.startsWith(UPLOAD_DIR + path.sep) ? resolved : null;
  }

  const resolved = path.resolve(UPLOAD_DIR, normalized);
  return resolved.startsWith(UPLOAD_DIR + path.sep) ? resolved : null;
}

/**
 * Best-effort removal of the on-disk files for a set of photo rows.
 * Used by account deletion: the DB rows going away must take their files
 * with them (an orphaned file keeps serving at its public URL — exactly
 * what happened to QA photo 343 on 2026-12-24). Never throws: a failed
 * unlink must not fail the operation that called for the deletion.
 */
export async function deletePhotoFiles(
  photos: Array<{
    file_path?: string | null;
    original_path?: string | null;
    thumbnail_path?: string | null;
  }>,
): Promise<void> {
  const targets = new Set<string>();
  for (const photo of photos) {
    for (const stored of [photo.file_path, photo.original_path, photo.thumbnail_path]) {
      const disk = uploadedFileDiskPath(stored);
      if (disk) targets.add(disk);
    }
  }
  await Promise.all(
    [...targets].map((target) => fs.promises.unlink(target).catch(() => undefined)),
  );
}

/**
 * Convert a thumbnail filesystem path to a URL path.
 */
export function thumbPathToUrl(thumbPath: string | null | undefined): string | null {
  if (!thumbPath) return null;

  let relativePath: string;
  if (thumbPath.startsWith('/uploads')) {
    relativePath = thumbPath;
  } else {
    const filename = path.basename(thumbPath);
    relativePath = `/uploads/thumbnails/${filename}`;
  }

  if (API_BASE) {
    return `${API_BASE}${relativePath}`;
  }
  return relativePath;
}
