import { db, uuid, type Photo } from './db'

// Gallery photos. Pictures are shrunk on the phone before saving: a full-size copy (longest side
// 1600 px, about 200-400 KB) and a small preview kept in the record itself, so the grid shows
// at once on every device and only an opened photo is downloaded.

const FULL_SIZE = 1600
const THUMB_SIZE = 480

async function decode(file: Blob): Promise<ImageBitmap> {
  try {
    // Turns phone photos the right way up (EXIF orientation).
    return await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new Error('This file is not a photo the browser can open.')
  }
}

function draw(img: ImageBitmap, max: number): HTMLCanvasElement {
  const scale = Math.min(1, max / Math.max(img.width, img.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.width * scale)
  canvas.height = Math.round(img.height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas
}

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not save the photo.'))), 'image/jpeg', quality),
  )
}

export interface NewPhoto {
  file: File
  description: string
}

/** Saves photos to the gallery (newest first). Returns how many were saved. */
export async function addPhotos(items: NewPhoto[], by?: string): Promise<number> {
  const now = Date.now()
  let n = 0
  for (const [k, item] of items.entries()) {
    const img = await decode(item.file)
    const full = draw(img, FULL_SIZE)
    const blob = await toJpeg(full, 0.82)
    const thumb = draw(img, THUMB_SIZE).toDataURL('image/jpeg', 0.7)
    img.close()
    const id = uuid()
    const photo: Photo = {
      id,
      // A few ms apart, so photos picked together keep their order.
      addedAt: new Date(now + k).toISOString(),
      takenAt: item.file.lastModified ? new Date(item.file.lastModified).toISOString() : undefined,
      description: item.description.trim() || undefined,
      thumb,
      width: full.width,
      height: full.height,
      by,
    }
    await db.transaction('rw', db.photos, db.photoFiles, async () => {
      await db.photos.add(photo)
      await db.photoFiles.put({ id, blob, uploaded: 0 })
    })
    n++
  }
  return n
}

export async function setPhotoDescription(id: string, description: string): Promise<void> {
  await db.photos.update(id, { description: description.trim() || undefined })
}

/** Removes a photo here; the next sync removes it from the cloud and the other devices. */
export async function removePhoto(id: string): Promise<void> {
  await db.transaction('rw', db.photos, db.photoFiles, async () => {
    await db.photos.delete(id)
    await db.photoFiles.delete(id)
  })
}

/** Sets the picture shown on a variety's batches. Small enough to live (and sync) in the record itself. */
export async function setVarietyPhoto(varietyId: string, file: Blob): Promise<void> {
  const img = await decode(file)
  const photo = draw(img, THUMB_SIZE).toDataURL('image/jpeg', 0.75)
  img.close()
  await db.varieties.update(varietyId, { photo })
}

export async function removeVarietyPhoto(varietyId: string): Promise<void> {
  await db.varieties.update(varietyId, { photo: undefined })
}

/** Newest first. */
export const galleryOrder = (a: Photo, b: Photo) => b.addedAt.localeCompare(a.addedAt)
