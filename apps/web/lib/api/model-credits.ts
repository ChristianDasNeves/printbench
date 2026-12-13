import { eq, inArray } from 'drizzle-orm'
import { schema, type Database } from '@pb/db'

// Fetch names for the page in one query so clients needn't load a full file list per card.
export async function withModelCredits<T extends { publicId: string }>(db: Database, items: T[]) {
  if (!items.length) return []
  const { models, creators, collections, collectionModels } = schema
  const rows = await db
    .select({
      publicId: models.publicId,
      creator: { id: creators.id, name: creators.name },
      collection: { id: collections.id, name: collections.name },
    })
    .from(models)
    .leftJoin(creators, eq(models.creatorId, creators.id))
    .leftJoin(collectionModels, eq(collectionModels.modelId, models.id))
    .leftJoin(collections, eq(collections.id, collectionModels.collectionId))
    .where(
      inArray(
        models.publicId,
        items.map((item) => item.publicId),
      ),
    )
    .orderBy(collections.name)
  type Entry = { id: string; name: string }
  const credits = new Map<string, { creator: Entry | null; collections: Entry[] }>()
  for (const row of rows) {
    const credit = credits.get(row.publicId) ?? { creator: row.creator, collections: [] as Entry[] }
    if (row.collection) credit.collections.push(row.collection)
    credits.set(row.publicId, credit)
  }
  return items.map((item) => ({ ...item, ...credits.get(item.publicId) }))
}
