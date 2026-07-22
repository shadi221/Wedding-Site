const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const axios = require('axios');
const fs = require('fs');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { ZipArchive } = require('archiver');
const {
  addReaction,
  countPhotos,
  createPhoto,
  ensureDefaultEvent,
  getEvent: getStoredEvent,
  getPhoto,
  getReactionCounts,
  getSlideshowSettings,
  listPhotos,
  registerExistingPhoto,
  updateEvent,
  updatePhotoStatus,
  updateSlideshowSettings,
  verifyAdminToken
} = require('./eventStore');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const API_KEY = process.env.GOOGLE_VISION_API_KEY;
const uploadRoot = path.join(__dirname, 'uploads');

const initialAdminToken = ensureDefaultEvent();
if (initialAdminToken) {
  console.warn(`Default event admin link: /admin/event/hend-mahmoud?token=${initialAdminToken}`);
  console.warn('Save this link now. The token is stored as a one-way hash.');
}

registerOriginalPhotos();

app.use(cors());
app.use(express.json());

function getEvent(req, res, next) {
  const event = getStoredEvent(req.params.eventId);
  if (!event) {
    return res.status(404).json({ error: 'Event not found.' });
  }

  req.event = event;
  req.eventUploadPath = path.join(uploadRoot, event.id);
  fs.mkdirSync(req.eventUploadPath, { recursive: true });
  next();
}

function requireAdminEvent(req, res, next) {
  const authorization = req.get('authorization') || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  const event = getStoredEvent(req.params.eventId);

  if (!event) return res.status(404).json({ error: 'Event not found.' });
  if (!verifyAdminToken(event.id, token)) {
    return res.status(401).json({ error: 'Invalid or missing admin access.' });
  }

  req.event = event;
  req.eventUploadPath = path.join(uploadRoot, event.id);
  fs.mkdirSync(req.eventUploadPath, { recursive: true });
  next();
}

function resolvePhotoPath(storageKey) {
  const resolved = path.resolve(uploadRoot, storageKey);
  const relative = path.relative(uploadRoot, resolved);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
  return resolved;
}

