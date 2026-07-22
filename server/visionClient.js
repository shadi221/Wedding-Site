const vision = require('@google-cloud/vision');
const client = new vision.ImageAnnotatorClient({
  credentials: {
    private_key: process.env.GOOGLE_PRIVATE_KEY,
    client_email: process.env.GOOGLE_CLIENT_EMAIL
  }
});

