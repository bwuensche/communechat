// Stream chat overlay component (F014)

import { useState, useRef, useEffect } from "react";
import { useStreamStore } from "../../../stores/stream";
import styles from "./StreamChat.module.css";

export function StreamChat() {
  const { chatMessages, sendChatMessage, chatInputVisible, toggleChatInput } =
    useStreamStore();
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = message.trim();
    if (!content || sending) return;

    setSending(true);
    setMessage("");
    await sendChatMessage(content);
    setSending(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <span className={styles.title}>Stream Chat</span>
        <button
          className={styles.toggleButton}
          onClick={toggleChatInput}
          title={chatInputVisible ? "Hide chat input" : "Show chat input"}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            {chatInputVisible ? (
              <path d="M12 4l-1.41 1.41L16.17 11H4v2h12.17l-5.58 5.59L12 20l8-8z" />
            ) : (
              <path d="M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 14H4V8h16v10z" />
            )}
          </svg>
        </button>
      </div>

      <div className={styles.messages}>
        {chatMessages.length === 0 ? (
          <div className={styles.empty}>
            <p>No messages yet</p>
            <p className={styles.emptySubtext}>Be the first to chat!</p>
          </div>
        ) : (
          chatMessages.map((msg) => (
            <div key={msg.id} className={styles.message}>
              <span className={styles.author}>{msg.authorUsername}</span>
              <span className={styles.content}>{msg.content}</span>
            </div>
          ))
        )}
        <div ref={messagesEndRef} />
      </div>

      {chatInputVisible && (
        <form className={styles.inputArea} onSubmit={handleSubmit}>
          <input
            className={styles.input}
            type="text"
            placeholder="Send a message..."
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={handleKeyDown}
            maxLength={500}
            disabled={sending}
          />
          <button
            className={styles.sendButton}
            type="submit"
            disabled={!message.trim() || sending}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
            </svg>
          </button>
        </form>
      )}
    </div>
  );
}
