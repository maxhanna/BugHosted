import { Injectable } from '@angular/core';
import { DiaryEntry } from './datacontracts/diary/diary-entry';

@Injectable({
  providedIn: 'root'
})
export class DiaryService {
  async getEntries(userId: number, search?: string): Promise<DiaryEntry[]> {
    try {
      const response = await fetch('/diary/getentries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, search }),
      });
      if (!response.ok) return [];
      const rows = await response.json();
      return Array.isArray(rows) ? rows.map((row: any) => new DiaryEntry(row)) : [];
    } catch (error) {
      console.error('Error fetching diary entries:', error);
      return [];
    }
  }

  async createEntry(userId: number, entry: string, fileIds: number[]): Promise<number | null> {
    try {
      const response = await fetch('/diary/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, entry, fileIds }),
      });
      if (!response.ok) return null;
      const id = Number(await response.json());
      return Number.isFinite(id) && id > 0 ? id : null;
    } catch (error) {
      console.error('Error creating diary entry:', error);
      return null;
    }
  }

  async updateEntry(id: number, userId: number, entry: string, fileIds: number[]): Promise<boolean> {
    try {
      const response = await fetch(`/diary/update/${id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, entry, fileIds }),
      });
      return response.ok;
    } catch (error) {
      console.error('Error updating diary entry:', error);
      return false;
    }
  }

  async deleteEntry(id: number, userId: number): Promise<boolean> {
    try {
      const response = await fetch(`/diary/${id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(userId),
      });
      return response.ok;
    } catch (error) {
      console.error('Error deleting diary entry:', error);
      return false;
    }
  }
}
