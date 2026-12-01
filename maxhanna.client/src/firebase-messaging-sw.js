/* eslint-disable no-undef */
// Firebase Cloud Messaging service worker.
//
// FCM only delivers web pushes to a service worker served from the site root
// (/firebase-messaging-sw.js); the push subscription is scoped to it, so this
// file has to be in the deployed root (angular.json copies it there from src).
// The SDK version below is pinned to the firebase package installed in
// maxhanna.client/package.json — keep the two in step when upgrading.
importScripts("https://www.gstatic.com/firebasejs/12.15.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/12.15.0/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "AIzaSyAR5AbDVyw2RmW4MCLL2aLVa2NLmf3W-Xc",
  authDomain: "bughosted.firebaseapp.com",
  projectId: "bughosted",
  storageBucket: "bughosted.firebasestorage.app",
  messagingSenderId: "288598058428",
  appId: "1:288598058428:web:a4605e4d8eea73eac137b9",
  measurementId: "G-MPRXZ6WVE9"
});

const messaging = firebase.messaging();

// Messages that carry a `notification` payload are displayed by the SDK itself
// (with the title/body/image the server sent) before this handler runs, so only
// data-only messages need a notification built here.
messaging.onBackgroundMessage((payload) => {
  if (payload.notification) {
    return;
  }
  const data = payload.data || {};
  const title = data.title || "Bughosted.com";
  const body = data.body || data.message;
  if (!body) {
    return;
  }
  return self.registration.showNotification(title, {
    body,
    icon: "/favicon.ico",
    badge: "/favicon.ico",
    tag: data.tag || "bughosted",
    data
  });
});

// Click handling for the data-only notifications above. FCM `notification`
// payload notifications are handled by the SDK, which stops the event and
// opens/focuses a tab, so this listener never double-opens them.
self.addEventListener("notificationclick", (event) => {
  const url = event.notification && event.notification.data && event.notification.data.url;
  if (!url) {
    return;
  }
  event.notification.close();
  const target = new URL(url, self.location.origin).href;
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        const existing = clientList.find(
          (client) => client.url.indexOf(self.location.origin) === 0
        );
        if (!existing) {
          return self.clients.openWindow(target);
        }
        // A tab is already open: take it to the page the push is about rather
        // than only focusing whatever page it happened to be showing.
        if (existing.url.split("?")[0].split("#")[0] === target.split("?")[0].split("#")[0]) {
          return existing.focus();
        }
        if (typeof existing.navigate === "function") {
          return existing
            .navigate(target)
            .then((navigated) => (navigated || existing).focus());
        }
        return existing.focus();
      })
  );
});
