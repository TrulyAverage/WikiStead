import sharp, { type Sharp } from 'sharp'
import { Problem } from './problem.ts'

export type ImageType = 'png' | 'jpeg' | 'gif' | 'webp' | 'avif'

export interface CleanImage {
  type: ImageType
  data: Buffer
  width: number
  height: number
  /** A smaller copy for pages, always WebP. */
  copy: { data: Buffer; width: number; height: number } | null
}

const MOST_PIXELS = 100_000_000
const MOST_FRAMES = 500
const LONGEST_SIDE = 4000
const PAGE_WIDTH = 1600
const SECONDS = 20
const AT_ONCE = 2
const MOST_WAITING = 20

// The images of a wiki are all different, so remembering them only costs memory.
sharp.cache(false)

/** Recognizes an image by its first bytes. The library reads many more formats, among them SVG. */
function typeOf(data: Buffer): ImageType | null {
  const start = data.toString('latin1', 0, 32)
  if (start.startsWith('\x89PNG\r\n\x1a\n')) return 'png'
  if (start.startsWith('\xff\xd8\xff')) return 'jpeg'
  if (/^GIF8[79]a/.test(start)) return 'gif'
  if (/^RIFF[^]{4}WEBP/.test(start)) return 'webp'
  if (/^[^]{4}ftypavi[fs]/.test(start) || /^[^]{4}ftypmif1[^]{4}.*avif/s.test(start)) return 'avif'
  return null
}

let running = 0
const waiting: (() => void)[] = []

/** Images need much memory, so only a few are worked on at a time. */
async function inTurn<Result>(work: () => Promise<Result>): Promise<Result> {
  if (running >= AT_ONCE) {
    if (waiting.length >= MOST_WAITING) throw new Problem('busy', 'Too many images are being uploaded right now. Try again in a moment.')
    await new Promise<void>((resolve) => waiting.push(resolve))
  } else running++
  try {
    return await work()
  } finally {
    const next = waiting.shift()
    if (next) next()
    else running--
  }
}

/** Turns an uploaded image into one that contains nothing except the picture. */
export async function cleanImage(data: Buffer): Promise<CleanImage> {
  const type = typeOf(data)
  if (!type) throw new Problem('not-an-image', 'This is not an image WikiStead can show. Use PNG, JPEG, GIF, WebP or AVIF.', { field: 'file' })
  return inTurn(async () => {
    try {
      return await clean(type, data)
    } catch (error) {
      if (error instanceof Problem) throw error
      throw new Problem('broken-image', 'This image is damaged and cannot be read. Save it again in an image program, then try once more.', { field: 'file' })
    }
  })
}

async function clean(type: ImageType, data: Buffer): Promise<CleanImage> {
  const read = (animated: boolean) => sharp(data, { animated, limitInputPixels: MOST_PIXELS, failOn: 'error' }).timeout({ seconds: SECONDS })
  // This reads only the header, so the size it claims does no harm yet.
  const { width, height, pageHeight, pages = 1 } = await sharp(data, { animated: type === 'gif' || type === 'webp', limitInputPixels: false }).metadata()
  if (width * (pageHeight ?? height) * pages > MOST_PIXELS || pages > MOST_FRAMES) {
    throw new Problem('image-too-large', `This image is too large. It can have up to ${MOST_PIXELS / 1_000_000} million pixels and ${MOST_FRAMES} frames.`, { field: 'file' })
  }
  const animated = pages > 1
  const upright = animated ? read(true) : read(false).autoOrient()
  const image = upright.toColourspace('srgb').resize({ width: LONGEST_SIDE, height: LONGEST_SIDE, fit: 'inside', withoutEnlargement: true })
  const result = await encode(image, type).toBuffer({ resolveWithObject: true })
  const size = { width: result.info.width, height: animated ? (result.info.pageHeight ?? Math.round(result.info.height / pages)) : result.info.height }
  if (animated || size.width <= PAGE_WIDTH) return { type, data: result.data, ...size, copy: null }
  const copy = await sharp(result.data, { limitInputPixels: MOST_PIXELS }).timeout({ seconds: SECONDS })
    .resize({ width: PAGE_WIDTH }).webp({ quality: 82, effort: 2 }).toBuffer({ resolveWithObject: true })
  return { type, data: result.data, ...size, copy: { data: copy.data, width: copy.info.width, height: copy.info.height } }
}

function encode(image: Sharp, type: ImageType): Sharp {
  switch (type) {
    case 'png': return image.png()
    case 'jpeg': return image.jpeg({ quality: 90 })
    case 'gif': return image.gif({ effort: 3 })
    case 'webp': return image.webp({ quality: 90, effort: 2 })
    // The default effort takes close to a minute for a photo.
    case 'avif': return image.avif({ quality: 60, effort: 0 })
  }
}
