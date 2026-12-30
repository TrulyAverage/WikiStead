import sharp from 'sharp'
import { describe, expect, test } from 'vitest'
import { cleanImage } from '../src/images.ts'
import { problem } from './setup.ts'

const blank = (width: number, height: number, background = '#1a7f8e') => sharp({ create: { width, height, channels: 3, background } })
const animation = async (frames: number) => sharp(await Promise.all(Array.from({ length: frames }, (_, index) =>
  blank(40, 30, `rgb(${index * 20 % 256}, 80, 90)`).png().toBuffer())), { join: { animated: true } })

/** A PNG file that says it is enormous. */
async function claiming(width: number, height: number): Promise<Buffer> {
  const file = await blank(10, 10).png().toBuffer()
  const header = Buffer.alloc(17)
  header.write('IHDR')
  header.writeUInt32BE(width, 4)
  header.writeUInt32BE(height, 8)
  file.copy(header, 12, 24, 29)
  header.copy(file, 12)
  const { crc32 } = await import('node:zlib')
  file.writeUInt32BE(crc32(header), 29)
  return file
}

describe('cleaning images', () => {
  test('turns photos upright and removes what they say about their maker', async () => {
    const photo = await blank(300, 200).withExif({ IFD0: { Artist: 'Ruth Calder' }, IFD3: { GPSLatitude: '60/1 9/1 0/1' } }).withMetadata({ orientation: 6 }).jpeg().toBuffer()
    expect(photo.includes('Ruth Calder')).toBe(true)
    const image = await cleanImage(photo)
    expect(image).toMatchObject({ type: 'jpeg', width: 200, height: 300, copy: null })
    const metadata = await sharp(image.data).metadata()
    expect(metadata).toMatchObject({ width: 200, height: 300, format: 'jpeg' })
    expect([metadata.exif, metadata.xmp, metadata.orientation]).toEqual([undefined, undefined, undefined])
    expect(image.data.includes('Ruth')).toBe(false)
  })

  test('accepts the five formats and nothing else', async () => {
    for (const format of ['png', 'jpeg', 'gif', 'webp', 'avif'] as const) {
      expect(await cleanImage(await blank(20, 10).toFormat(format).toBuffer()), format).toMatchObject({ type: format, width: 20, height: 10 })
    }
    const wrong = {
      svg: '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><script>alert(1)</script></svg>', html: '<!doctype html><script>alert(1)</script>', empty: '', short: '\x89PNG', pdf: '%PDF-1.7',
    }
    for (const [name, data] of Object.entries(wrong)) await expect(cleanImage(Buffer.from(data, 'latin1')), name).rejects.toEqual(problem('not-an-image', { field: 'file' }))
    await expect(cleanImage(await blank(20, 10).tiff().toBuffer())).rejects.toEqual(problem('not-an-image'))
    const png = await blank(200, 200).png().toBuffer()
    await expect(cleanImage(Buffer.concat([png.subarray(0, 40), Buffer.from('nonsense')]))).rejects.toEqual(problem('broken-image'))
  })

  test('drops anything hidden behind the image', async () => {
    const image = await cleanImage(Buffer.concat([await blank(20, 10).png().toBuffer(), Buffer.from('PK\x03\x04 secret archive')]))
    expect(image.data.includes('secret archive')).toBe(false)
  })

  test('keeps the frames of animations', async () => {
    for (const format of ['gif', 'webp'] as const) {
      const image = await cleanImage(await (await animation(4)).toFormat(format).toBuffer())
      expect(image).toMatchObject({ type: format, width: 40, height: 30, copy: null })
      expect((await sharp(image.data, { animated: true }).metadata()).pages).toBe(4)
    }
    await expect(cleanImage(await (await animation(501)).gif().toBuffer())).rejects.toEqual(problem('image-too-large'))
  })

  test('refuses enormous images without unpacking them', async () => {
    const start = performance.now()
    await expect(cleanImage(await claiming(60_000, 60_000))).rejects.toEqual(problem('image-too-large'))
    expect(performance.now() - start).toBeLessThan(1000)
  })

  test('makes large images smaller and adds a copy for pages', async () => {
    const image = await cleanImage(await blank(5000, 2500).jpeg().toBuffer())
    expect(image).toMatchObject({ width: 4000, height: 2000, copy: { width: 1600, height: 800 } })
    expect(await sharp(image.copy!.data).metadata()).toMatchObject({ format: 'webp', width: 1600 })
  })
})
