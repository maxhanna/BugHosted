import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';

import { DiaryComponent } from './diary.component';

describe('DiaryComponent', () => {
  let component: DiaryComponent;
  let fixture: ComponentFixture<DiaryComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [DiaryComponent],
      providers: [provideHttpClient(withInterceptorsFromDi()), provideHttpClientTesting()],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    fixture = TestBed.createComponent(DiaryComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('appends dictated words to the entry as the speaker goes, without repeats', () => {
    const textarea = { value: '', focus: () => undefined, style: {} as any, scrollHeight: 0 } as any;
    (component as any).entryInput = { nativeElement: textarea };

    component.onVoiceInput('today was calm', 'entry');
    component.onVoiceInterim('and', 'entry');
    component.onVoiceInterim('and sunny', 'entry');
    expect(textarea.value).toBe('today was calm and sunny');

    component.onVoiceInput('and sunny again', 'entry');
    expect(textarea.value).toBe('today was calm and sunny again');
  });
});
