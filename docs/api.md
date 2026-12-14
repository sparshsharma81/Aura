# API reference

Base path: `/api/v1`. Responses are JSON with the shape `{ "success": boolean, "message"?: string, ...data }`.

**Authentication:** `POST /user/login` sets an `httpOnly` cookie named `token`. Every endpoint except
register, login and logout requires it; send requests with credentials (`withCredentials: true` in Axios).

**Errors** use standard status codes: `400` invalid input or id, `401` not logged in or session expired,
`403` forbidden, `404` not found, `409` duplicate, `429` rate limited, `500` server error.

## Health

| Method | Path          | Description                                               |
| ------ | ------------- | --------------------------------------------------------- |
| `GET`  | `/api/health` | `{ status, uptime, database }` (no auth, not under `/v1`) |

## Users: `/user`

| Method   | Path                    | Body / query                                                                       | Response data                                                                                                                   |
| -------- | ----------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `POST`   | `/register`             | `{ username, email, password }` (password ≥ 6 chars)                               | —                                                                                                                               |
| `POST`   | `/login`                | `{ email, password }`                                                              | `user`                                                                                                                          |
| `GET`    | `/logout`               | —                                                                                  | —                                                                                                                               |
| `GET`    | `/:id/profile`          | —                                                                                  | `user` with the first 24 `posts` (+ `postsHasMore`, `postsCursor`), `bookmarks` on your own profile; posts carry `commentCount` |
| `GET`    | `/:id/posts?cursor=`    | —                                                                                  | Next page of a profile grid: `posts`, `hasMore`, `nextCursor`                                                                   |
| `POST`   | `/profile/edit`         | multipart: `bio`, `gender` (`male`\|`female`), `isPrivate`, `profilePhoto` (image) | `user`                                                                                                                          |
| `GET`    | `/suggested`            | —                                                                                  | `users` (up to 15)                                                                                                              |
| `GET`    | `/search`               | `?query=<text>`                                                                    | `users` (up to 20), `totalResults`                                                                                              |
| `GET`    | `/:id/followers`        | —                                                                                  | `followers`                                                                                                                     |
| `GET`    | `/:id/following`        | —                                                                                  | `following`                                                                                                                     |
| `POST`   | `/followorunfollow/:id` | —                                                                                  | `type`: `followed` \| `unfollowed`                                                                                              |
| `DELETE` | `/remove/:id`           | — (admin only)                                                                     | —                                                                                                                               |

### Passkeys (fingerprint / Face ID / device PIN login)

Built on WebAuthn (`@simplewebauthn`). Only a public key is stored; the fingerprint never leaves the
device. The challenge travels in a 5-minute, single-use signed cookie. The request's `Origin` must be
an allowed origin (`CLIENT_URLS` / `WEBAUTHN_ORIGINS`).

| Method   | Path                         | Auth   | Body                 | Response                       |
| -------- | ---------------------------- | ------ | -------------------- | ------------------------------ |
| `POST`   | `/passkeys/login/options`    | public | —                    | `options` (WebAuthn request)   |
| `POST`   | `/passkeys/login/verify`     | public | `{ response }`       | `user` + session cookie        |
| `GET`    | `/passkeys`                  | cookie | —                    | `passkeys` (id, name, dates)   |
| `POST`   | `/passkeys/register/options` | cookie | —                    | `options` (WebAuthn creation)  |
| `POST`   | `/passkeys/register/verify`  | cookie | `{ response, name }` | `passkey` (max 10 per account) |
| `DELETE` | `/passkeys/:id`              | cookie | —                    | —                              |

Register and login are limited to 20 requests per 15 minutes per IP. The whole API is limited to 300.

## Posts: `/post`

| Method   | Path                                | Body                                              | Response data                                                               |
| -------- | ----------------------------------- | ------------------------------------------------- | --------------------------------------------------------------------------- |
| `POST`   | `/addpost`                          | multipart: `image` (required, ≤ 10 MB), `caption` | `post`                                                                      |
| `GET`    | `/all`                              | —                                                 | `posts`: feed of public accounts, private accounts you follow, and your own |
| `GET`    | `/userpost/all?cursor=`             | —                                                 | `posts` by the current user, paginated (`hasMore`, `nextCursor`)            |
| `GET`    | `/:id/like`                         | —                                                 | —                                                                           |
| `GET`    | `/:id/dislike`                      | —                                                 | —                                                                           |
| `POST`   | `/:id/comment`                      | `{ text }` (≤ 500 chars, profanity-filtered)      | `comment`                                                                   |
| `GET`    | `/:id/comment/all?cursor=&limit=20` | —                                                 | `comments` newest first (max 50 per page), `hasMore`, `nextCursor`          |
| `GET`    | `/:id/bookmark`                     | —                                                 | `type`: `saved` \| `unsaved`                                                |
| `DELETE` | `/delete/:id`                       | — (author or admin)                               | —                                                                           |

## Messages: `/message`

| Method | Path        | Body              | Response data                        |
| ------ | ----------- | ----------------- | ------------------------------------ |
| `POST` | `/send/:id` | `{ textMessage }` | `newMessage`                         |
| `GET`  | `/all/:id`  | —                 | `messages` exchanged with user `:id` |

## Security code: `/security` and `/explore`

