# Wedding Moments

A mobile-first private photo gallery for weddings. Guests open an event-specific link, upload photos, and browse that wedding's gallery without creating an account.

## Current event routes

- Guest camera: `/event/hend-mahmoud`
- Guest gallery: `/event/hend-mahmoud/gallery`
- Event API: `/api/events/hend-mahmoud`
- Event photos API: `/api/events/hend-mahmoud/photos`
- Couple dashboard: `/admin/event/hend-mahmoud?token=<private-token>`

Events and hashed admin credentials are persisted in a local SQLite database under `server/data/`. The original admin token is never stored and cannot be recovered.

## Local setup

1. Install dependencies in the repository root, `mobile-camera-app`, and `server`.
2. Copy `server/.env.example` to `server/.env` and provide a restricted Google Vision API key.
3. Export the variables from that file in your shell.
4. Run `npm run dev` from the repository root.

This project requires Node.js 22.13 or newer for its built-in SQLite support.

## Create a wedding

Run this command from `server`:

```bash
npm run create-event -- sara-john "Sara & John" "Share your favorite moments with us!"
```

The command prints the guest address and a private couple/admin address. Save the private address when it is generated; only a one-way hash of its token is kept in the database.

The couple dashboard shows the photo total, lets the couple change their names, welcome message, background image, and accent color, and provides a private moderation view. Couples can upload JPEG, PNG, or WebP backgrounds directly; the server limit is 10 MB.

The protected ZIP export contains approved and intentionally hidden photos. Flagged, processing, and deleted photos are excluded so questionable or removed images do not accidentally enter the final collection.

## Photo moderation

Each upload is recorded with one of these statuses:

- `processing`: the safety check is running
- `approved`: visible in the guest gallery
- `flagged`: held for private couple review
- `hidden`: intentionally removed from the guest gallery
- `deleted`: soft-deleted and excluded from guest views and active totals

Only approved files are served through public photo endpoints. Flagged, hidden, processing, and deleted files require the event's admin token. Automated checks move questionable photos into the review queue rather than destroying them.

## Guest uploads

Guests can select up to 20 photos at once. Supported browser images are resized to a maximum dimension of 2400 pixels and converted to JPEG at 84% quality when that reduces the file size. Unsupported formats are preserved unchanged.

Uploads run through a two-worker queue to behave well on limited venue Wi-Fi. Every photo has its own progress and moderation state, and interrupted or timed-out uploads can be retried individually. The server continues to enforce a 15 MB limit per resulting file.

## QR sharing and reactions

Every event has a generated QR code at `/api/events/<event-id>/qr`. The couple dashboard previews it and provides copy-link and PNG-download actions. Set `PUBLIC_APP_URL` in production so printed QR codes use the final public domain.

Approved gallery photos support four lightweight reactions: ❤️, 😂, 😍, and 🎉. Each tap increments its count without requiring guest accounts or persistent guest tracking.

## Live slideshow

The venue display is available at `/event/<event-id>/slideshow`. The couple can configure:

- enabled or disabled state
- optional start and end times
- 3–60 seconds per photo
- newest, random, or most-reacted ordering
- an optional on-screen guest QR code

The display refreshes event settings and the latest 50 approved photos every ten seconds. Before its scheduled start, after its end, or while the gallery is empty, it shows a branded waiting screen instead.

Angular's development server proxies `/api` and `/uploads` to the backend on port 3000. Production should serve both paths from one public origin or configure the equivalent reverse proxy.

## Storage

New photos are stored under `server/uploads/<event-id>/`. The filesystem is suitable for local development only; production storage should use an object-storage provider.
