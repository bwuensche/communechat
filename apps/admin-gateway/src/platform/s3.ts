import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "admin-gateway", "s3"]);

function getS3Credentials(): { accessKeyId: string; secretAccessKey: string } {
  const accessKeyId = process.env.S3_ACCESS_KEY;
  const secretAccessKey = process.env.S3_SECRET_KEY;

  if (!accessKeyId || !secretAccessKey) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "FATAL: S3_ACCESS_KEY and S3_SECRET_KEY must be set in production",
      );
    }

    return {
      accessKeyId: "commune",
      secretAccessKey: "commune123",
    };
  }

  return { accessKeyId, secretAccessKey };
}

const s3Client = new S3Client({
  endpoint: process.env.S3_ENDPOINT || "http://127.0.0.1:8333",
  region: process.env.S3_REGION || "us-east-1",
  credentials: getS3Credentials(),
  forcePathStyle: true,
});

const FILES_BUCKET = process.env.S3_BUCKET_FILES || "commune-files";

export async function getFileContent(key: string): Promise<ArrayBuffer | null> {
  try {
    const command = new GetObjectCommand({
      Bucket: FILES_BUCKET,
      Key: key,
    });

    const response = await s3Client.send(command);
    if (!response.Body) {
      return null;
    }

    const chunks: Uint8Array[] = [];
    let totalLength = 0;
    for await (const chunk of response.Body as AsyncIterable<Uint8Array>) {
      chunks.push(chunk);
      totalLength += chunk.byteLength;
    }

    const result = new Uint8Array(totalLength);
    let offset = 0;
    for (const chunk of chunks) {
      result.set(chunk, offset);
      offset += chunk.byteLength;
    }

    return result.buffer as ArrayBuffer;
  } catch (error) {
    log.error("Failed to fetch feedback attachment from S3", { error });
    return null;
  }
}
