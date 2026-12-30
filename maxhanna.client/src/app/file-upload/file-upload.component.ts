import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, EventEmitter, Input, Output, ViewChild } from '@angular/core';
import { FileService } from '../../services/file.service';
import { HttpEventType } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { FileEntry } from '../../services/datacontracts/file/file-entry';
import { User } from '../../services/datacontracts/user/user';
import { AppComponent } from '../app.component';
import { Topic } from '../../services/datacontracts/topics/topic';
import { UserEventService } from '../../services/user-event.service';

@Component({
  selector: "app-file-upload",
  templateUrl: "./file-upload.component.html",
  styleUrl: "./file-upload.component.css",
  standalone: false,
})
export class FileUploadComponent implements AfterViewInit {
  constructor(
    private fileService: FileService,
    private userEventService: UserEventService,
    private cdr: ChangeDetectorRef,
  ) {}
  @Input() currentDirectory = "";
  @Input() user?: User;
  @Input() inputtedParentRef?: AppComponent;
  @Input() uploadButtonText: string = "";
  @Input() displayPrivatePublicOption: boolean = true;
  @Input() allowedFileTypes: string = "";
  @Input() maxSelectedFiles: number = 5;
  @Input() displayOptionsAndTopicsButtons: boolean = true;
  @Input() disableFileCompression: boolean = false;
  @Input() labelStyle: { [key: string]: string } = {};

  @Output() userUploadEvent = new EventEmitter<Array<File>>();
  @Output() userUploadFinishedEvent = new EventEmitter<FileEntry[]>();
  @Output() userNotificationEvent = new EventEmitter<string>();
  @Output() userCancelEvent = new EventEmitter<boolean>();

  @ViewChild("fileInput") fileInput!: ElementRef<HTMLInputElement>;
  @ViewChild("compressCheckbox")
  compressCheckbox!: ElementRef<HTMLInputElement>;
  @ViewChild("fileListContainer")
  fileListContainer!: ElementRef<HTMLDivElement>;
  @ViewChild("folderVisibility")
  folderVisibility!: ElementRef<HTMLSelectElement>;

  /** Unique id linking the always-rendered hidden file input to its label,
   *  so multiple uploaders on one page never collide. */
  fileInputId = "file-input-" + Math.random().toString(36).slice(2, 9);

  showMakeDirectoryPrompt = false;
  uploadFileList: Array<File> = [];
  uploadedFileList: FileEntry[] = [];
  duplicateFileNames: string[] = [];
  duplicatesFound: { [key: string]: boolean } = {};
  get maxFileAttachments(): number {
    return this.maxSelectedFiles;
  }
  uploadProgress: { [key: string]: number } = {};
  /** Bytes sent so far and the full size being sent, per file name. */
  uploadBytes: { [key: string]: { loaded: number; total: number } } = {};
  /** Smoothed upload speed in bytes per second, per file name. */
  uploadSpeed: { [key: string]: number } = {};
  private speedSamples: { [key: string]: { loaded: number; time: number } } = {};
  /** Cancel handlers for requests that are currently sending bytes. */
  private uploadCancels: { [key: string]: () => void } = {};
  uploadErrors: { [key: string]: string } = {};
  isUploading: boolean = false;
  nonDupUploadedCount = 0;
  displayListContainer = false;
  displayFileUploadOptions = false;
  displayFileUploadTopics = false;
  totalProgress? = 0;
  fileUploadTopics: Topic[] = [];
  preventDisplayClose = false;
  compressMediaFiles = true;

  /** Effective logged-in user id — from the component input or the parent app.
   *  Anonymous visitors have no id (0/undefined) and must not be offered uploads. */
  get userId(): number {
    const u = this.user ?? this.inputtedParentRef?.user;
    return u?.id ?? 0;
  }

  /** Uploads require a real logged-in user (no more userId 0/undefined). */
  canUpload(): boolean {
    return this.userId > 0;
  }

  ngAfterViewInit() {
    setTimeout(() => {
      if (this.currentDirectory.toLowerCase().includes("art/")) {
        this.displayFileUploadOptions = true;
        if (this.compressCheckbox) {
          this.compressMediaFiles = false;
          this.compressCheckbox.nativeElement.checked = false;
        }
      }
    }, 110);
  }

