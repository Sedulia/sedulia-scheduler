# Modifications to Postiz

Sedulia Social is a modified version of [Postiz](https://github.com/gitroomhq/postiz-app) (GNU AGPL-3.0, see
`LICENSE`). This file is the notice of modification that section 5(a) of the license asks for: what Sedulia
changed, and when. Postiz itself is the work of its authors; the history before this commit is theirs,
unchanged.

## This tag

- Tag `social-2026-12-10-f9ca4976daf8`, deployed 2026-12-10.
- Based on upstream Postiz `v2.25.3` (commit `a5affe62c74e39c1e7ac960d50d8418b807d532c`). `git diff a5affe62 <this tag>`
  shows every change below. This commit's parent is the previous public commit (tag
  `social-2026-11-25-0669e501e4e0`); the history before it is Postiz's own, unchanged.
  `git diff social-2026-11-25-0669e501e4e0 <this tag>` shows what changed since that tag (items 18 to 22).
- The deployed image was built with `NEXT_PUBLIC_VERSION=f9ca4976daf8aeb7a837d2ce59cd4fe991d23934`: the commit in
  Sedulia's private working repository it was built from. That commit's tree is
  `72ecb7dd4d640bb1b3b5e0971884b87c6940efda`.

## How to check this tag against the deployed build

This tag is that tree plus `BUILDING.md`, this file, and four `if: github.repository == 'gitroomhq/postiz-app'`
lines in two upstream workflow files. Remove those three things and the tree hash must be exactly the one above:

```bash
git checkout social-2026-12-10-f9ca4976daf8
export GIT_INDEX_FILE="$(mktemp -u)"
git read-tree HEAD
git rm -q --cached BUILDING.md MODIFICATIONS.md
git restore --staged --source=a5affe62c74e39c1e7ac960d50d8418b807d532c -- \
  .github/workflows/build-containers.yml .github/workflows/staging-conflicts.yml
git write-tree      # prints 72ecb7dd4d640bb1b3b5e0971884b87c6940efda
rm -f "$GIT_INDEX_FILE"; unset GIT_INDEX_FILE
```

## The changes, with their dates

1. **TikTok composer, 2026-07-16 and 2026-10-27.** The TikTok post settings follow TikTok's Content Posting
   API UX guidelines: privacy has no default and its options come from `creator_info`; comment, duet and
   stitch start unchecked and are greyed out when the creator disabled them; the Music Usage Confirmation
   is always shown for a direct post; the composer shows the creator's nickname; and the backend refuses a
   direct post with no privacy chosen instead of publishing it as public. The Business API composer, which
   has no `creator_info`, keeps its static privacy list (still with no default).
   Files: `apps/frontend/src/components/new-launch/providers/tiktok/tiktok.provider.tsx`,
   `libraries/nestjs-libraries/src/dtos/posts/providers-settings/tiktok.dto.ts`,
   `libraries/nestjs-libraries/src/integrations/social/tiktok.provider.ts`.
2. **Source code link, 2026-11-07.** `SOURCE_CODE_URL` renders a "Source code" link on every app page (the
   offer section 13 of the license asks for). Unset, or anything but an absolute http(s) URL, renders nothing.
   Files: `apps/frontend/src/app/(app)/layout.tsx`, `apps/frontend/src/components/layout/source.code.link.tsx`
   and its test.
3. **Data retention, 2026-11-10 and 2026-11-11.** A channel's access and refresh tokens are emptied when it is
   disconnected, deleted, or its workspace is closed, and when a provider deauthorizes it; a daily purge (a
   Temporal workflow) hard deletes a closed workspace's posts, media, comments, errors and channels 30 days after
   closure, and a deleted channel's rows 30 days after its deletion. Files: `apps/orchestrator/src/activities/retention.activity.ts`,
   `apps/orchestrator/src/retention.purge.starter.ts`, `apps/orchestrator/src/workflows/retention.purge.workflow.ts`,
   `libraries/nestjs-libraries/src/database/prisma/retention/`, `integration.repository.ts`,
   `refresh.integration.service.ts`, and their tests.
4. **Workspace provisioning route, 2026-11-10.** `PUT /public/v1/provisioning/workspaces/:externalRef` creates or
   returns a workspace, idempotent on a unique `externalRef`, open only to the holder of `PROVISIONING_TOKEN`
   (404 without it). Adds the column `Organization.externalRef` (nullable, unique) to `schema.prisma`. Files:
   `apps/backend/src/public-api/provisioning/`, `public.api.module.ts`,
   `libraries/nestjs-libraries/src/database/prisma/organizations/provisioning.*.ts`.
5. **Meta data deletion and deauthorize callbacks, 2026-11-12.** Meta's signed data deletion and deauthorize
   callbacks (verified with `FACEBOOK_APP_SECRET`), a deletion status page with an opaque code, and a Facebook or
   Instagram reconnect that stores the new login's id. Files: `apps/backend/src/meta-callbacks/`,
   `users.controller.ts`, `no.auth.integrations.controller.ts`, `integration.service.ts`, `users.service.ts`,
   `retention/deletion.code.ts`.
