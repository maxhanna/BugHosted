import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpEventType } from '@angular/common/http';
import { ChangeDetectorRef, ElementRef } from '@angular/core';
import { of, Subject } from 'rxjs';
import { FileService } from '../../services/file.service';
import { FileUploadComponent } from './file-upload.component';
import { UserEventService } from '../../services/user-event.service';
import { FileSizePipe } from '../file-size.pipe';

describe('FileUploadComponent', () => {
  let component: FileUploadComponent;
  let fixture: ComponentFixture<FileUploadComponent>;
  let fileService: jasmine.SpyObj<FileService>;
  let userEventService: jasmine.SpyObj<UserEventService>;

  beforeEach(async () => {
    fileService = jasmine.createSpyObj<FileService>('FileService', [
      'uploadFileWithProgress',
      'getFileEntryByNameAndDirectory',
      'notifyFollowersFileUploaded',
    ]);
    userEventService = jasmine.createSpyObj<UserEventService>('UserEventService', [
      'insertUserEvent',
    ]);
    userEventService.insertUserEvent.and.resolveTo(true);
    await TestBed.configureTestingModule({
      declarations: [FileUploadComponent],
      imports: [FileSizePipe],
      providers: [
        { provide: FileService, useValue: fileService },
        { provide: UserEventService, useValue: userEventService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(FileUploadComponent);
    component = fixture.componentInstance;
    component.user = { id: 5 } as any;
    component.inputtedParentRef = { getSessionToken: async () => 'session' } as any;
    component.uploadFileList = [
      new File(['one'], 'one.txt', { type: 'text/plain' }),
      new File(['two'], 'two.txt', { type: 'text/plain' }),
      new File(['three'], 'three.txt', { type: 'text/plain' }),
    ];
    component.fileInput = { nativeElement: { value: '' } } as ElementRef<HTMLInputElement>;
    component.folderVisibility = { nativeElement: { value: 'true' } } as ElementRef<HTMLSelectElement>;
    fixture.detectChanges();
  });

  /** Let every pending microtask and timer settle before the next check. */
  const settleTasks = async (): Promise<void> => {
    for (let tick = 0; tick < 8; tick += 1) {
      await new Promise<void>((resolve) => setTimeout(resolve));
    }
  };

  /** Wait for the queue to start the given numbered upload. */
  const waitForUpload = async (count: number): Promise<void> => {
    for (let tick = 0; tick < 40; tick += 1) {
      if (fileService.uploadFileWithProgress.calls.count() >= count) return;
      await new Promise<void>((resolve) => setTimeout(resolve));
    }
    fail(`the queue never started upload ${count}`);
  };

  it('should create', () => {
    expect(component).toBeTruthy();
  });
  it('uses the live maxSelectedFiles limit and hides the limit notice during upload', () => {
    component.displayListContainer = true;
    component.maxSelectedFiles = 100;
    component.uploadFileList = Array.from(
      { length: 6 },
      (_, index) => new File(['x'], `file-${index}.txt`, { type: 'text/plain' }),
    );
    fixture.detectChanges();
    expect(component.isFileLimitReached()).toBeFalse();
    expect(fixture.nativeElement.textContent).not.toContain('Maximum file attachments reached');

    component.maxSelectedFiles = 6;
    fixture.detectChanges();
    expect(component.isFileLimitReached()).toBeTrue();
    expect(fixture.nativeElement.textContent).toContain('Maximum file attachments reached');

    component.isUploading = true;
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('Maximum file attachments reached');
  });
  it('prints the bytes uploaded so far, not the bytes left', () => {
    const file = new File(['x'], 'guide.pdf', { type: 'application/pdf' });
    component.uploadFileList = [file];
    component.uploadProgress[file.name] = 48;
    component.uploadBytes[file.name] = { loaded: 322122547, total: 1181116006 };

    expect(component.progressBytes(file)).toBe('(0.3/1.1 GB)');

    component.uploadBytes[file.name] = { loaded: 13107200, total: 46661632 };
    expect(component.progressBytes(file)).toBe('(12.5/44.5 MB)');
  });


  it('starts the next upload only after the previous request completes', async () => {
    const requests: Subject<any>[] = [];
    fileService.uploadFileWithProgress.and.callFake(() => {
      const request = new Subject<any>();
      requests.push(request);
      return request.asObservable();
    });

    const uploadRun = (component as any).upload();
    await waitForUpload(1);
    await settleTasks();
    // The first request is still open: the queue must not fire another.
    expect(fileService.uploadFileWithProgress).toHaveBeenCalledTimes(1);

    requests[0].next({ type: HttpEventType.Response, body: JSON.stringify([{ id: 1, fileName: 'one.txt' }]) });
    await waitForUpload(2);
    expect(fileService.uploadFileWithProgress).toHaveBeenCalledTimes(2);

    requests[1].next({ type: HttpEventType.Response, body: JSON.stringify([{ id: 2, fileName: 'two.txt' }]) });
    await waitForUpload(3);
    expect(fileService.uploadFileWithProgress).toHaveBeenCalledTimes(3);

    requests[2].next({ type: HttpEventType.Response, body: JSON.stringify([{ id: 3, fileName: 'three.txt' }]) });
    await uploadRun;
    expect(fileService.uploadFileWithProgress).toHaveBeenCalledTimes(3);
    expect(component.isUploading).toBeFalse();
  });

  it('continues the queue after a request fails', async () => {
    const requests: Subject<any>[] = [];
    fileService.uploadFileWithProgress.and.callFake(() => {
      const request = new Subject<any>();
      requests.push(request);
      return request.asObservable();
    });
    spyOn(console, 'error');

    const uploadRun = (component as any).upload();
    await waitForUpload(1);
    await settleTasks();
    expect(fileService.uploadFileWithProgress).toHaveBeenCalledTimes(1);

    requests[0].error(new Error('network error'));
    await waitForUpload(2);
    expect(fileService.uploadFileWithProgress).toHaveBeenCalledTimes(2);
    expect(component.uploadErrors['one.txt']).toBe('network error');

    requests[1].next({ type: HttpEventType.Response, body: JSON.stringify([{ id: 2, fileName: 'two.txt' }]) });
    await waitForUpload(3);
    expect(fileService.uploadFileWithProgress).toHaveBeenCalledTimes(3);

    requests[2].next({ type: HttpEventType.Response, body: JSON.stringify([{ id: 3, fileName: 'three.txt' }]) });
    await uploadRun;
    expect(component.isUploading).toBeFalse();
  });
});
