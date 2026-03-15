// Upload progress store (F009)
// Tracks file upload progress for display in the UI

import { create } from "zustand";

// Upload progress entry
export interface UploadProgress {
  fileId: string;
  filename: string;
  progress: number; // 0-100
  error?: string;
}

interface UploadState {
  uploadingFiles: UploadProgress[];

  // Actions
  addUpload: (fileId: string, filename: string) => void;
  updateUploadProgress: (fileId: string, progress: number) => void;
  markUploadComplete: (fileId: string) => void;
  markUploadFailed: (fileId: string, error: string) => void;
  clearUploadProgress: () => void;
}

export const useUploadStore = create<UploadState>((set) => ({
  uploadingFiles: [],

  addUpload: (fileId: string, filename: string) => {
    set((state) => ({
      uploadingFiles: [
        ...state.uploadingFiles,
        { fileId, filename, progress: 0 },
      ],
    }));
  },

  updateUploadProgress: (fileId: string, progress: number) => {
    set((state) => ({
      uploadingFiles: state.uploadingFiles.map((u) =>
        u.fileId === fileId ? { ...u, progress } : u,
      ),
    }));
  },

  markUploadComplete: (fileId: string) => {
    set((state) => ({
      uploadingFiles: state.uploadingFiles.map((u) =>
        u.fileId === fileId ? { ...u, progress: 100 } : u,
      ),
    }));
  },

  markUploadFailed: (fileId: string, error: string) => {
    set((state) => ({
      uploadingFiles: state.uploadingFiles.map((u) =>
        u.fileId === fileId ? { ...u, error } : u,
      ),
    }));
  },

  clearUploadProgress: () => {
    set({ uploadingFiles: [] });
  },
}));
