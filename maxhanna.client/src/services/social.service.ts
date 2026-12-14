import { Injectable } from '@angular/core';
import { Story } from './datacontracts/social/story';

/** 403 from GetStoryById: the story exists but this viewer isn't allowed to
 *  see it (visibility = 'self' or 'following' without an accepted friendship).
 *  Carries the author + visibility so the UI can offer a follow prompt. */
export interface StoryAccessDenied {
  accessDenied: true;
  message: string;
  visibility: string;
  authorId: number;
  authorName: string;
  storyId: number;
}

/** Narrowing guard: is this a getStoryById 403 (exists but not visible) rather
 *  than a loaded Story? (`accessDenied` is the discriminator.) */
export function isStoryAccessDenied(x: any): x is StoryAccessDenied {
  return !!x && x.accessDenied === true;
}
import { FileEntry } from './datacontracts/file/file-entry';
import { StoryResponse } from './datacontracts/social/story-response';
import { User } from './datacontracts/user/user';
import { Topic } from './datacontracts/topics/topic';

export interface SocialSidebarUserStats {
  userId: number;
  username?: string;
  created?: string;
  accountAgeDays: number;
  postCount: number;
  commentCount: number;
  reactionsReceived: number;
  /** Activity score minus open/upheld report penalties; can go negative. */
  karma: number;
  /** Points currently deducted for reports against this user's posts. */
  karmaPenalty?: number;
  level: number;
  levelTitle: string;
  nextLevelTitle?: string | null;
  nextLevelPosts?: number | null;
  postsToNextLevel: number;
  levelProgress: number;
}

export interface SocialSidebarThread {
  id: number;
  authorId: number;
  username?: string;
  /** Decrypted by the component after this service returns it. */
  excerpt?: string;
  date?: string;
  commentCount: number;
  reactionCount: number;
  engagement: number;
}

export interface SocialSidebarResponse {
  userStats?: SocialSidebarUserStats | null;
  popularThreads: SocialSidebarThread[];
}

/** One person reading a topic right now. */
export interface SocialViewer {
  userId: number;
  username?: string;
  updatedAt?: string;
}

export interface SocialViewingResponse {
  count: number;
  users: SocialViewer[];
}

