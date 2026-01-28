// Channel list sidebar component

import { useState } from "react";
import type { Channel, Category } from "@commune/types";
import { useChannelStore } from "../../stores/channels";
import { useDMStore } from "../../stores/dms";
import { useUnreadStore } from "../../stores/unread";
import { VoiceChannel } from "../VoiceChannel";
import styles from "./ChannelList.module.css";

interface CategoryWithChannels extends Category {
  channels: Channel[];
}

interface ChannelListProps {
  serverId: string;
  canManageChannels: boolean;
  onCreateChannel: (categoryId?: string) => void;
  onCreateCategory: () => void;
  onEditChannel: (channel: Channel) => void;
  onEditCategory: (category: Category) => void;
}

export function ChannelList({
  serverId,
  canManageChannels,
  onCreateChannel,
  onCreateCategory,
  onEditChannel,
  onEditCategory,
}: ChannelListProps) {
  const { categories, uncategorized, currentChannel, selectChannel } =
    useChannelStore();
  const closeConversation = useDMStore((state) => state.closeConversation);
  const { unreadCounts } = useUnreadStore();

  const [collapsedCategories, setCollapsedCategories] = useState<Set<string>>(
    new Set(),
  );

  const toggleCategory = (categoryId: string) => {
    setCollapsedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(categoryId)) {
        next.delete(categoryId);
      } else {
        next.add(categoryId);
      }
      return next;
    });
  };

  const renderChannel = (channel: Channel) => {
    // Use VoiceChannel component for voice channels
    if (channel.type === "voice") {
      return (
        <VoiceChannel
          key={channel.id}
          channel={channel}
          isActive={currentChannel?.id === channel.id}
          onSelect={() => {
            closeConversation();
            selectChannel(channel.id);
          }}
          onEdit={() => onEditChannel(channel)}
          canManage={canManageChannels}
        />
      );
    }

    // F036: Get unread info for this channel
    const unreadInfo = unreadCounts.get(channel.id);
    const hasUnread = unreadInfo?.hasUnread ?? false;
    const hasMention = unreadInfo?.hasMention ?? false;
    const mentionCount = unreadInfo?.mentionCount ?? 0;
    const isActive = currentChannel?.id === channel.id;

    // Build CSS classes
    const channelClasses = [
      styles.channel,
      isActive ? styles.active : "",
      hasUnread && !isActive ? styles.hasUnread : "",
      hasMention && !isActive ? styles.hasMention : "",
    ]
      .filter(Boolean)
      .join(" ");

    // Text channel rendering
    return (
      <div
        key={channel.id}
        className={channelClasses}
        onClick={() => {
          closeConversation();
          selectChannel(channel.id);
        }}
        onContextMenu={(e) => {
          if (canManageChannels) {
            e.preventDefault();
            onEditChannel(channel);
          }
        }}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            closeConversation();
            selectChannel(channel.id);
          }
        }}
      >
        {/* F036: Unread indicator bar */}
        {hasUnread && !isActive && (
          <span
            className={`${styles.unreadIndicator} ${hasMention ? styles.mentionIndicator : ""}`}
            aria-hidden="true"
          />
        )}
        <span className={styles.channelIcon}>
          <span>#</span>
        </span>
        <span className={styles.channelName}>{channel.name}</span>
        {/* F036: Mention badge */}
        {hasMention && !isActive && (
          <span
            className={styles.mentionBadge}
            title={`${mentionCount} mention${mentionCount !== 1 ? "s" : ""}`}
          >
            {mentionCount > 99 ? "99+" : mentionCount}
          </span>
        )}
        {/* F036: Unread dot (only if unread but no mentions) */}
        {hasUnread && !hasMention && !isActive && (
          <span className={styles.unreadDot} aria-label="Unread messages" />
        )}
        {canManageChannels && (
          <button
            className={styles.editButton}
            onClick={(e) => {
              e.stopPropagation();
              onEditChannel(channel);
            }}
            title="Edit channel"
          >
            ⚙
          </button>
        )}
      </div>
    );
  };

  const renderCategory = (category: CategoryWithChannels) => {
    const isCollapsed = collapsedCategories.has(category.id);

    return (
      <div key={category.id} className={styles.category}>
        <div
          className={styles.categoryHeader}
          onClick={() => toggleCategory(category.id)}
          onContextMenu={(e) => {
            if (canManageChannels) {
              e.preventDefault();
              onEditCategory(category);
            }
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              toggleCategory(category.id);
            }
          }}
        >
          <span
            className={`${styles.collapseIcon} ${isCollapsed ? styles.collapsed : ""}`}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
              <path d="M7 10l5 5 5-5z" />
            </svg>
          </span>
          <span className={styles.categoryName}>
            {category.name.toUpperCase()}
          </span>
          {canManageChannels && (
            <button
              className={styles.addChannelButton}
              onClick={(e) => {
                e.stopPropagation();
                onCreateChannel(category.id);
              }}
              title="Create channel"
            >
              +
            </button>
          )}
        </div>
        {!isCollapsed && (
          <div className={styles.channelList}>
            {category.channels.map(renderChannel)}
          </div>
        )}
      </div>
    );
  };

  const hasChannels =
    uncategorized.length > 0 ||
    categories.some((cat) => cat.channels.length > 0);

  return (
    <div className={styles.container}>
      {/* Empty state */}
      {!hasChannels && (
        <div className={styles.emptyState}>
          <svg
            className={styles.emptyIcon}
            width="48"
            height="48"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden="true"
          >
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
          <p className={styles.emptyTitle}>No channels yet</p>
          <p className={styles.emptyDescription}>
            {canManageChannels
              ? "Create a channel to start the conversation."
              : "Channels will appear here once created."}
          </p>
          {canManageChannels && (
            <button
              className={styles.emptyAction}
              onClick={() => onCreateChannel()}
            >
              Create Channel
            </button>
          )}
        </div>
      )}

      {/* Uncategorized channels */}
      {uncategorized.length > 0 && (
        <div className={styles.uncategorized}>
          {uncategorized.map(renderChannel)}
        </div>
      )}

      {/* Categories with channels */}
      {categories.map(renderCategory)}

      {/* Add category button */}
      {canManageChannels && hasChannels && (
        <button
          className={styles.addCategoryButton}
          onClick={onCreateCategory}
          title="Create category"
        >
          <span>+</span>
          <span>Create Category</span>
        </button>
      )}
    </div>
  );
}
