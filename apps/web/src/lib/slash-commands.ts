// Slash command utilities (F032)

// Dice roll limits
const DICE_COUNT_MIN = 1;
const DICE_COUNT_MAX = 100;
const DICE_SIDES_MIN = 2;
const DICE_SIDES_MAX = 1000;
const MODIFIER_MIN = -1000;
const MODIFIER_MAX = 1000;

// Countdown limits
const COUNTDOWN_MAX_SECONDS = 3600; // 1 hour

/**
 * Result from rolling dice
 */
export interface DiceRollResult {
  notation: string;
  rolls: number[];
  modifier: number;
  total: number;
}

/**
 * Parse and roll dice notation (XdY+Z or XdY-Z)
 * Supports: d6, 1d6, 2d20, 3d6+5, 1d100-10
 *
 * Limits:
 * - X (dice count): 1-100
 * - Y (sides): 2-1000
 * - Z (modifier): -1000 to +1000
 */
export function rollDice(notation: string): DiceRollResult {
  // Parse notation: XdY, XdY+Z, XdY-Z, or dY (shorthand for 1dY)
  // Dice notation is short and bounded
  const match = notation
    .toLowerCase()
    .trim()
    // eslint-disable-next-line security/detect-unsafe-regex
    .match(/^(\d*)d(\d+)([+-]\d+)?$/);

  if (!match) {
    throw new Error(
      `Invalid dice notation: ${notation}. Use format like 2d6 or 1d20+5`,
    );
  }

  const diceCount = match[1] ? parseInt(match[1], 10) : 1;
  const sides = parseInt(match[2]!, 10);
  const modifier = match[3] ? parseInt(match[3], 10) : 0;

  // Validate limits
  if (diceCount < DICE_COUNT_MIN || diceCount > DICE_COUNT_MAX) {
    throw new Error(
      `Dice count must be between ${DICE_COUNT_MIN} and ${DICE_COUNT_MAX}`,
    );
  }
  if (sides < DICE_SIDES_MIN || sides > DICE_SIDES_MAX) {
    throw new Error(
      `Die sides must be between ${DICE_SIDES_MIN} and ${DICE_SIDES_MAX}`,
    );
  }
  if (modifier < MODIFIER_MIN || modifier > MODIFIER_MAX) {
    throw new Error(
      `Modifier must be between ${MODIFIER_MIN} and +${MODIFIER_MAX}`,
    );
  }

  // Roll the dice
  const rolls: number[] = [];
  for (let i = 0; i < diceCount; i++) {
    rolls.push(Math.floor(Math.random() * sides) + 1);
  }

  const sum = rolls.reduce((a, b) => a + b, 0);
  const total = sum + modifier;

  return {
    notation: notation.toLowerCase().trim(),
    rolls,
    modifier,
    total,
  };
}

/**
 * Format dice roll result as a message
 */
export function formatDiceRoll(
  result: DiceRollResult,
  username: string,
): string {
  const rollsStr =
    result.rolls.length > 1
      ? `[${result.rolls.join(", ")}]`
      : result.rolls[0]!.toString();

  const modifierStr =
    result.modifier !== 0
      ? ` ${result.modifier > 0 ? "+" : ""}${result.modifier}`
      : "";

  const calculationStr =
    result.rolls.length > 1 || result.modifier !== 0
      ? `${rollsStr}${modifierStr} = `
      : "";

  return `🎲 **@${username}** rolled **${result.notation}**\n${calculationStr}**${result.total}**`;
}

/**
 * Flip a coin - returns "Heads" or "Tails"
 */
export function flipCoin(): "Heads" | "Tails" {
  return Math.random() < 0.5 ? "Heads" : "Tails";
}

/**
 * Format coin flip result as a message
 */
export function formatCoinFlip(
  result: "Heads" | "Tails",
  username: string,
): string {
  return `🪙 **@${username}** flipped a coin: **${result}**`;
}

// Magic 8-ball responses
const EIGHT_BALL_POSITIVE = [
  "It is certain",
  "It is decidedly so",
  "Without a doubt",
  "Yes definitely",
  "You may rely on it",
  "As I see it, yes",
  "Most likely",
  "Outlook good",
  "Yes",
  "Signs point to yes",
];

