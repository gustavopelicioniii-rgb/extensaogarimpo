const MAX_INPUT = 32 * 1024 * 1024;
const OUTPUT_LIMIT = 2_000_000;

export async function compressThumbnail(file: File) {
  if (!/^image\/(jpeg|png|webp|avif|gif|bmp)$/.test(file.type) || file.size < 1 || file.size > MAX_INPUT) {
    throw new Error("Escolha uma imagem JPG, PNG, WebP, AVIF, GIF ou BMP de até 32 MB.");
  }
  const image = await createImageBitmap(file).catch(() => { throw new Error("Não consegui abrir essa imagem."); });
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Este navegador não suporta a compressão.");
    const initial = Math.min(1, 3840 / Math.max(image.width, image.height));
    for (const scale of [initial, initial * 0.8, initial * 0.6, initial * 0.45]) {
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.95, 0.88, 0.8, 0.7, 0.58, 0.45]) {
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
        if (blob && blob.size <= OUTPUT_LIMIT && (blob.size < file.size || file.size > OUTPUT_LIMIT)) {
          return { blob, width: canvas.width, height: canvas.height, extension: "jpg" };
        }
      }
      if (file.size <= OUTPUT_LIMIT && /image\/(jpeg|png)$/.test(file.type)) {
        return { blob: file, width: image.width, height: image.height, extension: file.type === "image/png" ? "png" : "jpg" };
      }
    }
    throw new Error("A imagem não coube no limite. Tente uma resolução menor.");
  } finally {
    image.close();
  }
}

