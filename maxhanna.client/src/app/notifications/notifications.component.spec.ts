import { ComponentFixture, TestBed } from '@angular/core/testing';

import { NotificationsComponent } from './notifications.component';
import { NotificationService } from '../../services/notification.service';
import { CommentService } from '../../services/comment.service';
import { UserService } from '../../services/user.service';

describe('NotificationsComponent', () => {
  let component: NotificationsComponent;
  let fixture: ComponentFixture<NotificationsComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [NotificationsComponent],
      providers: [
        { provide: NotificationService, useValue: { readNotifications: async () => true } },
        { provide: CommentService, useValue: {} },
        { provide: UserService, useValue: {} },
      ],
    })
    .compileComponents();

    fixture = TestBed.createComponent(NotificationsComponent);
    component = fixture.componentInstance;
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  function fakeParent() {
    return {
      user: { id: 1 },
      createComponent: jasmine.createSpy('createComponent'),
      closeOverlay: jasmine.createSpy('closeOverlay'),
      navigationComponent: { setNotificationNumber: jasmine.createSpy('setNotificationNumber') },
    };
  }

  it('opens Settings with Active Sessions expanded for a new-device notification', () => {
    const parent = fakeParent();
    component.parentRef = parent as any;
    component.inputtedParentRef = parent as any;

    component.notificationTextClick({
      isRead: true,
      text: 'A new device logged into your account: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
    });

    expect(parent.createComponent).toHaveBeenCalledWith('UpdateUserSettings', { expandActiveSessions: true });
    expect(component.showNotifications).toBeFalse();
  });

  it('adds the saved location for the new device IP to the notification text', async () => {
    const userService = TestBed.inject(UserService) as any;
    userService.getUserIpFromBackend = async () => ({
      location: '203.0.113.5', city: 'Toronto', country: 'Canada',
    });
    component.parentRef = fakeParent() as any;
    await (component as any).loadSavedIpLocation();

    expect(component.notificationDisplayText({
      text: 'A new device logged into your account: Chrome from 203.0.113.5',
    } as any)).toBe('A new device logged into your account: Chrome from 203.0.113.5 (Toronto, Canada)');
    expect(component.notificationDisplayText({
      text: 'A new device logged into your account: Chrome from 198.51.100.7',
    } as any)).toBe('A new device logged into your account: Chrome from 198.51.100.7');
  });

  it('leaves other notifications on their own route', () => {
    const parent = fakeParent();
    component.parentRef = parent as any;
    component.inputtedParentRef = parent as any;

    component.notificationTextClick({ isRead: true, text: 'Someone commented on your post' });

    expect(parent.createComponent).not.toHaveBeenCalled();
  });

  it('puts login and security notifications in their own category', () => {
    expect(component.getNotificationCategory({
      text: 'A new device logged into your account: Mozilla/5.0'
    })).toBe('Login & Security');
    expect(component.getNotificationCategory({
      text: 'Your password was changed'
    })).toBe('Login & Security');
    expect(component.getNotificationCategory({
      text: 'Someone commented on your post'
    })).toBe('Social');
  });

  it('finds login and security notifications by their type in search', () => {
    component.notifications = [
      { id: 1, text: 'A new device logged into your account: Chrome', isRead: true },
      { id: 2, text: 'Someone commented on your post', isRead: true },
    ];
    component.searchQuery = 'login';
    (component as any).updatePagination();

    expect(component.paginatedNotifications.map(n => n.id)).toEqual([1]);

    component.searchQuery = 'security';
    (component as any).updatePagination();

    expect(component.paginatedNotifications.map(n => n.id)).toEqual([1]);
  });
});
