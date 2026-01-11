// Main application component

import { useState, useEffect } from 'react';
import { Routes, Route } from 'react-router-dom';
import { ServerList } from './components/ServerList';
import { CreateServerModal } from './components/CreateServerModal';
import { InviteModal } from './components/InviteModal';
import { ServerSettings } from './components/ServerSettings';
import { ProtectedRoute } from './components/ProtectedRoute';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { useServerStore } from './stores/servers';
import { useAuthStore } from './stores/auth';
import styles from './App.module.css';

function ServerView() {
  const { currentServer, currentServerDetails } = useServerStore();
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  if (!currentServer) {
    return (
      <div className={styles.emptyState}>
        <h2>Welcome to Commune</h2>
        <p>Select a server from the sidebar or create a new one.</p>
      </div>
    );
  }

  return (
    <div className={styles.serverView}>
      <header className={styles.serverHeader}>
        <div className={styles.serverInfo}>
          <h1 className={styles.serverName}>{currentServer.name}</h1>
          {currentServer.description && (
            <p className={styles.serverDescription}>{currentServer.description}</p>
          )}
        </div>
        <div className={styles.serverActions}>
          <button
            onClick={() => setShowInviteModal(true)}
            className={styles.actionButton}
          >
            Invite
          </button>
          <button
            onClick={() => setShowSettingsModal(true)}
            className={styles.actionButton}
          >
            Settings
          </button>
        </div>
      </header>

      <div className={styles.serverContent}>
        <aside className={styles.channelSidebar}>
          <h3 className={styles.channelsTitle}>Channels</h3>
          {currentServerDetails?.channels.map((channel) => (
            <div key={channel.id} className={styles.channelItem}>
              <span className={styles.channelIcon}>
                {channel.type === 'text' ? '#' : '🔊'}
              </span>
              <span className={styles.channelName}>{channel.name}</span>
            </div>
          ))}
        </aside>

        <main className={styles.chatArea}>
          <div className={styles.welcomeMessage}>
            <h2>Welcome to #{currentServerDetails?.channels[0]?.name || 'general'}</h2>
            <p>This is the start of the channel. Start typing to send a message.</p>
          </div>
        </main>
      </div>

      <InviteModal
        serverId={currentServer.id}
        serverName={currentServer.name}
        isOpen={showInviteModal}
        onClose={() => setShowInviteModal(false)}
      />

      <ServerSettings
        isOpen={showSettingsModal}
        onClose={() => setShowSettingsModal(false)}
      />
    </div>
  );
}

function JoinServerPage() {
  const { joinViaInvite, loading, error } = useServerStore();
  const [joined, setJoined] = useState(false);

  const handleJoin = async () => {
    // Extract code from URL
    const code = window.location.pathname.split('/invite/')[1];
    if (code) {
      try {
        await joinViaInvite(code);
        setJoined(true);
      } catch (err) {
        // Error handled by store
      }
    }
  };

  if (joined) {
    return (
      <div className={styles.joinPage}>
        <h1>Welcome!</h1>
        <p>You've successfully joined the server.</p>
        <a href="/" className={styles.homeLink}>
          Go to your servers
        </a>
      </div>
    );
  }

  return (
    <div className={styles.joinPage}>
      <h1>Join Server</h1>
      <p>You've been invited to join a server.</p>
      {error && <p className={styles.error}>{error}</p>}
      <button
        onClick={handleJoin}
        disabled={loading}
        className={styles.joinButton}
      >
        {loading ? 'Joining...' : 'Accept Invite'}
      </button>
    </div>
  );
}

export default function App() {
  const [showCreateModal, setShowCreateModal] = useState(false);
  const init = useAuthStore((state) => state.init);

  // Initialize auth on mount
  useEffect(() => {
    init();
  }, [init]);

  return (
    <div className={styles.app}>
      <Routes>
        {/* Public routes */}
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />

        {/* Protected routes */}
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <div className={styles.layout}>
                <ServerList onCreateClick={() => setShowCreateModal(true)} />
                <ServerView />
                <CreateServerModal
                  isOpen={showCreateModal}
                  onClose={() => setShowCreateModal(false)}
                />
              </div>
            </ProtectedRoute>
          }
        />
        <Route
          path="/invite/:code"
          element={
            <ProtectedRoute>
              <JoinServerPage />
            </ProtectedRoute>
          }
        />
      </Routes>
    </div>
  );
}
