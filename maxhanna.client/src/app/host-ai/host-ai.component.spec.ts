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
    component.userMessage = 'hello';
    (component as any).chatInput = { nativeElement: { value: 'hello' } };

    await (component as any).routeMessage();

    expect(component.isClassifying).toBeFalse();
  });

  it('reads the picture prompt out of a "generate ... picture ..." request', () => {
    const prompt = (text: string) => (component as any).picturePromptFrom(text);
    expect(prompt('Generate a picture of a red dragon')).toBe('a red dragon');
    expect(prompt('can you generate an image showing a cat')).toBe('a cat');
    expect(prompt('generate picture: a castle in the rain')).toBe(': a castle in the rain');
    expect(prompt('write me a poem about rain')).toBeNull();
    expect(prompt('generate a picture')).withContext('no subject still draws').toBeTruthy();
  });
});
