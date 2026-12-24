// Who may see what of another person (ADR-022, ADR-023). Every route that shows somebody's data to
// others takes its conditions from here and puts them into the statement that reads the data, so
// a right that ended a moment ago shows nothing. Never decide with a separate query beforehand.
//
// In all fragments ?1 is the viewer, `u` the users row of the other person and `f` the friendship.

// Categories a friend can read by now, and so the only ones that may be opened to friends.
export const FRIEND_CATEGORIES = ['profile', 'games', 'stats', 'battles', 'friends', 'achievements'];

// A person without a row has not opened the category.
export const opened = (category) => `EXISTS (SELECT 1 FROM user_privacy o
  WHERE o.user_id = u.id AND o.category = '${category}' AND o.level = 'friends')`;

// The triggers of migration 0007 end a friendship with a block. This holds without them, too.
const UNBLOCKED = `NOT EXISTS (SELECT 1 FROM user_blocks x WHERE x.blocker_id = ?1 AND x.blocked_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM user_blocks x WHERE x.blocker_id = u.id AND x.blocked_id = ?1)`;

// The person is a friend of the viewer now and, with a category, has opened it. The viewer's own
// status is a plain subquery, which SQLite runs once; it would repeat an EXISTS for every friend.
export const friendShows = (category) => `f.status = 'accepted' AND u.status = 'active'
  AND (SELECT v.status FROM users v WHERE v.id = ?1) = 'active'
  AND ${UNBLOCKED}${category ? ` AND ${opened(category)}` : ''}`;

// The two ways to get at `u` and `f`; both need friendShows() in WHERE.
export const EVERY_FRIEND = `(SELECT user_hi AS id, status, accepted_at FROM friendships WHERE user_lo = ?1
  UNION ALL SELECT user_lo, status, accepted_at FROM friendships WHERE user_hi = ?1) f JOIN users u ON u.id = f.id`;
// ?2 is the public id.
export const ONE_FRIEND = `users u JOIN friendships f ON u.public_id = ?2
  AND f.user_lo = min(?1, u.id) AND f.user_hi = max(?1, u.id)`;

// Others see the numbers and battles of the main account only, while it is linked. Its ready sums
// hang on the id of this very link, so sums of an earlier owner never match.
export const MAIN_GAME = 'game_accounts g ON g.user_id = u.id AND g.is_primary = 1';
export const READY_SUMS = 'LEFT JOIN game_ratings r ON r.game_id = g.id';

// Taking part in the rating of all players needs a name and statistics that are not closed. The same
// words decide about the consent and, later, about every single reading. `id` is the user.
export const statsOpen = (id) => `EXISTS (SELECT 1 FROM user_privacy o
  WHERE o.user_id = ${id} AND o.category = 'stats' AND o.level <> 'private')`;
export const hasName = (id) => `EXISTS (SELECT 1 FROM user_profiles n WHERE n.user_id = ${id} AND n.display_name IS NOT NULL)`;
// Those who take part now, with `p` for the profile and `g` for the main account; needs isMember in
// WHERE. It does not know the viewer: a block changes nothing in this table, or it would tell of the
// block. The partial index privacy_board needs exactly these two literals.
export const MEMBERS = `user_privacy b CROSS JOIN users u ON u.id = b.user_id
  JOIN user_profiles p ON p.user_id = u.id JOIN ${MAIN_GAME}`;
export const isMember = `b.category = 'leaderboard' AND b.level = 'public'
  AND u.status = 'active' AND p.display_name IS NOT NULL AND ${statsOpen('u.id')}`;

// Whether `u`, a friend of the viewer's friend, may appear in that friend's list: who shows the own
// list is seen in those of others, except by the viewer they blocked or who blocked them.
export const LISTED = `u.id <> ?1 AND u.status = 'active' AND ${opened('friends')} AND ${UNBLOCKED}
  AND EXISTS (SELECT 1 FROM user_social_settings s WHERE s.user_id = u.id AND s.discoverability <> 'hidden')`;
