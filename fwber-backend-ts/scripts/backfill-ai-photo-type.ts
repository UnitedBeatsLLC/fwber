/**
 * backfill-ai-photo-type.ts — Avatar Pipeline Phase 1 deploy artifact.
 *
 * Corrects the classification of AI-generated photos created before
 * Phase 1: the pre-pipeline code created them with the `photos.photo_type`
 * default ("real") and marked them only in metadata. This script sets
 * `photo_type = 'ai'` on exactly the rows whose metadata carries the AI
 * markers the pipeline inventory identified:
 *
 *   metadata.source === 'ai'   OR   metadata.ai_generated === true
 *
 * Rows without those markers are never touched — a real photo is never
 * reclassified by guesswork.
 *
 * DEPLOYABLE ARTIFACT ONLY. It is NOT run against production by the build;
 * it executes in a deploy window. Default mode is a dry run (counts only);
 * pass --apply to write.
 *
 *   npx tsx scripts/backfill-ai-photo-type.ts           # dry run
 *   npx tsx scripts/backfill-ai-photo-type.ts --apply   # write
 */
import prisma from '../src/lib/prisma.js';

export interface AiPhotoCandidate {
  id: bigint;
  photo_type: string;
  metadata: unknown;
}

export function isAiGeneratedPhoto(photo: AiPhotoCandidate): boolean {
  const metadata = photo?.metadata;
  if (!metadata || typeof metadata !== 'object') return false;
  const m = metadata as Record<string, unknown>;
  return m.source === 'ai' || m.ai_generated === true;
}

export async function backfillAiPhotoTypes(
  client: any,
  opts: { apply?: boolean } = {},
): Promise<{ scanned: number; matched: number; updated: number }> {
  const apply = Boolean(opts.apply);
  const rows: AiPhotoCandidate[] = await client.photos.findMany({
    where: { photo_type: { not: 'ai' } },
    select: { id: true, photo_type: true, metadata: true },
  });
  const targets = rows.filter(isAiGeneratedPhoto);
  let updated = 0;
  if (apply) {
    for (const target of targets) {
      await client.photos.update({
        where: { id: target.id },
        data: { photo_type: 'ai' },
      });
      updated++;
    }
  }
  return { scanned: rows.length, matched: targets.length, updated };
}

const invokedDirectly = process.argv[1]?.includes('backfill-ai-photo-type') ?? false;
if (invokedDirectly) {
  const apply = process.argv.includes('--apply');
  backfillAiPhotoTypes(prisma, { apply })
    .then(async (result) => {
      console.log(
        `[backfill-ai-photo-type] mode=${apply ? 'apply' : 'dry-run'} scanned=${result.scanned} matched=${result.matched} updated=${result.updated}`,
      );
      await prisma.$disconnect?.();
    })
    .catch(async (err) => {
      console.error('[backfill-ai-photo-type] failed:', err?.message || err);
      await prisma.$disconnect?.();
      process.exit(1);
    });
}