function registerOriginalPhotos() {
  if (!getStoredEvent('hend-mahmoud')) return;

  const locations = [
    { directory: uploadRoot, prefix: '' },
    { directory: path.join(uploadRoot, 'hend-mahmoud'), prefix: 'hend-mahmoud/' }
  ];

  for (const location of locations) {
    if (!fs.existsSync(location.directory)) continue;
    for (const entry of fs.readdirSync(location.directory, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const storageKey = `${location.prefix}${entry.name}`;
      const stats = fs.statSync(path.join(location.directory, entry.name));
      const stableId = `legacy_${crypto.createHash('sha256').update(storageKey).digest('hex').slice(0, 24)}`;
      registerExistingPhoto({
        id: stableId,
        eventId: 'hend-mahmoud',
        storageKey,
        originalName: entry.name,
        createdAt: stats.mtime.toISOString()
      });
    }
  }
}

const storage = multer.diskStorage({
  destination(req, file, cb) {
    cb(null, req.eventUploadPath);
  },
  filename(req, file, cb) {
    const safeExtension = path.extname(file.originalname).toLowerCase();
    cb(null, `photo_${Date.now()}_${Math.round(Math.random() * 1e9)}${safeExtension}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter(req, file, cb) {
    cb(null, file.mimetype.startsWith('image/'));
  }
});

const backgroundUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter(req, file, cb) {
    cb(null, ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype));
  }
});

app.get('/api/events/:eventId', getEvent, (req, res) => {
  res.json(req.event);
});

app.get('/api/events/:eventId/qr', getEvent, async (req, res, next) => {
  const configuredBase = process.env.PUBLIC_APP_URL?.replace(/\/$/, '');
  const requestBase = `${req.protocol}://${req.get('host')}`;
  const guestUrl = `${configuredBase || requestBase}/event/${encodeURIComponent(req.event.id)}`;

  try {
    const image = await QRCode.toBuffer(guestUrl, {
      type: 'png',
      width: 720,
      margin: 2,
      color: { dark: req.event.accentColor, light: '#FFFFFFFF' }
    });
    res.type('png').set('Cache-Control', 'public, max-age=300').send(image);
  } catch (error) {
    next(error);
  }
});

app.get('/api/events/:eventId/slideshow', getEvent, (req, res) => {
  res.json(getSlideshowSettings(req.event.id));
});

app.get('/api/events/:eventId/background/:fileName', getEvent, (req, res) => {
  if (!/^background_\d+\.(?:jpg|png|webp)$/.test(req.params.fileName)) {
    return res.status(404).json({ error: 'Background not found.' });
  }
  const expectedUrl = `/api/events/${encodeURIComponent(req.event.id)}/background/${encodeURIComponent(req.params.fileName)}`;
  if (req.event.backgroundImageUrl !== expectedUrl) {
    return res.status(404).json({ error: 'Background not found.' });
  }
  const filePath = path.join(uploadRoot, req.event.id, 'theme', req.params.fileName);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Background not found.' });
  res.sendFile(filePath);
});

app.get('/api/admin/events/:eventId', requireAdminEvent, (req, res) => {
  res.json({
    ...req.event,
    photoCount: countPhotos(req.event.id),
    slideshow: getSlideshowSettings(req.event.id)
  });
});

app.patch('/api/admin/events/:eventId', requireAdminEvent, (req, res) => {
  const changes = {
    coupleNames: String(req.body.coupleNames || '').trim(),
    welcomeMessage: String(req.body.welcomeMessage || '').trim(),
    backgroundImageUrl: String(req.body.backgroundImageUrl || '').trim(),
    accentColor: String(req.body.accentColor || '').trim()
  };

  if (!changes.coupleNames || !changes.welcomeMessage || !changes.backgroundImageUrl) {
    return res.status(400).json({ error: 'Names, welcome message, and background are required.' });
  }
  if (!/^#[0-9a-fA-F]{6}$/.test(changes.accentColor)) {
    return res.status(400).json({ error: 'Accent color must be a six-digit hex color.' });
  }

  const event = updateEvent(req.event.id, changes);
  res.json({
    ...event,
    photoCount: countPhotos(event.id),
    slideshow: getSlideshowSettings(event.id)
  });
});

app.patch('/api/admin/events/:eventId/slideshow', requireAdminEvent, (req, res) => {
  const intervalSeconds = Number(req.body.intervalSeconds);
  const orderMode = String(req.body.orderMode || '');
  if (!Number.isInteger(intervalSeconds) || intervalSeconds < 3 || intervalSeconds > 60) {
    return res.status(400).json({ error: 'Slide duration must be between 3 and 60 seconds.' });
  }
  if (!['newest', 'random', 'most-reacted'].includes(orderMode)) {
    return res.status(400).json({ error: 'Invalid slideshow order.' });
  }

  const settings = updateSlideshowSettings(req.event.id, {
    enabled: Boolean(req.body.enabled),
    startsAt: req.body.startsAt ? String(req.body.startsAt) : null,
    endsAt: req.body.endsAt ? String(req.body.endsAt) : null,
    intervalSeconds,
    orderMode,
    showQr: Boolean(req.body.showQr)
  });
  res.json(settings);
});

app.post('/api/admin/events/:eventId/background', requireAdminEvent, backgroundUpload.single('background'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'A JPEG, PNG, or WebP image is required.' });
  const extensions = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
  const fileName = `background_${Date.now()}${extensions[req.file.mimetype]}`;
  const themeDirectory = path.join(req.eventUploadPath, 'theme');
  fs.mkdirSync(themeDirectory, { recursive: true });
  fs.writeFileSync(path.join(themeDirectory, fileName), req.file.buffer);

  const event = updateEvent(req.event.id, {
    ...req.event,
    backgroundImageUrl: `/api/events/${encodeURIComponent(req.event.id)}/background/${encodeURIComponent(fileName)}`
  });
  res.status(201).json({
    ...event,
    photoCount: countPhotos(event.id),
    slideshow: getSlideshowSettings(event.id)
  });
});

app.get('/api/admin/events/:eventId/photos.zip', requireAdminEvent, (req, res, next) => {
  const photos = listPhotos(req.event.id, { statuses: ['approved', 'hidden'], limit: 10000 });
  const safeEventName = req.event.id.replace(/[^a-z0-9-]/g, '');
  res.attachment(`${safeEventName}-photos.zip`);

  const archive = new ZipArchive({ zlib: { level: 6 } });
  archive.on('error', next);
  archive.pipe(res);
  photos.forEach((photo, index) => {
    const filePath = resolvePhotoPath(photo.storageKey);
    if (!filePath || !fs.existsSync(filePath)) return;
    const extension = path.extname(photo.originalName) || path.extname(photo.storageKey);
    const baseName = path.basename(photo.originalName, path.extname(photo.originalName)).replace(/[^a-zA-Z0-9 _-]/g, '') || 'photo';
    archive.file(filePath, { name: `${String(index + 1).padStart(4, '0')}-${baseName}${extension}` });
  });
  void archive.finalize();
});

app.get('/api/admin/events/:eventId/photos', requireAdminEvent, (req, res) => {
  const photos = listPhotos(req.event.id, {
    statuses: ['processing', 'approved', 'flagged', 'hidden', 'deleted'],
    limit: 500
  }).map(photo => ({
    ...photo,
    url: `/api/admin/events/${encodeURIComponent(req.event.id)}/photos/${encodeURIComponent(photo.id)}/file`
  }));
  res.json(photos);
});

app.get('/api/admin/events/:eventId/photos/:photoId/file', requireAdminEvent, (req, res) => {
  const photo = getPhoto(req.event.id, req.params.photoId);
  const filePath = photo && resolvePhotoPath(photo.storageKey);
  if (!photo || !filePath || !fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Photo not found.' });
  }
  res.sendFile(filePath);
});

app.patch('/api/admin/events/:eventId/photos/:photoId', requireAdminEvent, (req, res) => {
  const allowedStatuses = ['approved', 'flagged', 'hidden', 'deleted'];
  const status = String(req.body.status || '');
  if (!allowedStatuses.includes(status)) {
    return res.status(400).json({ error: 'Invalid photo status.' });
  }

  const photo = updatePhotoStatus(req.event.id, req.params.photoId, status);
  if (!photo) return res.status(404).json({ error: 'Photo not found.' });
  res.json(photo);
});

app.post('/api/events/:eventId/photos/:photoId/reactions', getEvent, (req, res) => {
  const allowedEmojis = ['❤️', '😂', '😍', '🎉'];
  const emoji = String(req.body.emoji || '');
  const photo = getPhoto(req.event.id, req.params.photoId);
  if (!photo || photo.status !== 'approved') {
    return res.status(404).json({ error: 'Photo not found.' });
  }
  if (!allowedEmojis.includes(emoji)) {
    return res.status(400).json({ error: 'Unsupported reaction.' });
  }
  res.status(201).json({ reactions: addReaction(req.event.id, photo.id, emoji) });
});

app.post('/api/events/:eventId/photos', getEvent, upload.single('image'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ status: 'error', reason: 'An image is required.' });
  }

  const imagePath = path.join(req.eventUploadPath, req.file.filename);
  const photoId = crypto.randomUUID();
  const photo = createPhoto({
    id: photoId,
    eventId: req.event.id,
    storageKey: `${req.event.id}/${req.file.filename}`,
    originalName: req.file.originalname,
    status: 'processing'
  });
  const isSafe = await checkImageSafetyAPI(imagePath);

  if (!isSafe) {
    updatePhotoStatus(req.event.id, photo.id, 'flagged');
    return res.status(202).json({
      status: 'flagged',
      reason: 'Photo received and sent for private review.'
    });
  }

  updatePhotoStatus(req.event.id, photo.id, 'approved');
  res.status(201).json({ status: 'success', photoId: photo.id });
});

