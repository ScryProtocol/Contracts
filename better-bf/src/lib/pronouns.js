// Resolves pronouns + role labels off the profile's partnerKind.
// 'girlfriend' (default, original behavior) → female-coded copy.
// 'boyfriend' → male-coded copy.
// 'neutral'   → they/them, no gendered "boyfriend/girlfriend" labels.
// Used across screens to keep "her/him/them", role labels, and the
// app's own brand line ("betterrr boyfriend/girlfriend/partner") consistent
// without duplicating components.

const FEM = {
  kind: 'girlfriend',
  partner: 'girlfriend',          // your partner is a ___
  partnerCap: 'Girlfriend',
  user: 'boyfriend',              // you are a ___ (app brand)
  userCap: 'Boyfriend',
  brand: 'boyfriend',
  subj: 'she', subjCap: 'She',
  obj: 'her',  objCap: 'Her',
  poss: 'her', possCap: 'Her',
  possessivePronoun: 'hers',
  reflexive: 'herself',
};

const MASC = {
  kind: 'boyfriend',
  partner: 'boyfriend',
  partnerCap: 'Boyfriend',
  user: 'girlfriend',
  userCap: 'Girlfriend',
  brand: 'girlfriend',
  subj: 'he', subjCap: 'He',
  obj: 'him', objCap: 'Him',
  poss: 'his', possCap: 'His',
  possessivePronoun: 'his',
  reflexive: 'himself',
};

const NEUTRAL = {
  kind: 'neutral',
  partner: 'partner',
  partnerCap: 'Partner',
  user: 'partner',
  userCap: 'Partner',
  brand: 'partner',
  subj: 'they', subjCap: 'They',
  obj: 'them',  objCap: 'Them',
  poss: 'their', possCap: 'Their',
  possessivePronoun: 'theirs',
  reflexive: 'themself',
};

export function pronouns(profile) {
  if (profile?.partnerKind === 'boyfriend') return MASC;
  if (profile?.partnerKind === 'neutral')   return NEUTRAL;
  return FEM;
}

export function partnerKindOf(profile) {
  const k = profile?.partnerKind;
  if (k === 'boyfriend' || k === 'neutral') return k;
  return 'girlfriend';
}
