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
              <path d="M19.14 12.94c.04-.31.06-.63.06-.94 0-.31-.02-.63-.06-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/>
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
