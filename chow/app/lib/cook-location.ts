import type { GroupState, Venue } from "./types";

/** A household's explicit choice, or its first own location for older groups. */
export function getCookLocation(group: GroupState, userId?: string): Venue | undefined {
  const member = group.members.find(m => m.userId === userId);
  if (!member || member.cookVenueId === null) return undefined;
  return group.venues.find(v => v.id === member.cookVenueId)
    ?? group.venues.find(v => v.by === member.userId);
}
