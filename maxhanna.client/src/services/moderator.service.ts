import { Injectable } from '@angular/core';
import { BannedIp, ChatBan, ChatBanAppeal, ModeratorInfo, ModeratorLog, ModeratorRequest, ModeratorRole, PublicChatInfo, RoleDefinition } from './datacontracts/moderator/moderator';

/** A reader's report on a post, as shown in the moderator queue. */
export interface PostReport {
  id: number;
  storyId: number;
  authorId: number;
  authorName?: string | null;
  reporterId: number;
  reporterName?: string | null;
  topicName?: string | null;
  excerpt?: string | null;
  reason: string;
  details?: string | null;
  status: string;
  createdAt: string;
}

@Injectable({
  providedIn: 'root'
})
export class ModeratorService {
  constructor() { }

  async getRoleCatalog(callerUserId: number, sessionToken: string): Promise<RoleDefinition[]> {
    try {
      const response = await fetch('/moderator/getrolecatalog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify(callerUserId),
      });
      if (!response.ok) return [];
      return await response.json() as RoleDefinition[];
    } catch (error) {
      console.error('Error fetching role catalog:', error);
      return [];
    }
  }

  async getModeratorsWithRoles(callerUserId: number, sessionToken: string): Promise<ModeratorInfo[]> {
    try {
      const response = await fetch('/moderator/getmoderators', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify(callerUserId),
      });
      if (!response.ok) return [];
      return await response.json() as ModeratorInfo[];
    } catch (error) {
      console.error('Error fetching moderators:', error);
      return [];
    }
  }

  async setRole(targetUserId: number, role: string, callerUserId: number, remove: boolean, sessionToken: string, targetType?: string, targetId?: number): Promise<boolean> {
    try {
      const response = await fetch('/moderator/setrole', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({
          TargetUserId: targetUserId,
          Role: role,
          TargetType: targetType,
          TargetId: targetId,
          CallerUserId: callerUserId,
          Remove: remove,
        }),
      });
      return response.ok;
    } catch (error) {
      console.error('Error setting role:', error);
      return false;
    }
  }

  async getMyRoles(userId: number, sessionToken: string): Promise<ModeratorRole[]> {
    try {
      const response = await fetch('/moderator/getmyroles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify(userId),
      });
      if (!response.ok) return [];
      return await response.json() as ModeratorRole[];
    } catch (error) {
      console.error('Error fetching my roles:', error);
      return [];
    }
  }

  async getModeratorLogs(callerUserId: number, sessionToken: string, limit: number = 200): Promise<ModeratorLog[]> {
    try {
      const response = await fetch('/moderator/getmoderatorlogs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ CallerUserId: callerUserId, Limit: limit }),
      });
      if (!response.ok) return [];
      return await response.json() as ModeratorLog[];
    } catch (error) {
      console.error('Error fetching moderator logs:', error);
      return [];
    }
  }

  // ─── Post reports ───

  /** Reports inside the caller's moderation scope (everything for a global
   *  moderator, their topics or chat boards otherwise). */
  async getPostReports(callerUserId: number, sessionToken: string, status: string = 'open'): Promise<{ items: PostReport[]; openTotal: number }> {
    try {
      const response = await fetch('/moderator/getpostreports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ CallerUserId: callerUserId, Status: status }),
      });
      if (!response.ok) return { items: [], openTotal: 0 };
      const data = await response.json();
      return {
        items: Array.isArray(data?.items) ? data.items as PostReport[] : [],
        openTotal: typeof data?.openTotal === 'number' ? data.openTotal : 0,
      };
    } catch (error) {
      console.error('Error fetching post reports:', error);
      return { items: [], openTotal: 0 };
    }
  }

  /** Upholds (keeps the karma penalty) or dismisses (lifts it) a report. */
  async resolvePostReport(reportId: number, status: 'upheld' | 'dismissed', callerUserId: number, sessionToken: string): Promise<boolean> {
    try {
      const response = await fetch('/moderator/resolvepostreport', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ ReportId: reportId, Status: status, CallerUserId: callerUserId }),
      });
      return response.ok;
    } catch (error) {
      console.error('Error reviewing post report:', error);
      return false;
    }
  }

  // ─── Host-AI feedback (site owner only) ───

  async getHostAiFeedback(callerUserId: number, sessionToken: string, page = 1, pageSize = 25): Promise<{ items: any[]; total: number; page: number; pageSize: number }> {
    try {
      const response = await fetch('/moderator/gethostaifeedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ CallerUserId: callerUserId, Page: page, PageSize: pageSize }),
      });
      if (!response.ok) return { items: [], total: 0, page, pageSize };
      const data = await response.json();
      return {
        items: Array.isArray(data?.items) ? data.items : [],
        total: typeof data?.total === 'number' ? data.total : 0,
        page: typeof data?.page === 'number' ? data.page : page,
        pageSize: typeof data?.pageSize === 'number' ? data.pageSize : pageSize,
      };
    } catch (error) {
      console.error('Error fetching Host-AI feedback:', error);
      return { items: [], total: 0, page, pageSize };
    }
  }

  async deleteHostAiFeedback(id: number, callerUserId: number, sessionToken: string): Promise<boolean> {
    try {
      const response = await fetch('/moderator/deletehostaifeedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ Id: id, CallerUserId: callerUserId }),
      });
      return response.ok;
    } catch (error) {
      console.error('Error deleting Host-AI feedback:', error);
      return false;
    }
  }

  // ─── Chat-scoped bans & appeals (low-level chat room moderation) ───

  async getWeaverFeedback(callerUserId: number, sessionToken: string, page = 1, pageSize = 25): Promise<{ items: any[]; total: number; openTotal: number; page: number; pageSize: number }> {
    try {
      const response = await fetch('/moderator/getweaverfeedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ CallerUserId: callerUserId, Page: page, PageSize: pageSize }),
      });
      if (!response.ok) return { items: [], total: 0, openTotal: 0, page, pageSize };
      const data = await response.json();
      return {
        items: Array.isArray(data?.items) ? data.items : [],
        total: typeof data?.total === 'number' ? data.total : 0,
        openTotal: typeof data?.openTotal === 'number' ? data.openTotal : 0,
        page: typeof data?.page === 'number' ? data.page : page,
        pageSize: typeof data?.pageSize === 'number' ? data.pageSize : pageSize,
      };
    } catch (error) {
      console.error('Error fetching weaver feedback:', error);
      return { items: [], total: 0, openTotal: 0, page, pageSize };
    }
  }

  async deleteWeaverFeedback(id: number, callerUserId: number, sessionToken: string): Promise<boolean> {
    try {
      const response = await fetch('/moderator/deleteweaverfeedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ Id: id, CallerUserId: callerUserId }),
      });
      return response.ok;
    } catch (error) {
      console.error('Error deleting weaver feedback:', error);
      return false;
    }
  }

  async replyWeaverFeedback(id: number, reply: string, callerUserId: number, sessionToken: string): Promise<boolean> {
    try {
      const response = await fetch('/moderator/replyweaverfeedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ Id: id, Reply: reply, CallerUserId: callerUserId }),
      });
      return response.ok;
    } catch (error) {
      console.error('Error replying to weaver feedback:', error);
      return false;
    }
  }

  async resolveWeaverFeedback(id: number, resolve: boolean, callerUserId: number, sessionToken: string): Promise<boolean> {
    try {
      const response = await fetch('/moderator/resolveweaverfeedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ Id: id, Resolve: resolve, CallerUserId: callerUserId }),
      });
      return response.ok;
    } catch (error) {
      console.error('Error updating weaver feedback status:', error);
      return false;
    }
  }

  async banChatUser(chatId: number, targetUserId: number, callerUserId: number, reason: string, sessionToken: string): Promise<boolean> {
    try {
      const response = await fetch('/moderator/banchatuser', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ ChatId: chatId, TargetUserId: targetUserId, CallerUserId: callerUserId, Reason: reason }),
      });
      return response.ok;
    } catch (error) {
      console.error('Error banning chat user:', error);
      return false;
    }
  }

  async unbanChatUser(chatId: number, targetUserId: number, callerUserId: number, sessionToken: string): Promise<boolean> {
    try {
      const response = await fetch('/moderator/unbanchatuser', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ ChatId: chatId, TargetUserId: targetUserId, CallerUserId: callerUserId }),
      });
      return response.ok;
    } catch (error) {
      console.error('Error unbanning chat user:', error);
      return false;
    }
  }

  async getChatBans(chatId: number, callerUserId: number, sessionToken: string): Promise<ChatBan[]> {
    try {
      const response = await fetch('/moderator/getchatbans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ ChatId: chatId, CallerUserId: callerUserId }),
      });
      if (!response.ok) return [];
      return await response.json() as ChatBan[];
    } catch (error) {
      console.error('Error fetching chat bans:', error);
      return [];
    }
  }

  async appealChatBan(chatId: number, userId: number, appealText: string, sessionToken: string): Promise<{ ok: boolean; message: string }> {
    try {
      const response = await fetch('/moderator/appealchatban', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ ChatId: chatId, UserId: userId, AppealText: appealText }),
      });
      // Read the body as text first — the server returns plain strings on error
      // (BadRequest), so trying JSON.parse directly would consume the body and
      // make the real error message unrecoverable.
      const body = await response.text();
      let data: any = null;
      try { data = body ? JSON.parse(body) : null; } catch { data = null; }
      if (response.ok) return { ok: true, message: (data && data.message) || 'Appeal submitted.' };
      return { ok: false, message: (data && data.message) || body || 'Failed to submit appeal.' };
    } catch (error) {
      console.error('Error appealing chat ban:', error);
      return { ok: false, message: 'Failed to submit appeal. Please try again.' };
    }
  }

  async getChatBanAppeals(chatId: number, callerUserId: number, sessionToken: string): Promise<ChatBanAppeal[]> {
    try {
      const response = await fetch('/moderator/getchatbanappeals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ ChatId: chatId, CallerUserId: callerUserId }),
      });
      if (!response.ok) return [];
      return await response.json() as ChatBanAppeal[];
    } catch (error) {
      console.error('Error fetching chat ban appeals:', error);
      return [];
    }
  }

  async resolveChatBanAppeal(appealId: number, callerUserId: number, resolution: string, sessionToken: string): Promise<boolean> {
    try {
      const response = await fetch('/moderator/resolvechatbanappeal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ AppealId: appealId, CallerUserId: callerUserId, Resolution: resolution }),
      });
      return response.ok;
    } catch (error) {
      console.error('Error resolving chat ban appeal:', error);
      return false;
    }
  }

  /** Lets a chat member request moderator status for that room. */
  /** Request moderator status — for a chat room or, when topicId is given, a topic. */
  async requestModerator(chatId: number, userId: number, requestText: string, sessionToken: string, topicId?: number): Promise<{ ok: boolean; message: string }> {
    try {
      const response = await fetch('/moderator/requestmoderator', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ ChatId: chatId, TopicId: topicId, UserId: userId, RequestText: requestText }),
      });
      let data: any = null;
      const body = await response.text();
      try { data = body ? JSON.parse(body) : null; } catch { /* non-JSON body */ }
      if (response.ok) return { ok: true, message: (data && data.message) || 'Moderator request submitted.' };
      return { ok: false, message: (data && data.message) || body || 'Failed to submit moderator request.' };
    } catch (error) {
      console.error('Error requesting moderator:', error);
      return { ok: false, message: 'Failed to submit moderator request. Please try again.' };
    }
  }

  /** The caller's own pending moderator request for a chat or topic (id 0 when none). */
  async getMyModeratorRequest(chatId: number, userId: number, sessionToken: string, topicId?: number): Promise<ModeratorRequest | null> {
    try {
      const response = await fetch('/moderator/getmymoderatorrequest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ ChatId: chatId, TopicId: topicId, UserId: userId }),
      });
      if (!response.ok) return null;
      const data = await response.json();
      return data && data.id > 0 ? data as ModeratorRequest : null;
    } catch (error) {
      console.error('Error checking moderator request:', error);
      return null;
    }
  }

  /** Any logged-in user can list the moderators of a topic (0 = general
   *  moderators). Pass a chatId when the board is linked to a public chat
   *  room so that room's moderators are included in the list too. */
  async getModeratorsFor(callerUserId: number, topicId: number, sessionToken: string, chatId?: number): Promise<any[]> {
    try {
      const response = await fetch('/moderator/getmoderatorsfor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ CallerUserId: callerUserId, TopicId: topicId, ChatId: chatId ?? null }),
      });
      if (!response.ok) return [];
      return await response.json() as any[];
    } catch (error) {
      console.error('Error fetching moderators for topic:', error);
      return [];
    }
  }

  /** All of the caller's own moderator requests (chat + topic, pending + resolved). */
  async getMyModeratorRequests(userId: number, sessionToken: string): Promise<any[]> {
    try {
      const response = await fetch('/moderator/getmymoderatorrequests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify(userId),
      });
      if (!response.ok) return [];
      return await response.json() as any[];
    } catch (error) {
      console.error('Error fetching my moderator requests:', error);
      return [];
    }
  }

  /** Open moderator requests — admins see all, chat moderators see their rooms'. */
  async getModeratorRequests(callerUserId: number, sessionToken: string, isChatModeratorView = false): Promise<ModeratorRequest[]> {
    try {
      const response = await fetch('/moderator/getmoderatorrequests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ CallerUserId: callerUserId, IsChatModeratorView: isChatModeratorView }),
      });
      if (!response.ok) return [];
      return await response.json() as ModeratorRequest[];
    } catch (error) {
      console.error('Error fetching moderator requests:', error);
      return [];
    }
  }

  /** Approve (grants chat_moderator) or deny a moderator request. */
  async resolveModeratorRequest(requestId: number, callerUserId: number, resolution: string, sessionToken: string): Promise<{ ok: boolean; message: string }> {
    try {
      const response = await fetch('/moderator/resolvemoderatorrequest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ RequestId: requestId, CallerUserId: callerUserId, Resolution: resolution }),
      });
      let data: any = null;
      const body = await response.text();
      try { data = body ? JSON.parse(body) : null; } catch { /* non-JSON body */ }
      if (response.ok) return { ok: true, message: (data && data.message) || 'Request resolved.' };
      return { ok: false, message: (data && data.message) || body || 'Failed to resolve request.' };
    } catch (error) {
      console.error('Error resolving moderator request:', error);
      return { ok: false, message: 'Failed to resolve request.' };
    }
  }

  /** Lets a user check their own ban status in a chat (for the banned notice + appeal UI). */
  async isChatUserBanned(chatId: number, userId: number, sessionToken: string): Promise<{ isBanned: boolean; hasPendingAppeal: boolean }> {
    try {
      const response = await fetch('/moderator/ischatuserbanned', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ ChatId: chatId, UserId: userId }),
      });
      if (!response.ok) return { isBanned: false, hasPendingAppeal: false };
      return await response.json() as { isBanned: boolean; hasPendingAppeal: boolean };
    } catch (error) {
      console.error('Error checking chat ban status:', error);
      return { isBanned: false, hasPendingAppeal: false };
    }
  }

  // ─── Site-wide IP / user bans ───

  async getBannedIps(callerUserId: number, sessionToken: string): Promise<BannedIp[]> {
    try {
      const response = await fetch('/moderator/getbannedips', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify(callerUserId),
      });
      if (!response.ok) return [];
      return await response.json() as BannedIp[];
    } catch (error) {
      console.error('Error fetching banned IPs:', error);
      return [];
    }
  }

  private async parseBanResult(response: Response, fallback: string): Promise<{ ok: boolean; message: string }> {
    const body = await response.text();
    let data: any = null;
    try { data = body ? JSON.parse(body) : null; } catch { data = null; }
    const message = (data && data.message) || body || fallback;
    return { ok: response.ok, message };
  }

  async banSiteUser(targetUserId: number, callerUserId: number, reason: string, sessionToken: string): Promise<{ ok: boolean; message: string }> {
    try {
      const response = await fetch('/moderator/banuser', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ CallerUserId: callerUserId, TargetUserId: targetUserId, Reason: reason }),
      });
      return await this.parseBanResult(response, 'Failed to ban user.');
    } catch (error) {
      console.error('Error banning user:', error);
      return { ok: false, message: 'Failed to ban user. Please try again.' };
    }
  }

  async banIpAddress(ipAddress: string, callerUserId: number, reason: string, sessionToken: string): Promise<{ ok: boolean; message: string }> {
    try {
      const response = await fetch('/moderator/banip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ CallerUserId: callerUserId, IpAddress: ipAddress, Reason: reason }),
      });
      return await this.parseBanResult(response, 'Failed to ban IP address.');
    } catch (error) {
      console.error('Error banning IP address:', error);
      return { ok: false, message: 'Failed to ban IP address. Please try again.' };
    }
  }

  async unbanSiteIp(id: number, callerUserId: number, sessionToken: string): Promise<{ ok: boolean; message: string }> {
    try {
      const response = await fetch('/moderator/unbanip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ CallerUserId: callerUserId, Id: id }),
      });
      return await this.parseBanResult(response, 'Failed to lift ban.');
    } catch (error) {
      console.error('Error lifting ban:', error);
      return { ok: false, message: 'Failed to lift ban. Please try again.' };
    }
  }

  async blackholeIp(id: number, callerUserId: number, sessionToken: string): Promise<{ ok: boolean; message: string }> {
    try {
      const response = await fetch('/moderator/blackholeip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ CallerUserId: callerUserId, Id: id }),
      });
      return await this.parseBanResult(response, 'Failed to blackhole IP address.');
    } catch (error) {
      console.error('Error blackholing IP:', error);
      return { ok: false, message: 'Failed to blackhole IP address. Please try again.' };
    }
  }

  async unblackholeIp(id: number, callerUserId: number, sessionToken: string, ipAddress?: string | null): Promise<{ ok: boolean; message: string }> {
    try {
      const response = await fetch('/moderator/unblackholeip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': sessionToken },
        body: JSON.stringify({ CallerUserId: callerUserId, Id: id, IpAddress: ipAddress ?? null }),
      });
      return await this.parseBanResult(response, 'Failed to lift blackhole.');
    } catch (error) {
      console.error('Error lifting blackhole:', error);
      return { ok: false, message: 'Failed to lift blackhole. Please try again.' };
    }
  }
}
