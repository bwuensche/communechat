// S3 upload utilities for server icons

import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { nanoid } from 'nanoid';

// Configuration for MinIO (S3-compatible storage)
const s3Client = new S3Client({
  endpoint: process.env.S3_ENDPOINT || 'http://localhost:9000',
  region: process.env.S3_REGION || 'us-east-1',
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY || 'commune',
    secretAccessKey: process.env.S3_SECRET_KEY || 'commune123',
  },
  forcePathStyle: true, // Required for MinIO
});

const BUCKET_NAME = process.env.S3_BUCKET || 'commune-assets';
const MAX_FILE_SIZE = 8 * 1024 * 1024; // 8MB
const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/gif'];

export interface UploadResult {
  url: string;
  key: string;
}

export class UploadError extends Error {
  constructor(
    public code: 'FILE_TOO_LARGE' | 'INVALID_TYPE' | 'UPLOAD_FAILED',
    message: string
  ) {
    super(message);
  }
}

/**
 * Upload server icon to S3
 * Returns public URL for the uploaded file
 */
export async function uploadServerIcon(file: File): Promise<UploadResult> {
  // Validate file size
  if (file.size > MAX_FILE_SIZE) {
    throw new UploadError('FILE_TOO_LARGE', 'Icon must be under 8MB');
  }

  // Validate file type
  if (!ALLOWED_TYPES.includes(file.type)) {
    throw new UploadError(
      'INVALID_TYPE',
      'Icon must be PNG, JPG, or GIF'
    );
  }

  // Generate unique key
  const extension = file.name.split('.').pop() || 'png';
  const key = `server-icons/${nanoid()}.${extension}`;

  try {
    // Convert File to Buffer for S3
    const buffer = Buffer.from(await file.arrayBuffer());

    const command = new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: key,
      Body: buffer,
      ContentType: file.type,
      ACL: 'public-read', // Make publicly accessible
    });

    await s3Client.send(command);

    // Construct public URL
    const url = `${process.env.S3_PUBLIC_URL || 'http://localhost:9000'}/${BUCKET_NAME}/${key}`;

    return { url, key };
  } catch (error) {
    console.error('S3 upload error:', error);
    throw new UploadError('UPLOAD_FAILED', 'Failed to upload icon');
  }
}

/**
 * Delete server icon from S3
 */
export async function deleteServerIcon(key: string): Promise<void> {
  try {
    const command = new DeleteObjectCommand({
      Bucket: BUCKET_NAME,
      Key: key,
    });

    await s3Client.send(command);
  } catch (error) {
    console.error('S3 delete error:', error);
    // Don't throw - deletion is not critical
  }
}
