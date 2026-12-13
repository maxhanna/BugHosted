import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { HostAiComponent } from './host-ai.component';
import { AiService } from '../../services/ai.service';

describe('HostAiComponent', () => {
  let component: HostAiComponent;
  let fixture: ComponentFixture<HostAiComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [HostAiComponent],
      providers: [provideHttpClient(withInterceptorsFromDi()), provideHttpClientTesting()],
      schemas: [NO_ERRORS_SCHEMA]
    })
    .compileComponents();

    fixture = TestBed.createComponent(HostAiComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('clears the checking state when classification returns', async () => {
    const ai = TestBed.inject(AiService);
    spyOn(ai, 'classifyMessage').and.resolveTo('chat');
    spyOn(component as any, 'sendChatMessage');
    component.aiMode = 'chat';
    component.userMessage = 'hello';
    (component as any).chatInput = { nativeElement: { value: 'hello' } };

    await (component as any).routeMessage();

    expect(ai.classifyMessage).toHaveBeenCalled();
    expect(component.isClassifying).toBeFalse();
  });

  it('takes the picture path when the classifier says draw', async () => {
    const ai = TestBed.inject(AiService);
    spyOn(ai, 'classifyMessage').and.resolveTo('draw');
    spyOn(component as any, 'generatePicture');
    component.aiMode = 'chat';
    component.userMessage = 'a red dragon';
    (component as any).chatInput = { nativeElement: { value: 'a red dragon' } };

    await (component as any).routeMessage();

    expect(component.isClassifying).toBeFalse();
    expect((component as any).generatePicture).toHaveBeenCalled();
  });

  it('skips the classifier when asked', async () => {
    const ai = TestBed.inject(AiService);
    spyOn(ai, 'classifyMessage');
    spyOn(component as any, 'sendChatMessage');
    component.aiMode = 'general';
    component.userMessage = 'hello';
    (component as any).chatInput = { nativeElement: { value: 'hello' } };

    await (component as any).routeMessage(true);

    expect(ai.classifyMessage).not.toHaveBeenCalled();
    expect(component.isClassifying).toBeFalse();
  });

  it('detects a picture request', () => {
    const request = (text: string) => (component as any).pictureRequestFrom(text);
    expect(request('Generate a picture of a red dragon')).toEqual({
      prompt: 'Generate a picture of a red dragon',
      edit: false,
    });
    expect(request('can you generate an image showing a cat')).toEqual({
      prompt: 'can you generate an image showing a cat',
      edit: false,
    });
    expect(request('generate picture: a castle in the rain')).toEqual({
      prompt: 'generate picture: a castle in the rain',
      edit: false,
    });
    expect(request('write me a poem about rain')).toBeNull();
    expect(request('generate a picture')).withContext('no subject still draws').toBeTruthy();
  });
});