  async uploadInitiate() {
    if (!this.canUpload()) {
      this.userNotificationEvent.emit("You must be logged in to upload files.");
      return;
    }
    if (
      this.fileInput &&
      this.fileInput.nativeElement &&
      this.fileInput.nativeElement.files
    ) {
      this.displayListContainer = true;
      if (this.inputtedParentRef) {
        this.inputtedParentRef.showOverlay();
      }

      const selectedFiles = Array.from(
        this.fileInput.nativeElement.files as FileList,
      );

      const considerFileTypes = this.allowedFileTypes.trim() !== "";
      let validFiles: File[];

      if (!considerFileTypes) {
        validFiles = selectedFiles;
      } else {
        const allowedTypes = this.allowedFileTypes
          .split(",")
          .map((t) => t.trim().toLowerCase())
          .filter((t) => t.length > 0);

        validFiles = selectedFiles.filter((file) => {
          const mimeType = file.type.toLowerCase();
          const ext = "." + file.name.split(".").pop()?.toLowerCase();
          return allowedTypes.includes(mimeType) || allowedTypes.includes(ext);
        });

        if (validFiles.length === 0) {
          alert("None of the selected files match the allowed file types.");
          return;
        }
      }

      // If there are already files selected, append new ones, enforcing maxSelectedFiles.
      // Duplicates (in-selection + server-side) are removed FIRST so the max
      // limit applies to the first N NON-duplicate files, not the first N files.
      const currentNames = new Set(this.uploadFileList.map((f) => f.name));
      const seenInSelection = new Set<string>();
      const newUniqueFiles: File[] = [];
      const intraSelectionDupNames: string[] = [];
      for (const f of validFiles) {
        if (currentNames.has(f.name)) {
          continue;
        }
        if (seenInSelection.has(f.name)) {
          if (!intraSelectionDupNames.includes(f.name)) {
            intraSelectionDupNames.push(f.name);
          }
          continue;
        }
        seenInSelection.add(f.name);
        newUniqueFiles.push(f);
      }
      // Remove any internal duplicates from the combined list, preserving order.
      const seenCombined = new Set<string>();
      const combinedCandidates: File[] = [];
      for (const f of this.uploadFileList.concat(newUniqueFiles)) {
        if (seenCombined.has(f.name)) {
          continue;
        }
        seenCombined.add(f.name);
        combinedCandidates.push(f);
      }
      // Run the server duplicate check against ALL candidates (before truncating)
      // so duplicates beyond the max window don't waste kept slots.
      this.uploadFileList = combinedCandidates;
      this.duplicateFileNames = [];
      await this.checkNames();

      const serverDuplicateNames = Object.entries(this.duplicatesFound)
        .filter(([_, isDup]) => isDup)
        .map(([name]) => name);
      const serverDuplicateSet = new Set(serverDuplicateNames);

      // Keep only non-duplicates, then apply the max limit.
      const nonDupCandidates = combinedCandidates.filter(
        (f) => !serverDuplicateSet.has(f.name),
      );
      const skippedDupCount =
        combinedCandidates.length - nonDupCandidates.length;
      if (
        combinedCandidates.length > this.maxSelectedFiles ||
        nonDupCandidates.length > this.maxSelectedFiles
      ) {
        alert(
          `Cannot add more than ${this.maxSelectedFiles} files! Took the first ${this.maxSelectedFiles} NON-duplicate files for upload.` +
            (skippedDupCount > 0
              ? ` Skipped ${skippedDupCount} duplicate${skippedDupCount > 1 ? "s" : ""}.`
              : ""),
        );
      }
       // Keep all candidates (including duplicates) visible, but cap total selection.
       if (combinedCandidates.length > this.maxSelectedFiles) {
         alert(
           `Cannot add more than ${this.maxSelectedFiles} files! Took the first ${this.maxSelectedFiles} files.`,
         );
       }
       this.uploadFileList = combinedCandidates.slice(0, this.maxSelectedFiles);
      // Keep duplicatesFound in sync with only the kept files.
      const keptNames = new Set(this.uploadFileList.map((f) => f.name));
      for (const name of Object.keys(this.duplicatesFound)) {
        if (!keptNames.has(name)) {
          delete this.duplicatesFound[name];
        }
      }
      // Track duplicate files (server dups across all candidates + re-selected existing + intra-selection dups)
      const duplicateNames = validFiles
        .filter((f) => currentNames.has(f.name))
        .map((f) => f.name);
      this.duplicateFileNames = Array.from(
        new Set([
          ...serverDuplicateNames,
          ...duplicateNames,
          ...intraSelectionDupNames,
        ]),
      );
      // reset the file input so the same file can be selected again if desired
      try {
        this.fileInput.nativeElement.value = "";
      } catch {}
      this.userUploadEvent.emit(this.uploadFileList);
    }
    //console.log("Upload initiated with files:", this.uploadFileList);
    this.cdr.detectChanges();
  }

