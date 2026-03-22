// Main application component

import { useState, useEffect, useCallback } from "react";
import { Routes, Route, useNavigate } from "react-router-dom";
import type { Channel, Category } from "@commune/types";
import {
  ServerList,
  CreateServerModal,
  InviteModal,
  ServerSettings,
  ChannelList,
  CreateCategoryModal,
  CreateChannelModal,
  EditChannelModal,
  EditCategoryModal,
  ChannelHeader,
  MembersPanel,
} from "./components/server";
import { UserSettings } from "./components/profile";
import {
  MessageList,
  MessageComposer,
  TypingIndicator,
  SearchModal,
  ThreadPanel,
  PinnedMessagesPanel,
} from "./components/chat";
import { ProtectedRoute } from "./components/auth";
import { LoginPage } from "./pages/LoginPage";
import { RegisterPage } from "./pages/RegisterPage";
import { VerifyEmailPage } from "./pages/VerifyEmailPage";
import { useServerStore } from "./stores/servers";
import { useChannelStore, setupChannelHandlers } from "./stores/channels";
import { useSearchStore } from "./stores/search";
import { useAuthStore } from "./stores/auth";
import {
  parsePermissions,
  hasPermission,
  PERMISSIONS,
  useRolesStore,
  setupRoleHandlers,
} from "./stores/roles";
import { usePresenceStore } from "./stores/presence";
import { useWebSocketStore } from "./stores/websocket";
import { setupMessageHandlers, useMessagesStore } from "./stores/messages";
import { setupVoiceHandlers, useVoiceStore } from "./stores/voice";
import { setupThreadHandlers, useThreadsStore } from "./stores/threads";
import { setupDMHandlers, useDMStore } from "./stores/dms";
import { setupPresenceHandlers } from "./stores/presence"; // F008
import { useAudioStore } from "./stores/audio";
import {
  setupAudioNotifications,
  initAudioOnInteraction,
} from "./hooks/useAudioNotifications";
import { useUnreadStore, setupUnreadHandlers } from "./stores/unread";
import { VoiceStatusBar, ScreenShareViewer } from "./components/voice";
import { SoundboardPanel } from "./components/shell";
import {
  useSoundboardStore,
  setupSoundboardHandlers,
} from "./stores/soundboard";
import { VisualEffectsPanel, VisualEffectsOverlay } from "./components/shell";
import {
  useVisualEffectsStore,
  setupVisualEffectsHandlers,
} from "./stores/visualEffects";
import { setupAgentHandlers, useAgentStore } from "./stores/agents"; // F045e
import {
  setupArtifactHandlers,
  useArtifactStore,
  canDeleteArtifact,
} from "./stores/artifacts"; // F045e
import {
  AgentSidebar,
  AgentDetailPanel,
  ArtifactViewer,
  ArtifactBrowser,
  ArtifactUploadForm,
} from "./components/ai"; // F045e
import type { AgentProfile, Artifact } from "@commune/types"; // F045e
import { DMSidebar, DMView, CreateDMModal } from "./components/dm";
// F020: Global Admin System
import { AdminDashboard } from "./pages/Admin/Dashboard";
import { AdminUsers } from "./pages/Admin/Users";
import { AdminServers } from "./pages/Admin/Servers";
import { AdminActivity } from "./pages/Admin/Activity";
import { AdminAdmins } from "./pages/Admin/Admins";
import { AdminReports } from "./pages/Admin/Reports"; // F031
import { AdminSettings } from "./pages/Admin/Settings"; // F053
// F031: Bug Report and Feature Request System
import {
  FeedbackModal,
  FeedbackTrigger,
  ToastContainer,
} from "./components/shell";
// Toast notifications
import { useResizableSidebar } from "./hooks/useResizableSidebar";
import styles from "./App.module.css";

