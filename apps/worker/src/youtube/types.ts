/** Subconjunto das respostas da YouTube Data API v3 usado pelo worker. */

export interface YtThumbnails {
  default?: { url: string };
  medium?: { url: string };
  high?: { url: string };
  standard?: { url: string };
  maxres?: { url: string };
}

export interface YtChannel {
  id: string;
  snippet?: {
    title: string;
    description?: string;
    customUrl?: string;
    publishedAt?: string;
    country?: string;
    defaultLanguage?: string;
    thumbnails?: YtThumbnails;
  };
  statistics?: {
    viewCount?: string;
    subscriberCount?: string;
    hiddenSubscriberCount?: boolean;
    videoCount?: string;
  };
  contentDetails?: { relatedPlaylists?: { uploads?: string } };
  brandingSettings?: { image?: { bannerExternalUrl?: string } };
}

export interface YtPlaylistItem {
  contentDetails?: { videoId?: string; videoPublishedAt?: string };
}

export interface YtVideo {
  id: string;
  paidProductPlacementDetails?: { hasPaidProductPlacement?: boolean };
  snippet?: {
    channelId: string;
    channelTitle?: string;
    title: string;
    description?: string;
    publishedAt: string;
    thumbnails?: YtThumbnails;
    tags?: string[];
    categoryId?: string;
    liveBroadcastContent?: string;
    defaultAudioLanguage?: string;
  };
  statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
  contentDetails?: { duration?: string };
}

export interface YtSearchItem {
  id?: { kind?: string; channelId?: string; videoId?: string };
  snippet?: { channelId?: string; title?: string; publishedAt?: string };
}

export interface YtChannelSection {
  snippet?: { type?: string };
  contentDetails?: { channels?: string[]; playlists?: string[] };
}

export interface YtListResponse<T> {
  items?: T[];
  nextPageToken?: string;
}

export interface YtErrorBody {
  error?: { code?: number; message?: string; errors?: { reason?: string }[] };
}