6. **Sign in under closed registration, 2026-11-12.** With `DISABLE_REGISTRATION=true`, existing users sign in by
   email, Google or Apple and every other address is refused by every provider; an owner route on the provisioning
   API sends the first set-password link; a reset link works once and is never a session; a Google token must be
   issued for this app. The sign in pages carry the Sedulia Social name, `TERMS_URL` and `PRIVACY_URL` links, and
   no testimonials (upstream's testimonial avatars and text are removed). Files: `apps/backend/src/services/auth/`,
   `apps/backend/src/public-api/provisioning/owner.*.ts`, `apps/frontend/src/app/(app)/auth/`,
   `apps/frontend/src/components/auth/`, `logo.tsx`, `logo-text.component.tsx`,
   `libraries/react-shared-libraries/src/helpers/testomonials.tsx`, `apps/frontend/public/auth/avatars/` (removed).
7. **Test workflow, 2026-11-12.** `.github/workflows/sedulia-jest.yml` runs the jest configurations on pull
   requests into `sedulia/*` branches: tests only, no secrets, a read only token, nothing built or pushed. Since
   2026-11-25 it also runs the orchestrator's tests (item 13).
8. **Comment wording, 2026-11-12.** Comments and test titles in the retention, sign in and Meta callback files
   reworded; no code change.
9. **Publication, 2026-11-13.** `BUILDING.md` and this file added, and rewritten for each tag since. Upstream's
   `Build Containers` and `staging-conflicts` workflows run only in upstream's repository
   (`if: github.repository == 'gitroomhq/postiz-app'`), so this copy never builds or pushes an image or runs
   upstream's scheduled job.
10. **No Postiz name shown to a user, 2026-11-24.** Every page title, visible string, error message, the preview
    page, the MCP client configuration labels and all 16 translation files say Sedulia Social instead of Postiz. The
    favicon (an `.ico` with 16, 32 and 48 pixel images, and a `.png`) is the Sedulia mark; upstream's logo and
    wordmark image files are removed. A frontend test, `apps/frontend/src/branding/no-postiz.spec.ts` with
    `favicon.spec.ts`, runs as the frontend's `prebuild` step and fails the build when the upstream name returns
    to anything a user can see; the few places that must keep it (package names, environment variable names, link
    targets) are listed in that file with a reason. Files: `apps/frontend/public/brand/`, `apps/frontend/public/favicon.*`,
    `apps/frontend/src/branding/`, the page and component files that carried the name, and the translation files.
11. **Quiet Precision look, 2026-11-24.** The application takes a single theme layer generated from a vendored
    copy of Sedulia's brand colour tokens: `apps/frontend/scripts/sedulia-theme.cjs` writes
    `apps/frontend/src/app/colors.scss` (CSS variables for the light and dark themes), which the Tailwind
    configuration names. Components that used fixed colours, radii and shadows use those variables instead, on
    the shell, the calendar, the composer, the billing, developer and analytics pages, the sign in pages and the
    notification emails. Screenshots of the result are in `docs/quiet-precision/`.
12. **Next.js 16.4.5, 2026-11-24.** `next` and `eslint-config-next` move from `16.4.2` to exactly `16.4.5` in
    `package.json`, in the pnpm override and in `pnpm-lock.yaml`. No application code changed. Screenshots of the
    sign in page and the week view after the upgrade are in `docs/next-16-4-5/`.
13. **The S. mark, 2026-11-24.** The Sedulia "S." mark (a graphite S with a red dot) replaces the written logo
    beside the name on the sign in pages, the application shell and the preview page. The four vendored files
    (`apps/frontend/public/sedulia-mark-*.svg`, light and dark, full and small drawings; the small drawing is used
    under 24 pixels) are copied byte for byte and pinned by `sedulia-mark.sha256`, which
    `apps/frontend/src/branding/sedulia-mark.spec.ts` checks. The component is
    `apps/frontend/src/components/ui/sedulia-mark.tsx`. Screenshots are in `docs/s-mark/`.
14. **TikTok account card and per video results, 2026-11-25.** A connected TikTok channel shows an account card
    (avatar, display name, username, bio, verified mark, profile link, follower, following, like and video
    counts) and, per video, the cover, caption, date and counts, read from TikTok's Display API (read only
    scopes `user.info.basic`, `user.info.profile`, `user.info.stats`, `video.list` and `video.query`). Files:
    `libraries/nestjs-libraries/src/integrations/tiktok.account.ts`,
    `apps/backend/src/api/routes/analytics.controller.ts`, `apps/backend/src/tiktok-scopes/`,
    `apps/frontend/src/components/platform-analytics/tiktok.account.card.tsx` and `tiktok.account.view.tsx`, with tests.
