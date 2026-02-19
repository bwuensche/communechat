/**
 * useToast Hook
 * Convenience hook for creating toast notifications
 *
 * @example
 * const toast = useToast();
 * toast.success('Saved!', 'Your changes have been saved.');
 * toast.error('Error', 'Something went wrong.');
 */

import { useCallback } from "react";
import { useToastStore, ToastType } from "../stores/toast";

interface ToastOptions {
  duration?: number;
  action?: {
    label: string;
    onClick: () => void;
  };
}

export function useToast() {
  const addToast = useToastStore((state) => state.addToast);
  const removeToast = useToastStore((state) => state.removeToast);
  const clearAll = useToastStore((state) => state.clearAll);

  const createToast = useCallback(
    (
      type: ToastType,
      title: string,
      message?: string,
      options?: ToastOptions,
    ) => {
      return addToast({
        type,
        title,
        message,
        ...options,
      });
    },
    [addToast],
  );

  return {
    /**
     * Show a success toast
     */
    success: useCallback(
      (title: string, message?: string, options?: ToastOptions) =>
        createToast("success", title, message, options),
      [createToast],
    ),

    /**
     * Show an error toast
     */
    error: useCallback(
      (title: string, message?: string, options?: ToastOptions) =>
        createToast("error", title, message, options),
      [createToast],
    ),

    /**
     * Show a warning toast
     */
    warning: useCallback(
      (title: string, message?: string, options?: ToastOptions) =>
        createToast("warning", title, message, options),
      [createToast],
    ),

    /**
     * Show an info toast
     */
    info: useCallback(
      (title: string, message?: string, options?: ToastOptions) =>
        createToast("info", title, message, options),
      [createToast],
    ),

    /**
     * Dismiss a specific toast by ID
     */
    dismiss: removeToast,

    /**
     * Dismiss all toasts
     */
    dismissAll: clearAll,

    /**
     * Show a toast with undo action
     */
    withUndo: useCallback(
      (title: string, message: string | undefined, onUndo: () => void) => {
        return addToast({
          type: "info",
          title,
          message,
          duration: 8000,
          action: {
            label: "Undo",
            onClick: onUndo,
          },
        });
      },
      [addToast],
    ),

    /**
     * Show a promise-based toast (loading → success/error)
     */
    promise: useCallback(
      async <T>(
        promise: Promise<T>,
        {
          loading,
          success,
          error,
        }: {
          loading: string;
          success: string | ((data: T) => string);
          error: string | ((err: Error) => string);
        },
      ): Promise<T> => {
        const loadingId = addToast({
          type: "info",
          title: loading,
          duration: 0, // Don't auto-dismiss
        });

        try {
          const result = await promise;
          removeToast(loadingId);
          addToast({
            type: "success",
            title: typeof success === "function" ? success(result) : success,
          });
          return result;
        } catch (err) {
          removeToast(loadingId);
          addToast({
            type: "error",
            title: typeof error === "function" ? error(err as Error) : error,
          });
          throw err;
        }
      },
      [addToast, removeToast],
    ),
  };
}

export default useToast;
