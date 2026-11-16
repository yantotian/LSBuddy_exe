export const DEFAULT_IMAGE_MAX_DIMENSION = 1600;

export function isImageFile(file: File): boolean {
  return file.type.startsWith('image/');
}

export async function getImageDimensions(file: File): Promise<{ width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  try {
    return { width: bitmap.width, height: bitmap.height };
  } finally {
    bitmap.close();
  }
}

export async function resizeImageFile(
  file: File,
  maxDimension: number = DEFAULT_IMAGE_MAX_DIMENSION,
  quality: number = 0.85
): Promise<File> {
  if (!isImageFile(file)) {
    return file;
  }

  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) {
      return file;
    }
    context.drawImage(bitmap, 0, 0, width, height);

    const outputType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, outputType, outputType === 'image/png' ? undefined : quality);
    });
    if (!blob) {
      return file;
    }

    const baseName = file.name.replace(/\.[^/.]+$/, '');
    const extension = outputType === 'image/png' ? 'png' : 'jpg';
    return new File([blob], `${baseName}.${extension}`, { type: outputType });
  } finally {
    bitmap.close();
  }
}