15. **Only the person who connected a TikTok account sends to it, 2026-11-25.** A TikTok post is sent only when the
    signed in user who connected that channel made its choices and approved it. A post written by anyone else (a
    teammate, an API key, an agent tool, autopost, or a super admin impersonating a user) is saved as a draft that
    waits for the owner to review and send; any edit by someone else clears the owner's approval; the publish step
    of the queue refuses a TikTok post without it. A channel connected before this change has no recorded owner, so
    nobody can send to it until its owner reconnects. Adds the columns `Integration.connectedByUserId`,
    `Post.approvedByUserId`, `Post.approvedAt` and `Post.waitingForUserId` (all nullable) to `schema.prisma`
    (applied by `prisma db push` at start). Files: `libraries/nestjs-libraries/src/integrations/tiktok.owner.guard.ts`,
    `libraries/nestjs-libraries/src/database/prisma/posts/`, `.../integrations/`, `.../notifications/`,
    `apps/backend/src/api/routes/`, `apps/orchestrator/src/activities/post.activity.ts`,
    `apps/frontend/src/components/new-launch/`, with tests (`apps/orchestrator/jest.config.cjs` added).
16. **TikTok Direct Post composer follows the Content Sharing Guidelines, 2026-11-25.** The composer shows the
    commercial content disclosure toggle with TikTok's required wording: "Your brand" gives "Promotional content",
    "Branded content" gives "Paid partnership", the publish button waits until one is chosen, branded content cannot be
    private (it is disabled with a notice when "Only me" is chosen), the Music Usage Confirmation and Branded Content
    Policy links are shown, and the processing notice appears after publishing. The strings are pinned by tests.
    Files: `apps/frontend/src/components/new-launch/providers/tiktok/tiktok.composer.rules.ts`,
    `tiktok.disclosure.tsx`, `tiktok.provider.tsx`, `apps/frontend/src/components/new-launch/manage.modal.tsx`,
    `libraries/nestjs-libraries/src/dtos/posts/providers-settings/tiktok.dto.ts`, with tests.
17. **Comment wording, 2026-11-25.** Comments and test titles in the files of items 14 to 16 reworded; no code change.
18. **A franchise record for brands with many location workspaces, 2026-12-10.** A franchise (a brand with many
    location workspaces) is stored as its own record, with its approvers (the people who approve what the franchisor
    writes for a location) and an approval setting with a per workspace override. Provisioning routes under
    `/public/v1/provisioning/franchises/` create the franchise, set its settings, link a workspace to it, name a
    workspace's approver and add or remove approvers; they are open only to the holder of `PROVISIONING_TOKEN` and no
    workspace role can change any of it. The franchisor's address owns every linked workspace; in a linked workspace the
    members list, the API key and app approvals are the owner's alone. Nothing reads the approval setting yet, and a
    workspace with no franchise behaves as before. Adds the tables `Franchise` and `FranchiseApprover` and the nullable
    columns `Organization.franchiseId`, `franchiseApproverId`, `franchiseLocationNeedsFranchisor`,
    `franchiseFranchisorNeedsLocation` and `franchiseLocationMayPost` to `schema.prisma` (applied by `prisma db push` at
    start). Files: `apps/backend/src/public-api/provisioning/franchise.*.ts`, `public.api.module.ts`,
    `libraries/nestjs-libraries/src/database/prisma/organizations/`, `schema.prisma`, with tests.
19. **The workspace API key changes when it joins a franchise, 2026-12-10.** A key read or rotated before a workspace
    was linked to a franchise kept working after the link. Linking now writes a new key, once, and the workspace route
    returns the stored one. Files: `apps/backend/src/public-api/provisioning/franchise.*.ts`,
    `libraries/nestjs-libraries/src/database/prisma/organizations/`, with tests.
20. **An analytics read never disconnects a channel, 2026-12-10.** A token refresh that fails during a read (post
    analytics, account analytics, missing content, post link) writes nothing on the channel and sends no mail; on an
    expired channel the read goes on with the stored token, and a read retries once at most. Publishing and the
    background renewal are unchanged. Files: `libraries/nestjs-libraries/src/integrations/refresh.integration.service.ts`,
    `libraries/nestjs-libraries/src/database/prisma/integrations/integration.service.ts`,
    `libraries/nestjs-libraries/src/database/prisma/posts/posts.service.ts`, `apps/backend/src/api/routes/users.controller.ts`,
    with tests.
21. **The role checks hold with billing off, 2026-12-10.** With no `STRIPE_PUBLISHABLE_KEY` every permission check
    used to pass for every role, so a plain member could invite an admin, remove members and rotate the workspace API
    key. Billing off still limits no plan feature, but the admin section now needs an admin or the owner and answers
    403 (not 402), and approving an OAuth app needs the same. An app token acts only while the person who approved it
    is an admin of the workspace, over the public API and MCP alike. With billing off the billing pages redirect to
    the launches page. Files: `apps/backend/src/services/auth/permissions/`, `apps/backend/src/api/routes/oauth.controller.ts`,
    `libraries/nestjs-libraries/src/database/prisma/oauth/`, `.../organizations/workspace.roles.ts`,
    `apps/frontend/src/app/(app)/(site)/billing/layout.tsx`, with tests.
22. **Comment wording, 2026-12-10.** One test comment reworded; no code change.

Test configuration files (`jest.config.cjs` in `apps/frontend`, `apps/backend`, `apps/orchestrator` and
`libraries/nestjs-libraries`) were added so the tests above run with `pnpm exec jest -c <that file>`.
