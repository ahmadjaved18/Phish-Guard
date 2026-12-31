// QR codes: read one from a picture or the webcam, in the browser. Images never leave this page.
async function reader() {
  if (!window.jsQR) await import('../vendor/jsQR.js'); // sets window.jsQR
  return window.jsQR;
}

function decode(jsQR, source, width, height, max) {
  const k = Math.min(1, max / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * k));
  canvas.height = Math.max(1, Math.round(height * k));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; // transparent pictures would otherwise read as black
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return jsQR(data, canvas.width, canvas.height)?.data || null;
}

// Text stored in the QR code, or null when no code is found. Throws when the file is not a picture.
export async function readQrImage(blob) {
  const jsQR = await reader();
  const bitmap = await createImageBitmap(blob);
  try {
    for (const max of [1400, 700, 350]) {
      const text = decode(jsQR, bitmap, bitmap.width, bitmap.height, max);
      if (text) return text;
    }
    return null;
  } finally {
    bitmap.close();
  }
}

// Reads the webcam until a code is found. Returns a function that stops the camera.
export async function readQrCamera(video, onText) {
  const jsQR = await reader();
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
  let timer = null;
  const stop = () => {
    clearInterval(timer);
    stream.getTracks().forEach((t) => t.stop());
    if (video.srcObject === stream) video.srcObject = null; // a newer camera run may own the video by now
  };
  try {
    video.srcObject = stream;
    await video.play();
  } catch (err) {
    stop(); // the caller never gets `stop`, so switch the camera off here
    throw err;
  }
  timer = setInterval(() => {
    if (!video.videoWidth) return;
    const text = decode(jsQR, video, video.videoWidth, video.videoHeight, 800);
    if (text) {
      stop();
      onText(text);
    }
  }, 200);
  return stop;
}

// The link inside a QR code's text, or null when it holds something else (Wi-Fi details, plain text).
export function linkFromQr(text) {
  const t = text.trim();
  if (/^https?:\/\/\S+$/i.test(t)) return t;
  if (/^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/?#]\S*)?$/i.test(t)) return `http://${t}`;
  return null;
}
