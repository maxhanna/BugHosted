import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import '../app.component';
import { NavigationComponent } from './navigation.component';

describe('NavigationComponent', () => {
  let component: NavigationComponent;
  let fixture: ComponentFixture<NavigationComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FormsModule],
      declarations: [NavigationComponent]
    })
    .compileComponents();
    
    fixture = TestBed.createComponent(NavigationComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});

describe('NavigationComponent friend game notifications', () => {
  const makeComponent = (
    friends: any[],
    events: any[],
    showNotification = jasmine.createSpy('showNotification'),
    createNotifications = jasmine.createSpy('createNotifications'),
  ) => {
    const parent: any = {
      user: { id: 1 },
      notificationsActive: true,
      lastRunTimestamps: { friendGameEvents: 0 },
      showNotification,
    };
    const friendService: any = { getFriends: async () => friends };
    const userEventService: any = { getUserEvents: async () => ({ events, totalCount: events.length }) };
    const notificationService: any = { createNotifications };
    const component = new NavigationComponent(
      parent,
      null as any, null as any, null as any, null as any, null as any, null as any, null as any,
      notificationService,
      null as any, null as any, null as any, null as any, null as any, null as any, null as any,
      friendService,
      null as any, null as any, null as any, null as any, null as any, null as any, null as any,
      userEventService,
    );
    return { component, parent, showNotification, createNotifications };
  };

  it('notifies about friends entering a game once and ignores other events', async () => {
    const now = new Date();
    const { component, parent, showNotification, createNotifications } = makeComponent(
      [{ id: 2, username: 'Alice' }, { id: 3, username: 'Bob' }],
      [
        { id: 1, userId: 2, eventType: 'd2survivors_continue', eventText: 'Continued a journey', createdAt: now },
        { id: 2, userId: 3, eventType: 'space_evolves', eventText: 'Run ended at wave 4', createdAt: now },
        { id: 3, userId: 99, eventType: 'grandtheft', eventText: 'Started playing Grand Theft!', createdAt: now },
        { id: 4, userId: 2, eventType: 'd2survivors_start', eventText: 'Old run', createdAt: new Date(Date.now() - 10 * 60 * 1000) },
      ],
    );

    await (component as any).getFriendGameEventsInfo();

    expect(showNotification).toHaveBeenCalledOnceWith('Alice entered D2Survivors.');
    expect(createNotifications).toHaveBeenCalledOnceWith(jasmine.objectContaining({
      fromUserId: 2, toUserIds: [1], message: 'Alice entered D2Survivors.',
    }));

    parent.lastRunTimestamps.friendGameEvents = 0;
    await (component as any).getFriendGameEventsInfo();
    expect(showNotification).toHaveBeenCalledTimes(1);
    expect(createNotifications).toHaveBeenCalledTimes(1);
  });
});
