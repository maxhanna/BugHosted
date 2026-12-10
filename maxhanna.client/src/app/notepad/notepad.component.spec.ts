import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';

import { NotepadComponent } from './notepad.component';

describe('NotepadComponent', () => {
  let component: NotepadComponent;
  let fixture: ComponentFixture<NotepadComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [NotepadComponent],
      imports: [HttpClientTestingModule],
      schemas: [NO_ERRORS_SCHEMA]
    })
    .compileComponents();
    
    fixture = TestBed.createComponent(NotepadComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('shows a dictation as the speaker goes, without writing the same words twice', () => {
    const textarea = {
      value: '',
      focus: () => undefined,
      dispatchEvent: () => true,
    };
    (component as any).noteTextInput = { textarea };

    // A finalized phrase lands in the note, then the next phrase's partial
    // words replace each other as the speaker goes on.
    component.onVoiceInput('write this down');
    component.onVoiceInterim('and');
    component.onVoiceInterim('and make it');
    expect(textarea.value).toBe('write this down and make it');

    // The final phrase takes the place of its own partial words.
    component.onVoiceInput('and make it short');
    expect(textarea.value).toBe('write this down and make it short');
  });
});