@Injectable({
  providedIn: 'root'
})
export class SocialService {
  async getSidebar(userId: number, topicId?: number, chatId?: number, sessionToken = '', profileUserId = 0): Promise<SocialSidebarResponse | null> {
    const params = new URLSearchParams();
    if (userId) params.set('userId', userId.toString());
    if (profileUserId) params.set('profileUserId', profileUserId.toString());
    if (topicId) params.set('topicId', topicId.toString());
    if (chatId) params.set('chatId', chatId.toString());

    try {
      const res = await fetch('/social/sidebar' + (params.size > 0 ? '?' + params.toString() : ''), {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          ...(sessionToken ? { 'Encrypted-UserId': sessionToken } : {}),
        },
      });
      if (!res.ok) throw new Error('Failed to fetch social sidebar');
      return await res.json() as SocialSidebarResponse;
    } catch (error) {
      console.error('Error fetching social sidebar:', error);
      return null;
    }
  }

  /** Says which topic this user is reading now, and takes the readers back. */
  async recordViewing(userId: number, topicId: number, chatId: number, sessionToken = ''): Promise<SocialViewingResponse | null> {
    try {
      const res = await fetch('/social/viewing', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(sessionToken ? { 'Encrypted-UserId': sessionToken } : {}),
        },
        body: JSON.stringify({ userId, topicId, chatId }),
      });
      if (!res.ok) return null;
      return await res.json() as SocialViewingResponse;
    } catch (error) {
      console.error('Error recording the social viewer:', error);
      return null;
    }
  }

  /** The people reading one topic right now. */
  async getViewers(topicId: number, chatId: number): Promise<SocialViewingResponse | null> {
    try {
      const params = new URLSearchParams({ topicId: String(topicId ?? 0), chatId: String(chatId ?? 0) });
      const res = await fetch('/social/viewing?' + params.toString(), {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!res.ok) return null;
      return await res.json() as SocialViewingResponse;
    } catch (error) {
      console.error('Error fetching the social viewers:', error);
      return null;
    }
  }

  /** Public profile counters used by the user panel (level, karma, posts,
   *  comments and account age). These are the same totals the Social sidebar
   *  shows for the signed-in viewer. */
  async getUserStats(profileUserId: number): Promise<SocialSidebarUserStats | null> {
    if (!profileUserId) return null;
    const res = await this.getSidebar(0, undefined, undefined, '', profileUserId);
    return res?.userStats ?? null;
  }

  /** Flags a post to the moderators of its topic. The author loses karma (never
   *  a level) while the report is open or upheld. */
  async reportStory(userId: number, storyId: number, reason: string, details: string, sessionToken: string): Promise<{ ok: boolean; message: string }> {
    try {
      const res = await fetch('/social/report-story', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Encrypted-UserId': sessionToken,
        },
        body: JSON.stringify({ StoryId: storyId, ReporterId: userId, Reason: reason, Details: details }),
      });
      // The server answers with plain strings on a refusal, so read the text
      // before trying to parse a JSON body.
      const body = await res.text();
      let data: any = null;
      try { data = body ? JSON.parse(body) : null; } catch { data = null; }
      if (res.ok) return { ok: true, message: data?.message ?? 'Report sent to the moderators.' };
      return { ok: false, message: data?.message ?? body ?? 'Could not send the report.' };
    } catch (error) {
      console.error('Error reporting post:', error);
      return { ok: false, message: 'Could not send the report.' };
    }
  }

  async getStories(userId?: number, search?: string, topics?: string, profileUserId?: number, storyId?: number, page: number = 1, pageSize: number = 10, showHiddenStories = false, showPostsFromFilter: string = 'all', details: boolean = true, chatId?: number) {
    let params = new URLSearchParams();
    if (search)
      params.append("search", search);
    if (topics)
      params.append("topics", topics);
    if (page)
      params.append("page", page + '');
    if (pageSize)
      params.append("pageSize", pageSize + '');
    if (showHiddenStories)
      params.append("showHiddenStories", showHiddenStories + '');
    if (showPostsFromFilter && showPostsFromFilter !== 'all')
      params.append("showPostsFromFilter", showPostsFromFilter);
    if (!details)
      params.append("details", "false");
    

    try {
      const res = await fetch('/social' + (params.size > 0 ? ('?' + params) : ''), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ UserId: userId, ProfileUserId: profileUserId, StoryId: storyId, ChatId: chatId }),
      });

      if (!res.ok) {
        throw new Error('Failed to fetch stories');
      }
      return await res.json() as StoryResponse;
    } catch (error) {
      console.error('Error fetching stories:', error);
      return null;
    }
  }

  async postStory(userId: number, story: Story, encryptedUserId: string, profileStoryId?: number) {
    try {
      const res = await fetch('/social/post-story', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Encrypted-UserId': encryptedUserId
        },
        body: JSON.stringify({ userId, story, profileStoryId }),
      });

      if (!res.ok) {
        throw new Error('Failed to post story');
      }
      return res.json();
    } catch (error) {
      console.error('Error posting story:', error);
      return null;
    }
  }

  async deleteStory(userId: number, story: Story, encryptedUserId: string) {
    try {
      const res = await fetch('/social/delete-story', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Encrypted-UserId': encryptedUserId
        },
        body: JSON.stringify({ userId, story }),
      });

      if (!res.ok) {
        return 'Error deleting story';
      }
      return 'Story deleted successfully';
    } catch (error) {
      console.error('Error deleting story:', error);
      return 'Error deleting story';
    }
  }
  async editStory(userId: number, story: Story, encryptedUserId: string) {
    try {
      const res = await fetch('/social/edit-story', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Encrypted-UserId': encryptedUserId,
        },
        body: JSON.stringify({ userId, story }),
      });

      if (!res.ok) {
        return 'Error editing story';
      }
      return 'Story editing successfully';
    } catch (error) {
      console.error('Error editing story:', error);
      return 'Error editing story';
    }
  }
  async editStoryFiles(userId: number, storyId: number, selectedFiles: FileEntry[], encryptedUserId: string) {
    try {
      const res = await fetch('/social/edit-story-files', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Encrypted-UserId': encryptedUserId
        },
        body: JSON.stringify({ UserId: userId, StoryId: storyId, SelectedFiles: selectedFiles }),
      });

      if (!res.ok) {
        return 'Error editing story files';
      }
      return 'Story files edited successfully';
    } catch (error) {
      console.error('Error editing story files:', error);
      return 'Error editing story files';
    }
  }
  async editTopics(story: Story, topics: Topic[]) {
    try {
      const res = await fetch('/social/edit-topics', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ Topics: topics, Story: story }),
      });

      if (!res.ok) {
        return 'Error editing story';
      }
      return 'Story editing successfully';
    } catch (error) {
      console.error('Error editing story:', error);
      return 'Error editing story';
    }
  }
  async hideStory(userId: number, storyId: number) {
    try {
      const res = await fetch('/social/hide', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ UserId: userId, StoryId: storyId }),
      });

      if (!res.ok) {
        return 'Error hiding post';
      }
      return 'Post hidden successfully';
    } catch (error) {
      console.error('Error hiding post:', error);
      return 'Error hiding post';
    }
  }

  async unhideStory(userId: number, storyId: number) {
    try {
      const res = await fetch('/social/unhide', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ UserId: userId, StoryId: storyId }),
      });

      if (!res.ok) {
        return 'Error unhidden post';
      }
      return 'Post unhidden successfully';
    } catch (error) {
      console.error('Error unhidden post:', error);
      return 'Error unhidden post';
    }
  } 
  async getMetadata(user: User, url: string) {
    try {
      const res = await fetch('/social/getmetadata', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ url, user }),
      });

      if (!res.ok) {
        throw new Error('Failed to get metadata');
      }
      return res.json();
    } catch (error) {
      console.error('Error getting metadata:', error);
      return null;
    }
  }
  async getLatestStoryId() {
    try {
      const res = await fetch('/social/getlateststoryid', {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        }, 
      });

      if (!res.ok) {
        throw new Error('Failed to get latest post id');
      }
      return res.text();
    } catch (error) {
      console.error('Error getting latest post id:', error);
      return null;
    }
  }

  async getStoryById(id: number, userId?: number) {
    try {
      const res = await fetch(`/social/getstorybyid/${id}${userId ? `?userId=${userId}` : ''}`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        },
      });

      if (!res.ok) {
        if (res.status === 404) return null;
        if (res.status === 403) {
          // The story exists but is visibility-restricted for this viewer —
          // surface it so the UI can offer a friendly "Follow to view" prompt.
          try {
            const body = await res.json();
            if (body && body.accessDenied) return body as StoryAccessDenied;
          } catch { /* fall through to null */ }
        }
        throw new Error('Failed to fetch story');
      }
      return await res.json() as Story;
    } catch (error) {
      console.error('Error fetching story by id:', error);
      return null;
    }
  }

  async getTotalPosts(signal?: AbortSignal) {
    try {
      const res = await fetch('/social/totalposts', {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
        signal
      });
      if (!res.ok) {
        throw new Error('Failed to get total posts');
      }
      const ct = res.headers.get('Content-Type');
      if (ct && ct.includes('application/json')) {
        return await res.json();
      }
      return { count: parseInt(await res.text() || '0', 10) };
    } catch (error) {
      console.error('Error getting total posts:', error);
      return { count: 0 };
    }
  }
}