  /** True while this file is the active request sending bytes. */
  isFileUploading(file: File): boolean {
    return !!this.uploadCancels[file.name];
  }

  /** Stop only this file's active upload; the queue continues with the rest. */
  cancelUpload(file: File) {
    this.uploadCancels[file.name]?.();
  }

  cancelFileUpload() {
    this.uploadCancels = {};
    this.uploadProgress = {};
    this.uploadBytes = {};
    this.uploadSpeed = {};
    this.speedSamples = {};
    this.uploadErrors = {};
    this.isUploading = false;
    this.uploadFileList = [];
    this.fileInput.nativeElement.value = "";
    this.userCancelEvent.emit(true);
    this.displayListContainer = false;

    if (this.inputtedParentRef) {
      this.inputtedParentRef.closeOverlay();
    }
  }
  /** Opens the native file picker (used by the label's keyboard path). */
  openFilePicker() {
    if (this.canUpload()) {
      this.fileInput?.nativeElement?.click();
    }
  }

  async uploadSubmitClicked() {
    if (!this.canUpload()) {
      this.userNotificationEvent.emit("You must be logged in to upload files.");
      return;
    }
    if (this.uploadFileList.length > this.maxSelectedFiles) {
      // Safety net: drop server duplicates first so the max keeps NON-duplicates.
      const nonDups = this.uploadFileList.filter(
        (f) => !this.duplicatesFound[f.name],
      );
      const keepFrom = nonDups.length > 0 ? nonDups : this.uploadFileList;
      alert(
        `Cannot add more then ${this.maxSelectedFiles} files! Took the first ${this.maxSelectedFiles} NON-duplicate files for upload.`,
      );
      this.uploadFileList = keepFrom.slice(0, this.maxSelectedFiles);
    }
    if (this.isUploading || this.getOverallProgress() > 0) {
      return;
    }
    if (this.areAllFilesDuplicates()) {
      this.userNotificationEvent.emit(
        "All files are duplicates. No files to upload.",
      );
      return;
    }
    if (this.uploadFileList.length > 0) {
      this.upload();
    } else {
      this.fileInput.nativeElement.click();
    }
  }
  removeFile(file: File) {
    if (this.uploadProgress[file.name]) {
      return;
    }
    this.uploadFileList = this.uploadFileList.filter((f) => f !== file);
    if (this.uploadFileList.length == 0) {
      this.cancelFileUpload();
    }
  }
  private async upload() {
    if (!this.uploadFileList) {
      return alert("weird bug, cant find fileInput");
    }

    const files = this.uploadFileList;
    if (!files || !files.length || this.uploadFileList.length == 0) {
      return alert("No file to upload!");
    }

    // Require a real logged-in user AND a valid session token (the encrypted
    // user id) before anything leaves the client. Lock synchronously so rapid
    // repeated clicks cannot launch parallel upload queues while the token loads.
    const userId = this.userId;
    if (userId <= 0) {
      this.userNotificationEvent.emit("You must be logged in to upload files.");
      return;
    }
    if (this.isUploading) return;
    this.isUploading = true;
    let sessionToken = "";
    try {
      sessionToken = (await this.inputtedParentRef?.getSessionToken()) ?? "";
    } catch (error) {
      this.isUploading = false;
      this.userNotificationEvent.emit(
        "Could not verify your session. Please sign in again to upload files.",
      );
      console.error("Could not get upload session token:", error);
      return;
    }
    if (!sessionToken) {
      this.isUploading = false;
      this.userNotificationEvent.emit(
        "Your session has expired. Please sign in again to upload files.",
      );
      return;
    }

    this.nonDupUploadedCount = 0;
    this.displayFileUploadOptions = false;
    this.displayFileUploadTopics = false;

    if (this.inputtedParentRef) {
      this.inputtedParentRef.preventShowSecurityPopup = true;
      this.inputtedParentRef.isUploadingFile = true;
    }

    // Process duplicates first so their FileEntries are ready before upload completes
    for (const dupFile of files.filter((f) => this.duplicatesFound[f.name])) {
      this.duplicateFileNames.push(dupFile.name);
      try {
        const isRomFolder = this.currentDirectory
          .toLowerCase()
          .includes("rom/");
        const tmpFileEntry =
          await this.fileService.getFileEntryByNameAndDirectory(
            dupFile.name,
            this.currentDirectory.replace(/\\/g, "/"),
            this.inputtedParentRef?.fileCache,
            isRomFolder,
          );
        if (tmpFileEntry) {
          this.uploadedFileList.push(tmpFileEntry);
        }
      } catch {}
    }

    const nonDupFiles = files.filter((f) => !this.duplicatesFound[f.name]);
    const filesArray = Array.from(nonDupFiles);

    if (filesArray.length === 0) {
      this.lastFileUploadedCheck(filesArray, this.uploadedFileList.length);
      return;
    }

    const isPublic = (
      this.displayPrivatePublicOption
        ? this.folderVisibility?.nativeElement.value
        : true
    ) as boolean;

    const directoryInput = (this.currentDirectory || "").replace(/\/+$/, "");

    const compress =
      (!this.disableFileCompression &&
        this.compressCheckbox?.nativeElement?.checked) ??
      true;
    await this.uploadFilesSequentially(
      filesArray,
      directoryInput || undefined,
      isPublic,
      userId,
      sessionToken,
      compress,
    );
  }

