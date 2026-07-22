const { DatabaseSync } = require('node:sqlite');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const databasePath = process.env.WEDDING_DB_PATH || path.join(__dirname, 'data', 'wedding.sqlite');
fs.mkdirSync(path.dirname(databasePath), { recursive: true });

const database = new DatabaseSync(databasePath);
database.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    couple_names TEXT NOT NULL,
    welcome_message TEXT NOT NULL,
    background_image_url TEXT NOT NULL,
    accent_color TEXT NOT NULL,
    admin_token_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS photos (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL,
    storage_key TEXT NOT NULL,
    original_name TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('processing', 'approved', 'flagged', 'hidden', 'deleted')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE CASCADE,
    UNIQUE(event_id, storage_key)
  );

  CREATE INDEX IF NOT EXISTS photos_event_status_created
  ON photos(event_id, status, created_at DESC);

  CREATE TABLE IF NOT EXISTS reactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id TEXT NOT NULL,
    photo_id TEXT NOT NULL,
    emoji TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE CASCADE,
    FOREIGN KEY(photo_id) REFERENCES photos(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS reactions_photo_emoji
  ON reactions(photo_id, emoji);

  CREATE TABLE IF NOT EXISTS slideshow_settings (
    event_id TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 0,
    starts_at TEXT,
    ends_at TEXT,
    interval_seconds INTEGER NOT NULL DEFAULT 8,
    order_mode TEXT NOT NULL DEFAULT 'newest',
    show_qr INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE CASCADE
  );
`);

const publicColumns = `
  id,
  couple_names AS coupleNames,
  welcome_message AS welcomeMessage,
  background_image_url AS backgroundImageUrl,
  accent_color AS accentColor,
  created_at AS createdAt,
  updated_at AS updatedAt
`;

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function createAdminToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function getEvent(id) {
  return database.prepare(`SELECT ${publicColumns} FROM events WHERE id = ?`).get(id);
}

function createEvent(event, adminToken = createAdminToken()) {
  database.prepare(`
    INSERT INTO events (
      id, couple_names, welcome_message, background_image_url, accent_color, admin_token_hash
    ) VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    event.id,
    event.coupleNames,
    event.welcomeMessage,
    event.backgroundImageUrl,
    event.accentColor,
    hashToken(adminToken)
  );

  return { event: getEvent(event.id), adminToken };
}

