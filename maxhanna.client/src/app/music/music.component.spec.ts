import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { MusicComponent } from './music.component';

describe('MusicComponent', () => {
  let component: MusicComponent;
  let fixture: ComponentFixture<MusicComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [MusicComponent],
      providers: [provideHttpClient(withInterceptorsFromDi()), provideHttpClientTesting()],
      schemas: [NO_ERRORS_SCHEMA]
    })
    .compileComponents();
    
    fixture = TestBed.createComponent(MusicComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('rebuilds a crashed player whose iframe is still in the page', () => {
    const coop = component as any;
    jasmine.clock().install();
    const visibility = spyOnProperty(document, 'visibilityState', 'get').and.returnValue('visible');
    try {
      coop.ytPlayer = {
        getIframe: () => ({ isConnected: true }),
        getCurrentTime: () => { throw new Error('bridge dead'); },
        getVideoData: () => ({ video_id: 'abc123' }),
      };
      coop.playerReady = true;
      const rebuild = spyOn(coop, 'hardRebuild');
      coop.startYtHealthWatch();
      jasmine.clock().tick(4000 * 3);
      expect(rebuild).toHaveBeenCalledOnceWith('abc123');
    } finally {
      coop.stopYtHealthWatch();
      jasmine.clock().uninstall();
      visibility.and.callThrough();
    }
  });

  it('leaves a player that answers its bridge alone', () => {
    const coop = component as any;
    jasmine.clock().install();
    const visibility = spyOnProperty(document, 'visibilityState', 'get').and.returnValue('visible');
    try {
      coop.ytPlayer = {
        getIframe: () => ({ isConnected: true }),
        getCurrentTime: () => 12.5,
        getVideoData: () => ({ video_id: 'abc123' }),
      };
      coop.playerReady = true;
      const rebuild = spyOn(coop, 'hardRebuild');
      coop.startYtHealthWatch();
      jasmine.clock().tick(4000 * 10);
      expect(rebuild).not.toHaveBeenCalled();
    } finally {
      coop.stopYtHealthWatch();
      jasmine.clock().uninstall();
      visibility.and.callThrough();
    }
  });

  it('waits a gap before rebuilding again, so the player cannot blink', () => {
    const coop = component as any;
    jasmine.clock().install();
    const visibility = spyOnProperty(document, 'visibilityState', 'get').and.returnValue('visible');
    try {
      coop.ytPlayer = {
        getIframe: () => ({ isConnected: true }),
        getCurrentTime: () => { throw new Error('bridge dead'); },
        getVideoData: () => ({ video_id: 'abc123' }),
      };
      coop.playerReady = true;
      coop.ytLastRebuildAt = performance.now();
      const rebuild = spyOn(coop, 'hardRebuild');
      coop.startYtHealthWatch();
      jasmine.clock().tick(4000 * 6);
      expect(rebuild).not.toHaveBeenCalled();
    } finally {
      coop.stopYtHealthWatch();
      jasmine.clock().uninstall();
      visibility.and.callThrough();
    }
  });

  it('does not judge a bridge while the tab is hidden', () => {
    const coop = component as any;
    jasmine.clock().install();
    const visibility = spyOnProperty(document, 'visibilityState', 'get').and.returnValue('hidden');
    try {
      coop.ytPlayer = {
        getIframe: () => ({ isConnected: true }),
        getCurrentTime: () => { throw new Error('Firefox refuses a hidden read'); },
        getVideoData: () => ({ video_id: 'abc123' }),
      };
      coop.playerReady = true;
      const rebuild = spyOn(coop, 'hardRebuild');
      coop.startYtHealthWatch();
      jasmine.clock().tick(4000 * 6);
      expect(rebuild).not.toHaveBeenCalled();
    } finally {
      coop.stopYtHealthWatch();
      jasmine.clock().uninstall();
      visibility.and.callThrough();
    }
  });
});
