import { describe, expect, it } from 'vitest';
import { directorDownloadFilename } from '../download-name';

describe('directorDownloadFilename', () => {
  it('uses the overlay tag and headline in the downloaded filename', () => {
    expect(directorDownloadFilename('KABAR', 'Kucing Jalan Santai')).toBe('KABAR-Kucing-Jalan-Santai.mp4');
  });

  it('sanitizes path and reserved filename characters', () => {
    expect(directorDownloadFilename('Info/TV', 'A:B? C')).toBe('Info-TV-A-B-C.mp4');
  });

  it('falls back to the episode title when the overlay headline is empty', () => {
    expect(directorDownloadFilename('KABAR', '', 'Judul Episode')).toBe('KABAR-Judul-Episode.mp4');
  });

  it('uses a stable default when no usable overlay or episode title exists', () => {
    expect(directorDownloadFilename('', '', '')).toBe('anim-director.mp4');
  });
});
