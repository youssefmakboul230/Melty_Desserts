/**
 * Makes a large payment screenshot smaller before it is sent: quicker on a phone connection, and the free storage (1 GB in all) lasts
 * many times longer. The text stays readable (up to 2000 px). Small files, and anything the browser cannot open, go as they are.
 */
const ENOUGH = 700 * 1024;
const MAX_SIDE = 2000;

export async function shrinkPhoto(file: File): Promise<File> {
  if (file.size <= ENOUGH || !/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  try {
    const photo = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_SIDE / Math.max(photo.width, photo.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(photo.width * scale); canvas.height = Math.round(photo.height * scale);
    const g = canvas.getContext("2d");
    if (!g) return file;
    g.fillStyle = "#fff"; g.fillRect(0, 0, canvas.width, canvas.height);        // JPEG has no transparency
    g.drawImage(photo, 0, 0, canvas.width, canvas.height);
    photo.close();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.88));
    return blob && blob.size < file.size ? new File([blob], "transfer.jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}
