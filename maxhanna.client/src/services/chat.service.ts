// user.service.ts
import { Injectable } from '@angular/core';
import { User } from './datacontracts/user/user';
import { FileEntry } from './datacontracts/file/file-entry';
import { Message } from './datacontracts/chat/message'; 
import { GetChatThemeResponse, SetChatThemeRequest } from './datacontracts/chat/chat-theme';
import { PublicChatInfo } from './datacontracts/moderator/moderator';

@Injectable({
  providedIn: 'root'
})
export class ChatService {  
  async getMessageHistory(userId: number = 0, receiverIds: number[], chatId?: number, pageNumber: number = 0, pageSize?: number) { 
    try {
      const response = await fetch(`/chat/getmessagehistory`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ UserId: userId, ReceiverIds: receiverIds, ChatId: chatId, PageNumber: pageNumber, PageSize: pageSize }),
      });

      if (response.status === 401 || response.status === 403) {
        return { messages: [], status: String(response.status), accessDenied: true, currentPage: 0, totalPages: 0 };
      }
      return await response.json();
    } catch (error) {
    }
  }
  async getChatNotifications(userId?: number) {
    try {
      const response = await fetch(`/chat/notifications`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(userId ?? 0),
      });

      return await response.json();
    } catch (error) {
      return null;
    }
  }

  async editMessage(messageId: number, userId?: number, content?: string) {
    try {
      const response = await fetch(`/chat/edit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ MessageId: messageId, UserId: userId ?? 0, Content: content ?? '' }),
      });

      return await response.text();
    } catch (error) {
      return null;
    }
  }
  async editMessageFiles(messageId: number, userId?: number, files?: FileEntry[]) {
    try {
      const response = await fetch(`/chat/editfiles`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ MessageId: messageId, UserId: userId ?? 0, Files: files ?? [] }),
      });

      return await response.text();
    } catch (error) {
      return null;
    }
  }
  async getGroupChats(userId?: number): Promise<Message[] | undefined> {
    try {
      const response = await fetch(`/chat/getgroupchats`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(userId ?? 0),
      });

      return await response.json();
    } catch (error) {
      return undefined;
    }
  }
  async getChatNotificationsByUser(userId?: number) {
    try {
      const response = await fetch(`/chat/notificationsbyuser`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(userId ?? 0),
      });

      return await response.json();
    } catch (error) {
      return null;
    }
  }
  async getChatUsersByChatId(chatId: number) {
    try {
      const response = await fetch(`/chat/getchatusersbychatid`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ChatId: chatId }),
      });

      if (!response.ok) return null;
      return await response.json();
    } catch (error) {
      return null;
    }
  }
  async getChatTheme(chatId: number): Promise<GetChatThemeResponse | null> {
    try {
      const response = await fetch(`/chat/getchattheme`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ChatId: chatId }),
      });

      if (!response.ok) { 
        let problem: any;
        try { problem = await response.json(); } catch {}
        const message = problem?.detail || problem?.title || `HTTP ${response.status}`;
        throw new Error(message);
      }

      return await response.json() as GetChatThemeResponse;
    } catch (error) {
      return null;
    }
  }
  async setChatTheme(chatId: number, theme: string, userThemeId?: number | null): Promise<string | null> {
    try {
      const payload: any = { ChatId: chatId, Theme: theme } as SetChatThemeRequest;
      if (userThemeId !== undefined && userThemeId !== null) payload.UserThemeId = userThemeId;
      const response = await fetch(`/chat/setchattheme`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) return null;
      return await response.text();
    } catch (error) {
      return null;
    }
  }
  async sendMessage(senderId: number, receiverIds: number[], chatId?: number, content?: string, files?: FileEntry[]) {
    try {
      const response = await fetch(`/chat/sendmessage`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ SenderId: senderId, ReceiverIds: receiverIds, ChatId: chatId, Content: content, Files: files }),
      });

      return await response.json();
    } catch (error) {
      return null;
    }
  }
  async leaveChat(userId: number, chatId: number) {
    try {
      const response = await fetch(`/chat/leavechat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ UserId: userId, ChatId: chatId }),
      });

      return await response.text();
    } catch (error) {
      return null;
    }
  }
  async makeChatPublic(chatId: number, name: string, userId: number, encryptedUserId: string, shareHistory = true): Promise<boolean> {
    try {
      const response = await fetch(`/chat/makepublic`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Encrypted-UserId': encryptedUserId
         },
        body: JSON.stringify({ ChatId: chatId, Name: name, UserId: userId, ShareHistory: shareHistory }),
      });
      return response.ok;
    } catch (error) {
      return false;
    }
  }

  async searchPublicChats(search: string, userId: number): Promise<PublicChatInfo[]> {
    try {
      const response = await fetch(`/chat/searchpublic`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ Search: search, UserId: userId }),
      });
      if (!response.ok) return [];
      return await response.json() as PublicChatInfo[];
    } catch (error) {
      return [];
    }
  }

  async joinPublicChat(chatId: number, userId: number): Promise<boolean> {
    try {
      const response = await fetch(`/chat/joinpublic`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ChatId: chatId, UserId: userId }),
      });
      return response.ok;
    } catch (error) {
      return false;
    }
  }

  async addChatMembers(chatId: number, userId: number, userIds: number[], shareHistory = true): Promise<boolean> {
    try {
      const response = await fetch(`/chat/addchatmembers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ChatId: chatId, UserId: userId, UserIds: userIds, ShareHistory: shareHistory }),
      });
      return response.ok;
    } catch (error) {
      return false;
    }
  }

  async getChatRoom(chatId: number): Promise<PublicChatInfo | null> {
    try {
      const response = await fetch(`/chat/getchatroom`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ChatId: chatId }),
      });
      if (!response.ok) return null;
      return await response.json() as PublicChatInfo;
    } catch (error) {
      return null;
    }
  }

  async updateChatRoomInfo(chatId: number, name: string, description: string, icon: string, userId: number, encryptedUserId: string): Promise<boolean> {
    try {
      const response = await fetch(`/chat/updateroominfo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Encrypted-UserId': encryptedUserId },
        body: JSON.stringify({ ChatId: chatId, Name: name, Description: description, Icon: icon, UserId: userId }),
      });
      return response.ok;
    } catch (error) {
      return false;
    }
  }

  getCommaSeparatedGroupChatUserNames(users: User | User[], currentUser?: User, includeCurrentUser: boolean = false): string {
    let userArray: User[];

    if (Array.isArray(users)) {
      userArray = users;
    } else {
      userArray = [users]; // Convert single user to an array
    }

    let hasExcludedCurrentUser = false;

    return userArray
      .filter(user => {
        if (includeCurrentUser) {
          return true;  
        }  
        if (!hasExcludedCurrentUser && user.id === (currentUser?.id ?? 0)) {
          hasExcludedCurrentUser = true;
          return false;  
        }

        return true;  
      })
      .map(user => user.username)
      .join(', ');
  }
}
