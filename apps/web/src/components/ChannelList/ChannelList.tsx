// Channel list sidebar component

import { useState } from 'react';
import type { Channel, Category } from '@commune/types';
import { useChannelStore } from '../../stores/channels';
import styles from './ChannelList.module.css';

interface CategoryWithChannels extends Category {
  channels: Channel[];
}

interface ChannelListProps {
  serverId: string;
  canManageChannels: boolean;
  onCreateChannel: (categoryId?: string) => void;
  onCreateCategory: () => void;
  onEditChannel: (channel: Channel) => void;
}

export function ChannelList({
  serverId,
  canManageChannels,
  onCreateChannel,
  onCreateCategory,
  onEditChannel,
}: ChannelListProps) {
  const { categories, uncategorized, currentChannel, selectChannel } =
    useChannelStore();

  const [collapsedCategories, setCollapsedCategories] = useState<Set<string>>(
    new Set()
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

  const renderChannel = (channel: Channel) => (
    <button
      key={channel.id}
      className={`${styles.channel} ${
        currentChannel?.id === channel.id ? styles.active : ''
      }`}
      onClick={() => selectChannel(channel.id)}
      onContextMenu={(e) => {
        if (canManageChannels) {
          e.preventDefault();
          onEditChannel(channel);
        }
      }}
    >
      <span className={styles.channelIcon}>
        {channel.type === 'voice' ? (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z" />
            <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" />
          </svg>
        ) : (
          <span>#</span>
        )}
      </span>
      <span className={styles.channelName}>{channel.name}</span>
      {canManageChannels && (
        <button
          className={styles.editButton}
          onClick={(e) => {
            e.stopPropagation();
            onEditChannel(channel);
          }}
          title="Edit channel"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z" />
          </svg>
        </button>
      )}
    </button>
  );

  const renderCategory = (category: CategoryWithChannels) => {
    const isCollapsed = collapsedCategories.has(category.id);

    return (
      <div key={category.id} className={styles.category}>
        <button
          className={styles.categoryHeader}
          onClick={() => toggleCategory(category.id)}
        >
          <span
            className={`${styles.collapseIcon} ${isCollapsed ? styles.collapsed : ''}`}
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
        </button>
        {!isCollapsed && (
          <div className={styles.channelList}>
            {category.channels.map(renderChannel)}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={styles.container}>
      {/* Uncategorized channels */}
      {uncategorized.length > 0 && (
        <div className={styles.uncategorized}>
          {uncategorized.map(renderChannel)}
        </div>
      )}

      {/* Categories with channels */}
      {categories.map(renderCategory)}

      {/* Add category button */}
      {canManageChannels && (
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
