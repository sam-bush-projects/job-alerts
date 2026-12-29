---
status: draft # draft | approved | implemented | superseded
phase: MVP # Foundations | MVP | v1 | Mobile and polish | Later
packages: [web, api, shared]
evidence-date: 2026-12-29
---

# Launch pages

## Problem

A person who opens the site for the first time sees an email field and nothing else: not what Job Alerts does, which job sites it can read, or what it stores about them. They also can't delete their account. The MVP gate is "M2: five users watching twenty pages", so other people have to be able to trust the site before Sam shares the link. The plan lists "onboarding" and "privacy policy" under Mobile and polish. This spec moves the smallest part of each forward, because Sam wants to launch before New Year's (2026-12-29).

## Scope

**In:**

- A short introduction on `/sign-in`, above the email form.
- A public `/privacy` page, linked from `/sign-in` and the dashboard.
- Deleting your own account, with everything stored for it, from the dashboard.

**Out (and where it goes instead):**

- A marketing page or a guided tour: the Mobile and polish phase (onboarding).
- The full accessibility and unsubscribe audits: the Mobile and polish phase.
- Reading a company's own careers page that embeds a platform's list: its own spec, next after launch (`platform-feeds`, Scope).
- Database backups: a later spec (`auto-deploy`, Scope). Until then Sam takes them by hand.
- Removing old sign-in requests and expired sessions on a schedule: v1 (`auth-magic-link`, Open questions).
- Limiting who may sign up: not planned (question 1).

## Behaviour

### Introduction

`/sign-in` keeps its "Sign in" heading, form and "Check your email" state. Above the form it says, in this order:

1. "Get an email when a company posts a job that matches your keywords."
2. "Paste a link to a company's job list on Greenhouse, Lever or Ashby. Some other careers pages work too, and your dashboard shows which ones."
3. "We check each page about every 30 minutes. New here? Enter your email and we'll create your account."

Below the form is a "Privacy" link to `/privacy`. The dashboard has the same link at the bottom of the page.

### Privacy page

`/privacy` is a static page in `apps/web` that needs no sign-in and sends no request to the API. It states only what the code does:

| Topic     | What it says                                                                                                                                                                                                                               |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Stored    | Your email address, your watches and keywords, the jobs found on your pages, the alerts sent to you, and when you signed in. Each request for a sign-in link is stored with your IP address (for IPv6, only the network part).             |
| Used for  | Signing you in, checking your pages, sending your alerts, and stopping abuse of the sign-in form. No ads and no analytics, and nothing is sold.                                                                                            |
| Shared    | Resend delivers the emails, so it handles your address and what the emails say. Cloudflare carries the traffic to this site, so it handles your IP address. The career pages you watch are read by our server and aren't told who you are. |
| Cookie    | One cookie, `ja_session`, keeps you signed in for 30 days.                                                                                                                                                                                 |
| Kept      | Until you delete your account. Deleting a watch deletes its jobs and alerts at once. Backup copies can hold deleted data for up to 30 days, and Resend keeps its own record of sent emails.                                                |
| Your ways | Stop one watch with the link in any alert email. Delete everything with "Delete account" on your dashboard. Ask questions through the contact in question 2.                                                                               |

The page shows the date it was last changed. A later change to what is stored updates this page in the same pull request.

### Deleting an account

- `DELETE /auth/account` deletes the signed-in user's row. The existing cascades delete their watches, postings, alerts, sign-in requests and sessions, so no migration is needed. It answers 204 and clears the cookie. The path is under `/auth`, which the Ingress already sends to the API and the flood limit already covers.
- With no valid session it answers 401 and deletes nothing. The `SameSite=Lax` cookie isn't sent with a cross-site `DELETE`, so no other site can trigger it (`auth-magic-link`, Cross-site requests).
- "Delete account" is at the bottom of the dashboard. Pressing it asks for confirmation in the page: "Delete your account? Your watches and their history are deleted too. This can't be undone." After a 204, the browser drops all loaded data and opens `/sign-in`.

**Known limits:**

- An alert email that is already being sent when the account is deleted can still arrive.
- Deleting an account also deletes its sign-in requests, which the hourly limits count. Only someone who can read that inbox can do this, so it doesn't help to flood another person.
- Entering the same address again later creates a new, empty account.

## Acceptance criteria

Test file: `apps/web/src/app/launch-pages.test.tsx`, unless a criterion names another.

### Know what this is