const EIGHT_BALL_NEUTRAL = [
  "Reply hazy, try again",
  "Ask again later",
  "Better not tell you now",
  "Cannot predict now",
  "Concentrate and ask again",
];

const EIGHT_BALL_NEGATIVE = [
  "Don't count on it",
  "My reply is no",
  "My sources say no",
  "Outlook not so good",
  "Very doubtful",
];

const ALL_EIGHT_BALL_RESPONSES = [
  ...EIGHT_BALL_POSITIVE,
  ...EIGHT_BALL_NEUTRAL,
  ...EIGHT_BALL_NEGATIVE,
];

/**
 * Shake the magic 8-ball and get a response
 */
export function shake8Ball(): string {
  const index = Math.floor(Math.random() * ALL_EIGHT_BALL_RESPONSES.length);
  return ALL_EIGHT_BALL_RESPONSES[index]!;
}

/**
 * Format 8-ball result as a message
 */
export function format8Ball(
  question: string,
  answer: string,
  username: string,
): string {
  return `🎱 **@${username}** asks: *"${question}"*\n\n**${answer}**`;
}

/**
 * Pick a random item from a list of options
 * Options can be comma-separated or space-separated
 */
export function pickRandom(optionsString: string): string {
  // Try comma-separated first, then fall back to space-separated
  let options = optionsString
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  if (options.length < 2) {
    // Try space-separated
    options = optionsString.split(/\s+/).filter((s) => s.length > 0);
  }

  if (options.length < 2) {
    throw new Error(
      "Please provide at least 2 options, separated by commas or spaces",
    );
  }

  const index = Math.floor(Math.random() * options.length);
  return options[index]!;
}

/**
 * Format pick result as a message
 */
export function formatPick(
  choice: string,
  options: string,
  username: string,
): string {
  return `🎯 **@${username}** asked me to pick from: *${options}*\n\nI choose: **${choice}**`;
}

/**
 * Format hug message
 */
export function formatHug(sender: string, recipient: string): string {
  const hugs = [
    `╰(⸝⸝⸝´꒳\`⸝⸝⸝)╯`,
    `(づ｡◕‿‿◕｡)づ`,
    `(つ✧ω✧)つ`,
    `⊂(・▽・⊂)`,
    `(っ´▽\`)っ`,
  ];
  const hug = hugs[Math.floor(Math.random() * hugs.length)];
  return `💕 **@${sender}** gives **@${recipient}** a big hug!\n\n${hug}`;
}

/**
 * Format shoutout message
 */
export function formatShoutout(
  sender: string,
  recipient: string,
  reason?: string,
): string {
  const reasonStr = reason ? ` for *${reason}*` : "";
  return `📣 **@${sender}** wants to give a shoutout to **@${recipient}**${reasonStr}! 🌟`;
}

/**
 * Countdown timer state
 */
export interface CountdownState {
  name: string;
  endTime: number;
  duration: number;
}

/**
 * Create countdown state
 * Max duration: 3600 seconds (1 hour)
 */
export function createCountdown(
  name: string,
  durationSeconds: number,
): CountdownState {
  if (durationSeconds <= 0) {
    throw new Error("Duration must be greater than 0");
  }
  if (durationSeconds > COUNTDOWN_MAX_SECONDS) {
    throw new Error(
      `Duration cannot exceed 1 hour (${COUNTDOWN_MAX_SECONDS} seconds)`,
    );
  }

  return {
    name,
    endTime: Date.now() + durationSeconds * 1000,
    duration: durationSeconds,
  };
}

/**
 * Format remaining time as MM:SS or HH:MM:SS
 */
export function formatTimeRemaining(milliseconds: number): string {
  if (milliseconds <= 0) return "00:00";

  const totalSeconds = Math.ceil(milliseconds / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
  }
  return `${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
}

/**
 * Format countdown message
 */
export function formatCountdown(
  state: CountdownState,
  username: string,
): string {
  const remaining = state.endTime - Date.now();
  if (remaining <= 0) {
    return `⏰ **${state.name}** countdown finished! 🎉`;
  }
  return `⏳ **@${username}** started countdown: **${state.name}**\n\nTime remaining: **${formatTimeRemaining(remaining)}**`;
}

/**
 * Format countdown complete message
 */
export function formatCountdownComplete(name: string): string {
  return `⏰ **${name}** countdown finished! 🎉`;
}
