const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const axios = require('axios');
const fs = require('fs');
const vision = require('@google-cloud/vision');
const client = new vision.ImageAnnotatorClient();
const API_KEY = 'AIzaSyA1uNziVVewbNuq5C3217cmOx2LHmNFg-g';


const app = express();
const PORT = 3000;

// Enable CORS
app.use(cors());

// Create an 'uploads' folder if it doesn't exist
const uploadPath = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadPath)) {
  fs.mkdirSync(uploadPath);
}

// Setup multer for handling multipart/form-data
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadPath);
  },
  filename: function (req, file, cb) {
    const uniqueName = 'photo_' + Date.now() + path.extname(file.originalname);
    cb(null, uniqueName);
  }
});
const upload = multer({ storage: storage });

// POST route to receive the image
app.post('/upload', upload.single('image'), async (req, res) => {
  const imagePath = path.join(uploadPath, req.file.filename);

  const isSafe = await checkImageSafetyAPI(imagePath);
  if (!isSafe) {
    fs.unlinkSync(imagePath);
    return res.status(403).json({ status: 'rejected', reason: 'Inappropriate photo' });
  }

  res.json({ status: 'success', filename: req.file.filename });
});

app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

app.get('/images', (req, res) => {
  const limit = parseInt(req.query.limit) || 12;
  const offset = parseInt(req.query.offset) || 0;

  fs.readdir(uploadPath, (err, files) => {
    if (err) return res.status(500).json({ error: 'Could not list images.' });

    // Full paths with timestamps
    const fileStats = files
      .map(file => {
        const fullPath = path.join(uploadPath, file);
        const stats = fs.statSync(fullPath);
        return { file, mtime: stats.mtime };
      })
      .sort((a, b) => b.mtime - a.mtime); // Sort newest first

    // Slice only after sorting
    const paginated = fileStats.slice(offset, offset + limit);

    // Return URLs
    const urls = paginated.map(f =>
      `http://${req.hostname}:3000/uploads/${f.file}`
    );

    res.json(urls);
  });
});


async function checkImageSafetyAPI(imagePath) {
  const imageData = fs.readFileSync(imagePath, { encoding: 'base64' });

  const body = {
    requests: [
      {
        image: { content: imageData },
        features: [{ type: "SAFE_SEARCH_DETECTION" }]
      }
    ]
  };

  try {
    const response = await axios.post(
      `https://vision.googleapis.com/v1/images:annotate?key=${API_KEY}`,
      body,
      { headers: { "Content-Type": "application/json" } }
    );

    const safe = response.data.responses[0].safeSearchAnnotation;
    console.log("SafeSearch result:", safe);

    const { adult, violence } = safe;

    if (adult === 'LIKELY' || adult === 'VERY_LIKELY' ||
        violence === 'LIKELY' || violence === 'VERY_LIKELY') {
      return false; // Block image
    }

    return true; // Accept image

  } catch (err) {
    console.error("Vision API error:", err.message);
    return false;
  }
}


// Start the server
app.listen(PORT, () => {
  console.log(`🚀 Server is running on http://localhost:${PORT}`);
});
