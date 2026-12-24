/**
 * 画像の保存先（オブジェクトストレージ）。アプリは「保存・取得・削除」だけを使い、
 * 本番・開発では S3 互換のストレージ（S3 API）、テストではメモリ上の保存先を使う。
 */
import {
  CreateBucketCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

export type StoredObject = { body: Uint8Array; contentType: string };

export interface ObjectStorage {
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  /** なければ null */
  get(key: string): Promise<StoredObject | null>;
  /** まとめて削除する（ないキーは無視する） */
  delete(keys: readonly string[]): Promise<void>;
}

export function createS3Storage(config: {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
}): ObjectStorage & { ensureBucket(): Promise<void> } {
  const s3 = new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: config.forcePathStyle,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
  });
  const Bucket = config.bucket;

  return {
    async put(key, body, contentType) {
      await s3.send(new PutObjectCommand({ Bucket, Key: key, Body: body, ContentType: contentType }));
    },
    async get(key) {
      try {
        const res = await s3.send(new GetObjectCommand({ Bucket, Key: key }));
        return { body: await res.Body!.transformToByteArray(), contentType: res.ContentType ?? "application/octet-stream" };
      } catch (e) {
        if (e instanceof NoSuchKey || (e as { name?: string }).name === "NoSuchKey") return null;
        throw e;
      }
    },
    async delete(keys) {
      if (keys.length === 0) return;
      const res = await s3.send(new DeleteObjectsCommand({ Bucket, Delete: { Objects: keys.map((Key) => ({ Key })) } }));
      if (res.Errors?.length) throw new Error(`画像の削除に失敗しました: ${res.Errors.map((e) => e.Key).join(", ")}`);
    },
    /**
     * 開発用: バケットがなければ作る（本番のバケットは別途用意する）。
     * ストレージのコンテナを起動した直後は接続を受け付けないことがあるので、少し待ってやり直す
     */
    async ensureBucket() {
      for (let attempt = 1; ; attempt++) {
        try {
          await s3.send(new HeadBucketCommand({ Bucket }));
          return;
        } catch (e) {
          const status = (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
          // 404 はバケットがない（ストレージには届いている）
          if (status === 404) {
            await s3.send(new CreateBucketCommand({ Bucket }));
            return;
          }
          if (attempt >= 10) throw e;
          await new Promise((r) => setTimeout(r, 1000));
        }
      }
    },
  };
}

/** テスト用: メモリ上の保存先 */
export function createMemoryStorage(): ObjectStorage & { keys(): string[] } {
  const objects = new Map<string, StoredObject>();
  return {
    async put(key, body, contentType) {
      objects.set(key, { body, contentType });
    },
    async get(key) {
      return objects.get(key) ?? null;
    },
    async delete(keys) {
      for (const key of keys) objects.delete(key);
    },
    keys: () => [...objects.keys()].sort(),
  };
}
