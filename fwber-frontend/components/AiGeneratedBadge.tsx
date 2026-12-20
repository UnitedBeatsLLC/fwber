/**
 * AiGeneratedBadge — the visible half of ruling R3's AI marking.
 *
 * Every AI-generated photo/avatar display surface renders this badge so a
 * generated image is never presented as a real photo. The machine-readable
 * half is `photo_type: 'ai'` + metadata on the photo row (backend).
 */
export default function AiGeneratedBadge({ className = '' }: { className?: string }) {
  return (
    <span
      data-testid="ai-generated-badge"
      className={`inline-flex items-center gap-1 rounded bg-black/60 px-2 py-1 text-xs font-semibold text-white ${className}`}
    >
      AI
    </span>
  )
}

/** True when a photo record is AI-generated, by classification or metadata. */
export function isAiPhoto(photo: {
  photo_type?: string | null
  metadata?: { source?: string | null; ai_generated?: boolean | null } | null
}): boolean {
  return photo.photo_type === 'ai' || photo.metadata?.source === 'ai' || photo.metadata?.ai_generated === true
}
