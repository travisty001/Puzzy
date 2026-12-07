export const DEFAULT_IMAGES = [
  { id: 'coast', title: 'Amalfi Afterglow', description: 'Terracotta rooftops above a deep teal sea', src: './art/coast.webp' },
  { id: 'garden', title: 'The Glass Garden', description: 'Rain, tangled ferns, and a lantern-lit conservatory', src: './art/garden.webp' },
  { id: 'market', title: 'Lantern Market', description: 'A night market reflected in rain-soaked streets', src: './art/market.webp' },
];

const maxUploadBytes = 40 * 1024 * 1024;
const rasterTypes = /^image\/(jpeg|jpg|png|webp|avif|gif|bmp|x-ms-bmp)$/i;
const rasterExtensions = /\.(jpe?g|png|webp|avif|gif|bmp)$/i;

async function decodeImage(url) {
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } catch {
    throw new Error('This image could not be opened. Try a PNG, JPEG, or WebP image.');
  }
  return image;
}

function resample(source, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('This browser could not prepare the puzzle image.');

  context.fillStyle = '#eeeae2';
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, width, height);
  return canvas;
}

export async function loadPuzzleImage(source) {
  let localUrl;
  try {
    if (source instanceof Blob) {
      if (source.size > maxUploadBytes) throw new Error('Choose an image under 40 MB.');
      if (!rasterTypes.test(source.type) && (source.type || !rasterExtensions.test(source.name || ''))) {
        throw new Error('Choose a PNG, JPEG, WebP, AVIF, GIF, or BMP image.');
      }
      localUrl = URL.createObjectURL(source);
    }

    const image = await decodeImage(localUrl || (typeof source === 'string' ? source : source.src));
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height) throw new Error('The image has no usable pixels.');

    const longestEdge = Math.max(width, height);
    const targetScale = Math.min(3072 / longestEdge, Math.max(1, 2560 / longestEdge));
    let working = image;
    let currentScale = 1;
    while (currentScale * 2 < targetScale) {
      currentScale *= 2;
      working = resample(working, Math.round(width * currentScale), Math.round(height * currentScale));
    }
    return resample(working, Math.max(1, Math.round(width * targetScale)), Math.max(1, Math.round(height * targetScale)));
  } finally {
    if (localUrl) URL.revokeObjectURL(localUrl);
  }
}
