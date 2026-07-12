// Every route answers one question here before touching state.
// Roles: foreman > artisan > visitor. The keeper is foreman everywhere.

const RANK = { visitor: 0, artisan: 1, foreman: 2 };

export function isKeeper(state, userId) {
  return !!state.users.get(userId)?.isKeeper;
}

export function roleIn(state, userId, workshopId) {
  if (!state.users.has(userId) || !state.workshops.has(workshopId)) return null;
  if (isKeeper(state, userId)) return 'foreman';
  return state.members.get(`${workshopId}:${userId}`)?.role ?? null;
}

function atLeast(state, userId, workshopId, rank) {
  const role = roleIn(state, userId, workshopId);
  return role !== null && RANK[role] >= RANK[rank];
}

export function can(state, userId, action, ctx = {}) {
  const workshopId = ctx.workshopId ?? ctx.slip?.workshopId;
  switch (action) {
    case 'view':
    case 'comment':
      return atLeast(state, userId, workshopId, 'visitor');
    case 'createSlip':
    case 'moveSlip':
    case 'fire':
    case 'whisper':
      return atLeast(state, userId, workshopId, 'artisan');
    case 'editSlip':
    case 'deleteSlip':
      return atLeast(state, userId, workshopId, 'foreman')
        || (ctx.slip?.authorId === userId && atLeast(state, userId, workshopId, 'artisan'));
    case 'cancelRun':
      return atLeast(state, userId, workshopId, 'foreman')
        || (ctx.slip?.runBy === userId && atLeast(state, userId, workshopId, 'artisan'));
    case 'manageLanes':
    case 'manageMembers':
    case 'manageWorkshop':
    case 'deleteWorkshop':
      return atLeast(state, userId, workshopId, 'foreman');
    default:
      return false;
  }
}
