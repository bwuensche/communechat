/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_S3_PUBLIC_URL?: string;
  readonly VITE_S3_BUCKET_FILES?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
