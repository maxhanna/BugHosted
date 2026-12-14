import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { UpdateUserSettingsComponent } from './update-user-settings.component';
import { MiningService } from '../../services/mining.service';
import { TradeService } from '../../services/trade.service';
import { WeatherService } from '../../services/weather.service';
import { UserService } from '../../services/user.service';
import { CoinValueService } from '../../services/coin-value.service';
import { NotificationService } from '../../services/notification.service';
import { AiService } from '../../services/ai.service';

describe('UpdateUserSettingsComponent', () => {
  let component: UpdateUserSettingsComponent;
  let fixture: ComponentFixture<UpdateUserSettingsComponent>;
  let userService: any;

  beforeEach(async () => {
    userService = {
      getUserSettings: async () => ({ notificationsEnabled: false }),
      getSessions: async () => [{ id: 7, isCurrent: true, userAgent: 'Mozilla/5.0', ipAddress: '203.0.113.9' }],
      getIpAndLocation: async () => ({ ip: '203.0.113.9', city: 'Toronto', country: 'Canada' }),
      getKnownIpAddresses: async () => [
        { ipAddress: '198.51.100.4', firstSeen: '2026-01-02T03:04:05Z', lastSeen: '2026-02-03T04:05:06Z' },
      ],
    };
    await TestBed.configureTestingModule({
      declarations: [UpdateUserSettingsComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: MiningService, useValue: {} },
        { provide: TradeService, useValue: {} },
        { provide: WeatherService, useValue: {} },
        { provide: UserService, useValue: userService },
        { provide: CoinValueService, useValue: { getUniqueCurrencyNames: async () => [] } },
        { provide: NotificationService, useValue: {} },
        { provide: AiService, useValue: { chatMessage: async () => '', generateImage: async () => ({}) } },
      ]
    })
    .compileComponents();

    fixture = TestBed.createComponent(UpdateUserSettingsComponent);
    component = fixture.componentInstance;
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('shows the Active Sessions list when opened for a session notification', async () => {
    component.inputtedParentRef = {
      user: { id: 1 },
      navigationItems: [],
      getSessionToken: async () => 'session-token',
    } as any;
    component.expandActiveSessions = true;

    await component.ngOnInit();

    expect(component.isSessionsToggled).toBeTrue();
    expect(component.activeSessions.length).toBe(1);
    expect(component.activeSessions[0].id).toBe(7);
    expect(component.activeSessions[0].ipAddress).toBe('203.0.113.9');
    expect(component.sessionLocations['203.0.113.9']).toBe('Toronto, Canada');
  });

  it('expands Active Sessions when an open Settings page is reopened for one', async () => {
    component.inputtedParentRef = {
      user: { id: 1 },
      navigationItems: [],
      getSessionToken: async () => 'session-token',
    } as any;

    await component.onReopen({ expandActiveSessions: true });

    expect(component.isSessionsToggled).toBeTrue();
    expect(component.activeSessions.length).toBe(1);
  });

  it('lists the account\'s known IP addresses in Active Sessions', async () => {
    component.inputtedParentRef = {
      user: { id: 1 },
      navigationItems: [],
      getSessionToken: async () => 'session-token',
    } as any;

    await component.toggleSessions();

    expect(component.knownIpAddresses.length).toBe(1);
    expect(component.knownIpAddresses[0].ipAddress).toBe('198.51.100.4');
    expect(component.knownIpAddresses[0].firstSeen).toBe('2026-01-02T03:04:05Z');
    // A known address gets the same place lookup as a session.
    expect(component.sessionLocations['198.51.100.4']).toBe('Toronto, Canada');
  });

  it('keeps Active Sessions closed for an ordinary settings visit', async () => {
    component.inputtedParentRef = {
      user: { id: 1 },
      navigationItems: [],
      getSessionToken: async () => 'session-token',
    } as any;

    await component.ngOnInit();

    expect(component.isSessionsToggled).toBeFalse();
    expect(component.activeSessions).toEqual([]);
  });
});