  /** Start each request only after the previous file has reached a terminal
   * response/error. This prevents large selections from flooding the server. */
  private async uploadFilesSequentially(
    files: File[],
    directory: string | undefined,
    isPublic: boolean,
    userId: number,
    sessionToken: string,
    compress: boolean,
  ): Promise<void> {
    for (const file of files) {
      if (!this.isUploading) break;
      await this.uploadSingleFile(
        file,
        files,
        directory,
        isPublic,
        userId,
        sessionToken,
        compress,
      );
    }
  }

  /** Resolves only after this file's response or failure has been processed. */
  private uploadSingleFile(
    file: File,
    files: File[],
    directory: string | undefined,
    isPublic: boolean,
    userId: number,
    sessionToken: string,
    compress: boolean,
  ): Promise<void> {
    return new Promise((resolve) => {
      let responseReceived = false;
      let finished = false;
      let subscription: Subscription | undefined;
      const finish = () => {
        if (finished) return;
        finished = true;
        delete this.uploadCancels[file.name];
        resolve();
      };
      const cancel = () => {
        if (finished) return;
        subscription?.unsubscribe();
        this.uploadErrors[file.name] = "Upload cancelled";
        this.uploadProgress[file.name] = -1;
        delete this.uploadBytes[file.name];
        delete this.uploadSpeed[file.name];
        delete this.speedSamples[file.name];
        void this.lastFileUploadedCheck(files, this.uploadedFileList.length)
          .catch(() => { })
          .finally(finish);
      };
      const fail = async (error: any) => {
        if (finished) return;
        console.error(`Error uploading ${file.name}:`, error);
        this.uploadErrors[file.name] =
          error?.error?.message || error?.message || "Upload failed";
        this.uploadProgress[file.name] = -1;
        try {
          await this.lastFileUploadedCheck(files, this.uploadedFileList.length);
        } finally {
          finish();
        }
      };

      try {
        const formData = new FormData();
        formData.append("files", file);
        const uploadReq = this.fileService.uploadFileWithProgress(
          formData,
          directory,
          isPublic,
          userId,
          compress,
          sessionToken,
        );
        if (!uploadReq) {
          void fail(new Error("Upload could not be started"));
          return;
        }
        this.uploadCancels[file.name] = cancel;
        subscription = uploadReq.subscribe({
          next: (event) => {
            if (event.type === HttpEventType.UploadProgress) {
              const total = event.total || file.size;
              if (total) {
                this.uploadProgress[file.name] = Math.round(
                  100 * (Math.min(event.loaded, total) / total),
                );
                this.uploadBytes[file.name] = {
                  loaded: event.loaded,
                  total,
                };
                this.updateUploadSpeed(file.name, event.loaded);
              }
            } else if (event.type === HttpEventType.Response) {
              responseReceived = true;
              this.uploadProgress[file.name] = 100;
              void this.handleUploadedFile(event, files)
                .catch((error) => {
                  // The HTTP upload succeeded; report follow-up processing
                  // trouble without allowing it to stall the remaining queue.
                  console.error(`Error processing ${file.name}:`, error);
                })
                .finally(finish);
            }
          },
          error: (error) => {
            if (!responseReceived) void fail(error);
          },
          complete: () => {
            if (!responseReceived) {
              void fail(new Error("Upload ended without a response"));
            }
          },
        });
      } catch (error) {
        void fail(error);
      }
    });
  }

