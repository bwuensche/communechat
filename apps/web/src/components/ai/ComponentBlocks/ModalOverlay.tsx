import { useState, useId } from "react";
import type { ModalSpec } from "@commune/types";
import { useMessagesStore } from "../../../stores/messages";
import { useFocusTrap } from "../../../hooks/useFocusTrap";
import styles from "./ModalOverlay.module.css";

interface ModalOverlayProps {
  modal: ModalSpec;
  messageId: string;
  channelId: string;
  onClose: () => void;
}

export function ModalOverlay({
  modal,
  messageId,
  channelId,
  onClose,
}: ModalOverlayProps) {
  const modalId = useId();
  const sendComponentInteraction = useMessagesStore(
    (s) => s.sendComponentInteraction,
  );

  // Initialize form values from defaults
  const [formValues, setFormValues] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const field of modal.fields) {
      initial[field.name] = field.defaultValue || "";
    }
    return initial;
  });

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const focusTrapRef = useFocusTrap<HTMLDivElement>({
    isActive: true,
    autoFocus: true,
    restoreFocus: true,
  });

  const handleFieldChange = (name: string, value: string) => {
    setFormValues((prev) => ({ ...prev, [name]: value }));
    // Clear error on change
    if (fieldErrors[name]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
  };

  const validateFields = (): boolean => {
    const errors: Record<string, string> = {};
    for (const field of modal.fields) {
      const value = formValues[field.name] || "";
      if (field.required && value.length === 0) {
        errors[field.name] = `${field.label} is required`;
      } else if (
        field.minLength &&
        value.length > 0 &&
        value.length < field.minLength
      ) {
        errors[field.name] = `Minimum ${field.minLength} characters`;
      } else if (field.maxLength && value.length > field.maxLength) {
        errors[field.name] = `Maximum ${field.maxLength} characters`;
      }
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = () => {
    if (!validateFields()) return;
    sendComponentInteraction(
      messageId,
      channelId,
      modal.triggerAction,
      "modal-submit",
      undefined,
      formValues,
    );
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      onClose();
    }
  };

  return (
    <div className={styles.overlay} onClick={onClose} onKeyDown={handleKeyDown}>
      <div
        ref={focusTrapRef}
        className={styles.modal}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${modalId}-title`}
      >
        <h2 id={`${modalId}-title`} className={styles.title}>
          {modal.title}
        </h2>

        <div className={styles.fields}>
          {modal.fields.map((field) => (
            <div key={field.name} className={styles.fieldGroup}>
              <label
                className={styles.fieldLabel}
                htmlFor={`${modalId}-${field.name}`}
              >
                {field.label}
                {field.required && (
                  <span className={styles.fieldRequired}>*</span>
                )}
              </label>

              {field.type === "text" && (
                <input
                  id={`${modalId}-${field.name}`}
                  type="text"
                  className={`${styles.fieldInput} ${fieldErrors[field.name] ? styles.fieldError : ""}`}
                  value={formValues[field.name] || ""}
                  onChange={(e) =>
                    handleFieldChange(field.name, e.target.value)
                  }
                  placeholder={field.placeholder}
                  minLength={field.minLength}
                  maxLength={field.maxLength}
                  aria-invalid={!!fieldErrors[field.name]}
                  aria-describedby={
                    fieldErrors[field.name]
                      ? `${modalId}-${field.name}-error`
                      : undefined
                  }
                />
              )}

              {field.type === "textarea" && (
                <textarea
                  id={`${modalId}-${field.name}`}
                  className={`${styles.fieldInput} ${styles.fieldTextarea} ${fieldErrors[field.name] ? styles.fieldError : ""}`}
                  value={formValues[field.name] || ""}
                  onChange={(e) =>
                    handleFieldChange(field.name, e.target.value)
                  }
                  placeholder={field.placeholder}
                  minLength={field.minLength}
                  maxLength={field.maxLength}
                  aria-invalid={!!fieldErrors[field.name]}
                  aria-describedby={
                    fieldErrors[field.name]
                      ? `${modalId}-${field.name}-error`
                      : undefined
                  }
                />
              )}

              {field.type === "select" && field.options && (
                <select
                  id={`${modalId}-${field.name}`}
                  className={`${styles.fieldInput} ${styles.fieldSelect}`}
                  value={formValues[field.name] || ""}
                  onChange={(e) =>
                    handleFieldChange(field.name, e.target.value)
                  }
                >
                  <option value="">{field.placeholder || "Select..."}</option>
                  {field.options.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              )}

              {field.type === "toggle" && (
                <div className={styles.toggleGroup}>
                  <button
                    type="button"
                    id={`${modalId}-${field.name}`}
                    className={`${styles.toggle} ${formValues[field.name] === "true" ? styles.toggleActive : ""}`}
                    onClick={() =>
                      handleFieldChange(
                        field.name,
                        formValues[field.name] === "true" ? "false" : "true",
                      )
                    }
                    role="switch"
                    aria-checked={formValues[field.name] === "true"}
                  />
                  <span className={styles.toggleLabel}>
                    {formValues[field.name] === "true" ? "On" : "Off"}
                  </span>
                </div>
              )}

              {fieldErrors[field.name] && (
                <span
                  id={`${modalId}-${field.name}-error`}
                  className={styles.fieldErrorText}
                  role="alert"
                >
                  {fieldErrors[field.name]}
                </span>
              )}
            </div>
          ))}
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.cancelButton}
            onClick={onClose}
          >
            {modal.cancelLabel || "Cancel"}
          </button>
          <button
            type="button"
            className={styles.submitButton}
            onClick={handleSubmit}
          >
            {modal.submitLabel || "Submit"}
          </button>
        </div>
      </div>
    </div>
  );
}
