export class DiaryEntry {
  id: number;
  userId?: number;
  entry: string;
  fileIds: number[];
  date?: Date;
  updatedAt?: Date;

  constructor(init?: Partial<DiaryEntry>) {
    this.id = init?.id ?? 0;
    this.userId = init?.userId;
    this.entry = init?.entry ?? '';
    this.fileIds = Array.isArray(init?.fileIds) ? init!.fileIds : [];
    this.date = init?.date ? new Date(init.date as any) : undefined;
    this.updatedAt = init?.updatedAt ? new Date(init.updatedAt as any) : undefined;
  }
}