app.get('/api/events/:eventId/photos', getEvent, (req, res) => {
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 12, 1), 50);
  const offset = Math.max(Number.parseInt(req.query.offset, 10) || 0, 0);

  const photos = listPhotos(req.event.id, { statuses: ['approved'], limit, offset });
  res.json(photos.map(photo => ({
    id: photo.id,
    url: `/api/events/${encodeURIComponent(req.event.id)}/photos/${encodeURIComponent(photo.id)}/file`,
    createdAt: photo.createdAt,
    reactions: getReactionCounts(photo.id)
  })));
});

app.get('/api/events/:eventId/photos/:photoId/file', getEvent, (req, res) => {
  const photo = getPhoto(req.event.id, req.params.photoId);
  if (!photo || photo.status !== 'approved') {
    return res.status(404).json({ error: 'Photo not found.' });
  }

  const filePath = resolvePhotoPath(photo.storageKey);
  if (!filePath || !fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Photo not found.' });
  }
  res.sendFile(filePath);
});

app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    return res.status(400).json({ status: 'error', reason: error.message });
  }
  next(error);
});

async function checkImageSafetyAPI(imagePath) {
  if (!API_KEY) {
    console.error('GOOGLE_VISION_API_KEY is not configured.');
    return false;
  }

  const imageData = fs.readFileSync(imagePath, { encoding: 'base64' });
  const body = {
    requests: [{
      image: { content: imageData },
      features: [{ type: 'SAFE_SEARCH_DETECTION' }]
    }]
  };

  try {
    const response = await axios.post(
      `https://vision.googleapis.com/v1/images:annotate?key=${API_KEY}`,
      body,
      { headers: { 'Content-Type': 'application/json' } }
    );
    const safe = response.data.responses[0].safeSearchAnnotation;
    const blocked = ['LIKELY', 'VERY_LIKELY'];
    return !blocked.includes(safe.adult) && !blocked.includes(safe.violence);
  } catch (error) {
    console.error('Vision API error:', error.message);
    return false;
  }
}

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Wedding photo server listening on http://localhost:${PORT}`);
  });
}

module.exports = app;
