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
    component.userMessage = 'Generate a picture of a cat';
    (component as any).chatInput = { nativeElement: { value: 'Generate a picture of a cat' } };

    await (component as any).routeMessage();

    expect(ai.classifyMessage).toHaveBeenCalled();
    expect(component.isClassifying).toBeFalse();
  });

  it('treats every request as chat unless it starts with "generate"', async () => {
    const ai = TestBed.inject(AiService);
    const classifier = spyOn(ai, 'classifyMessage');
    spyOn(component as any, 'sendChatMessage');
    spyOn(component as any, 'sendGeneralChatMessage');
    spyOn(component as any, 'generateSound').and.resolveTo();
    spyOn(component as any, 'generatePicture').and.resolveTo();
    component.aiMode = 'chat';
    const route = async (text: string) => {
      component.userMessage = text;
      (component as any).chatInput = { nativeElement: { value: text } };
      await (component as any).routeMessage();
    };

    await route('what ingredients are in a taco');
    expect(classifier).not.toHaveBeenCalled();
    expect((component as any).sendChatMessage).toHaveBeenCalledTimes(1);
    expect((component as any).generateSound).not.toHaveBeenCalled();

    await route('can you generate a picture of a cat');
    expect(classifier).not.toHaveBeenCalled();
    expect((component as any).sendChatMessage).toHaveBeenCalledTimes(2);
    expect((component as any).generatePicture).not.toHaveBeenCalled();

    component.aiMode = 'general';
    await route('make a sound effect of thunder');
    expect(classifier).not.toHaveBeenCalled();
    expect((component as any).sendGeneralChatMessage).toHaveBeenCalledTimes(1);
    expect((component as any).generateSound).not.toHaveBeenCalled();
  });

  it('takes the picture path when the classifier says text-to-picture', async () => {
    const ai = TestBed.inject(AiService);
    spyOn(ai, 'classifyMessage').and.resolveTo('text-to-picture');
    spyOn(component as any, 'generatePicture');
    component.aiMode = 'chat';
    component.userMessage = 'Generate a red dragon';
    (component as any).chatInput = { nativeElement: { value: 'Generate a red dragon' } };

    await (component as any).routeMessage();

    expect(component.isClassifying).toBeFalse();
    expect((component as any).generatePicture).toHaveBeenCalled();
  });

  it('sends songs with words to the song model and sounds to the sound model', async () => {
    const ai = TestBed.inject(AiService);
    spyOn(ai, 'classifyMessage').and.resolveTo('text-to-sound');
    spyOn(component as any, 'generateSong').and.resolveTo();
    spyOn(component as any, 'generateSound').and.resolveTo();
    component.aiMode = 'chat';
    component.userMessage = 'Generate a sound effect of thunder';
    (component as any).chatInput = { nativeElement: { value: component.userMessage } };

    await (component as any).routeMessage();
    expect((component as any).generateSound).toHaveBeenCalledWith('Generate a sound effect of thunder');
    expect((component as any).generateSong).not.toHaveBeenCalled();

    const rules = (text: string) => (component as any).pictureIntentFromRules(text);
    expect(rules('Generate a song about the rain')).withContext('a song with words').toBe('text-to-song');
    expect(rules('Write a song with lyrics about summer')).toBe('text-to-song');
    expect(rules('Generate a sound effect of thunder')).withContext('no song').toBe('text-to-sound');
    expect(rules('Make ambient forest noise')).toBe('text-to-sound');
    expect(rules('Generate a picture of a red dragon')).toBe('text-to-picture');
    expect(rules('What is that sound in this photo?')).toBe('chat');
  });

  it('sends a video request to the video model', async () => {
    const ai = TestBed.inject(AiService);
    spyOn(ai, 'classifyMessage').and.resolveTo('text-to-video');
    spyOn(component as any, 'generateVideo').and.resolveTo();
    spyOn(component as any, 'generatePicture').and.resolveTo();
    component.aiMode = 'chat';
    component.userMessage = 'Generate a video of a dragon flying over a castle';
    (component as any).chatInput = { nativeElement: { value: component.userMessage } };

    await (component as any).routeMessage();
    expect((component as any).generateVideo).toHaveBeenCalledWith(
      'Generate a video of a dragon flying over a castle',
    );
    expect((component as any).generatePicture).not.toHaveBeenCalled();

    const rules = (text: string) => (component as any).pictureIntentFromRules(text);
    expect(rules('Generate a video of a dragon flying over a castle')).toBe('text-to-video');
    expect(rules('Make an animation of ocean waves')).toBe('text-to-video');
    expect(rules('Generate a video of rain with music')).toBe('text-to-video');
    expect(rules('Generate a sound effect of thunder')).toBe('text-to-sound');
  });

  it('sends a swap request to video-to-video with the last video context', async () => {
    const ai = TestBed.inject(AiService);
    spyOn(ai, 'classifyMessage').and.resolveTo('chat');
    spyOn(component as any, 'generateVideo').and.resolveTo();
    component.aiMode = 'chat';
    component.chatMessages.push(
      { sender: 'You', kind: 'video', message: 'generate a video of pikachu on center stage' },
      { sender: component.hostName, kind: 'video', message: '<video></video>', videoUrl: '/assets/Uploads/Generated/pikachu.mp4' },
    );
    const text = 'Generate: swap out pikachu in the center stage for a charmander';
    component.userMessage = text;
    (component as any).chatInput = { nativeElement: { value: text } };

    await (component as any).routeMessage();

    expect(ai.classifyMessage).toHaveBeenCalledWith(
      text,
      false,
      0,
      jasmine.objectContaining({
        video: true,
        recentVideo: true,
        lastVideoPrompt: 'generate a video of pikachu on center stage',
      }),
    );
    expect((component as any).generateVideo).toHaveBeenCalledWith(text, true);

    const rules = (message: string, sources: any = { hasVideo: true }) =>
      (component as any).pictureIntentFromRules(message, sources);
    expect(rules('swap out pikachu in the center stage for a charmander')).toBe('video-to-video');
    expect(rules('use the last video to swap out pikachu in the center stage for a charmander')).toBe('video-to-video');
    expect(rules('swap out pikachu for charmander', {})).not.toBe('video-to-video');
  });

  it('uses the last generated video as the reference for a video edit', async () => {
    const ai = TestBed.inject(AiService);
    const coop = component as any;
    coop.parentRef = {
      user: { id: 3 },
      showNotification: jasmine.createSpy('showNotification'),
      showOverlay: () => {},
      closeOverlay: () => {},
      getSessionToken: () => Promise.resolve(null),
    };
    coop.chatInput = { nativeElement: { value: '', focus: () => {} } };
    spyOn(coop, 'startPictureProgress');
    spyOn(coop, 'saveCurrentConversation');
    const videoData = 'data:video/mp4;base64,AAAA';
    const dataSpy = spyOn(coop, 'pictureUrlToDataUrl').and.resolveTo(videoData);
    spyOn(ai, 'generateVideo').and.resolveTo({
      videoUrl: '/assets/Uploads/Generated/charmander.mp4', seconds: 5, videoToVideo: true,
    });
    component.chatMessages.push(
      { sender: 'You', kind: 'video', message: 'generate a video of pikachu on center stage' },
      { sender: component.hostName, kind: 'video', message: '<video></video>', videoUrl: '/assets/Uploads/Generated/pikachu.mp4' },
    );

    await coop.generateVideo('swap out pikachu for charmander', true);

    expect(dataSpy).toHaveBeenCalledWith('/assets/Uploads/Generated/pikachu.mp4');
    const options = (ai.generateVideo as jasmine.Spy).calls.mostRecent().args[3];
    expect(options.initVideo).toBe(videoData);
    const userMessage = component.chatMessages.find(
      (message) => message.sender === 'You' && message.kind === 'video' && message.attachedVideo === videoData,
    );
    expect(userMessage?.attachedLabel).toContain('last generated video');
  });

  it('sends "generate a model" to the 3D model, with or without a picture', async () => {
    const ai = TestBed.inject(AiService);
    spyOn(ai, 'classifyMessage').and.resolveTo('text-to-model3d');
    spyOn(component as any, 'generate3DModel').and.resolveTo();
    spyOn(component as any, 'generatePicture').and.resolveTo();
    component.aiMode = 'chat';
    component.userMessage = 'generate a model';
    (component as any).chatInput = { nativeElement: { value: component.userMessage } };

    component.capturedImage = 'data:image/png;base64,abc';
    await (component as any).routeMessage();
    expect((component as any).generate3DModel).toHaveBeenCalledWith('generate a model');
    expect((component as any).generatePicture).not.toHaveBeenCalled();

    component.capturedImage = null;
    await (component as any).routeMessage();
    expect((component as any).generate3DModel).toHaveBeenCalledTimes(2);

    const rules = (text: string) => (component as any).pictureIntentFromRules(text);
    expect(rules('generate a model')).toBe('text-to-model3d');
    expect(rules('generate a 3D model of a chair')).toBe('text-to-model3d');
  });

  it('keeps "generate a picture of a 3D model" on the picture path when the classifier fails', async () => {
    const ai = TestBed.inject(AiService);
    spyOn(ai, 'classifyMessage').and.rejectWith(new Error('offline'));
    spyOn(component as any, 'generatePicture').and.resolveTo();
    spyOn(component as any, 'generate3DModel').and.resolveTo();
    component.aiMode = 'chat';
    component.userMessage = 'generate a picture of a 3D model';
    (component as any).chatInput = { nativeElement: { value: component.userMessage } };

    await (component as any).routeMessage();

    expect((component as any).generatePicture).toHaveBeenCalledWith(
      'generate a picture of a 3D model',
      'draw',
    );
    expect((component as any).generate3DModel).not.toHaveBeenCalled();

    const rules = (text: string) => (component as any).pictureIntentFromRules(text);
    expect(rules('generate a picture of a 3D model')).toBe('text-to-picture');
    expect(rules('generate a 3D model of a chair')).toBe('text-to-model3d');
  });

  it('keeps "generate a picture of a model" on the picture path', async () => {
    const ai = TestBed.inject(AiService);
    spyOn(ai, 'classifyMessage').and.resolveTo('text-to-picture');
    spyOn(component as any, 'generatePicture').and.resolveTo();
    spyOn(component as any, 'generate3DModel').and.resolveTo();
    component.aiMode = 'chat';
    component.userMessage = 'generate a picture of a model';
    (component as any).chatInput = { nativeElement: { value: component.userMessage } };

    await (component as any).routeMessage();

    expect((component as any).generatePicture).toHaveBeenCalledWith(
      'generate a picture of a model',
      'draw',
    );
    expect((component as any).generate3DModel).not.toHaveBeenCalled();

    const rules = (text: string) => (component as any).pictureIntentFromRules(text);
    expect(rules('generate a picture of a model')).toBe('text-to-picture');
  });

  it('treats a follow-up edit without "generate" as chat, not a model or picture edit', async () => {
    const ai = TestBed.inject(AiService);
    const classifier = spyOn(ai, 'classifyMessage');
    spyOn(component as any, 'sendChatMessage');
    spyOn(component as any, 'generate3DModel').and.resolveTo();
    spyOn(component as any, 'generatePicture');
    component.aiMode = 'chat';
    component.chatMessages = [
      {
        sender: component.hostName,
        message: '<p>🧊 generate a 3d model of a cow</p>',
        model3dUrl: '/assets/Uploads/Generated/model3d-1.glb',
      },
      {
        sender: component.hostName,
        message: '<img src="/assets/Uploads/Generated/picture-1.png">',
      },
    ];
    component.userMessage = 'put a hat on the cow';
    (component as any).chatInput = { nativeElement: { value: component.userMessage } };

    await (component as any).routeMessage();

    expect(classifier).not.toHaveBeenCalled();
    expect((component as any).sendChatMessage).toHaveBeenCalled();
    expect((component as any).generate3DModel).not.toHaveBeenCalled();
    expect((component as any).generatePicture).not.toHaveBeenCalled();
  });

  it('draws a picture only for a request that starts with generate', async () => {
    const ai = TestBed.inject(AiService);
    const classifier = spyOn(ai, 'classifyMessage').and.rejectWith(new Error('offline'));
    spyOn(component as any, 'sendChatMessage');
    spyOn(component as any, 'generatePicture').and.resolveTo();
    component.aiMode = 'chat';
    component.chatMessages = [
      {
        sender: component.hostName,
        message:
          '<a class="generated-picture-link" href="/assets/Uploads/Generated/picture-1.png" target="_blank">' +
          '<img class="generated-picture" src="/assets/Uploads/Generated/picture-1.png" alt="a leprechaun"></a>',
      },
    ];
    component.userMessage = 'make his jacket dark blue';
    (component as any).chatInput = { nativeElement: { value: component.userMessage } };

    await (component as any).routeMessage();

    // A follow-up without "generate" is chat, so it does not edit the picture.
    expect(classifier).not.toHaveBeenCalled();
    expect((component as any).sendChatMessage).toHaveBeenCalled();
    expect((component as any).generatePicture).not.toHaveBeenCalled();

    // A request that starts with "generate" still goes to the classifier.
    classifier.and.resolveTo('text-to-picture');
    component.userMessage = 'Generate a castle in the clouds';
    (component as any).chatInput = { nativeElement: { value: component.userMessage } };
    await (component as any).routeMessage();
    expect(classifier).toHaveBeenCalled();
    expect((component as any).generatePicture).toHaveBeenCalledWith(
      'Generate a castle in the clouds',
      'draw',
    );

    const followUp = (text: string) => (component as any).followUpEditRequest(text);
    expect(followUp('make his jacket dark blue')).toBeTrue();
    expect(followUp('Change the hat to red')).toBeTrue();
    expect(followUp('can you make him smile?')).toBeTrue();
    expect(followUp('Add a sword')).toBeTrue();
    expect(followUp('Draw a leprechaun')).toBeFalse();
    expect(followUp('Generate a song about the rain')).toBeFalse();
    expect(followUp('make a sound effect of thunder')).toBeFalse();
    expect(followUp('Generate a video of a dragon')).toBeFalse();
    expect(followUp('make a poem about rain')).toBeFalse();
    expect(followUp('what does this code do?')).toBeFalse();
    expect(followUp('explain how rain forms')).toBeFalse();
  });

  it('routes the source-to-target classifier labels', async () => {
    const ai = TestBed.inject(AiService);
    const classifier = spyOn(ai, 'classifyMessage').and.resolveTo('text-to-video');
    spyOn(component as any, 'generateVideo').and.resolveTo();
    spyOn(component as any, 'generatePicture').and.resolveTo();
    spyOn(component as any, 'generate3DModel').and.resolveTo();
    spyOn(component as any, 'generateSong').and.resolveTo();
    spyOn(component as any, 'generateSound').and.resolveTo();
    component.aiMode = 'chat';
    component.chatMessages = [
      {
        sender: component.hostName,
        message: '',
        model3dUrl: '/assets/Uploads/Generated/model3d-1.glb',
      },
      {
        sender: component.hostName,
        message: '',
        videoUrl: '/assets/Uploads/Generated/video-1.mp4',
      },
    ];
    const route = async (intent: any, text: string) => {
      classifier.and.resolveTo(intent);
      component.userMessage = text;
      (component as any).chatInput = { nativeElement: { value: text } };
      await (component as any).routeMessage();
    };

    await route('picture-to-video', 'Generate a video from this picture');
    expect((component as any).generateVideo).toHaveBeenCalledWith('Generate a video from this picture');

    await route('video-to-picture', 'Generate a picture from this video');
    expect((component as any).generatePicture).toHaveBeenCalledWith(
      'Generate a picture from this video',
      'edit',
    );

    await route('picture-to-picture', 'Generate: make this picture brighter');
    expect((component as any).generatePicture).toHaveBeenCalledWith(
      'Generate: make this picture brighter',
      'edit',
    );

    const modelToPicture = 'Generate a picture of the 3d model in a space ship';
    await route('model3d-to-picture', modelToPicture);
    expect((component as any).generatePicture).toHaveBeenCalledWith(
      modelToPicture,
      'draw',
      undefined,
      '/assets/Uploads/Generated/model3d-1.glb',
    );

    await route('model3d-to-model3d', 'Generate: add a hat to the last model');
    expect((component as any).generate3DModel).toHaveBeenCalledWith(
      'Generate: add a hat to the last model',
      '/assets/Uploads/Generated/model3d-1.glb',
    );

    await route('song-to-song', 'Generate another song like the last one');
    expect((component as any).generateSong).toHaveBeenCalledWith('Generate another song like the last one');

    await route('sound-to-sound', 'Generate: change the last sound to be quieter');
    expect((component as any).generateSound).toHaveBeenCalledWith('Generate: change the last sound to be quieter');

    const rules = (text: string, sources: any = {}) => (component as any).pictureIntentFromRules(text, sources);
    expect(rules('Generate a picture of a cat', {
      hasPicture: true, hasVideo: true, hasModel3d: true, hasSong: true, hasSound: true,
    })).toBe('text-to-picture');
    expect(rules('Use the 3d model we just generated to generate a picture of the model in a space ship', { hasModel3d: true })).toBe('model3d-to-picture');
    expect(rules('Use the last picture to generate a video of the subject', { hasPicture: true })).toBe('picture-to-video');
    expect(rules('Turn this video into a picture', { hasVideo: true })).toBe('video-to-picture');
    expect(rules('Make a video from this picture', { hasPicture: true })).toBe('picture-to-video');
    expect(rules('Change the last video to night', { hasVideo: true })).toBe('video-to-video');
    expect(rules('Add a hat to the last model', { hasModel3d: true })).toBe('model3d-to-model3d');
    expect(rules('Make another song like the last one', { hasSong: true })).toBe('song-to-song');
    expect(rules('Change the last sound to be quieter', { hasSound: true })).toBe('sound-to-sound');
  });

  it('trusts the AI classifier over regex rules', async () => {
    const ai = TestBed.inject(AiService);
    spyOn(ai, 'classifyMessage').and.resolveTo('chat');
    spyOn(component as any, 'sendChatMessage');
    spyOn(component as any, 'generate3DModel').and.resolveTo();
    component.aiMode = 'chat';
    component.userMessage = 'generate a 3D model';
    (component as any).chatInput = { nativeElement: { value: component.userMessage } };

    await (component as any).routeMessage();

    expect(ai.classifyMessage).toHaveBeenCalled();
    expect((component as any).sendChatMessage).toHaveBeenCalled();
    expect((component as any).generate3DModel).not.toHaveBeenCalled();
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

  it('lists a 3D model made from a picture and lets it be picked as the next reference', async () => {
    const ai = TestBed.inject(AiService);
    const coop = component as any;
    coop.parentRef = {
      user: undefined,
      showNotification: jasmine.createSpy('showNotification'),
      showOverlay: () => {},
      closeOverlay: () => {},
      getSessionToken: () => Promise.resolve(null),
    };
    coop.chatInput = { nativeElement: { value: '', focus: () => {} } };
    component.advanced3DReference = 'data:image/png;base64,abc';
    spyOn(ai, 'generate3DModel').and.resolveTo({
      modelUrl: '/assets/Uploads/Generated/model3d-cow.glb',
      prompt: 'a cow',
      format: 'glb',
      fromImage: true,
    });

    await coop.generate3DModel('a cow');

    expect(coop.generatedModelsInChat()).toEqual([
      { url: '/assets/Uploads/Generated/model3d-cow.glb', name: 'model3d-cow.glb' },
    ]);
    component.advancedPrompt = 'make it bigger';
    component.openAdvancedPanel('3d');
    fixture.detectChanges();
    const thumb = fixture.nativeElement.querySelector('.advancedModelThumb') as HTMLButtonElement | null;
    expect(thumb).toBeTruthy();
    thumb!.click();
    fixture.detectChanges();
    expect(component.advancedModelReference).toBe('/assets/Uploads/Generated/model3d-cow.glb');
  });

  it('uses a reference picture for picture-to-video in the advanced video panel', async () => {
    const ai = TestBed.inject(AiService);
    const coop = component as any;
    coop.parentRef = {
      user: { id: 3 },
      showNotification: jasmine.createSpy('showNotification'),
      showOverlay: () => {},
      closeOverlay: () => {},
      getSessionToken: () => Promise.resolve(null),
    };
    coop.chatInput = { nativeElement: { value: '', focus: () => {} } };
    component.advancedVideoImageReference = 'data:image/png;base64,img';
    component.advancedVideoImageReferenceName = 'frame.png';
    component.advancedPrompt = 'make the river flow';
    component.openAdvancedPanel('video');
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Reference picture (optional)');
    expect(text).toContain('frame.png');
    expect(fixture.nativeElement.querySelector('input[type="file"][accept="image/*"]')).toBeTruthy();
    expect(coop.videoOptions()).toEqual({ initImage: 'data:image/png;base64,img' });
    spyOn(ai, 'generateVideo').and.resolveTo({
      videoUrl: '/assets/Uploads/Generated/video-1.mp4',
      prompt: 'a river',
      seconds: 5,
      imageToVideo: true,
    });
    await coop.generateVideo('make the river flow');
    expect(ai.generateVideo).toHaveBeenCalledWith(
      3,
      'make the river flow',
      jasmine.any(String),
      { initImage: 'data:image/png;base64,img' },
    );
    expect(component.advancedVideoImageReference).toBeNull();
    expect(component.advancedVideoImageReferenceName).toBe('');
    component.advancedVideoImageReference = 'data:image/png;base64,img';
    component.removeAdvancedReference('videoImage');
    expect(component.advancedVideoImageReference).toBeNull();
  });

  it('sends video options and allows a video with a reference picture', () => {
    const coop = component as any;
    coop.parentRef = { user: { id: 3 } };
    component.advancedVideoReference = 'data:video/mp4;base64,vid';
    component.advancedVideoReferenceName = 'clip.mp4';
    component.advancedVideoImageReference = 'data:image/png;base64,img';
    component.advancedVideoImageReferenceName = 'charmander.png';
    component.videoSeconds = 12;
    component.videoSteps = 8;
    component.videoGuidance = 1.5;
    component.videoQuality = 'quality';
    component.videoStrength = 60;
    component.videoSeed = 1234;
    component.videoNegativePrompt = 'blurry, text';
    component.videoEnhance = true;
    expect(coop.videoOptions()).toEqual({
      seconds: 12,
      initVideo: 'data:video/mp4;base64,vid',
      initImage: 'data:image/png;base64,img',
      steps: 8,
      guidance: 1.5,
      quality: 'quality',
      denoise: 0.6,
      seed: 1234,
      negativePrompt: 'blurry, text',
      enhance: true,
    });
    // Return the defaults so the saved options do not leak into other specs.
    component.videoSeconds = 0;
    component.videoSteps = 0;
    component.videoGuidance = 0;
    component.videoQuality = 'fast';
    component.videoStrength = 100;
    component.videoSeed = 0;
    component.videoNegativePrompt = '';
    component.videoEnhance = false;
    component.advancedVideoReference = null;
    component.advancedVideoImageReference = null;
  });

  it('sends the swap mask and sound with a video and a picture and leaves the prompt as typed', async () => {
    const ai = TestBed.inject(AiService);
    const coop = component as any;
    coop.parentRef = {
      user: { id: 3 },
      showNotification: jasmine.createSpy('showNotification'),
      showOverlay: () => {},
      closeOverlay: () => {},
      getSessionToken: () => Promise.resolve(null),
    };
    coop.chatInput = { nativeElement: { value: '', focus: () => {} } };
    spyOn(coop, 'startPictureProgress');
    spyOn(coop, 'saveCurrentConversation');
    component.advancedVideoReference = 'data:video/mp4;base64,vid';
    component.advancedVideoReferenceName = 'pikachu.mp4';
    component.advancedVideoImageReference = 'data:image/png;base64,img';
    component.advancedVideoImageReferenceName = 'charmander.png';
    component.videoMask = 'data:image/png;base64,mask';
    component.videoSound = true;
    component.videoSoundPrompt = 'wind and sparks';
    spyOn(ai, 'generateVideo').and.resolveTo({
      videoUrl: '/assets/Uploads/Generated/swap.mp4', seconds: 5,
      videoToVideo: true, imageToVideo: true, parts: 1, sound: true,
    });

    await coop.generateVideo('swap pikachu for charmander');

    const options = (ai.generateVideo as jasmine.Spy).calls.mostRecent().args[3];
    expect(options.initVideo).toBe('data:video/mp4;base64,vid');
    expect(options.initImage).toBe('data:image/png;base64,img');
    expect(options.mask).toBe('data:image/png;base64,mask');
    expect(options.sound).toBe('wind and sparks');
    expect(options.enhance).toBeUndefined();
    const userMessage = component.chatMessages.find(
      (message) => message.sender === 'You' && message.kind === 'video',
    );
    expect(userMessage?.attachedLabel).toContain('motion');
    expect(userMessage?.attachedImage).toBe('data:image/png;base64,img');
    expect(userMessage?.attachedVideo).toBe('data:video/mp4;base64,vid');
    const hostMessage = component.chatMessages[component.chatMessages.length - 1];
    expect(hostMessage.message).toContain('with sound');
    expect(hostMessage.message).toContain('video and picture');
  });

  it('shows the full prompt and video payload parameters while the video loads', async () => {
    const ai = TestBed.inject(AiService);
    const coop = component as any;
    coop.parentRef = {
      user: { id: 3 },
      showNotification: jasmine.createSpy('showNotification'),
      showOverlay: () => {},
      closeOverlay: () => {},
      getSessionToken: () => Promise.resolve(null),
    };
    coop.chatInput = { nativeElement: { value: '', focus: () => {} } };
    component.videoSeconds = 7;
    component.videoWidth = 832;
    component.videoHeight = 480;
    component.advancedVideoImageReference = 'data:image/png;base64,img';
    component.advancedVideoImageReferenceName = 'frame.png';
    const fullPrompt = 'A silver dragon glides over a moonlit castle, with mist, banners and tiny glowing windows.';
    const modelPrompt = 'A silver dragon glides over a moonlit castle with mist and glowing windows, slow push in.';
    let finish!: (value: any) => void;
    spyOn(ai, 'generateVideo').and.returnValue(new Promise((resolve) => { finish = resolve; }));
    const progressSpy = spyOn(ai, 'getImageProgress').and.resolveTo({
      percent: 0, stage: 'Loading high noise model…', done: false,
      prompt: modelPrompt,
      parameters: {
        Mode: 'image-to-video', Seconds: 7, Width: 832, Height: 480,
        Fps: 16, Frames: 113, ReferenceVideo: 'no', ReferenceImage: 'yes',
        Steps: 4, Cfg: 1, Seed: 42, NegativePrompt: 'static, blurry',
      },
    });

    const run = coop.generateVideo(fullPrompt);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    const live = component.chatMessages[component.chatMessages.length - 1];
    expect(live.generationPrompt).toBe(fullPrompt);
    const params = new Map((live.generationParameters ?? []).map((p: any) => [p.label, p.value]));
    expect(params.get('User ID')).toBe('3');
    expect(params.get('Seconds')).toBe('7');
    expect(params.get('Width')).toBe('832');
    expect(params.get('Height')).toBe('480');
    expect(params.get('Init image')).toContain('embedded image/png');
    expect(params.has('Progress ID')).toBeTrue();
    expect(progressSpy).toHaveBeenCalled();
    expect(live.generationModelPrompt).toBe(modelPrompt);
    const modelParams = () => new Map((live.generationModelParameters ?? []).map((p: any) => [p.label, p.value]));
    expect(modelParams().get('Mode')).toBe('image-to-video');
    expect(modelParams().get('Seconds')).toBe('7');
    expect(modelParams().get('Frames')).toBe('113');
    expect(modelParams().get('Reference picture')).toBe('yes');
    expect(modelParams().get('Seed')).toBe('42');
    expect(modelParams().get('Negative prompt')).toBe('static, blurry');
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain(fullPrompt);
    expect(text).toContain('Request details');
    expect(text).toContain('Prompt sent to model');
    expect(text).toContain(modelPrompt);
    expect(text).toContain('Model parameters (server)');
    expect(text).toContain('Seconds');
    expect(text).toContain('832');
    expect(text).toContain('Init image');

    finish({
      videoUrl: '/assets/Uploads/Generated/video-details.mp4', seconds: 7,
      prompt: 'Final model prompt.',
      parameters: { Mode: 'image-to-video', Seconds: 7, Width: 832, Height: 480, Frames: 113, Seed: 99 },
    });
    await run;
    expect(live.generationModelPrompt).toBe('Final model prompt.');
    expect(modelParams().get('Seed')).toBe('99');
  });

  it('shows picture options and the full prompt while a picture loads', async () => {
    const ai = TestBed.inject(AiService);
    const coop = component as any;
    coop.parentRef = {
      user: undefined,
      showNotification: jasmine.createSpy('showNotification'),
      showOverlay: () => {},
      closeOverlay: () => {},
      getSessionToken: () => Promise.resolve(null),
    };
    coop.chatInput = { nativeElement: { value: '', focus: () => {} } };
    component.advancedImageReference = 'data:image/jpeg;base64,base';
    component.imageWidth = 1024;
    component.imageHeight = 768;
    component.imageSteps = 28;
    component.imageCfg = 7.5;
    component.imageGuidance = 3;
    component.imageStrength = 60;
    component.imageSeed = 12345;
    component.imageNegativePrompt = 'blurry, text';
    component.imageEnhance = false;
    let finish!: (value: any) => void;
    spyOn(ai, 'generateImage').and.returnValue(new Promise((resolve) => { finish = resolve; }));

    const run = coop.generatePicture('A lantern-lit street in the rain.', 'draw');
    await Promise.resolve();

    const live = component.chatMessages[component.chatMessages.length - 1];
    expect(live.generationPrompt).toBe('A lantern-lit street in the rain.');
    const params = new Map((live.generationParameters ?? []).map((p: any) => [p.label, p.value]));
    expect(params.get('Width')).toBe('1024');
    expect(params.get('Height')).toBe('768');
    expect(params.get('Steps')).toBe('28');
    expect(params.get('CFG')).toBe('7.5');
    expect(params.get('Guidance')).toBe('3');
    expect(params.get('Denoise')).toBe('0.6');
    expect(params.get('Seed')).toBe('12345');
    expect(params.get('Negative prompt')).toBe('blurry, text');
    expect(params.get('Rewrite prompt (Enhance)')).toBe('false');
    expect(params.get('Init image')).toContain('embedded image/jpeg');
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('A lantern-lit street in the rain.');
    expect(text).toContain('Negative prompt');
    expect(text).toContain('blurry, text');
    expect(text).toContain('7.5');

    finish({ imageUrl: '/assets/Uploads/Generated/picture-details.png' });
    await run;
  });

  it('shows audio seconds and prompt while a song and a sound load', async () => {
    const ai = TestBed.inject(AiService);
    const coop = component as any;
    coop.parentRef = {
      user: { id: 9 },
      showNotification: jasmine.createSpy('showNotification'),
      showOverlay: () => {},
      closeOverlay: () => {},
      getSessionToken: () => Promise.resolve(null),
    };
    coop.chatInput = { nativeElement: { value: '', focus: () => {} } };
    component.songSeconds = 90;
    let finishSong!: (value: any) => void;
    spyOn(ai, 'generateSong').and.returnValue(new Promise((resolve) => { finishSong = resolve; }));
    const songRun = coop.generateSong('A slow tavern song about lost sailors.');
    await Promise.resolve();
    let live = component.chatMessages[component.chatMessages.length - 1];
    let params = new Map((live.generationParameters ?? []).map((p: any) => [p.label, p.value]));
    expect(live.generationPrompt).toBe('A slow tavern song about lost sailors.');
    expect(params.get('Seconds')).toBe('90');
    expect(params.get('User ID')).toBe('9');
    fixture.detectChanges();
    expect((fixture.nativeElement.textContent as string)).toContain('A slow tavern song about lost sailors.');
    finishSong({ songUrl: '/assets/Uploads/Generated/song-details.mp3', seconds: 90 });
    await songRun;

    component.soundSeconds = 12;
    let finishSound!: (value: any) => void;
    spyOn(ai, 'generateSound').and.returnValue(new Promise((resolve) => { finishSound = resolve; }));
    const soundRun = coop.generateSound('Heavy rain on a tin roof.');
    await Promise.resolve();
    live = component.chatMessages[component.chatMessages.length - 1];
    params = new Map((live.generationParameters ?? []).map((p: any) => [p.label, p.value]));
    expect(live.generationPrompt).toBe('Heavy rain on a tin roof.');
    expect(params.get('Seconds')).toBe('12');
    fixture.detectChanges();
    expect((fixture.nativeElement.textContent as string)).toContain('Heavy rain on a tin roof.');
    finishSound({ soundUrl: '/assets/Uploads/Generated/sound-details.mp3', seconds: 12 });
    await soundRun;
  });

  it('shows prompt and reference parameters while a 3D model loads', async () => {
    const ai = TestBed.inject(AiService);
    const coop = component as any;
    coop.parentRef = {
      user: { id: 4 },
      showNotification: jasmine.createSpy('showNotification'),
      showOverlay: () => {},
      closeOverlay: () => {},
      getSessionToken: () => Promise.resolve(null),
    };
    coop.chatInput = { nativeElement: { value: '', focus: () => {} } };
    component.advanced3DReference = 'data:image/png;base64,model';
    component.advanced3DReferenceName = 'chest.png';
    const modelUrl = '/assets/Uploads/Generated/model3d-prev.glb';
    let finish!: (value: any) => void;
    spyOn(ai, 'generate3DModel').and.returnValue(new Promise((resolve) => { finish = resolve; }));

    const run = coop.generate3DModel('A banded treasure chest with a round lid.', modelUrl);
    await Promise.resolve();

    const live = component.chatMessages[component.chatMessages.length - 1];
    expect(live.generationPrompt).toBe('A banded treasure chest with a round lid.');
    const params = new Map((live.generationParameters ?? []).map((p: any) => [p.label, p.value]));
    expect(params.get('Init model URL')).toBe(modelUrl);
    expect(params.get('User ID')).toBe('4');
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('A banded treasure chest with a round lid.');
    expect(text).toContain('Init model URL');
    expect(text).toContain(modelUrl);

    finish({ modelUrl: '/assets/Uploads/Generated/model3d-details.glb', format: 'glb' });
    await run;
  });

  it('cancels a running video generation and shows it cancelled', async () => {
    const ai = TestBed.inject(AiService);
    const coop = component as any;
    coop.parentRef = {
      user: { id: 3 },
      showNotification: jasmine.createSpy('showNotification'),
      showOverlay: () => {},
      closeOverlay: () => {},
      getSessionToken: () => Promise.resolve(null),
    };
    coop.chatInput = { nativeElement: { value: '', focus: () => {} } };
    let reject!: (reason: any) => void;
    spyOn(ai, 'generateVideo').and.returnValue(new Promise((_resolve, fail) => { reject = fail; }));
    spyOn(ai, 'getImageProgress').and.rejectWith(new Error('no progress slot'));
    const cancelSpy = spyOn(ai, 'cancelGeneration').and.resolveTo(true);

    const run = coop.generateVideo('A dragon over a castle');
    await Promise.resolve();
    await Promise.resolve();
    const live = component.chatMessages[component.chatMessages.length - 1];
    expect(live.pictureProgress).toBeDefined();
    const progressId = (live.generationParameters ?? [])
      .find((p: any) => p.label === 'Progress ID')?.value;
    expect(progressId).toBeTruthy();

    await component.cancelPictureGeneration(live);
    expect(cancelSpy).toHaveBeenCalledWith(progressId as string);
    expect(live.pictureCancelled).toBeTrue();
    expect(live.pictureProgressText).toBe('Cancelling…');

    reject(new Error('Generation cancelled.'));
    await run;
    expect(live.message).toBe('Generation cancelled.');
    expect(coop.parentRef.showNotification).not.toHaveBeenCalled();
    expect(live.pictureProgress).toBeUndefined();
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