function ServerView() {
  const { currentServer, currentServerDetails } = useServerStore();
  const { currentChannel, fetchChannels, selectChannel } = useChannelStore();
  const { user } = useAuthStore();
  const { currentScreenSharer, connected: voiceConnected } = useVoiceStore();
  const { activeThreadId, closeThread } = useThreadsStore();
  const {
    showPinnedPanel,
    togglePinnedPanel,
    jumpToMessage,
    markChannelAsRead,
    clearFirstUnreadMessage,
    resetFirstUnreadMessage,
  } = useMessagesStore();
  const { open: openSearch } = useSearchStore();
  const { fetchUnreadCounts, clearChannelUnread } = useUnreadStore();
  const {
    togglePanel: toggleSoundboardPanel,
    isPanelOpen: isSoundboardPanelOpen,
    closePanel: closeSoundboardPanel,
  } = useSoundboardStore();
  const {
    togglePanel: toggleEffectsPanel,
    isPanelOpen: isEffectsPanelOpen,
    closePanel: closeEffectsPanel,
  } = useVisualEffectsStore();
  // F008: Members panel state
  const {
    toggleMembersPanel,
    isMembersPanelOpen,
    closeMembersPanel,
    members,
    fetchMembers,
  } = useRolesStore();
  const { userPresence, fetchUsersPresence } = usePresenceStore();
  // F045e: Agent panel state
  const { getAgents } = useAgentStore();
  const { deleteArtifact } = useArtifactStore();
  const [agentsPanelOpen, setAgentsPanelOpen] = useState(false);
  const [artifactBrowserOpen, setArtifactBrowserOpen] = useState(false);
  const [artifactUploadOpen, setArtifactUploadOpen] = useState(false);
  const [selectedAgent, setSelectedAgent] = useState<AgentProfile | null>(null);
  const [viewingArtifact, setViewingArtifact] = useState<Artifact | null>(null);
  const [screenShareDismissed, setScreenShareDismissed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const { sidebarWidth, dividerProps } = useResizableSidebar();
  const closeMobileSidebar = useCallback(() => setMobileSidebarOpen(false), []);

  // Cmd+K to open search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        if (currentServer) {
          openSearch(currentServer.id);
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [currentServer, openSearch]);

  // Reset dismissed state when screen sharer changes
  useEffect(() => {
    setScreenShareDismissed(false);
  }, [currentScreenSharer]);

  const showScreenShare =
    voiceConnected && currentScreenSharer !== null && !screenShareDismissed;
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showCreateCategoryModal, setShowCreateCategoryModal] = useState(false);
  const [showCreateChannelModal, setShowCreateChannelModal] = useState(false);
  const [showEditChannelModal, setShowEditChannelModal] = useState(false);
  const [createChannelCategoryId, setCreateChannelCategoryId] = useState<
    string | undefined
  >();
  const [editingChannel, setEditingChannel] = useState<Channel | null>(null);
  const [showEditCategoryModal, setShowEditCategoryModal] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);

  // Fetch channels, members, and unread counts when server changes
  useEffect(() => {
    if (currentServer) {
      fetchChannels(currentServer.id);
      fetchMembers(currentServer.id); // Eager member fetch for accurate counts
      fetchUnreadCounts(currentServer.id); // F036
    }
  }, [currentServer, fetchChannels, fetchMembers, fetchUnreadCounts]);

  // Fetch presence for loaded members
  useEffect(() => {
    if (members.length > 0 && currentServer) {
      fetchUsersPresence(members.map((m) => m.userId));
    }
  }, [members.length, currentServer?.id, fetchUsersPresence]);

  // Close mobile sidebar when channel changes
  useEffect(() => {
    setMobileSidebarOpen(false);
  }, [currentChannel?.id]);

  // F036: Mark channel as read when user views it (persists to DB and clears local state)
  useEffect(() => {
    if (currentChannel) {
      // Clear local state immediately for instant UI feedback
      clearChannelUnread(currentChannel.id);
      clearFirstUnreadMessage(currentChannel.id); // Clear NEW indicator immediately
      // Persist to database to prevent stale state on fetchUnreadCounts
      markChannelAsRead(currentChannel.id);
    }

    // Cleanup: reset firstUnreadMessageId when leaving channel so next visit gets fresh state
    return () => {
      if (currentChannel) {
        resetFirstUnreadMessage(currentChannel.id);
      }
    };
  }, [
    currentChannel,
    clearChannelUnread,
    clearFirstUnreadMessage,
    markChannelAsRead,
    resetFirstUnreadMessage,
  ]);

  // Check if user can manage channels
  const canManageChannels = (() => {
    if (!currentServerDetails) return false;
    const roles = currentServerDetails.roles.filter(
      (role) =>
        currentServerDetails.member.roleIds.includes(role.id) || role.isDefault,
    );
    let permissions = 0n;
    for (const role of roles) {
      permissions |= parsePermissions(role.permissions);
    }
    return (
      (permissions & PERMISSIONS.ADMINISTRATOR) !== 0n ||
      (permissions & PERMISSIONS.MANAGE_CHANNELS) !== 0n
    );
  })();

  // Check if user can manage messages (F016: Pin messages)
  const canManageMessages = (() => {
    if (!currentServerDetails) return false;
    const roles = currentServerDetails.roles.filter(
      (role) =>
        currentServerDetails.member.roleIds.includes(role.id) || role.isDefault,
    );
    let permissions = 0n;
    for (const role of roles) {
      permissions |= parsePermissions(role.permissions);
    }
    return (
      (permissions & PERMISSIONS.ADMINISTRATOR) !== 0n ||
      (permissions & PERMISSIONS.MANAGE_MESSAGES) !== 0n
    );
  })();

  // Check soundboard permissions (F027)
  const soundboardPermissions = (() => {
    if (!currentServerDetails) return { canUse: false, canManage: false };
    const roles = currentServerDetails.roles.filter(
      (role) =>
        currentServerDetails.member.roleIds.includes(role.id) || role.isDefault,
    );
    let permissions = 0n;
    for (const role of roles) {
      permissions |= parsePermissions(role.permissions);
    }
    const isAdmin = (permissions & PERMISSIONS.ADMINISTRATOR) !== 0n;
    return {
      canUse: isAdmin || (permissions & PERMISSIONS.USE_SOUNDBOARD) !== 0n,
      canManage:
        isAdmin || (permissions & PERMISSIONS.MANAGE_SOUNDBOARD) !== 0n,
    };
  })();

  // Check visual effects permission (F028)
  const canUseVisualEffects = (() => {
    if (!currentServerDetails) return false;
    const roles = currentServerDetails.roles.filter(
      (role) =>
        currentServerDetails.member.roleIds.includes(role.id) || role.isDefault,
    );
    let permissions = 0n;
    for (const role of roles) {
      permissions |= parsePermissions(role.permissions);
    }
    return (
      (permissions & PERMISSIONS.ADMINISTRATOR) !== 0n ||
      (permissions & PERMISSIONS.USE_VISUAL_EFFECTS) !== 0n
    );
  })();

  // Check artifact permissions (F051)
  const artifactPermissions = (() => {
    if (!currentServerDetails)
      return { canView: false, canUpload: false, canManage: false };
    const roles = currentServerDetails.roles.filter(
      (role) =>
        currentServerDetails.member.roleIds.includes(role.id) || role.isDefault,
    );
    let permissions = 0n;
    for (const role of roles) {
      permissions |= parsePermissions(role.permissions);
    }
    return {
      canView: hasPermission(permissions, PERMISSIONS.VIEW_ARTIFACTS),
      canUpload: hasPermission(permissions, PERMISSIONS.UPLOAD_ARTIFACTS),
      canManage: hasPermission(permissions, PERMISSIONS.MANAGE_ARTIFACTS),
    };
  })();

  const handleCreateChannel = (categoryId?: string) => {
    setCreateChannelCategoryId(categoryId);
    setShowCreateChannelModal(true);
  };

  const handleEditChannel = (channel: Channel) => {
    setEditingChannel(channel);
    setShowEditChannelModal(true);
  };

  const handleEditCategory = (category: Category) => {
    setEditingCategory(category);
    setShowEditCategoryModal(true);
  };

  // Get pinned panel state (F016)
  const pinnedPanelOpen = currentChannel
    ? showPinnedPanel.get(currentChannel.id) || false
    : false;

  // Get soundboard panel state (F027)
  const soundboardPanelOpen = currentServer
    ? isSoundboardPanelOpen(currentServer.id)
    : false;

  // Get visual effects panel state (F028)
  const effectsPanelOpen = currentServer
    ? isEffectsPanelOpen(currentServer.id)
    : false;

  // Get members panel state (F008)
  const membersPanelOpen = currentServer
    ? isMembersPanelOpen(currentServer.id)
    : false;

  // Calculate online member count for header badge (F008)
  const onlineMemberCount = members.reduce((count, member) => {
    const presence = userPresence.get(member.userId);
    if (
      presence?.status === "online" ||
      presence?.status === "idle" ||
      presence?.status === "dnd"
    ) {
      return count + 1;
    }
    return count;
  }, 0);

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
            <p className={styles.serverDescription}>
              {currentServer.description}
            </p>
          )}
        </div>
        <div className={styles.serverActions}>
          <button
            onClick={() => openSearch(currentServer.id)}
            className={styles.actionButton}
            title="Search messages (Ctrl+K)"
            aria-label="Search messages"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="M21 21l-4.35-4.35" />
            </svg>
            Search
          </button>
          <button
            onClick={() => setShowInviteModal(true)}
            className={styles.actionButton}
          >
            Invite
          </button>
          <button
            onClick={() => setAgentsPanelOpen((v) => !v)}
            className={styles.actionButton}
          >
            Agents
          </button>
          {artifactPermissions.canView && (
            <button
              onClick={() => setArtifactBrowserOpen((v) => !v)}
              className={styles.actionButton}
            >
              Artifacts
            </button>
          )}
          <button
            onClick={() => setShowSettingsModal(true)}
            className={styles.actionButton}
          >
            Settings
          </button>
          <FeedbackTrigger />
        </div>
      </header>

      <div className={styles.serverContent}>
        {mobileSidebarOpen && (
          <div className={styles.mobileBackdrop} onClick={closeMobileSidebar} />
        )}
        <aside
          className={`${styles.channelSidebar}${mobileSidebarOpen ? ` ${styles.sidebarOpen}` : ""}`}
          style={{ width: sidebarWidth }}
        >
          <div className={styles.channelSidebarContent}>
            <h3 className={styles.channelsTitle}>Channels</h3>
            <ChannelList
              serverId={currentServer.id}
              canManageChannels={canManageChannels}
              onCreateChannel={handleCreateChannel}
              onCreateCategory={() => setShowCreateCategoryModal(true)}
              onEditChannel={handleEditChannel}
              onEditCategory={handleEditCategory}
            />
          </div>
          <VoiceStatusBar />
        </aside>

        <div
          className={styles.resizeDivider}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize channel sidebar"
          tabIndex={0}
          {...dividerProps}
        />

        <main className={styles.chatArea}>
          {showScreenShare && (
            <div className={styles.screenShareOverlay}>
              <ScreenShareViewer
                onClose={() => setScreenShareDismissed(true)}
              />
            </div>
          )}
          {currentChannel && user ? (
            <>
              <button
                className={styles.mobileChannelToggle}
                onClick={() => setMobileSidebarOpen((v) => !v)}
                aria-label={
                  mobileSidebarOpen ? "Close channels" : "Open channels"
                }
              >
                {mobileSidebarOpen ? "\u2715" : "\u2630"}
              </button>
              <ChannelHeader
                channel={currentChannel}
                serverId={currentServer.id}
                onSoundboardToggle={
                  soundboardPermissions.canUse
                    ? () => toggleSoundboardPanel(currentServer.id)
                    : undefined
                }
                soundboardOpen={soundboardPanelOpen}
                onEffectsToggle={
                  canUseVisualEffects
                    ? () => toggleEffectsPanel(currentServer.id)
                    : undefined
                }
                effectsOpen={effectsPanelOpen}
                onArtifactsToggle={
                  artifactPermissions.canView
                    ? () => setArtifactBrowserOpen((v) => !v)
                    : undefined
                }
                artifactsOpen={artifactBrowserOpen}
                onMembersToggle={() => toggleMembersPanel(currentServer.id)}
                membersOpen={membersPanelOpen}
                onlineMemberCount={onlineMemberCount}
              />
              <MessageList
                channelId={currentChannel.id}
                currentUserId={user.id}
                canManageMessages={canManageMessages}
              />
              <TypingIndicator
                channelId={currentChannel.id}
                currentUserId={user.id}
              />
              <MessageComposer
                channelId={currentChannel.id}
                channelName={currentChannel.name}
                serverId={currentServer.id}
              />
            </>
          ) : (
            <div className={styles.welcomeMessage}>
              <h2>Welcome to {currentServer.name}</h2>
              <p>Select a channel from the sidebar to start chatting.</p>
            </div>
          )}
        </main>

        {/* Thread Panel (F011) */}
        {activeThreadId && <ThreadPanel onClose={closeThread} />}

        {/* Pinned Messages Panel (F016) */}
        {pinnedPanelOpen && currentChannel && (
          <PinnedMessagesPanel
            channelId={currentChannel.id}
            canManageMessages={canManageMessages}
            onClose={() => togglePinnedPanel(currentChannel.id)}
          />
        )}

        {/* Soundboard Panel (F027) */}
        {soundboardPanelOpen && currentChannel && (
          <SoundboardPanel
            serverId={currentServer.id}
            channelId={currentChannel.id}
            canManage={soundboardPermissions.canManage}
            onClose={() => closeSoundboardPanel(currentServer.id)}
          />
        )}

        {/* Visual Effects Panel (F028) */}
        {effectsPanelOpen && currentChannel && (
          <VisualEffectsPanel
            serverId={currentServer.id}
            channelId={currentChannel.id}
            hasPermission={canUseVisualEffects}
            onClose={() => closeEffectsPanel(currentServer.id)}
          />
        )}

        {/* Members Panel (F008) */}
        {membersPanelOpen && (
          <MembersPanel
            serverId={currentServer.id}
            onClose={() => closeMembersPanel(currentServer.id)}
          />
        )}

        {/* Agent Sidebar (F045e) */}
        {agentsPanelOpen && (
          <AgentSidebar
            serverId={currentServer.id}
            onClose={() => setAgentsPanelOpen(false)}
            onSelectAgent={(agent) => setSelectedAgent(agent)}
          />
        )}

        {/* Artifact Browser (F045e/F051) */}
        {artifactBrowserOpen && (
          <ArtifactBrowser
            serverId={currentServer.id}
            channelId={currentChannel?.id}
            canUpload={artifactPermissions.canUpload}
            canManageAny={artifactPermissions.canManage}
            onClose={() => setArtifactBrowserOpen(false)}
            onViewArtifact={(artifact) => setViewingArtifact(artifact)}
            onNewArtifact={() => setArtifactUploadOpen(true)}
          />
        )}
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

      <CreateCategoryModal
        isOpen={showCreateCategoryModal}
        serverId={currentServer.id}
        onClose={() => setShowCreateCategoryModal(false)}
      />

      <CreateChannelModal
        isOpen={showCreateChannelModal}
        serverId={currentServer.id}
        defaultCategoryId={createChannelCategoryId}
        onClose={() => {
          setShowCreateChannelModal(false);
          setCreateChannelCategoryId(undefined);
        }}
      />

      <EditChannelModal
        isOpen={showEditChannelModal}
        channel={editingChannel}
        serverId={currentServer.id}
        onClose={() => {
          setShowEditChannelModal(false);
          setEditingChannel(null);
        }}
      />

      <EditCategoryModal
        isOpen={showEditCategoryModal}
        category={editingCategory}
        onClose={() => {
          setShowEditCategoryModal(false);
          setEditingCategory(null);
        }}
      />

      {/* F045e: Agent Detail Panel */}
      {selectedAgent && (
        <AgentDetailPanel
          agent={selectedAgent}
          serverId={currentServer.id}
          onClose={() => setSelectedAgent(null)}
          onViewArtifact={(artifact) => setViewingArtifact(artifact)}
        />
      )}

      {/* F045e: Artifact Viewer */}
      {viewingArtifact && (
        <ArtifactViewer
          artifact={viewingArtifact}
          onClose={() => setViewingArtifact(null)}
          canDelete={
            user && currentServer
              ? canDeleteArtifact(
                  viewingArtifact,
                  user.id,
                  getAgents(currentServer.id),
                  currentServer.ownerId,
                  artifactPermissions.canManage,
                )
              : false
          }
          onDelete={(id) => {
            deleteArtifact(id);
            setViewingArtifact(null);
          }}
        />
      )}

      {/* F051: Artifact Upload Form */}
      {artifactUploadOpen && (
        <ArtifactUploadForm
          serverId={currentServer.id}
          channelId={currentChannel?.id}
          onClose={() => setArtifactUploadOpen(false)}
        />
      )}

      <SearchModal
        onNavigateToMessage={(channelId, messageId) => {
          if (currentChannel?.id !== channelId) {
            selectChannel(channelId);
          }
          // Delay to allow channel switch and messages to load
          setTimeout(() => {
            jumpToMessage(messageId, channelId);
          }, 100);
        }}
      />
    </div>
  );
}

