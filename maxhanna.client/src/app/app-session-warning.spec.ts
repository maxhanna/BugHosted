import { AppComponent } from "./app.component";

describe("AppComponent security warning scheduler", () => {
  const FULL_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
  const MAX_TIMEOUT_MS = 2147483647;
  const SNOOZE_MS = 5 * 60 * 1000;

  function createComponent(): any {
    const component = new (AppComponent as any)();
    component.user = { id: 1 };
    component.isUploadingFile = false;
    component.preventShowSecurityPopup = false;
    component.sessionToken = "test-token";
    component.startSecurityCountdown = jasmine.createSpy("startSecurityCountdown");
    component.stopSecurityCountdown = jasmine.createSpy("stopSecurityCountdown");
    component.showOverlay = jasmine.createSpy("showOverlay");
    component.closeOverlay = jasmine.createSpy("closeOverlay");
    return component;
  }

  function captureTimeouts(): Array<{ fn: () => void; delay: number }> {
    const scheduled: Array<{ fn: () => void; delay: number }> = [];
    spyOn(window, "setTimeout").and.callFake(((fn: any, delay?: number) => {
      scheduled.push({ fn, delay: Number(delay) });
      return scheduled.length;
    }) as any);
    spyOn(window, "clearTimeout");
    return scheduled;
  }

  it("waits for a 30-day warning in browser-safe chunks and fires only at the warning time", () => {
    const component = createComponent();
    const scheduled = captureTimeouts();
    let now = 1800000000000;
    spyOn(Date, "now").and.callFake(() => now);
    component.sessionExpiresAt = now + FULL_WINDOW_MS;

    component.updateLastSeenPeriodically();
    expect(scheduled.length).toBe(1);
    expect(scheduled[0].delay).toBeLessThanOrEqual(MAX_TIMEOUT_MS);
    expect(scheduled[0].delay).toBeGreaterThan(24 * 24 * 60 * 60 * 1000);
    expect(component.isShowingSecurityPopup).toBeFalse();

    // The first chunk ends about 24.8 days later. The warning is not due yet,
    // so the scheduler waits the remaining ~5.1 days instead of firing early.
    now += scheduled[0].delay;
    scheduled[0].fn();
    expect(scheduled.length).toBe(2);
    expect(scheduled[1].delay).toBeLessThanOrEqual(MAX_TIMEOUT_MS);
    expect(scheduled[1].delay).toBeLessThan(6 * 24 * 60 * 60 * 1000);
    expect(component.isShowingSecurityPopup).toBeFalse();

    now += scheduled[1].delay;
    scheduled[1].fn();
    expect(component.isShowingSecurityPopup).toBeTrue();
    expect(component.startSecurityCountdown).toHaveBeenCalled();
    expect(component.showOverlay).toHaveBeenCalled();
  });

  it("snoozes the warning when Not now is clicked inside the warning window", () => {
    const component = createComponent();
    const scheduled = captureTimeouts();
    const now = 1800000000000;
    spyOn(Date, "now").and.returnValue(now);
    component.sessionExpiresAt = now + 10 * 60 * 1000;
    component.isShowingSecurityPopup = true;

    component.closeSecurityPopup();
    expect(component.isShowingSecurityPopup).toBeFalse();
    expect(component.closeOverlay).toHaveBeenCalled();
    expect(scheduled.length).toBe(1);
    expect(scheduled[0].delay).toBe(SNOOZE_MS);

    scheduled[0].fn();
    expect(component.isShowingSecurityPopup).toBeTrue();
    expect(component.startSecurityCountdown).toHaveBeenCalled();
    expect(component.showOverlay).toHaveBeenCalled();
  });

  it("reschedules a full safe window when Not now is clicked before the warning window", () => {
    const component = createComponent();
    const scheduled = captureTimeouts();
    const now = 1800000000000;
    spyOn(Date, "now").and.returnValue(now);
    component.sessionExpiresAt = now + FULL_WINDOW_MS;
    component.isShowingSecurityPopup = true;

    component.closeSecurityPopup();
    expect(scheduled.length).toBe(1);
    expect(scheduled[0].delay).toBeLessThanOrEqual(MAX_TIMEOUT_MS);
    expect(scheduled[0].delay).toBeGreaterThan(24 * 24 * 60 * 60 * 1000);
  });

  it("dismisses a stale warning and rearms safely after a successful presence ping", async () => {
    const component = createComponent();
    const scheduled = captureTimeouts();
    let now = 1800000000000;
    spyOn(Date, "now").and.callFake(() => now);
    component.sessionExpiresAt = now + 1000;
    component.isShowingSecurityPopup = true;
    component.userService = {
      updateLastSeen: jasmine.createSpy("updateLastSeen").and.resolveTo({ status: 200, ok: true, body: null }),
      renewSession: jasmine.createSpy("renewSession"),
    };

    await component.updateLastSeen();
    expect(component.isShowingSecurityPopup).toBeFalse();
    expect(component.closeOverlay).toHaveBeenCalled();
    expect(component.sessionExpiresAt).toBe(now + FULL_WINDOW_MS);
    expect(scheduled.length).toBe(1);
    expect(scheduled[0].delay).toBeLessThanOrEqual(MAX_TIMEOUT_MS);
    expect(scheduled[0].delay).toBeGreaterThan(24 * 24 * 60 * 60 * 1000);
  });

  it("renews the token, extends the expiry by 30 days and closes the popup", async () => {
    const component = createComponent();
    const now = 1800000000000;
    spyOn(Date, "now").and.returnValue(now);
    component.sessionExpiresAt = now + 1000;
    const renew = spyOn(component, "renewSessionIfDenied").and.resolveTo(true);
    const update = spyOn(component, "updateLastSeen").and.resolveTo(undefined);
    const notification = spyOn(component, "showNotification");
    const close = spyOn(component, "closeSecurityPopup");

    await component.refreshSecurityToken();
    expect(renew).toHaveBeenCalled();
    expect(update).toHaveBeenCalled();
    expect(component.sessionExpiresAt).toBe(now + FULL_WINDOW_MS);
    expect(notification).toHaveBeenCalledWith(
      "Security token renewed. You\u2019re signed in for another 30 days.",
    );
    expect(close).toHaveBeenCalled();
  });

  it("keeps the login prompt and overlay open when renewal is refused for an expired token", async () => {
    const component = createComponent();
    const now = 1800000000000;
    spyOn(Date, "now").and.returnValue(now);
    component.sessionExpiresAt = now - 1000;
    component.isShowingSecurityPopup = true;
    component.userService = {
      updateLastSeen: jasmine.createSpy("updateLastSeen").and.resolveTo({ status: 401, ok: false, body: null }),
      renewSession: jasmine.createSpy("renewSession").and.resolveTo(null),
      logout: jasmine.createSpy("logout").and.resolveTo(undefined),
    };
    component.navigationComponent = { clearNotifications: jasmine.createSpy("clearNotifications") };
    component.getSelectedMenuItems = jasmine.createSpy("getSelectedMenuItems").and.resolveTo();
    component.showOverlay = jasmine.createSpy("showOverlay");
    component.closeOverlay = jasmine.createSpy("closeOverlay");
    component.closeSecurityPopup = jasmine.createSpy("closeSecurityPopup");
    component.showNotification = jasmine.createSpy("showNotification");
    spyOn(component, "renewSessionIfDenied").and.resolveTo(false);

    await component.refreshSecurityToken();
    expect(component.isShowingLoginPrompt).toBeTrue();
    expect(component.isShowingSecurityPopup).toBeFalse();
    expect(component.showOverlay).toHaveBeenCalled();
    expect(component.closeOverlay).not.toHaveBeenCalled();
    expect(component.closeSecurityPopup).not.toHaveBeenCalled();
    expect(component.showNotification).toHaveBeenCalledWith(
      "Your session has expired. Please log in again.",
    );
    expect(component.showNotification).not.toHaveBeenCalledWith(
      jasmine.stringMatching(/renewed/i),
    );
  });
});
