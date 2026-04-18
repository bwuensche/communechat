// User avatar upload — thin adapter over ActorAvatarUpload.

import { useShallow } from "zustand/react/shallow";
import { ActorAvatarUpload } from "../ActorAvatarUpload";
import { useAuthStore } from "../../../stores/auth";

interface AvatarUploadProps {
  userId: string;
  name: string;
  avatarUrl?: string | null;
}

export function AvatarUpload({ userId, name, avatarUrl }: AvatarUploadProps) {
  const { uploadAvatar, removeAvatar } = useAuthStore(
    useShallow((s) => ({
      uploadAvatar: s.uploadAvatar,
      removeAvatar: s.removeAvatar,
    })),
  );

  return (
    <ActorAvatarUpload
      actorId={userId}
      name={name}
      avatarUrl={avatarUrl}
      onUpload={uploadAvatar}
      onRemove={removeAvatar}
    />
  );
}