function JoinServerPage() {
  const {
    joinViaInvite,
    loading,
    error,
    inviteDetails,
    inviteLoading,
    inviteError,
    getInviteDetails,
    clearInviteDetails,
    selectServer,
  } = useServerStore();
  const navigate = useNavigate();

  // Extract code from URL
  const code = window.location.pathname.split("/invite/")[1];

  // Fetch invite details on mount
  useEffect(() => {
    if (code) {
      getInviteDetails(code);
    }
    return () => clearInviteDetails();
  }, [code, getInviteDetails, clearInviteDetails]);

  const handleJoin = async () => {
    if (code) {
      try {
        const server = await joinViaInvite(code);
        await selectServer(server.id); // This auto-selects first channel
        navigate("/");
      } catch (_err) {
        // Error handled by store
      }
    }
  };

  // Loading state
  if (inviteLoading) {
    return (
      <div className={styles.joinPage}>
        <div className={styles.inviteLoading}>Loading invite details...</div>
      </div>
    );
  }

  // Error state
  if (inviteError) {
    return (
      <div className={styles.joinPage}>
        <h1>Invalid Invite</h1>
        <p className={styles.error}>{inviteError}</p>
        <a href="/" className={styles.homeLink}>
          Go to your servers
        </a>
      </div>
    );
  }

  // Show server preview with join button
  return (
    <div className={styles.joinPage}>
      {inviteDetails?.server.iconUrl ? (
        <img
          src={inviteDetails.server.iconUrl}
          alt={inviteDetails.server.name}
          className={styles.serverIcon}
        />
      ) : (
        <div className={styles.serverIconPlaceholder}>
          {inviteDetails?.server.name.charAt(0).toUpperCase() || "?"}
        </div>
      )}
      <h1>{inviteDetails?.server.name || "Join Server"}</h1>
      {inviteDetails?.server.description && (
        <p className={styles.serverPreviewDescription}>
          {inviteDetails.server.description}
        </p>
      )}
      <p className={styles.memberCount}>
        {inviteDetails?.server.memberCount ?? 0} members
      </p>
      {error && <p className={styles.error}>{error}</p>}
      <button
        onClick={handleJoin}
        disabled={loading}
        className={styles.joinButton}
      >
        {loading ? "Joining..." : "Accept Invite"}
      </button>
    </div>
  );
}