- **AC-1:** Given a signed-out visitor, when `/sign-in` opens, then the three introduction sentences are shown before the email field, and a "Privacy" link points to `/privacy`. After a link is requested, "Check your email" is shown as before.
- **AC-2:** Given a visitor without a session, when `/privacy` opens, then the page has the title "Privacy – Job Alerts", one level-1 heading, a section for each topic in the table and the date it was last changed, and 0 requests go to `/watches` or `/auth`. At a 390-pixel-wide screen it doesn't scroll sideways. (Test file: `e2e/launch-pages.e2e.ts`.)
- **AC-3:** Given the privacy page, when it renders, then it names `ja_session`, 30 days, Resend, Cloudflare, IP addresses and "Delete account", and the number of days comes from `SESSION_TTL_MS`.
- **AC-4:** Given a signed-in user, when the dashboard opens, with or without watches, then it has a "Privacy" link to `/privacy`.

### Leave

- **AC-5:** Given users A and B, each with a watch, posting, alert, sign-in request and session, when A's account is deleted, then 0 rows remain for A in those five tables and in `user`, and all of B's rows are unchanged. (Test file: `apps/api/src/auth/store.int.test.ts`.)
- **AC-6:** Given a valid session, when `DELETE /auth/account` is called, then the answer is 204 with a `set-cookie` that clears `ja_session`, and exactly that user is deleted. Given no cookie, an unknown token or an expired session, then it is 401 in the error shape and nothing is deleted. Given a store failure, then it is 500 and the cookie isn't cleared. (Test file: `apps/api/src/auth/routes.test.ts`.)
- **AC-7:** Given the dashboard, when "Delete account" is pressed, then 0 requests are sent and the confirmation is shown with focus on "Cancel". Cancelling sends 0 requests and returns focus to "Delete account". Confirming twice quickly sends exactly 1 `DELETE /auth/account`. Given a 500 or a network failure, the user stays on the dashboard and sees "We couldn't delete your account. Try again."
- **AC-8:** Given a signed-in user with 1 watch, when they confirm and the API answers 204, then the browser goes to `/sign-in`, and going back doesn't show the earlier watch. (Test file: `e2e/launch-pages.e2e.ts`.)
- **AC-9:** Manual, by a human after deploying: sign in with a second email address you own, add a watch and delete the account. `/` then opens `/sign-in`, and signing in again with that address shows "You have no watches yet".

## Slices

| #   | ACs                          | What ships                                                                                 | Est. core lines |
| --- | ---------------------------- | ------------------------------------------------------------------------------------------ | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4       | Walking skeleton: a new visitor can read what the site does and what it stores about them. | 220             |
| 2   | AC-5, AC-6, AC-7, AC-8, AC-9 | A user can delete their account and everything stored for it.                              | 380             |

Until slice 2 ships, the privacy page must not promise the "Delete account" button, so both slices deploy together: Sam approves the deploy after slice 2 merges.

## Open questions

- **Who is the launch for?** Default: A.

  | Option                                                                      | Basis    | Evidence                                                                                                             | Source                                     |
  | --------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
  | **A. A few people Sam sends the link to; sign-up stays open (recommended)** | data     | The plan's MVP gate is five users watching twenty pages, and sign-up is open today, so nothing more has to be built. | `job-notification-app-project-plan.md:111` |
  | B. Anyone, announced in public                                              | judgment | Resend's current plan stops at 100 emails a day, sign-in links included, and there are no automatic backups yet.     |                                            |
  | C. Only Sam                                                                 | judgment | The app already works for Sam, so this spec can wait.                                                                |                                            |

- **How can a user ask about their data?** Default: A.

  | Option                                                 | Basis    | Evidence                                                                                                                       | Source |
  | ------------------------------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------ | ------ |
  | **A. A link to the repository's issues (recommended)** | judgment | It needs no new inbox and publishes no private address. Issues are public, so the page says not to put personal details there. |        |
  | B. An email address that Sam chooses                   | judgment | Private, and what most people expect, but Sam has to name an address to publish.                                               |        |

## Dependencies

- `auth-magic-link` (implemented): slice 2 adds a route beside sign-out and reuses `authenticate` and the cleared cookie.
- `watch-dashboard` (implemented): both slices add to its pages. Its sign-in and sign-out rules don't change.
- `platform-feeds` and `unsupported-sites`: the introduction names the sites they support. A new platform updates that sentence.
- The project plan: slice 1's pull request notes in the Mobile and polish row that a first privacy page and introduction shipped with the MVP.
