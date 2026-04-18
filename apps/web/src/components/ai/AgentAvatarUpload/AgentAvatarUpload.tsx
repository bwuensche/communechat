// Agent avatar upload — thin adapter over ActorAvatarUpload.
// Only owners or users with MANAGE_AGENTS should see this — the parent decides.

import { useCallback } from "react";
import { useShallow } from "zustand/react/shallow";
import { ActorAvatarUpload } from "../../profile/ActorAvatarUpload";
import { useAgentStore } from "../../../stores/agents";

interface AgentAvatarUploadProps {
  serverId: string;
  agentId: string;
  name: string;
  avatarUrl?: string | null;
}

export function AgentAvatarUpload({
  serverId,
  agentId,
  name,
  avatarUrl,
}: AgentAvatarUploadProps) {
  const { uploadAgentAvatar, removeAgentAvatar } = useAgentStore(
    useShallow((s) => ({
      uploadAgentAvatar: s.uploadAgentAvatar,
      removeAgentAvatar: s.removeAgentAvatar,
    })),
  );

  const handleUpload = useCallback(
    (file: File) => uploadAgentAvatar(serverId, agentId, file),
    [uploadAgentAvatar, serverId, agentId],
  );
  const handleRemove = useCallback(
    () => removeAgentAvatar(serverId, agentId),
    [removeAgentAvatar, serverId, agentId],
  );

  return (
    <ActorAvatarUpload
      actorId={agentId}
      name={name}
      avatarUrl={avatarUrl}
      onUpload={handleUpload}
      onRemove={handleRemove}
      changeAriaLabel="Change agent avatar"
      selectAriaLabel="Select agent avatar image"
    />
  );
}
