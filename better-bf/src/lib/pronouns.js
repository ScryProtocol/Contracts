// Resolves pronouns + role labels off the profile's partnerKind.
// 'girlfriend' (default, original behavior) → female-coded copy.
// 'boyfriend' → male-coded copy.
// Used across screens to keep "her/him", "girlfriend/boyfriend", and the
// app's own brand line ("betterrr boyfriend/girlfriend") consistent without
// duplicating components.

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

export function pronouns(profile) {
  return profile?.partnerKind === 'boyfriend' ? MASC : FEM;
}

export function partnerKindOf(profile) {
  return profile?.partnerKind === 'boyfriend' ? 'boyfriend' : 'girlfriend';
}
