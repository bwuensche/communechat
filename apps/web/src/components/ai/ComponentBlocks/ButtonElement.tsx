import { useState } from "react";
import type {
  ButtonElement as ButtonElementType,
  ModalSpec,
} from "@commune/types";
import { useMessagesStore } from "../../../stores/messages";
import { ModalOverlay } from "./ModalOverlay";
import styles from "./ComponentBlocks.module.css";

interface ButtonElementProps {
  element: ButtonElementType;
  messageId: string;
  channelId: string;
  modal?: ModalSpec;
}

function getButtonStyleClass(style?: string): string {
  switch (style) {
    case "secondary":
      return styles.buttonSecondary ?? "";
    case "success":
      return styles.buttonSuccess ?? "";
    case "danger":
      return styles.buttonDanger ?? "";
    default:
      return styles.buttonPrimary ?? "";
  }
}

export function ButtonElement({
  element,
  messageId,
  channelId,
  modal,
}: ButtonElementProps) {
  const [showModal, setShowModal] = useState(false);
  const sendComponentInteraction = useMessagesStore(
    (s) => s.sendComponentInteraction,
  );

  const handleClick = () => {
    if (element.url) {
      window.open(element.url, "_blank", "noopener,noreferrer");
    } else if (modal && element.action === modal.triggerAction) {
      setShowModal(true);
    } else {
      sendComponentInteraction(messageId, channelId, element.action, "button");
    }
  };

  const variantClass = getButtonStyleClass(element.style);

  const button = (
    <button
      type="button"
      className={`${styles.button} ${variantClass}`}
      onClick={handleClick}
      disabled={element.disabled}
    >
      {element.label}
    </button>
  );

  return (
    <>
      {element.trustCue ? (
        <div className={styles.buttonWithTrustCue}>
          {button}
          <span className={styles.trustCue}>{element.trustCue}</span>
        </div>
      ) : (
        button
      )}
      {showModal && modal && (
        <ModalOverlay
          modal={modal}
          messageId={messageId}
          channelId={channelId}
          onClose={() => setShowModal(false)}
        />
      )}
    </>
  );
}
