import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { UpdateUserSettingsComponent } from './update-user-settings.component';
import { MiningService } from '../../services/mining.service';
import { TradeService } from '../../services/trade.service';
import { WeatherService } from '../../services/weather.service';
import { UserService } from '../../services/user.service';
import { CoinValueService } from '../../services/coin-value.service';
import { NotificationService } from '../../services/notification.service';
import { AiService } from '../../services/ai.service';

describe('Host AI popups', () => {
  let component: UpdateUserSettingsComponent;
  let aiService: any;

  beforeEach(async () => {
    aiService = {
      chatMessage: async () => 'The answer.',
      generateImage: async () => ({ ImageUrl: '/assets/Uploads/Generated/fox.png' }),
    };
    await TestBed.configureTestingModule({
      declarations: [UpdateUserSettingsComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: MiningService, useValue: {} },
        { provide: TradeService, useValue: {} },
        { provide: WeatherService, useValue: {} },
        { provide: UserService, useValue: { getUserSettings: async () => ({}) } },
        { provide: CoinValueService, useValue: { getUniqueCurrencyNames: async () => [] } },
        { provide: NotificationService, useValue: {} },
        { provide: AiService, useValue: aiService },
      ],
    }).compileComponents();

    component = TestBed.createComponent(UpdateUserSettingsComponent).componentInstance;
    component.inputtedParentRef = { user: { id: 5 }, navigationItems: [] } as any;
  });

  it('opens the text popup and sends its model and sampling settings', async () => {
    component.openHostAi('text');
    expect(component.hostAiPopup).toBe('text');

    component.hostAiPrompt = 'Say hello';
    component.hostAiModel = 'gemma3:1b';
    component.hostAiTemperature = 0.2;
    component.hostAiTopP = 0.5;
    component.hostAiMaxTokens = 300;
    component.hostAiSeed = 42;
    component.hostAiSystem = 'Be brief.';
    const chat = spyOn(aiService, 'chatMessage').and.callThrough();

    await component.runHostAi();

    expect(component.hostAiReply).toBe('The answer.');
    expect(chat).toHaveBeenCalledWith('Say hello', [], {
      model: 'gemma3:1b',
      temperature: 0.2,
      topP: 0.5,
      maxTokens: 300,
      seed: 42,
      system: 'Be brief.',
    });
  });

  it('sends attached pictures beside the question for a vision model', async () => {
    component.openHostAi('text');
    component.hostAiPrompt = 'What is in this picture?';
    component.hostAiAttachments = [{ name: 'fox.png', dataUrl: 'data:image/png;base64,AAAA' }];
    const chat = spyOn(aiService, 'chatMessage').and.callThrough();

    await component.runHostAi();

    const message = chat.calls.mostRecent().args[0] as any;
    expect(message.role).toBe('user');
    expect(message.content[0]).toEqual({ type: 'text', text: 'What is in this picture?' });
    expect(message.content[1]).toEqual({
      type: 'image_url',
      image_url: { url: 'data:image/png;base64,AAAA' },
    });
  });

  it('sends the text-to-picture size, steps, seed and negative prompt', async () => {
    component.openHostAi('text2image');
    component.hostAiPrompt = 'A red fox in snow';
    component.hostAiNegativePrompt = 'blur';
    component.setHostAiSize(1024, 768);
    component.hostAiSteps = 12;
    component.hostAiCfg = 2.5;
    component.hostAiSeed = 7;
    component.hostAiEnhance = false;
    const draw = spyOn(aiService, 'generateImage').and.callThrough();

    await component.runHostAi();

    expect(draw).toHaveBeenCalledWith(5, 'A red fox in snow', null, undefined, {
      width: 1024,
      height: 768,
      steps: 12,
      cfg: 2.5,
      guidance: undefined,
      denoise: undefined,
      seed: 7,
      negativePrompt: 'blur',
      enhance: false,
    });
    expect(component.hostAiPicture).toBe('/assets/Uploads/Generated/fox.png');
  });

  it('sends a reworked picture with the base picture and its strength', async () => {
    component.openHostAi('image2image');
    component.hostAiPrompt = 'Make the coat green';
    component.hostAiBasePicture = 'data:image/png;base64,BBBB';
    component.hostAiStrength = 40;
    component.hostAiGuidance = 3.5;
    const draw = spyOn(aiService, 'generateImage').and.callThrough();

    await component.runHostAi();

    const args = draw.calls.mostRecent().args as any[];
    expect(args[2]).withContext('the base picture rides with the request').toBe('data:image/png;base64,BBBB');
    expect(args[4].denoise).withContext('40 percent strength').toBeCloseTo(0.4, 6);
    expect(args[4].guidance).toBe(3.5);
  });

  it('asks for a base picture before reworking one', async () => {
    component.openHostAi('image2image');
    component.hostAiPrompt = 'Make the coat green';
    const draw = spyOn(aiService, 'generateImage').and.callThrough();

    await component.runHostAi();

    expect(draw).not.toHaveBeenCalled();
    expect(component.hostAiError).toBe('Pick the picture to rework first.');
  });

  it('sends nothing without a prompt', async () => {
    component.openHostAi('text');
    const chat = spyOn(aiService, 'chatMessage').and.callThrough();

    await component.runHostAi();

    expect(chat).not.toHaveBeenCalled();
    expect(component.hostAiError).toBe('Say what you want first.');
  });
});
