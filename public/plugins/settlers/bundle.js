// Settlers of Mars Plugin Bundle
// Registers /settlers command and leaderboard panel

// Register the /settlers command
Commune.registerCommand({
  name: 'settlers',
  description: 'Start a Settlers of Mars game - colonize the red planet!',
  options: [
    {
      name: 'join',
      type: 'string',
      description: 'Session ID to join an existing game',
      required: false,
    }
  ],
  handler: async function(args) {
    Commune.log.info('Settlers command executed', args);

    // Return a special action that the frontend will interpret
    return {
      action: 'openSettlersGame',
      channelId: args.__channelId, // Injected by the system
      sessionId: args.join || null, // Optional session ID to join
    };
  }
});

// Register the leaderboard panel
Commune.registerPanel({
  id: 'settlers-leaderboard',
  title: 'Settlers Leaderboard',
  icon: 'trophy',
  position: 'sidebar',
  render: async function() {
    try {
      // Fetch leaderboard data from storage
      const leaderboardData = await Commune.storage.get('settlers-leaderboard');
      const entries = leaderboardData || [];

      if (entries.length === 0) {
        return `
          <div style="padding: 16px; text-align: center; color: var(--color-text-muted);">
            <div style="font-size: 32px; margin-bottom: 8px;">🔴</div>
            <p>No colonies established yet!</p>
            <p style="font-size: 12px;">Use /settlers to start a game</p>
          </div>
        `;
      }

      // Build leaderboard HTML
      let html = `
        <div style="padding: 12px;">
          <h3 style="margin: 0 0 12px; font-size: 14px; color: var(--color-text-primary);">
            🔴 Mars Colonizers
          </h3>
          <div style="display: flex; flex-direction: column; gap: 8px;">
      `;

      for (let i = 0; i < Math.min(entries.length, 10); i++) {
        const entry = entries[i];
        const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`;

        html += `
          <div style="display: flex; align-items: center; gap: 8px; padding: 8px; background: var(--color-bg-tertiary); border-radius: 4px;">
            <span style="width: 24px; text-align: center;">${medal}</span>
            <span style="flex: 1; color: var(--color-text-primary);">${entry.username}</span>
            <span style="color: var(--color-success-500); font-size: 12px;">${entry.wins}W</span>
            <span style="color: var(--color-text-muted); font-size: 12px;">${entry.totalVP} VP</span>
          </div>
        `;
      }

      html += `
          </div>
        </div>
      `;

      return html;
    } catch (error) {
      Commune.log.error('Failed to render settlers leaderboard:', error);
      return `
        <div style="padding: 16px; text-align: center; color: var(--color-error-500);">
          Failed to load leaderboard
        </div>
      `;
    }
  }
});

// Register game stats panel
Commune.registerPanel({
  id: 'settlers-stats',
  title: 'Your Mars Stats',
  icon: 'bar-chart',
  position: 'sidebar',
  render: async function() {
    try {
      const userId = Commune.user?.id;
      if (!userId) {
        return `
          <div style="padding: 16px; text-align: center; color: var(--color-text-muted);">
            Sign in to see your stats
          </div>
        `;
      }

      const stats = await Commune.storage.get(`settlers-stats-${userId}`);
      if (!stats) {
        return `
          <div style="padding: 16px; text-align: center; color: var(--color-text-muted);">
            <div style="font-size: 32px; margin-bottom: 8px;">🚀</div>
            <p>No stats yet!</p>
            <p style="font-size: 12px;">Play your first game with /settlers</p>
          </div>
        `;
      }

      const winRate = stats.gamesPlayed > 0
        ? Math.round((stats.wins / stats.gamesPlayed) * 100)
        : 0;

      return `
        <div style="padding: 12px;">
          <h3 style="margin: 0 0 12px; font-size: 14px; color: var(--color-text-primary);">
            📊 Your Colony Stats
          </h3>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
            <div style="padding: 12px; background: var(--color-bg-tertiary); border-radius: 4px; text-align: center;">
              <div style="font-size: 24px; font-weight: bold; color: var(--color-primary-500);">${stats.wins || 0}</div>
              <div style="font-size: 11px; color: var(--color-text-muted);">Victories</div>
            </div>

            <div style="padding: 12px; background: var(--color-bg-tertiary); border-radius: 4px; text-align: center;">
              <div style="font-size: 24px; font-weight: bold; color: var(--color-text-primary);">${stats.gamesPlayed || 0}</div>
              <div style="font-size: 11px; color: var(--color-text-muted);">Games</div>
            </div>

            <div style="padding: 12px; background: var(--color-bg-tertiary); border-radius: 4px; text-align: center;">
              <div style="font-size: 24px; font-weight: bold; color: var(--color-success-500);">${winRate}%</div>
              <div style="font-size: 11px; color: var(--color-text-muted);">Win Rate</div>
            </div>

            <div style="padding: 12px; background: var(--color-bg-tertiary); border-radius: 4px; text-align: center;">
              <div style="font-size: 24px; font-weight: bold; color: var(--color-warning-500);">${stats.totalVP || 0}</div>
              <div style="font-size: 11px; color: var(--color-text-muted);">Total VP</div>
            </div>
          </div>

          <div style="margin-top: 12px; padding: 8px; background: var(--color-bg-surface); border-radius: 4px;">
            <div style="font-size: 11px; color: var(--color-text-muted); margin-bottom: 4px;">Favorite Strategy</div>
            <div style="display: flex; gap: 8px;">
              <span style="font-size: 12px;">🏠 ${stats.totalOutposts || 0} outposts</span>
              <span style="font-size: 12px;">🏛️ ${stats.totalDomes || 0} domes</span>
              <span style="font-size: 12px;">🔗 ${stats.totalTubes || 0} tubes</span>
            </div>
          </div>
        </div>
      `;
    } catch (error) {
      Commune.log.error('Failed to render settlers stats:', error);
      return `
        <div style="padding: 16px; text-align: center; color: var(--color-error-500);">
          Failed to load stats
        </div>
      `;
    }
  }
});

Commune.log.info('Settlers of Mars plugin loaded');