A site-wide code (`ACCESS_CODE` on the server) protects the Explore page and following private
accounts. The code is checked only on the server. After **5 wrong attempts** a user is locked out for
15 minutes.

| Method | Path               | Body / query                      | Response data                                                      |
| ------ | ------------------ | --------------------------------- | ------------------------------------------------------------------ |
| `POST` | `/security/verify` | `{ code, scope: "explore" }`      | sets an `httpOnly` unlock cookie valid for 15 minutes; `expiresAt` |
| `POST` | `/security/lock`   | —                                 | clears the unlock cookie                                           |
| `GET`  | `/explore`         | `?amount=1..20` (requires unlock) | `results`: `[{ url, artistName, artistUrl, sourceUrl }]`           |

Errors carry a machine-readable `code`:

| `code`                       | Status | Meaning                                              |
| ---------------------------- | ------ | ---------------------------------------------------- |
| `ACCESS_CODE_REQUIRED`       | 403    | No code / unlock expired: prompt the user            |
| `ACCESS_CODE_INVALID`        | 403    | Wrong code (message says how many attempts are left) |
| `ACCESS_CODE_LOCKED`         | 429    | Too many wrong attempts                              |
| `ACCESS_CODE_NOT_CONFIGURED` | 503    | `ACCESS_CODE` is not set on the server               |

## Stories: `/story`

Photo stories that disappear after 24 hours (MongoDB TTL index). You see stories from yourself and the
people you follow.

| Method   | Path           | Body                                                            | Response data                                                                                                                                 |
| -------- | -------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST`   | `/`            | multipart: `image` (required, ≤ 10 MB), `caption` (≤ 200 chars) | `story`                                                                                                                                       |
| `GET`    | `/feed`        | —                                                               | `feed`: `[{ user, isMine, hasUnseen, stories: [{ _id, image, caption, createdAt, expiresAt, seen, viewCount? }] }]`, yours first, then unseen |
| `POST`   | `/:id/view`    | —                                                               | records a view (followers only; not counted for the author)                                                                                   |
| `GET`    | `/:id/viewers` | — (author only)                                                 | `viewers`: `[{ user, viewedAt }]`                                                                                                             |
| `DELETE` | `/:id`         | — (author or admin)                                             | —                                                                                                                                             |

## Private accounts & codes

Codes are simple numbers. Each private account owner chooses a **follow code** (4–8 digits), stored hashed;
the **Explore code** is `ACCESS_CODE` from `.env`. 5 wrong attempts lock that person out for 15 minutes.

| Method   | Path                                             | Notes                                                                                                                           |
| -------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `POST`   | `/user/followorunfollow/:id`                     | Private account: no body → `type: 'requested'` (again → `'request_cancelled'`); `{ code }` with the owner's code → `'followed'` |
| `GET`    | `/user/me/follow-code`                           | `{ hasCode }` (the code itself is never returned)                                                                               |
| `PUT`    | `/user/me/follow-code`                           | `{ code }` — set or change your follow code (4–8 digits)                                                                        |
| `DELETE` | `/user/me/follow-code`                           | Turn following-by-code off (requests still work)                                                                                |
| `GET`    | `/user/follow-requests`                          | Pending requests                                                                                                                |
| `POST`   | `/user/follow-requests/:id/approve` · `/decline` | Approving notifies the requester                                                                                                |
| `GET`    | `/user/by-username/:username`                    | Resolves `@mentions`                                                                                                            |
| `GET`    | `/security/explore-code`                         | Admin only: the Explore code                                                                                                    |

`GET /user/:id/profile` of a private account you don't follow returns `isLocked: true`, `postsCount`, and no
posts. Making an account public accepts all pending requests.

## Notifications: `/notifications`

| Method | Path            | Response                                                                                                                |
| ------ | --------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/?before=<id>` | `notifications` (`like`, `comment`, `mention`, `follow`, `follow_request`, `follow_accepted`), `hasMore`, `unreadCount` |
| `GET`  | `/unread-count` | `unreadCount`                                                                                                           |
| `POST` | `/read`         | Marks all read                                                                                                          |

New notifications are also pushed live over Socket.IO as `notification`.

## More posts & chat endpoints

| Method | Path                                     | Notes                                                                                                                                 |
| ------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `POST` | `/post/addpost`                          | multipart `media` (up to 10 photos, or 1 video ≤ 50 MB) + `caption` (#hashtags, @mentions)                                            |
| `GET`  | `/post/all?cursor=<nextCursor>&limit=10` | Paginated feed: `posts` (with `commentCount`, no embedded comments), `hasMore`, `nextCursor` (opaque). `?before=<postId>` still works |
| `GET`  | `/post/:id` · `PATCH /post/:id`          | Single post · edit caption (author only)                                                                                              |
| `GET`  | `/post/tag/:tag`                         | Posts with a hashtag                                                                                                                  |
| `POST` | `/message/send/:id`                      | Also accepts `image` (multipart), `replyToId`, `storyId` + `kind: 'story_reply' \| 'story_reaction'`                                  |
| `POST` | `/message/:messageId/react`              | `{ emoji }`; same emoji again removes it; pushed live as `messageReaction`                                                            |

Calls are logged in the chat automatically (`kind: 'call'`, `call: { type, status, duration }`).
