import type { PublishImage } from "@get-on/publisher";

// Keep optional image work bounded even on media-heavy websites. Originals
// remain available for sharing, unsupported formats and full-size displays.
export async function addResponsiveImages(images: PublishImage[]) {
  const candidates = images.filter(
    (img) =>
      (img.width ?? 0) > 600 &&
      /^image\/(png|jpeg|webp)$/.test(img.contentType ?? ""),
  );
  if (!candidates.length) return;
  const sharp = await import("sharp").then((m) => m.default).catch(() => null);
  if (!sharp) return;
  const deadline = Date.now() + 4000;
  const resize = async () => {
    while (Date.now() < deadline) {
      const image = candidates.shift();
      if (!image) break;
      try {
        const original = sharp(image.bytes, { limitInputPixels: 32_000_000 });
        const info = await original.metadata();
        if (
          (info.pages ?? 1) > 1 ||
          info.width !== image.width ||
          (info.orientation ?? 1) !== 1
        )
          continue;
        for (const width of [480, 960]) {
          if (info.width <= width || Date.now() >= deadline) break;
          const bytes = await original
            .clone()
            .resize({ width, withoutEnlargement: true })
            .webp({ quality: 80 })
            .toBuffer();
          if (bytes.length < image.bytes.length)
            (image.variants ??= []).push({ width, bytes });
        }
      } catch {
        /* Keep the original. */
      }
    }
  };
  await Promise.all([resize(), resize()]);
}
