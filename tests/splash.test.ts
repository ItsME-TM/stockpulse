// Launch intro: the iPhone launch images exist at the exact sizes iOS asks for, load without a login, and the head
// script plays the intro once per app launch.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { appleStartupImages, SPLASH_DEVICES, splashImagePath } from '@/lib/splashDevices';
import { SPLASH_HEAD_SCRIPT, SPLASH_SEEN_KEY } from '@/lib/splash';
import { config } from '@/middleware';

const PUBLIC = path.resolve(__dirname, '..', 'public');

/** Width and height from a PNG's header (IHDR). */
function pngSize(file: string): [number, number] {
  const header = fs.readFileSync(file).subarray(0, 24);
  expect(header.subarray(1, 4).toString('ascii')).toBe('PNG');
  return [header.readUInt32BE(16), header.readUInt32BE(20)];
}

describe('iPhone launch images', () => {
  it('has one image per screen shape, at the exact pixel size', () => {
    expect(appleStartupImages).toHaveLength(SPLASH_DEVICES.length);
    for (const [width, height, ratio] of SPLASH_DEVICES) {
      const file = path.join(PUBLIC, splashImagePath(width, height, ratio));
      expect(fs.existsSync(file), file).toBe(true);
      expect(pngSize(file)).toEqual([width * ratio, height * ratio]);
    }
  });

  it('gives iOS a portrait media query per image, with no duplicates', () => {
    const queries = appleStartupImages.map((image) => image.media);
    expect(new Set(queries).size).toBe(queries.length);
    for (const query of queries) expect(query).toMatch(/^\(device-width: \d+px\) and \(device-height: \d+px\) and \(-webkit-device-pixel-ratio: [23]\) and \(orientation: portrait\)$/);
  });

  it('serves them without a login (the sign-in redirect skips /splash/)', () => {
    const matcher = new RegExp(`^${config.matcher[0]}$`);
    expect(matcher.test('/splash/launch-1179x2556.png')).toBe(false);
    expect(matcher.test('/portfolio')).toBe(true);
    expect(matcher.test('/')).toBe(true);
  });
});

describe('splash head script', () => {
  function run(stored: Record<string, string>) {
    const attributes: Record<string, string> = {};
    const sessionStorage = {
      getItem: (key: string) => stored[key] ?? null,
      setItem: (key: string, value: string) => {
        stored[key] = value;
      },
    };
    const document = { documentElement: { setAttribute: (name: string, value: string) => (attributes[name] = value) } };
    new Function('document', 'sessionStorage', SPLASH_HEAD_SCRIPT)(document, sessionStorage);
    return { attributes, stored };
  }

  it('plays on a fresh launch and remembers it for the session', () => {
    const { attributes, stored } = run({});
    expect(attributes['data-splash']).toBeUndefined();
    expect(stored[SPLASH_SEEN_KEY]).toBe('1');
  });

  it('is hidden at once on a reload in the same session', () => {
    expect(run({ [SPLASH_SEEN_KEY]: '1' }).attributes['data-splash']).toBe('off');
  });

  it('never breaks the page when storage is blocked', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => undefined,
    };
    expect(() => new Function('document', 'sessionStorage', SPLASH_HEAD_SCRIPT)({ documentElement: {} }, blocked)).not.toThrow();
  });
});
