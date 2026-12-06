import type { Asset } from '../../domain/asset/index.js';
import {
  type AllocationDimension, type BucketRef, STATIC_DIMENSIONS, classifyAsset,
} from '../../domain/classification/index.js';

export interface ClassificationRepository {
  allAssets(): Promise<Asset[]>;
  /** Substitui a classificação PADRÃO (user_id null) do ativo nas dimensões informadas. */
  replaceDefaultClassifications(assetId: string, entries: readonly { dimension: AllocationDimension; bucketCode: string }[]): Promise<void>;
  /** Ativos na carteira atual do usuário cujo ticker/nome contém `query`. */
  findHeldAssets(userId: string, query: string): Promise<Asset[]>;
  /** `bucket` null remove o override (volta ao padrão). */
  setUserClassification(userId: string, assetId: string, dimension: AllocationDimension, bucket: BucketRef | null): Promise<void>;
  buckets(userId: string, dimension: AllocationDimension): Promise<BucketRef[]>;
}

export class AmbiguousAssetError extends Error {
  constructor(readonly query: string, readonly matches: readonly Asset[]) {
    super(
      matches.length === 0
        ? `Nenhum ativo da carteira corresponde a "${query}"`
        : `"${query}" corresponde a ${matches.length} ativos: ${matches.slice(0, 8).map((a) => a.ticker ?? a.name).join('; ')}`,
    );
    this.name = 'AmbiguousAssetError';
  }
}

/**
 * Classificação: regras padrão (recalculáveis quando melhoram) + override do usuário, que
 * nunca é tocado pelo recálculo e sempre prevalece na consolidação.
 */
export class ClassificationService {
  constructor(private readonly repo: ClassificationRepository) {}

  buckets(userId: string, dimension: AllocationDimension): Promise<BucketRef[]> {
    return this.repo.buckets(userId, dimension);
  }

  /** Reaplica as regras padrão atuais a todos os ativos. Retorna quantos foram reclassificados. */
  async refreshDefaults(): Promise<number> {
    const all = await this.repo.allAssets();
    for (const asset of all) {
      const c = classifyAsset(asset);
      const entries = STATIC_DIMENSIONS.flatMap((d) => (c[d] ? [{ dimension: d, bucketCode: c[d] as string }] : []));
      await this.repo.replaceDefaultClassifications(asset.id, entries);
    }
    return all.length;
  }

  /**
   * Define (ou, com `bucketCode` null, remove) o override do usuário. `query` identifica o
   * ativo pelo ticker exato ou por trecho do nome — precisa resultar em um único ativo.
   */
  async override(userId: string, query: string, dimension: AllocationDimension, bucketCode: string | null): Promise<{ asset: Asset; bucket: BucketRef | null }> {
    const matches = await this.repo.findHeldAssets(userId, query);
    const exact = matches.filter((a) => a.ticker?.toUpperCase() === query.toUpperCase());
    const chosen = exact.length === 1 ? exact : matches;
    if (chosen.length !== 1) throw new AmbiguousAssetError(query, chosen);
    const asset = chosen[0] as Asset;
    return { asset, bucket: await this.overrideById(userId, asset.id, dimension, bucketCode) };
  }

  /** Override pelo id do ativo (usado pela aplicação em lote das pendências). */
  async overrideById(userId: string, assetId: string, dimension: AllocationDimension, bucketCode: string | null): Promise<BucketRef | null> {
    if (bucketCode === null) {
      await this.repo.setUserClassification(userId, assetId, dimension, null);
      return null;
    }
    const buckets = await this.repo.buckets(userId, dimension);
    const bucket = buckets.find((b) => b.code.toUpperCase() === bucketCode.toUpperCase());
    if (!bucket) throw new Error(`Bucket "${bucketCode}" não existe em ${dimension}. Opções: ${buckets.map((b) => b.code).join(', ')}`);
    await this.repo.setUserClassification(userId, assetId, dimension, bucket);
    return bucket;
  }
}