export default function App() {
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showUserSettings, setShowUserSettings] = useState(false);
  const [dmModeActive, setDmModeActive] = useState(false);
  const init = useAuthStore((state) => state.init);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const user = useAuthStore((state) => state.user);
  const { connect, disconnect } = useWebSocketStore();
  const initAudio = useAudioStore((state) => state.init);
  const selectServer = useServerStore((state) => state.selectServer);
  const {
    sidebarOpen,
    createModalOpen,
    currentConversationId,
    toggleSidebar,
    closeCreateModal,
    closeConversation,
    openConversation,
    fetchConversations,
  } = useDMStore();

  // Handle DM mode toggle
  const handleDMClick = () => {
    setDmModeActive(true);
    toggleSidebar();
    fetchConversations();
  };

  // Handle server selection (exits DM mode)
  const handleServerSelect = (serverId: string) => {
    setDmModeActive(false);
    closeConversation();
    selectServer(serverId);
  };

  // Handle conversation created
  const handleConversationCreated = (conversationId: string) => {
    openConversation(conversationId);
  };

  // Initialize auth on mount
  useEffect(() => {
    init();
  }, [init]);

  // Initialize audio on first user interaction (F018)
  useEffect(() => {
    if (isAuthenticated) {
      initAudio();
      initAudioOnInteraction();
    }
  }, [isAuthenticated, initAudio]);

  // Connect WebSocket when authenticated (auth via httpOnly cookies)
  useEffect(() => {
    if (isAuthenticated) {
      connect();
      const messageCleanup = setupMessageHandlers();
      const voiceCleanup = setupVoiceHandlers();
      const threadCleanup = setupThreadHandlers();
      const dmCleanup = setupDMHandlers();
      const audioCleanup = setupAudioNotifications(); // F018
      const effectsCleanup = setupVisualEffectsHandlers(); // F028
      const soundboardCleanup = setupSoundboardHandlers(); // F027
      const unreadCleanup = setupUnreadHandlers(); // F036
      const presenceCleanup = setupPresenceHandlers(); // F008
      const roleCleanup = setupRoleHandlers(); // F005
      const channelCleanup = setupChannelHandlers(); // Channel/category CRUD sync
      const agentCleanup = setupAgentHandlers(); // F045e
      const artifactCleanup = setupArtifactHandlers(); // F045e
      return () => {
        messageCleanup();
        voiceCleanup();
        threadCleanup();
        dmCleanup();
        audioCleanup();
        effectsCleanup();
        soundboardCleanup();
        unreadCleanup();
        presenceCleanup();
        roleCleanup();
        channelCleanup();
        agentCleanup();
        artifactCleanup();
        disconnect();
      };
    }
  }, [isAuthenticated, connect, disconnect]);

  return (
    <div className={styles.app}>
      {/* Visual Effects Overlay (F028) - renders above content */}
      <VisualEffectsOverlay />

      <Routes>
        {/* Public routes */}
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />

        {/* Protected routes */}
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <div className={styles.layout}>
                <ServerList
                  onCreateClick={() => setShowCreateModal(true)}
                  onDMClick={handleDMClick}
                  onUserSettingsClick={() => setShowUserSettings(true)}
                  onServerSelect={handleServerSelect}
                  dmActive={
                    dmModeActive &&
                    (sidebarOpen || currentConversationId !== null)
                  }
                />

                {/* Main content: ServerView or DMView */}
                {dmModeActive && currentConversationId ? (
                  <DMView currentUserId={user?.id || ""} />
                ) : (
                  <ServerView />
                )}

                {/* DM Sidebar */}
                {sidebarOpen && (
                  <DMSidebar
                    currentUserId={user?.id || ""}
                    onClose={toggleSidebar}
                  />
                )}

                {/* Modals */}
                <CreateServerModal
                  isOpen={showCreateModal}
                  onClose={() => setShowCreateModal(false)}
                />
                <CreateDMModal
                  isOpen={createModalOpen}
                  onClose={closeCreateModal}
                  onConversationCreated={handleConversationCreated}
                />
                <UserSettings
                  isOpen={showUserSettings}
                  onClose={() => setShowUserSettings(false)}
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

        {/* F020: Global Admin Routes - Protected with requireGlobalAdmin */}
        <Route
          path="/admin"
          element={
            <ProtectedRoute requireGlobalAdmin>
              <AdminDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/users"
          element={
            <ProtectedRoute requireGlobalAdmin>
              <AdminUsers />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/servers"
          element={
            <ProtectedRoute requireGlobalAdmin>
              <AdminServers />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/activity"
          element={
            <ProtectedRoute requireGlobalAdmin>
              <AdminActivity />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/admins"
          element={
            <ProtectedRoute requireGlobalAdmin>
              <AdminAdmins />
            </ProtectedRoute>
          }
        />
        {/* F031: Reports Route */}
        <Route
          path="/admin/reports"
          element={
            <ProtectedRoute requireGlobalAdmin>
              <AdminReports />
            </ProtectedRoute>
          }
        />
        {/* F053: Platform Settings Route */}
        <Route
          path="/admin/settings"
          element={
            <ProtectedRoute requireGlobalAdmin>
              <AdminSettings />
            </ProtectedRoute>
          }
        />
      </Routes>

      {/* F031: Feedback Modal - Available to authenticated users */}
      {isAuthenticated && <FeedbackModal />}

      {/* Toast notifications */}
      <ToastContainer position="bottom-right" />
    </div>
  );
}
