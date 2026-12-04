/**
 * The ground around the hero is one field, not a chain of rooms: the area past
 * a walk seam is laid out while it is still ahead of him, and lifted again once
 * he has walked well past it. These two distances are the whole policy behind
 * that window, kept on their own so the engine's streaming can be reasoned
 * about (and tested) without a canvas.
 */

/** How near a seam the ground past it has its contents laid out ahead of the hero. */
export const CAMPAIGN_STREAM_CONTENT_DISTANCE = 2400;

/** How far past a streamed area the hero may walk before its contents are lifted. */
export const CAMPAIGN_STREAM_UNLOAD_DISTANCE = 3800;

export type CampaignStreamAction = "load" | "keep" | "unload";

/**
 * What the engine should do with one streamed area this frame. A ground already
 * laid out is kept across the whole band between the two distances, so walking
 * back and forth over the content line does not tear the far map's contents
 * down and rebuild them; only walking clear past the unload line lifts them.
 */
export function campaignAreaStreamAction(
  distance: number | null,
  loaded: boolean,
): CampaignStreamAction {
  if (distance === null || !Number.isFinite(distance)
    || distance > CAMPAIGN_STREAM_UNLOAD_DISTANCE) {
    // Ground that cannot be measured, or that the hero has left behind, is
    // never laid out ahead; it is only lifted if something was laid out.
    return loaded ? "unload" : "keep";
  }
  if (!loaded && distance <= CAMPAIGN_STREAM_CONTENT_DISTANCE) return "load";
  return "keep";
}
