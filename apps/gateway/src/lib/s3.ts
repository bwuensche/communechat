// S3 upload utilities for server icons and file attachments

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
const PUBLIC_URL = process.env.S3_PUBLIC_URL || 'http://localhost:9000';

// Server icon limits
const MAX_ICON_SIZE = 8 * 1024 * 1024; // 8MB
const ALLOWED_ICON_TYPES = ['image/png', 'image/jpeg', 'image/gif'];

// File upload limits (F009)
export const MAX_FILE_SIZE = 25 * 1024 * 1024; // 25MB
export const ALLOWED_FILE_TYPES = [
  // Images
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  // Documents
  'application/pdf',
  'text/plain',
  // Archives
  'application/zip',
  'application/x-zip-compressed',
];

// Legacy alias for backward compatibility
const MAX_FILE_SIZE_LEGACY = MAX_ICON_SIZE;
const ALLOWED_TYPES = ALLOWED_ICON_TYPES;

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
  if (file.size > MAX_ICON_SIZE) {
    throw new UploadError('FILE_TOO_LARGE', 'Icon must be under 8MB');
  }

  // Validate file type
  if (!ALLOWED_ICON_TYPES.includes(file.type)) {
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
    const url = `${PUBLIC_URL}/${BUCKET_NAME}/${key}`;

    return { url, key };
  } catch (error) {
    console.error('S3 upload error:', error);
    throw new UploadError('UPLOAD_FAILED', 'Failed to upload icon');
  }
}

/**
 * Upload a file to S3 (F009)
 * Returns public URL for the uploaded file
 */
export async function uploadFile(
  buffer: Buffer,
  key: string,
  contentType: string
): Promise<UploadResult> {
  try {
    const command = new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: key,
      Body: buffer,
      ContentType: contentType,
      ACL: 'public-read',
    });

    await s3Client.send(command);

    const url = `${PUBLIC_URL}/${BUCKET_NAME}/${key}`;
    return { url, key };
  } catch (error) {
    console.error('S3 upload error:', error);
    throw new UploadError('UPLOAD_FAILED', 'Failed to upload file');
  }
}

/**
 * Delete a file from S3 (F009)
 */
export async function deleteFile(key: string): Promise<void> {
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

/**
 * Construct public URL for a file key
 */
export function getFileUrl(key: string): string {
  return `${PUBLIC_URL}/${BUCKET_NAME}/${key}`;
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