  private async checkNames() {
    try {
      const fileNames = this.uploadFileList.map((f) => f.name);
      const result = await this.fileService.checkNames(
        this.currentDirectory,
        fileNames,
      );
      this.duplicatesFound = result || {};
    } catch (error) {
      console.error("Error checking filenames:", error);
      this.duplicatesFound = {};
    }
  }
  isFileLimitReached(): boolean {
    return this.uploadFileList.length >= this.maxFileAttachments;
  }
  uploadableFileCount(): number {
    return this.uploadFileList.filter(
      (f) => !this.duplicatesFound[f.name],
    ).length;
  }
  areAllFilesDuplicates(): boolean {
    return (
      this.uploadFileList.length > 0 &&
      this.uploadFileList.every((f) => this.duplicatesFound[f.name])
    );
  }

  private async handleUploadedFile(event: any, filesArray: File[]) {
    const parsedFiles = JSON.parse(event.body) as FileEntry[];
    // API returns an array but we subscribe per original file; take first match for progress association
    if (parsedFiles && parsedFiles.length > 0) {
      const first = parsedFiles[0];
      this.uploadedFileList.push(first);
      this.nonDupUploadedCount++;
      if (first.isDuplicate) {
        this.duplicateFileNames.push(
          first.fileName || first.givenFileName || "",
        );
      }
    }
    if (this.fileUploadTopics.length > 0) {
      const id = parsedFiles && parsedFiles.length > 0 ? parsedFiles[0].id : 0;
      const tmpFileEntry = new FileEntry(id);
      await this.fileService.editTopics(
        this.inputtedParentRef?.user ?? new User(0, "Anonymous"),
        tmpFileEntry,
        this.fileUploadTopics,
      );
    }
    await this.lastFileUploadedCheck(filesArray, this.uploadedFileList.length);
  }

