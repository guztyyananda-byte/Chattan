import {
  boolean,
  doublePrecision,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email'),
  phoneNumber: text('phone_number'),
  username: text('username'),
  about: text('about').notNull().default('Hai! Saya menggunakan Obrol.'),
  displayName: text('display_name').notNull(),
  avatarUrl: text('avatar_url'),
  authProvider: text('auth_provider').notNull().default('google'),
  role: text('role').notNull().default('user'),
  isVerified: boolean('is_verified').notNull().default(false),
  isSuspended: boolean('is_suspended').notNull().default(false),
  twoFactorPinHash: text('two_factor_pin_hash'),
  twoFactorPinSalt: text('two_factor_pin_salt'),
  chatLockPinHash: text('chat_lock_pin_hash'),
  chatLockPinSalt: text('chat_lock_pin_salt'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
});

export const rooms = pgTable('rooms', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  isPrivate: boolean('is_private').notNull().default(false),
  isDirect: boolean('is_direct').notNull().default(false),
  isSelfChat: boolean('is_self_chat').notNull().default(false),
  adminOnly: boolean('admin_only').notNull().default(false),
  disappearingSeconds: integer('disappearing_seconds'),
  communityId: integer('community_id'),
  dmKey: text('dm_key'),
  inviteCode: text('invite_code').unique(),
  createdById: integer('created_by_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const roomMembers = pgTable(
  'room_members',
  {
    id: serial('id').primaryKey(),
    roomId: integer('room_id')
      .references(() => rooms.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull().default('member'),
    isArchived: boolean('is_archived').notNull().default(false),
    isMuted: boolean('is_muted').notNull().default(false),
    isPinned: boolean('is_pinned').notNull().default(false),
    isFavorite: boolean('is_favorite').notNull().default(false),
    isLocked: boolean('is_locked').notNull().default(false),
    lastReadAt: timestamp('last_read_at').defaultNow().notNull(),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('room_members_room_user_idx').on(table.roomId, table.userId),
  ],
);

export const messages = pgTable('messages', {
  id: serial('id').primaryKey(),
  roomId: integer('room_id')
    .references(() => rooms.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  body: text('body').notNull(),
  messageType: text('message_type').notNull().default('text'),
  replyToId: integer('reply_to_id'),
  forwardedFromName: text('forwarded_from_name'),
  clientTempId: text('client_temp_id'),
  editedAt: timestamp('edited_at'),
  deletedAt: timestamp('deleted_at'),
  expiresAt: timestamp('expires_at'),
  isPinned: boolean('is_pinned').notNull().default(false),
  pinnedById: integer('pinned_by_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  isViewOnce: boolean('is_view_once').notNull().default(false),
  viewOnceOpenedAt: timestamp('view_once_opened_at'),
  attachmentName: text('attachment_name'),
  attachmentMime: text('attachment_mime'),
  attachmentSize: integer('attachment_size'),
  attachmentData: text('attachment_data'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const messageReactions = pgTable(
  'message_reactions',
  {
    id: serial('id').primaryKey(),
    messageId: integer('message_id')
      .references(() => messages.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    emoji: text('emoji').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('message_reactions_msg_user_emoji_idx').on(
      table.messageId,
      table.userId,
      table.emoji,
    ),
  ],
);

export const messageStars = pgTable(
  'message_stars',
  {
    id: serial('id').primaryKey(),
    messageId: integer('message_id')
      .references(() => messages.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('message_stars_msg_user_idx').on(table.messageId, table.userId),
  ],
);

export const messageHiddenFor = pgTable(
  'message_hidden_for',
  {
    id: serial('id').primaryKey(),
    messageId: integer('message_id')
      .references(() => messages.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('message_hidden_for_msg_user_idx').on(table.messageId, table.userId),
  ],
);

export const phoneOtps = pgTable('phone_otps', {
  id: serial('id').primaryKey(),
  phoneNumber: text('phone_number').notNull(),
  codeHash: text('code_hash').notNull(),
  salt: text('salt').notNull(),
  attempts: integer('attempts').notNull().default(0),
  expiresAt: timestamp('expires_at').notNull(),
  verifiedAt: timestamp('verified_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Status Updates (auto-expire after 24h)
export const statusUpdates = pgTable('status_updates', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  type: text('type').notNull().default('text'),
  body: text('body').notNull().default(''),
  bgColor: text('bg_color').notNull().default('#0f766e'),
  mediaData: text('media_data'),
  mediaMime: text('media_mime'),
  audience: text('audience').notNull().default('all'),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const statusViews = pgTable(
  'status_views',
  {
    id: serial('id').primaryKey(),
    statusId: integer('status_id')
      .references(() => statusUpdates.id, { onDelete: 'cascade' })
      .notNull(),
    viewerId: integer('viewer_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    viewedAt: timestamp('viewed_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('status_views_status_viewer_idx').on(table.statusId, table.viewerId),
  ],
);

export const statusReactions = pgTable(
  'status_reactions',
  {
    id: serial('id').primaryKey(),
    statusId: integer('status_id')
      .references(() => statusUpdates.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    emoji: text('emoji').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('status_reactions_status_user_idx').on(table.statusId, table.userId),
  ],
);

// Channels (public & private broadcast updates)
export const channels = pgTable('channels', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  isPrivate: boolean('is_private').notNull().default(false),
  createdById: integer('created_by_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const channelFollowers = pgTable(
  'channel_followers',
  {
    id: serial('id').primaryKey(),
    channelId: integer('channel_id')
      .references(() => channels.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull().default('follower'),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('channel_followers_ch_user_idx').on(table.channelId, table.userId),
  ],
);

export const channelPosts = pgTable('channel_posts', {
  id: serial('id').primaryKey(),
  channelId: integer('channel_id')
    .references(() => channels.id, { onDelete: 'cascade' })
    .notNull(),
  authorId: integer('author_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  body: text('body').notNull().default(''),
  mediaData: text('media_data'),
  mediaMime: text('media_mime'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const channelPostReactions = pgTable(
  'channel_post_reactions',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id')
      .references(() => channelPosts.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    emoji: text('emoji').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('channel_post_reactions_post_user_emoji_idx').on(
      table.postId,
      table.userId,
      table.emoji,
    ),
  ],
);

// Communities (group organization + announcement feed)
export const communities = pgTable('communities', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  isPrivate: boolean('is_private').notNull().default(false),
  inviteCode: text('invite_code').unique(),
  createdById: integer('created_by_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const communityMembers = pgTable(
  'community_members',
  {
    id: serial('id').primaryKey(),
    communityId: integer('community_id')
      .references(() => communities.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull().default('member'),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('community_members_cm_user_idx').on(table.communityId, table.userId),
  ],
);

export const communityAnnouncements = pgTable('community_announcements', {
  id: serial('id').primaryKey(),
  communityId: integer('community_id')
    .references(() => communities.id, { onDelete: 'cascade' })
    .notNull(),
  authorId: integer('author_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  body: text('body').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Calls history
export const calls = pgTable('calls', {
  id: serial('id').primaryKey(),
  callerId: integer('caller_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  calleeId: integer('callee_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  roomId: integer('room_id').references(() => rooms.id, {
    onDelete: 'set null',
  }),
  callType: text('call_type').notNull().default('voice'),
  status: text('status').notNull().default('ended'),
  durationSeconds: integer('duration_seconds').notNull().default(0),
  startedAt: timestamp('started_at').defaultNow().notNull(),
  endedAt: timestamp('ended_at'),
});

// Group Polls
export const polls = pgTable('polls', {
  id: serial('id').primaryKey(),
  roomId: integer('room_id')
    .references(() => rooms.id, { onDelete: 'cascade' })
    .notNull(),
  messageId: integer('message_id')
    .references(() => messages.id, { onDelete: 'cascade' })
    .notNull(),
  createdById: integer('created_by_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  question: text('question').notNull(),
  allowMultiple: boolean('allow_multiple').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const pollOptions = pgTable('poll_options', {
  id: serial('id').primaryKey(),
  pollId: integer('poll_id')
    .references(() => polls.id, { onDelete: 'cascade' })
    .notNull(),
  label: text('label').notNull(),
  position: integer('position').notNull().default(0),
});

export const pollVotes = pgTable(
  'poll_votes',
  {
    id: serial('id').primaryKey(),
    pollId: integer('poll_id')
      .references(() => polls.id, { onDelete: 'cascade' })
      .notNull(),
    optionId: integer('option_id')
      .references(() => pollOptions.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('poll_votes_poll_option_user_idx').on(
      table.pollId,
      table.optionId,
      table.userId,
    ),
  ],
);

// Group Events
export const groupEvents = pgTable('group_events', {
  id: serial('id').primaryKey(),
  roomId: integer('room_id')
    .references(() => rooms.id, { onDelete: 'cascade' })
    .notNull(),
  messageId: integer('message_id')
    .references(() => messages.id, { onDelete: 'cascade' })
    .notNull(),
  createdById: integer('created_by_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  location: text('location').notNull().default(''),
  eventAt: timestamp('event_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const eventRsvps = pgTable(
  'event_rsvps',
  {
    id: serial('id').primaryKey(),
    eventId: integer('event_id')
      .references(() => groupEvents.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').notNull().default('going'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('event_rsvps_event_user_idx').on(table.eventId, table.userId),
  ],
);

// Privacy, Security & Personalization Settings
export const userPrivacySettings = pgTable('user_privacy_settings', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  readReceipts: boolean('read_receipts').notNull().default(true),
  lastSeenVisibility: text('last_seen_visibility').notNull().default('everyone'),
  onlineVisibility: text('online_visibility').notNull().default('everyone'),
  photoVisibility: text('photo_visibility').notNull().default('everyone'),
  aboutVisibility: text('about_visibility').notNull().default('everyone'),
  aiConsent: boolean('ai_consent').notNull().default(false),
  themePreference: text('theme_preference').notNull().default('light'),
  wallpaper: text('wallpaper').notNull().default('clean'),
  fontSize: text('font_size').notNull().default('normal'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const blockedUsers = pgTable(
  'blocked_users',
  {
    id: serial('id').primaryKey(),
    blockerId: integer('blocker_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    blockedId: integer('blocked_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('blocked_users_pair_idx').on(table.blockerId, table.blockedId),
  ],
);

// Linked devices / sessions
export const userSessions = pgTable('user_sessions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  sessionId: text('session_id').notNull().unique(),
  deviceLabel: text('device_label').notNull().default('Browser Web'),
  userAgent: text('user_agent').notNull().default(''),
  lastActiveAt: timestamp('last_active_at').defaultNow().notNull(),
  revokedAt: timestamp('revoked_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Optional AI Assistant History
export const aiConversations = pgTable('ai_conversations', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  role: text('role').notNull(),
  content: text('content').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Explicit consent-based live location sharing
export const userLocations = pgTable('user_locations', {
  userId: integer('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  accuracy: doublePrecision('accuracy'),
  label: text('label').notNull().default(''),
  note: text('note').notNull().default(''),
  isSharing: boolean('is_sharing').notNull().default(true),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Single-row admin credential store (scrypt hash + random salt; claimed once on first run if ADMIN_PASSCODE unset)
export const adminCredentials = pgTable('admin_credentials', {
  id: serial('id').primaryKey(),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  salt: text('salt').notNull(),
  claimedAt: timestamp('claimed_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// User reports forwarded directly to Admin Panel
export const userReports = pgTable('user_reports', {
  id: serial('id').primaryKey(),
  reporterId: integer('reporter_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  targetUserId: integer('target_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  roomId: integer('room_id').references(() => rooms.id, { onDelete: 'set null' }),
  reason: text('reason').notNull(),
  note: text('note').notNull().default(''),
  status: text('status').notNull().default('pending'),
  adminNote: text('admin_note').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  resolvedAt: timestamp('resolved_at'),
});

// Visitor-to-Admin direct chat & reports submitted from the first/login page
export const adminSupportMessages = pgTable('admin_support_messages', {
  id: serial('id').primaryKey(),
  threadToken: text('thread_token').notNull(),
  senderRole: text('sender_role').notNull().default('user'),
  senderName: text('sender_name').notNull().default('Pengunjung'),
  contactInfo: text('contact_info').notNull().default(''),
  category: text('category').notNull().default('chat'),
  body: text('body').notNull(),
  status: text('status').notNull().default('open'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Live Streaming Platform Tables
export const liveCategories = pgTable('live_categories', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  icon: text('icon').notNull().default('radio'),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const liveStreams = pgTable('live_streams', {
  id: serial('id').primaryKey(),
  hostId: integer('host_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  categoryId: integer('category_id').references(() => liveCategories.id, {
    onDelete: 'set null',
  }),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  visibility: text('visibility').notNull().default('public'),
  status: text('status').notNull().default('scheduled'),
  ingestProvider: text('ingest_provider').notNull().default('none'),
  playbackUrl: text('playback_url'),
  streamKeyHash: text('stream_key_hash').notNull(),
  streamKeyPrefix: text('stream_key_prefix').notNull(),
  isRecording: boolean('is_recording').notNull().default(false),
  slowModeSec: integer('slow_mode_sec').notNull().default(0),
  followersOnlyChat: boolean('followers_only_chat').notNull().default(false),
  peakViewers: integer('peak_viewers').notNull().default(0),
  totalLikes: integer('total_likes').notNull().default(0),
  totalGiftCoins: integer('total_gift_coins').notNull().default(0),
  scheduledAt: timestamp('scheduled_at'),
  startedAt: timestamp('started_at'),
  endedAt: timestamp('ended_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const liveChatMessages = pgTable('live_chat_messages', {
  id: serial('id').primaryKey(),
  streamId: integer('stream_id')
    .references(() => liveStreams.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  body: text('body').notNull(),
  msgType: text('msg_type').notNull().default('chat'),
  giftCode: text('gift_code'),
  giftCoins: integer('gift_coins'),
  isPinned: boolean('is_pinned').notNull().default(false),
  isDeleted: boolean('is_deleted').notNull().default(false),
  deletedById: integer('deleted_by_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const liveGifts = pgTable('live_gifts', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  emoji: text('emoji').notNull(),
  coinPrice: integer('coin_price').notNull(),
  animationTier: text('animation_tier').notNull().default('basic'),
  isActive: boolean('is_active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
});

export const liveWallets = pgTable('live_wallets', {
  userId: integer('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  coinBalance: integer('coin_balance').notNull().default(0),
  creatorDiamonds: integer('creator_diamonds').notNull().default(0),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const liveWalletTransactions = pgTable('live_wallet_transactions', {
  id: serial('id').primaryKey(),
  txId: text('tx_id').notNull().unique(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  counterpartyId: integer('counterparty_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  streamId: integer('stream_id').references(() => liveStreams.id, {
    onDelete: 'set null',
  }),
  txType: text('tx_type').notNull(),
  coinDelta: integer('coin_delta').notNull().default(0),
  diamondDelta: integer('diamond_delta').notNull().default(0),
  status: text('status').notNull().default('completed'),
  note: text('note').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const liveFollowers = pgTable(
  'live_followers',
  {
    id: serial('id').primaryKey(),
    followerId: integer('follower_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    creatorId: integer('creator_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('live_followers_pair_idx').on(table.followerId, table.creatorId),
  ],
);

export const liveBattles = pgTable('live_battles', {
  id: serial('id').primaryKey(),
  streamId: integer('stream_id')
    .references(() => liveStreams.id, { onDelete: 'cascade' })
    .notNull(),
  challengerStreamId: integer('challenger_stream_id').references(() => liveStreams.id, {
    onDelete: 'set null',
  }),
  hostId: integer('host_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  challengerId: integer('challenger_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  status: text('status').notNull().default('active'),
  hostScore: integer('host_score').notNull().default(0),
  challengerScore: integer('challenger_score').notNull().default(0),
  durationSec: integer('duration_sec').notNull().default(180),
  winnerId: integer('winner_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  startedAt: timestamp('started_at').defaultNow().notNull(),
  endedAt: timestamp('ended_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const liveModerators = pgTable(
  'live_moderators',
  {
    id: serial('id').primaryKey(),
    streamId: integer('stream_id')
      .references(() => liveStreams.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    assignedById: integer('assigned_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('live_moderators_stream_user_idx').on(table.streamId, table.userId),
  ],
);

export const liveModerationActions = pgTable('live_moderation_actions', {
  id: serial('id').primaryKey(),
  streamId: integer('stream_id')
    .references(() => liveStreams.id, { onDelete: 'cascade' })
    .notNull(),
  moderatorId: integer('moderator_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  targetUserId: integer('target_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  action: text('action').notNull(),
  reason: text('reason').notNull().default(''),
  expiresAt: timestamp('expires_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const liveReports = pgTable('live_reports', {
  id: serial('id').primaryKey(),
  streamId: integer('stream_id')
    .references(() => liveStreams.id, { onDelete: 'cascade' })
    .notNull(),
  reporterId: integer('reporter_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  reason: text('reason').notNull(),
  note: text('note').notNull().default(''),
  status: text('status').notNull().default('pending'),
  adminNote: text('admin_note').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  resolvedAt: timestamp('resolved_at'),
});

export type UserRow = typeof users.$inferSelect;
export type RoomRow = typeof rooms.$inferSelect;
export type MessageRow = typeof messages.$inferSelect;
export type AdminCredentialRow = typeof adminCredentials.$inferSelect;
export type UserReportRow = typeof userReports.$inferSelect;
export type AdminSupportMessageRow = typeof adminSupportMessages.$inferSelect;
export type LiveStreamRow = typeof liveStreams.$inferSelect;
export type LiveGiftRow = typeof liveGifts.$inferSelect;
export type LiveWalletRow = typeof liveWallets.$inferSelect;
export type LiveBattleRow = typeof liveBattles.$inferSelect;
export type LiveReportRow = typeof liveReports.$inferSelect;
