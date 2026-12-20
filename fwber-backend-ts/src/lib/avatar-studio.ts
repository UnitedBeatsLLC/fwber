/**
 * avatar-studio.ts — the local SVG studio ("fwber-studio").
 *
 * Deterministic, style-aware SVG portrait synthesis. This is the terminal
 * fallback of the avatar provider chain and a first-class provider in its own
 * right (`local_studio` in src/lib/avatar-providers.ts). It was extracted from
 * src/routes/avatar.ts (Avatar Pipeline Phase 0) so the route layer and the
 * provider layer share ONE implementation — the studio's output must be
 * labeled wherever it appears (provider_actual: 'local_studio'); it is never
 * a silent substitution for a cloud result.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import prisma from './prisma.js';

const SKIN_PALETTE: Record<string, string> = {
  fair: '#F7DFC6',
  light: '#F1CCA9',
  medium: '#DDA87E',
  olive: '#C9956B',
  tan: '#B57B50',
  brown: '#8D5836',
  dark: '#5C3824',
  deep: '#3F2417',
};

const HAIR_PALETTE: Record<string, string> = {
  black: '#1A181B',
  brown: '#4A2F1D',
  'dark brown': '#362114',
  'light brown': '#734F34',
  blonde: '#E2BA64',
  platinum: '#F1EAD7',
  red: '#9E3321',
  auburn: '#6F281C',
  gray: '#9CA3AF',
  silver: '#CBD5E1',
  blue: '#2563EB',
  pink: '#DB2777',
  purple: '#7C3AED',
};

const EYE_PALETTE: Record<string, string> = {
  brown: '#5B3A29',
  hazel: '#7E6330',
  green: '#2E7D5B',
  blue: '#2563EB',
  gray: '#64748B',
  amber: '#B45309',
};

const STYLE_BACKDROPS: Record<string, { bgA: string; bgB: string; accent: string; label: string }> = {
  realistic: { bgA: '#1E293B', bgB: '#0F172A', accent: '#38BDF8', label: 'Studio Portrait' },
  glamour: { bgA: '#4C1D95', bgB: '#831843', accent: '#F472B6', label: 'Glamour Editorial' },
  fantasy: { bgA: '#064E3B', bgB: '#1E1B4B', accent: '#34D399', label: 'Mythic Aura' },
  anime: { bgA: '#312E81', bgB: '#701A75', accent: '#FBBF24', label: 'Cel Anime' },
  neon: { bgA: '#090D16', bgB: '#3B0764', accent: '#22D3EE', label: 'Neon Cyberpunk' },
  'oil-painting': { bgA: '#451A03', bgB: '#1C1917', accent: '#F59E0B', label: 'Classical Oil' },
};

function pickColor(map: Record<string, string>, raw: unknown, fallback: string): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const key = raw.trim().toLowerCase();
  if (map[key]) return map[key]!;
  for (const [k, v] of Object.entries(map)) {
    if (key.includes(k)) return v;
  }
  return fallback;
}

function escapeXml(input: string): string {
  return input.replace(/[<>&'"]/g, (ch) => {
    switch (ch) {
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '&': return '&amp;';
      case "'": return '&apos;';
      default: return '&quot;';
    }
  });
}

export function buildStylizedAvatarSvg(opts: {
  seed: string;
  style: string;
  displayName: string;
  skinTone?: string | null | undefined;
  hairColor?: string | null | undefined;
  eyeColor?: string | null | undefined;
  facialHair?: string | null | undefined;
  gender?: string | null | undefined;
}): string {
  const theme = STYLE_BACKDROPS[opts.style] || STYLE_BACKDROPS.realistic!;
  const skin = pickColor(SKIN_PALETTE, opts.skinTone, '#DDA87E');
  const hair = pickColor(HAIR_PALETTE, opts.hairColor, '#2B1E19');
  const eyes = pickColor(EYE_PALETTE, opts.eyeColor, '#3B82F6');
  const hasBeard =
    opts.facialHair &&
    !['none', 'clean', 'clean-shaven', 'clean shaven', 'false'].includes(String(opts.facialHair).toLowerCase());
  const longHair = String(opts.gender || '').toLowerCase().includes('female') || opts.style === 'fantasy';
  const hashNum = parseInt(crypto.createHash('sha256').update(opts.seed).digest('hex').slice(0, 6), 16);
  const ringOffset = 18 + (hashNum % 24);
  const safeLabel = escapeXml(theme.label);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${theme.bgA}" />
      <stop offset="100%" stop-color="${theme.bgB}" />
    </linearGradient>
    <radialGradient id="halo" cx="50%" cy="42%" r="48%">
      <stop offset="0%" stop-color="${theme.accent}" stop-opacity="0.42" />
      <stop offset="100%" stop-color="${theme.accent}" stop-opacity="0" />
    </radialGradient>
  </defs>
  <rect width="512" height="512" fill="url(#bg)" />
  <circle cx="256" cy="224" r="${168 + (ringOffset % 16)}" fill="url(#halo)" />
  <circle cx="256" cy="224" r="148" fill="none" stroke="${theme.accent}" stroke-opacity="0.35" stroke-width="2.5" />
  ${longHair ? `<path d="M148 210 C140 320, 152 390, 176 420 L336 420 C360 390, 372 320, 364 210 Z" fill="${hair}" />` : ''}
  <!-- Shoulders / Stylized Attire -->
  <path d="M96 512 C108 396, 174 358, 256 358 C338 358, 404 396, 416 512 Z" fill="${theme.accent}" fill-opacity="0.28" />
  <path d="M118 512 C132 414, 186 376, 256 376 C326 376, 380 414, 394 512 Z" fill="#111827" fill-opacity="0.82" />
  <!-- Neck & Face -->
  <rect x="224" y="308" width="64" height="72" rx="26" fill="${skin}" />
  <ellipse cx="256" cy="232" rx="88" ry="104" fill="${skin}" />
  <!-- Hair Crown -->
  <path d="M164 218 C162 132, 212 106, 256 108 C304 106, 350 134, 348 218 C332 178, 300 160, 256 160 C212 160, 180 178, 164 218 Z" fill="${hair}" />
  <!-- Brows & Eyes -->
  <path d="M202 208 Q220 198 238 206" stroke="${hair}" stroke-width="5" stroke-linecap="round" fill="none" />
  <path d="M274 206 Q292 198 310 208" stroke="${hair}" stroke-width="5" stroke-linecap="round" fill="none" />
  <ellipse cx="220" cy="226" rx="14" ry="9" fill="#FFFFFF" />
  <ellipse cx="292" cy="226" rx="14" ry="9" fill="#FFFFFF" />
  <circle cx="220" cy="226" r="6.5" fill="${eyes}" />
  <circle cx="292" cy="226" r="6.5" fill="${eyes}" />
  <circle cx="222" cy="224" r="2.2" fill="#FFFFFF" />
  <circle cx="294" cy="224" r="2.2" fill="#FFFFFF" />
  <!-- Nose & Smile -->
  <path d="M256 232 L250 264 Q256 270 264 264" stroke="#000000" stroke-opacity="0.22" stroke-width="3.5" fill="none" stroke-linecap="round" />
  ${hasBeard ? `<path d="M182 268 C190 326, 224 344, 256 344 C288 344, 322 326, 330 268 C312 288, 286 296, 256 296 C226 296, 200 288, 182 268 Z" fill="${hair}" fill-opacity="0.88" />` : ''}
  <path d="M230 288 Q256 306 282 288" stroke="#9F1239" stroke-width="4.5" fill="none" stroke-linecap="round" />
  <!-- Style Pill -->
  <rect x="156" y="454" width="200" height="32" rx="16" fill="#0F172A" fill-opacity="0.72" stroke="${theme.accent}" stroke-opacity="0.55" />
  <text x="256" y="475" text-anchor="middle" fill="#F8FAFC" font-family="system-ui, -apple-system, sans-serif" font-size="13" font-weight="600">${safeLabel}</text>
</svg>`;
}

export interface LocalStudioResult {
  avatar_url: string;
  photo_id: number;
  provider: 'fwber-studio';
}

export interface LocalStudioSynthesis {
  svg: string;
  style: string;
}

/**
 * Synthesize the local studio's SVG portrait WITHOUT storing it or
 * touching the profile (Avatar Pipeline Phase 1): the job service runs
 * the safety pass and the Stage 6 mirror over the returned bytes, and the
 * photo row is created — private, classified `photo_type: 'ai'` — only
 * after both. Storage/profile side effects live in the pipeline now, not
 * in the provider.
 */
