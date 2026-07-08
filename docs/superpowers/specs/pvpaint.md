# PvPaint — PvP Drawing + Critics Design Spec

**Date:** 2026-07-08  
**Name:** PvPaint  
**Tagline:** Draw. Get rated by 3 critics. Highest wins. Climb two Elos.

## Goals
- Fun, addictive real-time PvP creative game.
- Two drawers compete on a shared prompt using high-quality drawing tools.
- Three (human-first) critics rate both entries 0-10.
- Winner decided by average score.
- Persistent, separate Elo for **Drawer** skill and **Critic** accuracy.
- Critics are incentivized to be accurate and calibrated ("mid rate when deserved") via the accuracy model.
- Playable quickly via matchmaking queues. Real-time.
- simple logins/passwords.
- No AI
## Core Gameplay Loop

1. **Home/Lobby**
   - Display current user's **Drawer Elo** and **Critic Elo**.
   - Big CTAs: "Queue as Drawer" | "Queue as Critic".
   - Mini live leaderboards (top 10 drawers + top 10 critics).
   - Recent match ticker or list.

2. **Matchmaking (real-time)**
   - Drawer queue: wait for 1 other → matched instantly when possible, close elo.
   - Critic queue: wait until needed.
   - On match found for drawers:
     - Server picks a prompt from curated list.
     - Both players assigned sides (A/B random or first joiner = A).
     - Transition to drawing phase.

3. **Drawing Phase (Blind PvP)**
   - Shared prompt prominently displayed.
   - Two players draw simultaneously.
   - Each sees **only their own canvas** live (high quality local drawing).
   - Opponent side shows "Opponent drawing..." + subtle activity indicator (strokes received count or pulsing). **No visual of opponent's strokes**.
   - 3:00 minute timer (countdown, warning at 30s).
   - "Submit Drawing" button. Can keep drawing until the other also submits.
   - When **both** have submitted → server broadcasts "reveal" + the two images to everyone connected to the match (drawers + any early critics).

4. **Rating Phase**
   - Both finished drawings shown side-by-side at good size.
   - Up to 3 critics are auto-matched from the critic queue.
   - Each critic independently rates **both** drawings with 0-10 sliders (or clicky numbers).
   - Optional 1-line comment per drawing.
   - Live status "2/3 critics have rated".
   - 60 second timer.
   - When all 3 have submitted ratings, or on timeout:
     - Server computes averages, winner (or tie), Elo changes.
     - Broadcasts full results + per-critic accuracy notes.

5. **Results Screen**
   - Big "DRAWER A WINS" / "TIE" header with scores (e.g. 7.3 vs 6.1).
   - Show both images again.
   - Elo delta for the two drawers.
   - For the three critics: their individual ratings, error vs consensus, Elo delta for critic ladder.
   - "Queue again" buttons (as drawer or critic).
   - Option to view in history.

   - If after ~120s in rating phase fewer than 3 real critics are assigned, use av.

## Prompts (Curated Starter List)
Varied, visual, fun, and easy to compare quality:

Server picks uniformly at random per match. recent prompt avoidance maybe voting / 3.

## Drawing Tools (High Quality, Modern)

Real-time aspects:
- Your drawing = 100% local and instant.
- Opponent activity indicator only (no pixels).

## Rating & Scoring

Critics see two labeled drawings (A / B or "Player 1" / "Player 2" not their names, until after).

For each critic:
- Slider or buttons 0–10 for Drawing A, in .5
- Slider or buttons 0–10 for Drawing B
- (Optional) short text note

After 3 ratings collected:

1. **Average scores**
   - `scoreA = mean(ratingsA)`
   - `scoreB = mean(ratingsB)`
   - Winner = higher (tie)

2. **Critic Accuracy (for Elo)**
   - For each critic, compute **mid**:
   - Prediction bonus: + if within 2 or same, - if not

3. **Drawer Elo**
make it dope
4. **Apply updates**
   - Only real human participants get Elo changes.
   - Store new values + match summary.

## UI/UX Polish Goals
- Cute + colorful (painty).
- Clear turn/phase awareness.
- Satisfying submit + reveal (nice transition, perhaps brief "judges assembling" animation).
- Elo changes feel impactful (animated number changes, "+23" flying).
- Accessible labels, focus rings, keyboard for rating sliders possible.
- Export buttons: "Save my drawing" (PNG) on results.

## If able
- Private room codes as opt-in (create with friends) no elo, with friends.
- Persistent full stroke history + "replay the match" animation.
- Profile pages, match history per user.
- Sound design (subtle brush sounds, ding on rating submit, fanfare).
- Anti-spam / rate limits per IP or simple.
- Anti-cheat

## Success Metrics (for later)
- Matches completed per day.
- Average rating variance (healthy spread, not all 10s).
- Critic Elo spread (shows differentiation).
- Retention: people play 3+ matches in a session.