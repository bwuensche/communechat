# Feature: Slash Commands Pack

**ID**: F032 | **Status**: ✅ Done | **Priority**: P2 | **Size**: S

## What

A collection of fun and useful slash commands that execute client-side for instant feedback. Commands include dice rolling, coin flipping, Magic 8-Ball, random picking, virtual hugs, public shoutouts, and countdown timers.

## Why

- Make Commune more engaging and fun for community members
- Provide quick utilities without server round-trips
- Enable social interactions (hugs, shoutouts) that build community
- Support tabletop gaming communities with dice rolling

## Acceptance Criteria

- [x] `/coinflip` - Flip a coin with heads or tails result
- [x] `/roll` - Roll dice with notation support (XdY+Z)
- [x] `/pick` - Randomly pick from comma or space-separated options
- [x] `/8ball` - Magic 8-Ball answers yes/no questions
- [x] `/hug` - Virtual hug with hearts visual effect
- [x] `/shoutout` - Public recognition for a user
- [x] `/countdown` - Start a countdown timer (max 1 hour)
- [x] All commands appear in slash command autocomplete
- [x] Invalid input shows helpful error messages
- [x] Commands execute instantly (client-side)

## Technical Approach

### Components Affected

| Component                               | Change | Details                                                           |
| --------------------------------------- | ------ | ----------------------------------------------------------------- |
| apps/web/src/lib                        | New    | slash-commands.ts utility functions                               |
| apps/web/src/lib                        | New    | slash-commands.test.ts unit tests                                 |
| apps/web/src/components/MessageComposer | Modify | BUILTIN_COMMANDS array, handleCommandSelect, handleCommandExecute |

### Command Definitions

```typescript
// Built-in commands added to BUILTIN_COMMANDS array
const BUILTIN_COMMANDS: PluginCommand[] = [
  {
    name: "coinflip",
    description: "Flip a coin - heads or tails",
    options: [],
  },
  {
    name: "roll",
    description: "Roll dice (e.g., 2d20+5)",
    options: [{ name: "dice", type: "string", required: false }],
  },
  {
    name: "pick",
    description: "Randomly pick from a list of options",
    options: [{ name: "options", type: "string", required: true }],
  },
  {
    name: "8ball",
    description: "Ask the Magic 8-Ball a question",
    options: [{ name: "question", type: "string", required: true }],
  },
  {
    name: "hug",
    description: "Send a virtual hug to someone with hearts",
    options: [{ name: "user", type: "user", required: true }],
  },
  {
    name: "shoutout",
    description: "Give someone public recognition",
    options: [
      { name: "user", type: "user", required: true },
      { name: "reason", type: "string", required: false },
    ],
  },
  {
    name: "countdown",
    description: "Start a countdown timer",
    options: [
      { name: "name", type: "string", required: true },
      { name: "duration", type: "number", required: true },
    ],
  },
];
```

### Utility Functions

```typescript
// apps/web/src/lib/slash-commands.ts

// Dice rolling with notation parser
rollDice(notation: string): DiceRollResult
formatDiceRoll(result: DiceRollResult, username: string): string

// Coin flip
flipCoin(): 'Heads' | 'Tails'
formatCoinFlip(result: string, username: string): string

// Magic 8-Ball (20 classic responses)
shake8Ball(): string
format8Ball(question: string, answer: string, username: string): string

// Random picker
pickRandom(optionsString: string): string
formatPick(choice: string, options: string, username: string): string

// Social commands
formatHug(sender: string, recipient: string): string
formatShoutout(sender: string, recipient: string, reason?: string): string

// Countdown
createCountdown(name: string, durationSeconds: number): CountdownState
formatCountdown(state: CountdownState, username: string): string
formatCountdownComplete(name: string): string
```

## Command Details

### `/roll` - Dice Notation

Supports standard dice notation:

- `dY` - Roll 1 die with Y sides (e.g., `d20`)
- `XdY` - Roll X dice with Y sides (e.g., `2d6`)
- `XdY+Z` - Roll with positive modifier (e.g., `3d6+5`)
- `XdY-Z` - Roll with negative modifier (e.g., `1d20-2`)

**Limits:**

- Dice count (X): 1-100
- Sides (Y): 2-1000
- Modifier (Z): -1000 to +1000

**Output Example:**

