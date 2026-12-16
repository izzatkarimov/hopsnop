export type User = {
  id: string;
  username: string;
  displayName: string;
  avatarUrl?: string | null;
};

export type Profile = {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  followersCount: number;
  followingCount: number;
  createdAt: string;
};

export type PublicProfile = Profile & {
  followedByViewer: boolean;
};

export type Post = {
  id: string;
  author: User;
  content: string;
  parentPostId: string | null;
  isReply: boolean;
  createdAt: string;
  updatedAt: string;
  repostCount: number;
  likeCount: number;
  likedByViewer: boolean;
  repostedByViewer: boolean;
};

export type StoryAuthor = {
  username: string;
  displayName: string;
  avatarUrl: string | null;
};

export type Story = {
  id: string;
  author: StoryAuthor;
  mediaUrl: string;
  mediaType: string;
  mediaWidth: number;
  mediaHeight: number;
  caption: string | null;
  createdAt: string;
  expiresAt: string;
  viewedByViewer: boolean;
  viewCount: number | null;
};

export type TwoFactorStatus = {
  enabled: boolean;
  recoveryCodesLeft: number;
};

export type AccountSettings = {
  profile: Profile;
  email: string;
  emailVerified: boolean;
  twoFactor: TwoFactorStatus;
};

export type TwoFactorSetup = {
  secret: string;
  otpauthUri: string;
};

export type Session = {
  id: string;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  isCurrent: boolean;
};
