// Channel list sidebar component

import { useState } from 'react';
import type { Channel, Category } from '@commune/types';
import { useChannelStore } from '../../stores/channels';
import { VoiceChannel } from '../VoiceChannel';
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

  const renderChannel = (channel: Channel) => {
    // Use VoiceChannel component for voice channels
    if (channel.type === 'voice') {
      return (
        <VoiceChannel
          key={channel.id}
          channel={channel}
          isActive={currentChannel?.id === channel.id}
          onSelect={() => selectChannel(channel.id)}
          onEdit={() => onEditChannel(channel)}
          canManage={canManageChannels}
        />
      );
    }

    // Text channel rendering
    return (
      <div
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
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            selectChannel(channel.id);
          }
        }}
      >
        <span className={styles.channelIcon}>
          <span>#</span>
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
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              toggleCategory(category.id);
            }
          }}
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
        </div>
        {!isCollapsed && (
          <div className={styles.channelList}>
            {category.channels.map(renderChannel)}
          </div>
        )}
      </div>
    );
  };

  const hasChannels = uncategorized.length > 0 || categories.some(cat => cat.channels.length > 0);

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
              ? 'Create a channel to start the conversation.'
              : 'Channels will appear here once created.'}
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