function updateEvent(id, changes) {
  database.prepare(`
    UPDATE events
    SET couple_names = ?, welcome_message = ?, background_image_url = ?,
        accent_color = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    changes.coupleNames,
    changes.welcomeMessage,
    changes.backgroundImageUrl,
    changes.accentColor,
    id
  );

  return getEvent(id);
}

function verifyAdminToken(id, token) {
  if (!token) return false;
  const row = database.prepare('SELECT admin_token_hash AS tokenHash FROM events WHERE id = ?').get(id);
  if (!row) return false;

  const suppliedHash = Buffer.from(hashToken(token), 'hex');
  const storedHash = Buffer.from(row.tokenHash, 'hex');
  return suppliedHash.length === storedHash.length && crypto.timingSafeEqual(suppliedHash, storedHash);
}

function ensureDefaultEvent() {
  if (getEvent('hend-mahmoud')) return null;

  const result = createEvent({
    id: 'hend-mahmoud',
    coupleNames: 'Hend & Mahmoud',
    welcomeMessage: 'Share your best selfies and memories!',
    backgroundImageUrl: '/assets/wedding-bg.jpg',
    accentColor: '#9a7044'
  });

  return result.adminToken;
}

function createPhoto(photo) {
  database.prepare(`
    INSERT INTO photos (id, event_id, storage_key, original_name, status)
    VALUES (?, ?, ?, ?, ?)
  `).run(photo.id, photo.eventId, photo.storageKey, photo.originalName, photo.status);
  return getPhoto(photo.eventId, photo.id);
}

function registerExistingPhoto(photo) {
  database.prepare(`
    INSERT OR IGNORE INTO photos (id, event_id, storage_key, original_name, status, created_at)
    VALUES (?, ?, ?, ?, 'approved', ?)
  `).run(photo.id, photo.eventId, photo.storageKey, photo.originalName, photo.createdAt);
}

function getPhoto(eventId, photoId) {
  return database.prepare(`
    SELECT id, event_id AS eventId, storage_key AS storageKey,
           original_name AS originalName, status,
           created_at AS createdAt, updated_at AS updatedAt
    FROM photos
    WHERE event_id = ? AND id = ?
  `).get(eventId, photoId);
}

function listPhotos(eventId, options = {}) {
  const statuses = options.statuses || ['approved'];
  const placeholders = statuses.map(() => '?').join(', ');
  const limit = options.limit || 50;
  const offset = options.offset || 0;

  return database.prepare(`
    SELECT id, event_id AS eventId, storage_key AS storageKey,
           original_name AS originalName, status,
           created_at AS createdAt, updated_at AS updatedAt
    FROM photos
    WHERE event_id = ? AND status IN (${placeholders})
    ORDER BY created_at DESC, id DESC
    LIMIT ? OFFSET ?
  `).all(eventId, ...statuses, limit, offset);
}

function updatePhotoStatus(eventId, photoId, status) {
  const result = database.prepare(`
    UPDATE photos SET status = ?, updated_at = CURRENT_TIMESTAMP
    WHERE event_id = ? AND id = ?
  `).run(status, eventId, photoId);
  return result.changes ? getPhoto(eventId, photoId) : null;
}

function countPhotos(eventId) {
  return database.prepare(`
    SELECT COUNT(*) AS count FROM photos WHERE event_id = ? AND status != 'deleted'
  `).get(eventId).count;
}

function addReaction(eventId, photoId, emoji) {
  database.prepare(`
    INSERT INTO reactions (event_id, photo_id, emoji) VALUES (?, ?, ?)
  `).run(eventId, photoId, emoji);
  return getReactionCounts(photoId);
}

function getReactionCounts(photoId) {
  const rows = database.prepare(`
    SELECT emoji, COUNT(*) AS count FROM reactions
    WHERE photo_id = ? GROUP BY emoji
  `).all(photoId);
  return Object.fromEntries(rows.map(row => [row.emoji, row.count]));
}

function getSlideshowSettings(eventId) {
  database.prepare(`INSERT OR IGNORE INTO slideshow_settings (event_id) VALUES (?)`).run(eventId);
  const row = database.prepare(`
    SELECT enabled, starts_at AS startsAt, ends_at AS endsAt,
           interval_seconds AS intervalSeconds, order_mode AS orderMode,
           show_qr AS showQr
    FROM slideshow_settings WHERE event_id = ?
  `).get(eventId);
  return { ...row, enabled: Boolean(row.enabled), showQr: Boolean(row.showQr) };
}

function updateSlideshowSettings(eventId, settings) {
  database.prepare(`
    INSERT INTO slideshow_settings (
      event_id, enabled, starts_at, ends_at, interval_seconds, order_mode, show_qr
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(event_id) DO UPDATE SET
      enabled = excluded.enabled,
      starts_at = excluded.starts_at,
      ends_at = excluded.ends_at,
      interval_seconds = excluded.interval_seconds,
      order_mode = excluded.order_mode,
      show_qr = excluded.show_qr,
      updated_at = CURRENT_TIMESTAMP
  `).run(
    eventId,
    settings.enabled ? 1 : 0,
    settings.startsAt || null,
    settings.endsAt || null,
    settings.intervalSeconds,
    settings.orderMode,
    settings.showQr ? 1 : 0
  );
  return getSlideshowSettings(eventId);
}

module.exports = {
  addReaction,
  countPhotos,
  createAdminToken,
  createEvent,
  createPhoto,
  ensureDefaultEvent,
  getEvent,
  getPhoto,
  getReactionCounts,
  getSlideshowSettings,
  listPhotos,
  registerExistingPhoto,
  updateEvent,
  updatePhotoStatus,
  updateSlideshowSettings,
  verifyAdminToken
};
