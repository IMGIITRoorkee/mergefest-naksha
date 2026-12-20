/**
 * Draws with the full background, or with the plain one if that fails.
 * `draw` decides when it has failed: a slow background is waited for, a missing one isn't.
 * `beforePlain` runs before the plain one is drawn, to say so on the page.
 */
export async function drawWithFallback<Style, Drawing>(
  draw: (style: Style) => Promise<Drawing>,
  full: Style,
  plain: Style,
  beforePlain: () => void,
): Promise<Drawing> {
  try {
    return await draw(full);
  } catch (error) {
    console.warn("Printing without the background map, as it couldn't load.", error);
  }
  beforePlain();
  return draw(plain);
}
