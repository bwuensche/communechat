// Bomberman Plugin Bundle (F029)
// Registers /bomberman command and leaderboard panel

// Register the /bomberman command
Commune.registerCommand({
  name: 'bomberman',
  description: 'Start a Bomberman game in this channel',
  options: [],
  handler: async function(args) {
    Commune.log.info('Bomberman command executed');

    // Return a special action that the frontend will interpret
    return {
      action: 'openBombermanGame',
      channelId: args.__channelId, // Injected by the system
    };
  }
});

// Register the leaderboard panel
Commune.registerPanel({
  id: 'bomberman-leaderboard',
  title: 'Bomberman Leaderboard',
  icon: 'trophy',
  position: 'sidebar',
  render: async function() {
    try {
      // Fetch leaderboard data from storage
      const leaderboardData = await Commune.storage.get('leaderboard');
      const entries = leaderboardData || [];

      if (entries.length === 0) {
        return `
          <div style="padding: 16px; text-align: center; color: var(--color-text-muted);">
            <div style="font-size: 32px; margin-bottom: 8px;">🎮</div>
            <p>No games played yet!</p>
            <p style="font-size: 12px;">Use /bomberman to start a game</p>
          </div>
        `;
      }

      // Build leaderboard HTML
      let html = `
        <div style="padding: 12px;">
          <h3 style="margin: 0 0 12px; font-size: 14px; color: var(--color-text-primary);">
            Top Players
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
            <span style="color: var(--color-text-secondary); font-size: 12px;">${entry.wins}W</span>
          </div>
        `;
      }

      html += `
          </div>
        </div>
      `;

      return html;
    } catch (error) {
      Commune.log.error('Failed to render leaderboard:', error);
      return `
        <div style="padding: 16px; text-align: center; color: var(--color-error-500);">
          Failed to load leaderboard
        </div>
      `;
    }
  }
});

Commune.log.info('Bomberman plugin loaded');