export async function synthesizeLocalAvatar(
  userId: bigint,
  style: string,
  seedExtra = '',
): Promise<LocalStudioSynthesis> {
  const [user, profile] = await Promise.all([
    prisma.users.findUnique({ where: { id: userId }, select: { name: true } }),
    prisma.user_profiles.findFirst({ where: { user_id: userId } }),
  ]);

  const svg = buildStylizedAvatarSvg({
    seed: `${userId}-${style}-${Date.now()}-${seedExtra}`,
    style,
    displayName: profile?.display_name || user?.name || 'Member',
    skinTone: profile?.skin_tone,
    hairColor: profile?.hair_color,
    eyeColor: profile?.eye_color,
    facialHair: profile?.facial_hair,
    gender: profile?.gender,
  });
  return { svg, style };
}

/**
 * Synthesize an SVG portrait with the local studio, store it under
 * UPLOAD_DIR/avatars, register it in `photos` (metadata.source 'ai',
 * provider 'fwber-studio'), and point the profile at it. Behavior preserved
 * verbatim from the original routes/avatar.ts implementation.
 */
export async function synthesizeAndStoreLocalAvatar(
  userId: bigint,
  style: string,
  seedExtra = '',
): Promise<LocalStudioResult> {
  const { svg } = await synthesizeLocalAvatar(userId, style, seedExtra);

  const uploadRoot = path.resolve(process.env.UPLOAD_DIR || 'uploads');
  const avatarDir = path.join(uploadRoot, 'avatars');
  fs.mkdirSync(avatarDir, { recursive: true });

  const filename = `avatar-${userId}-${Date.now()}.svg`;
  const diskPath = path.join(avatarDir, filename);
  fs.writeFileSync(diskPath, svg, 'utf8');

  const publicUrl = `/uploads/avatars/${filename}`;

  await prisma.user_profiles.updateMany({
    where: { user_id: userId },
    data: {
      avatar_url: publicUrl,
      avatar_status: 'completed',
    },
  });

  const photo = await prisma.photos.create({
    data: {
      user_id: userId,
      filename,
      original_filename: `ai-avatar-${style}.svg`,
      file_path: `avatars/${filename}`,
      mime_type: 'image/svg+xml',
      file_size: Buffer.byteLength(svg, 'utf8'),
      is_primary: false,
      is_private: false,
      metadata: { source: 'ai', provider: 'fwber-studio', style } as any,
    },
  });

  return {
    avatar_url: publicUrl,
    photo_id: Number(photo.id),
    provider: 'fwber-studio',
  };
}