  private async lastFileUploadedCheck(filesArray: File[], index: number) {
    const failedCount = Object.keys(this.uploadErrors).length;
    if (filesArray.length == this.nonDupUploadedCount + failedCount) {
       const fileUploadCount = this.nonDupUploadedCount;
      if (this.fileUploadTopics.length > 0) {
        this.uploadedFileList.forEach((x) => {
          x.topics = this.fileUploadTopics;
        });
      }

      const firstUploadedFile = this.uploadedFileList[0];
      if (
        firstUploadedFile &&
        this.userId > 0 &&
        this.currentDirectory.toLowerCase().includes("meme")
      ) {
        this.fileService.notifyFollowersFileUploaded(
          this.userId,
          this.user?.username ??
            this.inputtedParentRef?.user?.username ??
            "Anonymous",
          firstUploadedFile.id,
          this.uploadedFileList.length,
        );
      }
      this.userUploadFinishedEvent.emit(this.uploadedFileList);
      const msg = `Uploaded ${fileUploadCount} file${fileUploadCount > 1 ? "s" : ""} to ${this.currentDirectory}.`;
      this.userNotificationEvent.emit(msg);
      if (firstUploadedFile) {
        await this.userEventService.insertUserEvent(
          this.userId,
          "file_upload",
          msg,
          firstUploadedFile.id,
        );
      }
      if (this.duplicateFileNames.length > 0) {
        this.userNotificationEvent.emit(
          `Skipped duplicates: ${this.duplicateFileNames.join(", ")}`,
        );
      }

      this.uploadCancels = {};
      this.uploadProgress = {};
      this.uploadBytes = {};
      this.uploadSpeed = {};
      this.speedSamples = {};
      this.uploadErrors = {};
      this.isUploading = false;
      this.uploadFileList = [];
      this.uploadedFileList = [];
      this.fileInput.nativeElement.value = "";
      this.displayListContainer = false;
      this.fileUploadTopics = [];
      this.duplicateFileNames = [];
      if (this.inputtedParentRef) {
        this.inputtedParentRef.preventShowSecurityPopup = false;
        this.inputtedParentRef.isUploadingFile = false;
        this.inputtedParentRef.closeOverlay();
      }
    }
  }
  getFileNameClass(file: File): string | undefined {
    let classes = undefined;
    if (this.duplicatesFound[file.name]) {
      classes = "warnText";
    } else {
      const upFile = this.uploadedFileList.find(
        (f) => f.fileName === file.name,
      );
      if (upFile?.isDuplicate) {
        classes = "warnText";
      } else if (!upFile?.isDuplicate && this.uploadErrors[file.name]) {
        classes = "redText";
      }
    }
    return classes;
  }
  getOverallProgress(): number {
    if (this.uploadFileList.length === 0) return 0;
    const filesToUpload = this.uploadFileList.filter(
      (f) => !this.duplicatesFound[f.name],
    );
    if (filesToUpload.length === 0) return 0;
    const activeFiles = filesToUpload.filter((f) => !this.uploadErrors[f.name]);
    if (activeFiles.length === 0) return 100; // all failed → treat as "done"
    this.totalProgress = activeFiles.reduce(
      (sum, f) => sum + (this.uploadProgress[f.name] || 0),
      0,
    );
    return (this.totalProgress = Math.round(
      this.totalProgress / activeFiles.length,
    ));
  }
  /**
   * "(12.3/44.5 MB)" — bytes sent so far, then the size being sent, printed
   * beside the percentage while a file uploads. Empty before the first progress
   * event, and once the file is finished or failed.
   */
  progressBytes(file: File): string {
    const sent = this.uploadBytes[file.name];
    const percent = this.uploadProgress[file.name] || 0;
    if (!sent || !sent.total || percent >= 100 || this.uploadErrors[file.name]) {
      return "";
    }
    const units = ["B", "KB", "MB", "GB", "TB"];
    const unit = Math.min(
      Math.floor(Math.log(Math.max(sent.total, 1)) / Math.log(1024)),
      units.length - 1,
    );
    const scale = Math.pow(1024, unit);
    const show = (bytes: number) =>
      unit >= 2
        ? (bytes / scale).toFixed(1)
        : String(Math.round(bytes / scale));
    return `(${show(sent.loaded)}/${show(sent.total)} ${units[unit]})`;
  }
  /** Update the smoothed transfer rate from each progress event. */
  private updateUploadSpeed(name: string, loaded: number): void {
    const now = performance.now();
    const prev = this.speedSamples[name];
    this.speedSamples[name] = { loaded, time: now };
    if (!prev) return;
    const dt = (now - prev.time) / 1000;
    const db = loaded - prev.loaded;
    if (dt <= 0 || db <= 0) return;
    const instant = db / dt;
    const old = this.uploadSpeed[name];
    this.uploadSpeed[name] = old > 0 ? old * 0.6 + instant * 0.4 : instant;
  }

  /** "12.4 MB/s" — transfer rate shown next to the byte counter on desktop. */
  progressSpeed(file: File): string {
    const bps = this.uploadSpeed[file.name];
    const percent = this.uploadProgress[file.name] || 0;
    if (!bps || !isFinite(bps) || bps <= 0 || percent >= 100 || this.uploadErrors[file.name]) {
      return "";
    }
    const units = ["B/s", "KB/s", "MB/s", "GB/s"];
    const unit = Math.min(
      Math.floor(Math.log(bps) / Math.log(1024)),
      units.length - 1,
    );
    const value = bps / Math.pow(1024, unit);
    return `${unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
  }
  onTopicAdded(topics: Topic[]) {
    this.fileUploadTopics = topics;
    this.preventDisplayClose = true;
    setTimeout(() => {
      if (this.inputtedParentRef) {
        this.inputtedParentRef.showOverlay();
      }
      setTimeout(() => {
        this.preventDisplayClose = false;
      }, 1000);
    }, 50);
  }
  manualFinalizeClose() {
    // Close overlay without cancelling; final completion logic will still run
    this.displayListContainer = false;
    if (this.inputtedParentRef) {
      this.inputtedParentRef.closeOverlay();
    }
  }
}