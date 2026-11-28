/** Sharing files needs HTTPS; on the plain-HTTP dev server files download instead. */
export const canShareFiles = () => typeof navigator.canShare === 'function';

/**
 * Hands a file to the iPhone share sheet (Save to Files, AirDrop) when the
 * browser can share files, which needs HTTPS. Otherwise it downloads the file.
 * Returns false if the person closed the share sheet without saving.
 */
export async function saveFile(file: File): Promise<boolean> {
  if (canShareFiles() && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return false;
      throw error;
    }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}
