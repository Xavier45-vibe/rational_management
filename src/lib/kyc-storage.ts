import "server-only";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

export class KycStorageConfigurationError extends Error {
  constructor() {
    super("Private KYC document storage is not configured.");
    this.name = "KycStorageConfigurationError";
  }
}

let cachedClient: { signature: string; client: S3Client; bucket: string } | null = null;

export function isKycStorageConfigured(): boolean {
  return [
    process.env.KYC_R2_ACCOUNT_ID,
    process.env.KYC_R2_ACCESS_KEY_ID,
    process.env.KYC_R2_SECRET_ACCESS_KEY,
    process.env.KYC_R2_BUCKET,
  ].every((value) => Boolean(value?.trim()));
}

function getStorage(): { client: S3Client; bucket: string } {
  const accountId = process.env.KYC_R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.KYC_R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.KYC_R2_SECRET_ACCESS_KEY?.trim();
  const bucket = process.env.KYC_R2_BUCKET?.trim();
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
    throw new KycStorageConfigurationError();
  }

  const signature = `${accountId}:${accessKeyId}:${secretAccessKey}:${bucket}`;
  if (!cachedClient || cachedClient.signature !== signature) {
    cachedClient?.client.destroy();
    cachedClient = {
      signature,
      bucket,
      client: new S3Client({
        region: "auto",
        endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
        forcePathStyle: true,
        credentials: { accessKeyId, secretAccessKey },
      }),
    };
  }
  return { client: cachedClient.client, bucket: cachedClient.bucket };
}

export async function downloadKycObject(key: string): Promise<ReadableStream<Uint8Array>> {
  const { client, bucket } = getStorage();
  const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if (!result.Body) throw new Error("The KYC document is missing from private storage.");
  return result.Body.transformToWebStream();
}

export async function deleteKycObject(key: string): Promise<void> {
  const { client, bucket } = getStorage();
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}
