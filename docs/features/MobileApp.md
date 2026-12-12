# Mobile app — PWA vs Capacitor vs React Native

## Context

The family already uses the KinEvents web app on their phones. "Should
we have a real app?" means two different wishes:

1. Reduce friction (icon on the home screen, no URL bar, push).
2. Access device capabilities (camera, contacts, calendar, offline).

The three options below answer both to different degrees. The current
codebase is React + Vite on Vercel; the backend is Node on Lambda.

## Option A — PWA

### What it is

Add a Web App Manifest, a service worker (via `vite-plugin-pwa`), and
Web Push. Users "Add to Home Screen" from Safari or Chrome.

### Pros

- Zero extra codebase. Ship by reusing the current repo.
- Deploys with the normal Vercel pipeline.
- Same SSO, same auth flow, zero stores to manage.
- Web Push (iOS 16.4+) covers 95% of the "icon notification" wish.

### Cons

- iOS Safari is still the second-class citizen: no silent background
  sync, limited offline cache, no native share sheet nuance.
- No access to device contacts; limited camera / photo picker.
- "Install" is a Settings adventure on older iPhones; grandparents
  will need a one-time tutorial.

### Effort

~1–2 weeks of one engineer. The service worker is the hardest piece
because of auth token revalidation.

## Option B — Capacitor

### What it is

Wrap the existing React app in a Capacitor shell (Ionic) that produces
a real iOS and Android binary. The web code stays 95% the same.

### Pros

- Keeps one codebase.
- Access to native plugins (camera, contacts, calendar, deep links,
  biometric login) via well-maintained Capacitor plugins.
- App Store / Play Store presence (a real "install" affordance).

### Cons

- Two store accounts to manage ($99/year Apple + $25 one-off Google).
- Review cycles add ~1 day per release.
- Apple's push cert chain adds a yearly renewal to ignore at your
  peril.
- Some plugins (camera gallery in particular) ship UI that feels
  neither native nor web; polish time needed.

### Effort

~3–4 weeks the first time, ~2 days per release thereafter.

## Option C — React Native (Expo)

### What it is

Rebuild the mobile UI in React Native using Expo. Shares the backend
and TypeScript types but not the UI code.

### Pros

- Truly native feel, native navigation gestures, native share sheets,
  fastest animations.
- Access to every native API via Expo modules without ejecting.
- Clearest growth path if the app becomes a product beyond the family.

### Cons

- A whole second app to maintain. Every feature is "do it on web, do
  it on mobile." Design parity drifts.
- Needs its own state management decisions (RN router vs React Router,
  new form library, new design tokens). The existing component library
  is wasted.
- Over-engineered for a family of 20.

### Effort

~2–3 months from scratch. Ongoing cost doubles per feature.

## Recommendation

**Go with PWA first, then Capacitor if the family wants an installable
app.** The PWA covers the reduce-friction wish at no cost; Web Push is
the only hard piece and it's a one-time build. If after a month people
still ask for a store app, wrap the PWA in Capacitor — most of the
polish carries over, and the backend never changes.

React Native is overkill for 20 users and would halve your velocity.

## Phased plan

### Week 1 — PWA foundation

- Add `vite-plugin-pwa` with the manifest, icons, and a cache-first
  runtime strategy for `/assets/*` and a network-first one for `/api/*`.
- Add Web Push (see `docs/features/SmallerFeatures.md#web-push`).

### Week 2 — Install polish

- "Install this app" prompt at the right moment (not immediately).
- Dedicated offline screen that lists cached content (recent birthdays,
  last seen events).
- Service-worker-level auth token refresh.

### Later — Capacitor wrap

- Generate the iOS / Android projects.
- Add Capacitor plugins for camera and calendar.
- Ship 1.0 on each store.
