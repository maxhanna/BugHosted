import { FileEntry } from "../file/file-entry";

export class Trophy {
  id: number;
  name?: string;
  file?: FileEntry;
  // When the trophy was awarded. Null for awards made before the date column existed.
  date?: string | null;

  constructor(id: number, name?: string, file?: FileEntry, date?: string | null) {
    this.id = id;
    this.name = name;
    this.file = file;
    this.date = date;
  }
}
