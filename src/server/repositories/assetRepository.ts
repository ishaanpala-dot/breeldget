import "server-only";
import { asc, eq, inArray } from "drizzle-orm";
import { type Asset, assetSchema } from "@/features/media/schema";
import type { AppDatabase } from "@/lib/db/client";
import { assets } from "@/lib/db/schema";

const toAsset = (row: typeof assets.$inferSelect): Asset => assetSchema.parse(row);

export function createAssetRepository(db: AppDatabase) {
  return {
    listByProject: (projectId: string): Asset[] =>
      db
        .select()
        .from(assets)
        .where(eq(assets.projectId, projectId))
        .orderBy(asc(assets.createdAt), assets.id)
        .all()
        .map(toAsset),

    listUnfinished: (): Asset[] =>
      db
        .select()
        .from(assets)
        .where(inArray(assets.status, ["pending", "processing"]))
        .orderBy(asc(assets.createdAt))
        .all()
        .map(toAsset),

    find(id: string): Asset | null {
      const row = db.select().from(assets).where(eq(assets.id, id)).get();
      return row ? toAsset(row) : null;
    },

    insert(asset: Asset) {
      db.insert(assets).values(asset).run();
    },

    update(id: string, change: Partial<Pick<Asset, "status" | "error" | "proxyPath">>) {
      db.update(assets).set(change).where(eq(assets.id, id)).run();
    },

    delete(id: string) {
      db.delete(assets).where(eq(assets.id, id)).run();
    },
  };
}

export type AssetRepository = ReturnType<typeof createAssetRepository>;
