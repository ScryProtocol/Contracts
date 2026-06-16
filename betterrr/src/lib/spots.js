// Build a Google Maps search URL for a spot. The AI can't reliably produce
// real URLs (it'd hallucinate), so we generate the search query from the
// spot name + neighborhood + city. Maps handles the rest — the user lands
// on either the venue card (for named places) or a list of matches (for
// archetypes).

export function spotMapsUrl(spot, city) {
  if (!spot || !spot.name) return null;
  const parts = [spot.name, spot.neighborhood, city].map(s => String(s || '').trim()).filter(Boolean);
  if (parts.length === 0) return null;
  const query = encodeURIComponent(parts.join(', '));
  return `https://www.google.com/maps/search/?api=1&query=${query}`;
}