```
🎲 **@alice** rolled **2d20+5**
[14, 7] +5 = **26**
```

### `/8ball` - Magic 8-Ball

Returns one of 20 classic responses:

| Category      | Responses                                                                                                                                                                        |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Positive (10) | "It is certain", "Without a doubt", "Yes definitely", "You may rely on it", "Most likely", "Outlook good", "Yes", "Signs point to yes", "It is decidedly so", "As I see it, yes" |
| Neutral (5)   | "Reply hazy, try again", "Ask again later", "Better not tell you now", "Cannot predict now", "Concentrate and ask again"                                                         |
| Negative (5)  | "Don't count on it", "My reply is no", "My sources say no", "Outlook not so good", "Very doubtful"                                                                               |

### `/countdown` - Timer

- Maximum duration: 3600 seconds (1 hour)
- Posts initial message with time remaining
- Posts completion message when timer expires
- Uses emoji indicators: ⏳ (counting), ⏰ (complete)

### `/hug` - Virtual Hug

- Displays ASCII art hug animation
- Triggers hearts visual effect (F028) for the channel
- Multiple hug ASCII variations for variety

### `/pick` - Random Selection

Supports two input formats:

- Comma-separated: `apple, banana, cherry`
- Space-separated: `red blue green`

Prefers comma separation when both are present (allows multi-word options).

## Test Cases

| Scenario             | Given                   | When                | Then                              |
| -------------------- | ----------------------- | ------------------- | --------------------------------- |
| Roll d6              | User types `/roll`      | Submits with `d6`   | Shows 1-6 result                  |
| Roll 2d20+5          | User types `/roll`      | Submits `2d20+5`    | Shows 2 rolls + modifier          |
| Invalid dice         | User types `/roll`      | Submits `invalid`   | Shows error message               |
| Coin flip            | User types `/coinflip`  | Submits             | Shows Heads or Tails              |
| Pick random          | User types `/pick`      | Submits `a, b, c`   | Shows one choice                  |
| 8-Ball               | User types `/8ball`     | Asks question       | Shows classic response            |
| Hug                  | User types `/hug`       | Selects user        | Shows hug message + hearts effect |
| Shoutout with reason | User types `/shoutout`  | Fills user + reason | Shows formatted shoutout          |
| Countdown            | User types `/countdown` | Sets 60 seconds     | Shows timer, notifies on complete |
| Countdown too long   | User types `/countdown` | Sets 4000 seconds   | Shows error (max 3600)            |

## Files Created/Modified

**New Files:**

- `apps/web/src/lib/slash-commands.ts` - Command utility functions
- `apps/web/src/lib/slash-commands.test.ts` - Unit tests
- `docs/features/f032-slash-commands.md` - This documentation

**Modified Files:**

- `apps/web/src/components/MessageComposer/MessageComposer.tsx` - Added imports, BUILTIN_COMMANDS, handleCommandSelect, handleCommandExecute

## Implementation Notes

### Client-Side Execution

All commands execute entirely on the client without backend calls, providing instant feedback. Messages are sent through the existing WebSocket message system.

### Visual Effects Integration

The `/hug` command integrates with F028 Visual Effects system to trigger a hearts animation:

```typescript
if (command.name === "hug" && serverId) {
  triggerEffect("hearts", channelId, serverId);
}
```

### Countdown Timer

Countdown uses `setTimeout` to schedule the completion message:

```typescript
setTimeout(() => {
  sendMessage(channelId, formatCountdownComplete(name));
}, duration * 1000);
```

Note: If the user navigates away before completion, the timer may not fire. This is acceptable for a fun/casual feature.

### Error Handling

Invalid input displays error messages in the channel:

```typescript
catch (error) {
  sendMessage(channelId, `❌ Command error: ${error.message}`);
}
```

---

## Future Phase 2 Commands (Not Implemented)

| Command   | Description                 | Requirements                           |
| --------- | --------------------------- | -------------------------------------- |
| `/poll`   | Create polls with voting    | Database table, real-time vote updates |
| `/remind` | Set reminders               | Database table, scheduled job system   |
| `/quote`  | Save/retrieve quotes        | Database storage                       |
| `/giphy`  | Search and post GIFs        | Giphy API integration                  |
| `/rps`    | Rock Paper Scissors vs user | Challenge/response WebSocket flow      |
