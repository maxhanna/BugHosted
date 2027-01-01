export class Note {
  id: number | undefined;
  note: string | undefined;
  date: Date | undefined;
  ownership: string | undefined;
  fileIds?: number[];
}
