/** Empty URL is rejected before the request; the API applies the real normalize rules. */
export function validateSaveLinkUrl(url: string): string | undefined {
  if (url.trim() === "") {
    return "Укажи URL ссылки";
  }
  return undefined;
}
