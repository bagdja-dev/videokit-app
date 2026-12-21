function safeFilenamePart(value: string | undefined): string {
  return (value ?? '')
    .normalize('NFKC')
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '');
}

export function directorDownloadFilename(tag?: string, headline?: string, fallbackTitle?: string): string {
  const safeTag = safeFilenamePart(tag);
  const safeTitle = safeFilenamePart(headline) || safeFilenamePart(fallbackTitle);
  const name = [safeTag, safeTitle].filter(Boolean).join('-') || 'anim-director';
  return `${name}.mp4`;
}
