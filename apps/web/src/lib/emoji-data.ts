// Shared emoji database and utilities
// Used by EmojiPicker, MessageComposer (shortcodes), and EmojiAutocomplete

// ═══════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════

export interface EmojiData {
  emoji: string;
  name: string;
  keywords: string[];
}

// ═══════════════════════════════════════════════════════════════
// EMOJI DATABASE - Structured for search with names and keywords
// ═══════════════════════════════════════════════════════════════

export const EMOJI_DATABASE: Record<string, EmojiData[]> = {
  smileys: [
    { emoji: "😀", name: "grinning", keywords: ["happy", "smile", "joy"] },
    { emoji: "😃", name: "smiley", keywords: ["happy", "smile", "excited"] },
    { emoji: "😄", name: "smile", keywords: ["happy", "joy", "laugh"] },
    { emoji: "😁", name: "grin", keywords: ["happy", "teeth", "smile"] },
    { emoji: "😆", name: "laughing", keywords: ["happy", "haha", "lol"] },
    {
      emoji: "😅",
      name: "sweat_smile",
      keywords: ["nervous", "awkward", "relief"],
    },
    {
      emoji: "🤣",
      name: "rofl",
      keywords: ["lol", "laugh", "funny", "hilarious"],
    },
    { emoji: "😂", name: "joy", keywords: ["laugh", "cry", "funny", "tears"] },
    {
      emoji: "🙂",
      name: "slight_smile",
      keywords: ["okay", "fine", "neutral"],
    },
    {
      emoji: "🙃",
      name: "upside_down",
      keywords: ["silly", "sarcasm", "ironic"],
    },
    { emoji: "😉", name: "wink", keywords: ["flirt", "playful", "kidding"] },
    { emoji: "😊", name: "blush", keywords: ["happy", "shy", "pleased"] },
    { emoji: "😇", name: "innocent", keywords: ["angel", "halo", "good"] },
    {
      emoji: "🥰",
      name: "smiling_hearts",
      keywords: ["love", "adore", "affection"],
    },
    { emoji: "😍", name: "heart_eyes", keywords: ["love", "crush", "adore"] },
    {
      emoji: "🤩",
      name: "star_struck",
      keywords: ["wow", "amazing", "excited"],
    },
    { emoji: "😘", name: "kissing_heart", keywords: ["love", "kiss", "flirt"] },
    { emoji: "😗", name: "kissing", keywords: ["kiss", "love", "smooch"] },
    {
      emoji: "😚",
      name: "kissing_closed_eyes",
      keywords: ["kiss", "love", "sweet"],
    },
    {
      emoji: "😙",
      name: "kissing_smiling",
      keywords: ["kiss", "happy", "love"],
    },
    {
      emoji: "🥲",
      name: "smiling_tear",
      keywords: ["happy", "sad", "bittersweet"],
    },
    { emoji: "😋", name: "yum", keywords: ["delicious", "tasty", "food"] },
    {
      emoji: "😛",
      name: "stuck_out_tongue",
      keywords: ["silly", "playful", "tease"],
    },
    {
      emoji: "😜",
      name: "winking_tongue",
      keywords: ["silly", "crazy", "fun"],
    },
    { emoji: "🤪", name: "zany", keywords: ["crazy", "wild", "silly"] },
    { emoji: "😎", name: "sunglasses", keywords: ["cool", "awesome", "chill"] },
    { emoji: "🤓", name: "nerd", keywords: ["smart", "geek", "glasses"] },
    {
      emoji: "🧐",
      name: "monocle",
      keywords: ["thinking", "curious", "inspect"],
    },
    { emoji: "🤔", name: "thinking", keywords: ["hmm", "consider", "wonder"] },
    {
      emoji: "🤨",
      name: "raised_eyebrow",
      keywords: ["skeptical", "doubt", "sus"],
    },
    { emoji: "😐", name: "neutral", keywords: ["meh", "indifferent", "blank"] },
    {
      emoji: "😑",
      name: "expressionless",
      keywords: ["annoyed", "unamused", "blank"],
    },
    {
      emoji: "😶",
      name: "no_mouth",
      keywords: ["silent", "speechless", "mute"],
    },
    { emoji: "😏", name: "smirk", keywords: ["smug", "sly", "flirt"] },
    { emoji: "😒", name: "unamused", keywords: ["meh", "skeptical", "bored"] },
    { emoji: "🙄", name: "eye_roll", keywords: ["annoyed", "whatever", "duh"] },
    { emoji: "😬", name: "grimace", keywords: ["awkward", "nervous", "yikes"] },
    { emoji: "😮‍💨", name: "exhale", keywords: ["relief", "sigh", "tired"] },
    { emoji: "🤥", name: "lying", keywords: ["pinocchio", "liar", "fib"] },
    {
      emoji: "😌",
      name: "relieved",
      keywords: ["peaceful", "content", "calm"],
    },
    {
      emoji: "😔",
      name: "pensive",
      keywords: ["sad", "thoughtful", "dejected"],
    },
    { emoji: "😪", name: "sleepy", keywords: ["tired", "drowsy", "zzz"] },
    {
      emoji: "🤤",
      name: "drooling",
      keywords: ["hungry", "yummy", "delicious"],
    },
    { emoji: "😴", name: "sleeping", keywords: ["tired", "zzz", "snore"] },
    { emoji: "😷", name: "mask", keywords: ["sick", "ill", "doctor"] },
    { emoji: "🤒", name: "thermometer", keywords: ["sick", "fever", "ill"] },
    { emoji: "🤕", name: "bandage", keywords: ["hurt", "injured", "clumsy"] },
    { emoji: "🤢", name: "nauseated", keywords: ["sick", "gross", "vomit"] },
    { emoji: "🤮", name: "vomiting", keywords: ["sick", "gross", "puke"] },
    { emoji: "🤧", name: "sneezing", keywords: ["sick", "achoo", "cold"] },
    { emoji: "🥵", name: "hot", keywords: ["heat", "sweating", "warm"] },
    { emoji: "🥶", name: "cold", keywords: ["freezing", "ice", "chilly"] },
    { emoji: "🥴", name: "woozy", keywords: ["drunk", "dizzy", "tipsy"] },
    {
      emoji: "😵",
      name: "dizzy",
      keywords: ["dead", "knocked out", "overwhelmed"],
    },
    {
      emoji: "🤯",
      name: "exploding_head",
      keywords: ["mind blown", "shocked", "wow"],
    },
    { emoji: "🤠", name: "cowboy", keywords: ["western", "yeehaw", "country"] },
    {
      emoji: "🥳",
      name: "partying",
      keywords: ["celebrate", "birthday", "party"],
    },
    {
      emoji: "🥸",
      name: "disguise",
      keywords: ["incognito", "hidden", "secret"],
    },
    { emoji: "😎", name: "cool", keywords: ["sunglasses", "awesome", "chill"] },
    { emoji: "🤡", name: "clown", keywords: ["joker", "silly", "circus"] },
    { emoji: "👻", name: "ghost", keywords: ["halloween", "spooky", "boo"] },
    { emoji: "💀", name: "skull", keywords: ["dead", "death", "skeleton"] },
    {
      emoji: "👽",
      name: "alien",
      keywords: ["ufo", "extraterrestrial", "space"],
    },
    { emoji: "🤖", name: "robot", keywords: ["bot", "machine", "ai"] },
    { emoji: "😺", name: "smiley_cat", keywords: ["cat", "happy", "meow"] },
    { emoji: "😸", name: "smile_cat", keywords: ["cat", "grin", "happy"] },
    { emoji: "😹", name: "joy_cat", keywords: ["cat", "laugh", "tears"] },
    { emoji: "😻", name: "heart_eyes_cat", keywords: ["cat", "love", "adore"] },
    { emoji: "😼", name: "smirk_cat", keywords: ["cat", "smug", "sly"] },
    { emoji: "😽", name: "kissing_cat", keywords: ["cat", "kiss", "love"] },
    { emoji: "🙀", name: "scream_cat", keywords: ["cat", "shocked", "omg"] },
    { emoji: "😿", name: "crying_cat", keywords: ["cat", "sad", "tear"] },
    { emoji: "😾", name: "pouting_cat", keywords: ["cat", "angry", "grumpy"] },
  ],
  gestures: [
    { emoji: "👋", name: "wave", keywords: ["hello", "hi", "bye", "goodbye"] },
    { emoji: "🤚", name: "raised_back_hand", keywords: ["stop", "high five"] },
    {
      emoji: "🖐️",
      name: "hand_splayed",
      keywords: ["five", "stop", "high five"],
    },
    {
      emoji: "✋",
      name: "raised_hand",
      keywords: ["stop", "high five", "halt"],
    },
    { emoji: "🖖", name: "vulcan", keywords: ["spock", "star trek", "peace"] },
    { emoji: "👌", name: "ok", keywords: ["okay", "perfect", "nice", "good"] },
    {
      emoji: "🤌",
      name: "pinched_fingers",
      keywords: ["italian", "chef", "what"],
    },
    { emoji: "🤏", name: "pinching", keywords: ["small", "tiny", "little"] },
    { emoji: "✌️", name: "victory", keywords: ["peace", "two", "v"] },
    {
      emoji: "🤞",
      name: "crossed_fingers",
      keywords: ["luck", "hope", "wish"],
    },
    {
      emoji: "🤟",
      name: "love_you",
      keywords: ["ily", "rock", "sign language"],
    },
    {
      emoji: "🤘",
      name: "rock_on",
      keywords: ["metal", "rock", "devil horns"],
    },
    {
      emoji: "🤙",
      name: "call_me",
      keywords: ["phone", "shaka", "hang loose"],
    },
    { emoji: "👈", name: "point_left", keywords: ["direction", "that way"] },
    { emoji: "👉", name: "point_right", keywords: ["direction", "this way"] },
    { emoji: "👆", name: "point_up", keywords: ["direction", "above", "look"] },
    { emoji: "👇", name: "point_down", keywords: ["direction", "below"] },
    { emoji: "☝️", name: "index_up", keywords: ["one", "point", "attention"] },
    {
      emoji: "👍",
      name: "thumbsup",
      keywords: ["yes", "good", "like", "approve", "+1"],
    },
    {
      emoji: "👎",
      name: "thumbsdown",
      keywords: ["no", "bad", "dislike", "disapprove", "-1"],
    },
    { emoji: "✊", name: "fist", keywords: ["power", "punch", "solidarity"] },
    { emoji: "👊", name: "fist_bump", keywords: ["punch", "bro", "fight"] },
    { emoji: "🤛", name: "left_fist", keywords: ["bump", "punch"] },
    { emoji: "🤜", name: "right_fist", keywords: ["bump", "punch"] },
    { emoji: "👏", name: "clap", keywords: ["applause", "bravo", "congrats"] },
    {
      emoji: "🙌",
      name: "raised_hands",
      keywords: ["celebrate", "hooray", "praise"],
    },
    {
      emoji: "🤝",
      name: "handshake",
      keywords: ["deal", "agreement", "partner"],
    },
    {
      emoji: "🙏",
      name: "pray",
      keywords: ["please", "thanks", "hope", "namaste"],
    },
    {
      emoji: "💪",
      name: "muscle",
      keywords: ["strong", "flexed", "workout", "biceps"],
    },
    { emoji: "🫶", name: "heart_hands", keywords: ["love", "care", "support"] },
    {
      emoji: "🤲",
      name: "palms_up",
      keywords: ["open hands", "offering", "prayer"],
    },
    { emoji: "🫱", name: "hand_right", keywords: ["pointing", "direction"] },
    { emoji: "🫲", name: "hand_left", keywords: ["pointing", "direction"] },
    { emoji: "🫳", name: "palm_down", keywords: ["dismiss", "stop"] },
    { emoji: "🫴", name: "palm_up", keywords: ["offer", "beckon"] },
    {
      emoji: "🫵",
      name: "point_at_viewer",
      keywords: ["you", "pointing", "uncle sam"],
    },
    {
      emoji: "🫰",
      name: "hand_with_index_and_thumb_crossed",
      keywords: ["money", "snap", "expensive"],
    },
    { emoji: "✍️", name: "writing", keywords: ["write", "pen", "sign"] },
    { emoji: "🤳", name: "selfie", keywords: ["phone", "camera", "photo"] },
    {
      emoji: "💅",
      name: "nail_polish",
      keywords: ["beauty", "manicure", "sassy"],
    },
  ],
  hearts: [
    {
      emoji: "❤️",
      name: "heart",
      keywords: ["love", "like", "romance", "red"],
    },
    { emoji: "🧡", name: "orange_heart", keywords: ["love", "care", "warm"] },
    {
      emoji: "💛",
      name: "yellow_heart",
      keywords: ["love", "friendship", "happy"],
    },
    { emoji: "💚", name: "green_heart", keywords: ["love", "nature", "envy"] },
    { emoji: "💙", name: "blue_heart", keywords: ["love", "trust", "calm"] },
    {
      emoji: "💜",
      name: "purple_heart",
      keywords: ["love", "luxury", "support"],
    },
    { emoji: "🖤", name: "black_heart", keywords: ["love", "dark", "sorrow"] },
    { emoji: "🤍", name: "white_heart", keywords: ["love", "pure", "clean"] },
    { emoji: "🤎", name: "brown_heart", keywords: ["love", "earth", "warm"] },
    {
      emoji: "💔",
      name: "broken_heart",
      keywords: ["sad", "heartbreak", "pain"],
    },
    { emoji: "❤️‍🔥", name: "heart_fire", keywords: ["love", "passion", "lust"] },
    {
      emoji: "❤️‍🩹",
      name: "mending_heart",
      keywords: ["healing", "recovery", "care"],
    },
    {
      emoji: "💕",
      name: "two_hearts",
      keywords: ["love", "romance", "couple"],
    },
    { emoji: "💞", name: "revolving_hearts", keywords: ["love", "affection"] },
    {
      emoji: "💓",
      name: "beating_heart",
      keywords: ["love", "heartbeat", "alive"],
    },
    {
      emoji: "💗",
      name: "growing_heart",
      keywords: ["love", "affection", "care"],
    },
    {
      emoji: "💖",
      name: "sparkling_heart",
      keywords: ["love", "magic", "special"],
    },
    {
      emoji: "💘",
      name: "heart_arrow",
      keywords: ["love", "cupid", "romance"],
    },
    {
      emoji: "💝",
      name: "heart_ribbon",
      keywords: ["love", "gift", "valentine"],
    },
    {
      emoji: "💟",
      name: "heart_decoration",
      keywords: ["love", "cute", "affection"],
    },
    {
      emoji: "🩷",
      name: "pink_heart",
      keywords: ["love", "cute", "affection"],
    },
    {
      emoji: "🩵",
      name: "light_blue_heart",
      keywords: ["love", "calm", "peace"],
    },
    { emoji: "🩶", name: "grey_heart", keywords: ["love", "neutral", "sad"] },
  ],
  objects: [
    { emoji: "⭐", name: "star", keywords: ["favorite", "special", "rating"] },
    {
      emoji: "🌟",
      name: "glowing_star",
      keywords: ["special", "shine", "bright"],
    },
    {
      emoji: "✨",
      name: "sparkles",
      keywords: ["magic", "shine", "clean", "new"],
    },
    {
      emoji: "💥",
      name: "boom",
      keywords: ["explosion", "crash", "collision"],
    },
    {
      emoji: "🔥",
      name: "fire",
      keywords: ["hot", "lit", "awesome", "trending"],
    },
    {
      emoji: "🎉",
      name: "tada",
      keywords: ["party", "celebrate", "congrats", "hooray"],
    },
    { emoji: "🎊", name: "confetti", keywords: ["party", "celebrate", "fun"] },
    {
      emoji: "🎈",
      name: "balloon",
      keywords: ["party", "birthday", "celebrate"],
    },
    {
      emoji: "🎁",
      name: "gift",
      keywords: ["present", "birthday", "surprise"],
    },
    { emoji: "🏆", name: "trophy", keywords: ["winner", "champion", "prize"] },
    { emoji: "🥇", name: "gold_medal", keywords: ["first", "winner", "best"] },
    { emoji: "🥈", name: "silver_medal", keywords: ["second", "runner up"] },
    { emoji: "🥉", name: "bronze_medal", keywords: ["third", "place"] },
    { emoji: "⚽", name: "soccer", keywords: ["football", "sports", "ball"] },
    { emoji: "🏀", name: "basketball", keywords: ["sports", "ball", "hoop"] },
    {
      emoji: "🎮",
      name: "video_game",
      keywords: ["gaming", "controller", "play"],
    },
    {
      emoji: "🎲",
      name: "dice",
      keywords: ["game", "chance", "luck", "random"],
    },
    {
      emoji: "🎯",
      name: "bullseye",
      keywords: ["target", "goal", "accurate", "dart"],
    },
    {
      emoji: "🎵",
      name: "music",
      keywords: ["song", "melody", "sound", "note"],
    },
    {
      emoji: "🎶",
      name: "notes",
      keywords: ["song", "melody", "sound", "music"],
    },
    { emoji: "💡", name: "lightbulb", keywords: ["idea", "bright", "think"] },
    {
      emoji: "📌",
      name: "pushpin",
      keywords: ["pin", "location", "important"],
    },
    {
      emoji: "📍",
      name: "round_pushpin",
      keywords: ["location", "map", "place"],
    },
    {
      emoji: "✅",
      name: "check",
      keywords: ["done", "complete", "yes", "correct", "white_check_mark"],
    },
    {
      emoji: "❌",
      name: "x",
      keywords: ["no", "wrong", "delete", "cancel", "cross"],
    },
    { emoji: "❓", name: "question", keywords: ["what", "huh", "confused"] },
    {
      emoji: "❗",
      name: "exclamation",
      keywords: ["important", "alert", "warning"],
    },
    {
      emoji: "💯",
      name: "100",
      keywords: ["perfect", "score", "full", "hundred"],
    },
    {
      emoji: "🚀",
      name: "rocket",
      keywords: ["launch", "fast", "space", "ship"],
    },
    { emoji: "💎", name: "gem", keywords: ["diamond", "precious", "valuable"] },
    { emoji: "💰", name: "money_bag", keywords: ["rich", "cash", "dollar"] },
    { emoji: "💵", name: "dollar", keywords: ["money", "cash", "bill"] },
    {
      emoji: "💸",
      name: "money_wings",
      keywords: ["spending", "expensive", "flying"],
    },
    { emoji: "📱", name: "phone", keywords: ["mobile", "cell", "iphone"] },
    { emoji: "💻", name: "laptop", keywords: ["computer", "work", "coding"] },
    { emoji: "🖥️", name: "desktop", keywords: ["computer", "monitor", "pc"] },
    { emoji: "⌨️", name: "keyboard", keywords: ["typing", "computer", "code"] },
    { emoji: "🖱️", name: "mouse", keywords: ["computer", "click", "cursor"] },
    {
      emoji: "📷",
      name: "camera",
      keywords: ["photo", "picture", "photography"],
    },
    {
      emoji: "📸",
      name: "camera_flash",
      keywords: ["photo", "selfie", "picture"],
    },
    {
      emoji: "📹",
      name: "video_camera",
      keywords: ["recording", "film", "movie"],
    },
    { emoji: "🎬", name: "clapper", keywords: ["movie", "film", "action"] },
    { emoji: "📺", name: "tv", keywords: ["television", "watch", "show"] },
    { emoji: "📻", name: "radio", keywords: ["music", "broadcast", "listen"] },
    { emoji: "🎧", name: "headphones", keywords: ["music", "listen", "audio"] },
    { emoji: "🎤", name: "microphone", keywords: ["sing", "karaoke", "speak"] },
    { emoji: "🔔", name: "bell", keywords: ["notification", "alert", "ring"] },
    { emoji: "🔕", name: "no_bell", keywords: ["mute", "silent", "quiet"] },
    {
      emoji: "📢",
      name: "loudspeaker",
      keywords: ["announcement", "loud", "megaphone"],
    },
    {
      emoji: "📣",
      name: "megaphone",
      keywords: ["cheer", "announcement", "loud"],
    },
    { emoji: "⏰", name: "alarm", keywords: ["clock", "time", "wake up"] },
    { emoji: "⏳", name: "hourglass", keywords: ["time", "waiting", "sand"] },
    {
      emoji: "⌛",
      name: "hourglass_done",
      keywords: ["time", "finished", "sand"],
    },
    { emoji: "🔒", name: "lock", keywords: ["secure", "private", "closed"] },
    { emoji: "🔓", name: "unlock", keywords: ["open", "access", "unsecure"] },
    { emoji: "🔑", name: "key", keywords: ["password", "unlock", "access"] },
    { emoji: "🔨", name: "hammer", keywords: ["tool", "build", "fix"] },
    { emoji: "🔧", name: "wrench", keywords: ["tool", "fix", "settings"] },
    {
      emoji: "🔩",
      name: "nut_and_bolt",
      keywords: ["tool", "fix", "hardware"],
    },
    { emoji: "⚙️", name: "gear", keywords: ["settings", "cog", "mechanical"] },
    { emoji: "🧲", name: "magnet", keywords: ["attract", "magnetic"] },
    { emoji: "💊", name: "pill", keywords: ["medicine", "drug", "health"] },
    { emoji: "🩹", name: "bandaid", keywords: ["heal", "fix", "hurt"] },
    {
      emoji: "🧪",
      name: "test_tube",
      keywords: ["science", "experiment", "lab"],
    },
    { emoji: "🧬", name: "dna", keywords: ["science", "genetics", "biology"] },
    {
      emoji: "🔬",
      name: "microscope",
      keywords: ["science", "research", "lab"],
    },
    {
      emoji: "🔭",
      name: "telescope",
      keywords: ["astronomy", "space", "stars"],
    },
    {
      emoji: "📡",
      name: "satellite",
      keywords: ["signal", "broadcast", "space"],
    },
    {
      emoji: "💉",
      name: "syringe",
      keywords: ["vaccine", "injection", "medical"],
    },
    {
      emoji: "🩺",
      name: "stethoscope",
      keywords: ["doctor", "medical", "health"],
    },
    { emoji: "🪄", name: "magic_wand", keywords: ["magic", "spell", "wizard"] },
    { emoji: "🎭", name: "masks", keywords: ["theater", "drama", "acting"] },
    { emoji: "🎨", name: "palette", keywords: ["art", "paint", "colors"] },
    { emoji: "🧵", name: "thread", keywords: ["sewing", "needle", "craft"] },
    { emoji: "🧶", name: "yarn", keywords: ["knitting", "craft", "wool"] },
    { emoji: "📚", name: "books", keywords: ["reading", "study", "library"] },
    { emoji: "📖", name: "book", keywords: ["reading", "open", "study"] },
    { emoji: "📝", name: "memo", keywords: ["note", "write", "document"] },
    { emoji: "✏️", name: "pencil", keywords: ["write", "draw", "edit"] },
    { emoji: "🖊️", name: "pen", keywords: ["write", "sign", "ink"] },
    {
      emoji: "📎",
      name: "paperclip",
      keywords: ["attach", "office", "document"],
    },
    { emoji: "📋", name: "clipboard", keywords: ["list", "tasks", "paste"] },
    {
      emoji: "📁",
      name: "folder",
      keywords: ["file", "directory", "organize"],
    },
    {
      emoji: "📂",
      name: "open_folder",
      keywords: ["file", "directory", "organize"],
    },
    { emoji: "🗂️", name: "dividers", keywords: ["organize", "tabs", "files"] },
    { emoji: "📅", name: "calendar", keywords: ["date", "schedule", "event"] },
    {
      emoji: "📆",
      name: "tear_off_calendar",
      keywords: ["date", "schedule", "day"],
    },
    {
      emoji: "🗓️",
      name: "spiral_calendar",
      keywords: ["date", "schedule", "planner"],
    },
    {
      emoji: "📊",
      name: "chart",
      keywords: ["graph", "data", "statistics", "bar"],
    },
    {
      emoji: "📈",
      name: "chart_up",
      keywords: ["growth", "increase", "profit"],
    },
    {
      emoji: "📉",
      name: "chart_down",
      keywords: ["decline", "decrease", "loss"],
    },
    { emoji: "🗑️", name: "trash", keywords: ["delete", "garbage", "bin"] },
    { emoji: "📦", name: "package", keywords: ["box", "delivery", "shipping"] },
    { emoji: "📬", name: "mailbox", keywords: ["mail", "letter", "post"] },
    { emoji: "✉️", name: "envelope", keywords: ["email", "mail", "letter"] },
    { emoji: "📧", name: "email", keywords: ["mail", "message", "letter"] },
    { emoji: "🔗", name: "link", keywords: ["chain", "url", "connect"] },
    { emoji: "🏷️", name: "label", keywords: ["tag", "price", "name"] },
  ],
  nature: [
    {
      emoji: "🌸",
      name: "cherry_blossom",
      keywords: ["flower", "spring", "sakura"],
    },
    { emoji: "🌹", name: "rose", keywords: ["flower", "love", "romance"] },
    {
      emoji: "🌺",
      name: "hibiscus",
      keywords: ["flower", "tropical", "hawaii"],
    },
    { emoji: "🌻", name: "sunflower", keywords: ["flower", "sun", "happy"] },
    { emoji: "🌼", name: "blossom", keywords: ["flower", "nature", "spring"] },
    { emoji: "🌷", name: "tulip", keywords: ["flower", "spring", "pink"] },
    { emoji: "🌱", name: "seedling", keywords: ["plant", "growth", "sprout"] },
    { emoji: "🌲", name: "evergreen", keywords: ["tree", "pine", "forest"] },
    { emoji: "🌳", name: "tree", keywords: ["nature", "forest", "green"] },
    { emoji: "🌴", name: "palm", keywords: ["tree", "tropical", "beach"] },
    { emoji: "🌵", name: "cactus", keywords: ["desert", "plant", "dry"] },
    {
      emoji: "🍀",
      name: "four_leaf_clover",
      keywords: ["luck", "irish", "green"],
    },
    { emoji: "☘️", name: "shamrock", keywords: ["irish", "clover", "green"] },
    { emoji: "🍁", name: "maple_leaf", keywords: ["fall", "autumn", "canada"] },
    {
      emoji: "🍂",
      name: "fallen_leaf",
      keywords: ["fall", "autumn", "nature"],
    },
    { emoji: "🍃", name: "leaves", keywords: ["wind", "nature", "green"] },
    { emoji: "🌈", name: "rainbow", keywords: ["colors", "weather", "pride"] },
    { emoji: "☀️", name: "sun", keywords: ["weather", "sunny", "hot"] },
    {
      emoji: "🌤️",
      name: "partly_sunny",
      keywords: ["weather", "cloud", "sun"],
    },
    { emoji: "⛅", name: "cloudy", keywords: ["weather", "partly", "sun"] },
    {
      emoji: "🌥️",
      name: "mostly_cloudy",
      keywords: ["weather", "overcast", "clouds"],
    },
    { emoji: "☁️", name: "cloud", keywords: ["weather", "sky", "overcast"] },
    {
      emoji: "🌦️",
      name: "rain_sun",
      keywords: ["weather", "showers", "partly"],
    },
    { emoji: "🌧️", name: "rain", keywords: ["weather", "rainy", "wet"] },
    {
      emoji: "⛈️",
      name: "thunder",
      keywords: ["weather", "storm", "lightning"],
    },
    {
      emoji: "🌩️",
      name: "lightning",
      keywords: ["weather", "thunder", "storm"],
    },
    { emoji: "🌨️", name: "snow", keywords: ["weather", "winter", "cold"] },
    { emoji: "❄️", name: "snowflake", keywords: ["winter", "cold", "frozen"] },
    { emoji: "☃️", name: "snowman", keywords: ["winter", "snow", "cold"] },
    {
      emoji: "⛄",
      name: "snowman_no_snow",
      keywords: ["winter", "cold", "frosty"],
    },
    { emoji: "🌊", name: "wave", keywords: ["ocean", "water", "surf", "sea"] },
    { emoji: "💧", name: "droplet", keywords: ["water", "tear", "rain"] },
    { emoji: "🌙", name: "moon", keywords: ["night", "crescent", "sleep"] },
    { emoji: "⭐", name: "star", keywords: ["night", "sky", "space"] },
    {
      emoji: "🌍",
      name: "earth_africa",
      keywords: ["world", "globe", "planet"],
    },
    {
      emoji: "🌎",
      name: "earth_americas",
      keywords: ["world", "globe", "planet"],
    },
    { emoji: "🌏", name: "earth_asia", keywords: ["world", "globe", "planet"] },
  ],
  food: [
    { emoji: "🍎", name: "apple", keywords: ["fruit", "red", "healthy"] },
    { emoji: "🍊", name: "orange", keywords: ["fruit", "citrus", "tangerine"] },
    { emoji: "🍋", name: "lemon", keywords: ["fruit", "citrus", "sour"] },
    { emoji: "🍌", name: "banana", keywords: ["fruit", "yellow", "monkey"] },
    { emoji: "🍉", name: "watermelon", keywords: ["fruit", "summer", "melon"] },
    { emoji: "🍇", name: "grapes", keywords: ["fruit", "wine", "purple"] },
    { emoji: "🍓", name: "strawberry", keywords: ["fruit", "berry", "red"] },
    { emoji: "🫐", name: "blueberries", keywords: ["fruit", "berry", "blue"] },
    { emoji: "🍑", name: "peach", keywords: ["fruit", "butt", "fuzzy"] },
    {
      emoji: "🥑",
      name: "avocado",
      keywords: ["fruit", "guacamole", "healthy"],
    },
    { emoji: "🍕", name: "pizza", keywords: ["food", "italian", "slice"] },
    {
      emoji: "🍔",
      name: "burger",
      keywords: ["food", "hamburger", "fast food"],
    },
    {
      emoji: "🍟",
      name: "fries",
      keywords: ["food", "french fries", "fast food"],
    },
    { emoji: "🌭", name: "hotdog", keywords: ["food", "sausage", "fast food"] },
    { emoji: "🥪", name: "sandwich", keywords: ["food", "lunch", "bread"] },
    { emoji: "🌮", name: "taco", keywords: ["food", "mexican", "tuesday"] },
    { emoji: "🌯", name: "burrito", keywords: ["food", "mexican", "wrap"] },
    {
      emoji: "🍜",
      name: "ramen",
      keywords: ["food", "noodles", "soup", "japanese"],
    },
    { emoji: "🍝", name: "spaghetti", keywords: ["food", "pasta", "italian"] },
    { emoji: "🍣", name: "sushi", keywords: ["food", "japanese", "fish"] },
    { emoji: "🍩", name: "donut", keywords: ["food", "dessert", "sweet"] },
    { emoji: "🍪", name: "cookie", keywords: ["food", "dessert", "sweet"] },
    {
      emoji: "🎂",
      name: "birthday_cake",
      keywords: ["food", "dessert", "party"],
    },
    { emoji: "🍰", name: "cake", keywords: ["food", "dessert", "slice"] },
    { emoji: "🧁", name: "cupcake", keywords: ["food", "dessert", "sweet"] },
    { emoji: "🍦", name: "ice_cream", keywords: ["food", "dessert", "cold"] },
    { emoji: "🍫", name: "chocolate", keywords: ["food", "dessert", "candy"] },
    { emoji: "🍬", name: "candy", keywords: ["food", "dessert", "sweet"] },
    { emoji: "☕", name: "coffee", keywords: ["drink", "hot", "caffeine"] },
    { emoji: "🍵", name: "tea", keywords: ["drink", "hot", "green"] },
    { emoji: "🧃", name: "juice_box", keywords: ["drink", "juice", "kids"] },
    { emoji: "🥤", name: "cup_straw", keywords: ["drink", "soda", "beverage"] },
    { emoji: "🍺", name: "beer", keywords: ["drink", "alcohol", "pub"] },
    { emoji: "🍻", name: "beers", keywords: ["drink", "alcohol", "cheers"] },
    { emoji: "🥂", name: "champagne", keywords: ["drink", "alcohol", "toast"] },
    { emoji: "🍷", name: "wine", keywords: ["drink", "alcohol", "red"] },
    { emoji: "🥃", name: "whiskey", keywords: ["drink", "alcohol", "bourbon"] },
  ],
  animals: [
    { emoji: "🐶", name: "dog", keywords: ["animal", "pet", "puppy"] },
    { emoji: "🐱", name: "cat", keywords: ["animal", "pet", "kitten"] },
    { emoji: "🐭", name: "mouse", keywords: ["animal", "rodent", "small"] },
    { emoji: "🐹", name: "hamster", keywords: ["animal", "pet", "rodent"] },
    { emoji: "🐰", name: "rabbit", keywords: ["animal", "pet", "bunny"] },
    { emoji: "🦊", name: "fox", keywords: ["animal", "clever", "red"] },
    { emoji: "🐻", name: "bear", keywords: ["animal", "wild", "teddy"] },
    { emoji: "🐼", name: "panda", keywords: ["animal", "bear", "china"] },
    { emoji: "🐨", name: "koala", keywords: ["animal", "australia", "cute"] },
    { emoji: "🐯", name: "tiger", keywords: ["animal", "wild", "cat"] },
    { emoji: "🦁", name: "lion", keywords: ["animal", "wild", "king"] },
    { emoji: "🐮", name: "cow", keywords: ["animal", "farm", "moo"] },
    { emoji: "🐷", name: "pig", keywords: ["animal", "farm", "oink"] },
    { emoji: "🐸", name: "frog", keywords: ["animal", "amphibian", "ribbit"] },
    { emoji: "🐵", name: "monkey", keywords: ["animal", "primate", "ape"] },
    {
      emoji: "🙈",
      name: "see_no_evil",
      keywords: ["monkey", "hide", "embarrassed"],
    },
    {
      emoji: "🙉",
      name: "hear_no_evil",
      keywords: ["monkey", "ignore", "lalala"],
    },
    {
      emoji: "🙊",
      name: "speak_no_evil",
      keywords: ["monkey", "secret", "oops"],
    },
    { emoji: "🐔", name: "chicken", keywords: ["animal", "farm", "bird"] },
    { emoji: "🐧", name: "penguin", keywords: ["animal", "bird", "cold"] },
    { emoji: "🐦", name: "bird", keywords: ["animal", "fly", "tweet"] },
    { emoji: "🦅", name: "eagle", keywords: ["animal", "bird", "america"] },
    { emoji: "🦆", name: "duck", keywords: ["animal", "bird", "quack"] },
    { emoji: "🦉", name: "owl", keywords: ["animal", "bird", "wise"] },
    { emoji: "🐝", name: "bee", keywords: ["animal", "insect", "honey"] },
    {
      emoji: "🦋",
      name: "butterfly",
      keywords: ["animal", "insect", "beautiful"],
    },
    { emoji: "🐛", name: "bug", keywords: ["animal", "insect", "caterpillar"] },
    { emoji: "🐌", name: "snail", keywords: ["animal", "slow", "shell"] },
    {
      emoji: "🐙",
      name: "octopus",
      keywords: ["animal", "ocean", "tentacles"],
    },
    { emoji: "🦑", name: "squid", keywords: ["animal", "ocean", "calamari"] },
    { emoji: "🦀", name: "crab", keywords: ["animal", "ocean", "beach"] },
    { emoji: "🐠", name: "fish", keywords: ["animal", "ocean", "tropical"] },
    { emoji: "🐬", name: "dolphin", keywords: ["animal", "ocean", "smart"] },
    { emoji: "🐳", name: "whale", keywords: ["animal", "ocean", "big"] },
    { emoji: "🦈", name: "shark", keywords: ["animal", "ocean", "dangerous"] },
    {
      emoji: "🐊",
      name: "crocodile",
      keywords: ["animal", "reptile", "alligator"],
    },
    { emoji: "🐢", name: "turtle", keywords: ["animal", "slow", "shell"] },
    { emoji: "🐍", name: "snake", keywords: ["animal", "reptile", "slither"] },
    { emoji: "🦎", name: "lizard", keywords: ["animal", "reptile", "gecko"] },
    { emoji: "🦖", name: "trex", keywords: ["animal", "dinosaur", "extinct"] },
    {
      emoji: "🦕",
      name: "sauropod",
      keywords: ["animal", "dinosaur", "extinct"],
    },
    { emoji: "🐉", name: "dragon", keywords: ["mythical", "fantasy", "fire"] },
    {
      emoji: "🦄",
      name: "unicorn",
      keywords: ["mythical", "fantasy", "magic"],
    },
  ],
};

// Flatten all emojis for search
export const ALL_EMOJIS: EmojiData[] = Object.values(EMOJI_DATABASE).flat();

// ═══════════════════════════════════════════════════════════════
// SHORTCODE MAPS - For :shortcode: → emoji conversion
// ═══════════════════════════════════════════════════════════════

// Build shortcode-to-emoji map: { 'grinning': '😀', 'smile': '😄', ... }
export const SHORTCODE_TO_EMOJI: Map<string, string> = new Map(
  ALL_EMOJIS.map((e) => [e.name.toLowerCase(), e.emoji]),
);

// Add common aliases that differ from the name
const SHORTCODE_ALIASES: Record<string, string> = {
  // Common Slack/Discord aliases
  "+1": "👍",
  "-1": "👎",
  thumbsup: "👍",
  thumbs_up: "👍",
  thumbsdown: "👎",
  thumbs_down: "👎",
  eyes: "👀",
  party_popper: "🎉",
  party: "🎉",
  celebrate: "🎉",
  heart: "❤️",
  red_heart: "❤️",
  love: "❤️",
  broken: "💔",
  smile: "😄",
  grinning_face: "😀",
  laughing: "😆",
  lol: "😂",
  crying_laughing: "😂",
  haha: "😂",
  sob: "😭",
  cry: "😢",
  angry: "😠",
  rage: "😡",
  thinking_face: "🤔",
  think: "🤔",
  shrug: "🤷",
  facepalm: "🤦",
  wave: "👋",
  hi: "👋",
  hello: "👋",
  bye: "👋",
  clapping: "👏",
  applause: "👏",
  raised_hands: "🙌",
  hooray: "🙌",
  pray: "🙏",
  thanks: "🙏",
  please: "🙏",
  namaste: "🙏",
  muscle: "💪",
  strong: "💪",
  flex: "💪",
  rocket: "🚀",
  ship_it: "🚀",
  fire: "🔥",
  lit: "🔥",
  hot: "🔥",
  100: "💯",
  perfect: "💯",
  check: "✅",
  done: "✅",
  white_check_mark: "✅",
  x: "❌",
  no: "❌",
  cross: "❌",
  star: "⭐",
  sparkle: "✨",
  sparkles: "✨",
  magic: "✨",
  boom: "💥",
  explosion: "💥",
  bulb: "💡",
  idea: "💡",
  warning: "⚠️",
  alert: "⚠️",
  info: "ℹ️",
  question: "❓",
  exclamation: "❗",
  look: "👀",
  see: "👀",
  zzz: "😴",
  sleep: "😴",
  poop: "💩",
  shit: "💩",
  skull: "💀",
  dead: "💀",
  rip: "💀",
  ghost: "👻",
  boo: "👻",
  alien: "👽",
  robot: "🤖",
  sunglasses: "😎",
  cool: "😎",
  nerd: "🤓",
  clown: "🤡",
  devil: "😈",
  angel: "😇",
  santa: "🎅",
  christmas: "🎄",
  pumpkin: "🎃",
  halloween: "🎃",
  gift: "🎁",
  present: "🎁",
  balloon: "🎈",
  confetti: "🎊",
  trophy: "🏆",
  winner: "🏆",
  medal: "🥇",
  gold: "🥇",
  silver: "🥈",
  bronze: "🥉",
  soccer: "⚽",
  football: "🏈",
  basketball: "🏀",
  baseball: "⚾",
  tennis: "🎾",
  video_game: "🎮",
  gaming: "🎮",
  dice: "🎲",
  dart: "🎯",
  target: "🎯",
  music: "🎵",
  note: "🎵",
  notes: "🎶",
  coffee: "☕",
  tea: "🍵",
  beer: "🍺",
  beers: "🍻",
  cheers: "🍻",
  wine: "🍷",
  champagne: "🥂",
  cocktail: "🍹",
  pizza: "🍕",
  burger: "🍔",
  fries: "🍟",
  hotdog: "🌭",
  taco: "🌮",
  burrito: "🌯",
  sushi: "🍣",
  ramen: "🍜",
  noodles: "🍜",
  cake: "🍰",
  birthday: "🎂",
  cupcake: "🧁",
  donut: "🍩",
  cookie: "🍪",
  chocolate: "🍫",
  candy: "🍬",
  ice_cream: "🍦",
  apple: "🍎",
  banana: "🍌",
  orange: "🍊",
  lemon: "🍋",
  watermelon: "🍉",
  grapes: "🍇",
  strawberry: "🍓",
  peach: "🍑",
  avocado: "🥑",
  sun: "☀️",
  sunny: "☀️",
  cloud: "☁️",
  rain: "🌧️",
  snow: "❄️",
  snowflake: "❄️",
  rainbow: "🌈",
  moon: "🌙",
  earth: "🌍",
  globe: "🌎",
  ocean: "🌊",
  wave_emoji: "🌊",
  dog: "🐶",
  puppy: "🐶",
  cat: "🐱",
  kitten: "🐱",
  rabbit: "🐰",
  bunny: "🐰",
  bear: "🐻",
  panda: "🐼",
  koala: "🐨",
  tiger: "🐯",
  lion: "🦁",
  monkey: "🐵",
  see_no_evil: "🙈",
  hear_no_evil: "🙉",
  speak_no_evil: "🙊",
  penguin: "🐧",
  bird: "🐦",
  eagle: "🦅",
  owl: "🦉",
  bee: "🐝",
  butterfly: "🦋",
  bug: "🐛",
  snake: "🐍",
  turtle: "🐢",
  fish: "🐠",
  dolphin: "🐬",
  whale: "🐳",
  shark: "🦈",
  dragon: "🐉",
  unicorn: "🦄",
  dinosaur: "🦖",
  trex: "🦖",
};

// Add aliases to the map
for (const [alias, emoji] of Object.entries(SHORTCODE_ALIASES)) {
  SHORTCODE_TO_EMOJI.set(alias.toLowerCase(), emoji);
}

// Reverse lookup: emoji to primary shortcode name
export const EMOJI_TO_SHORTCODE: Map<string, string> = new Map(
  ALL_EMOJIS.map((e) => [e.emoji, e.name]),
);

// ═══════════════════════════════════════════════════════════════
// SEARCH FUNCTIONS
// ═══════════════════════════════════════════════════════════════

/**
 * Fuzzy search emojis by name or keywords
 */
export function searchEmojis(query: string): EmojiData[] {
  const lowerQuery = query.toLowerCase().trim();
  if (!lowerQuery) return ALL_EMOJIS;

  return ALL_EMOJIS.filter((e) => {
    const nameMatch = e.name.toLowerCase().includes(lowerQuery);
    const keywordMatch = e.keywords.some((k) =>
      k.toLowerCase().includes(lowerQuery),
    );
    return nameMatch || keywordMatch;
  });
}

// ═══════════════════════════════════════════════════════════════
// SHORTCODE CONVERSION
// ═══════════════════════════════════════════════════════════════

/**
 * Convert :shortcode: patterns to Unicode emoji.
 * Supports escaped colons: \:notashortcode:
 *
 * @example
 * convertShortcodes("Hello :smile:!") // "Hello 😄!"
 * convertShortcodes(":thumbsup: :fire:") // "👍 🔥"
 * convertShortcodes(":invalid:") // ":invalid:" (unchanged)
 * convertShortcodes("\\:smile:") // ":smile:" (escaped)
 */
export function convertShortcodes(text: string): string {
  // Match :word: patterns, capturing the shortcode name
  // Also match backslash-escaped patterns to skip them
  // Shortcodes can contain letters, numbers, underscores, and + or -
  // Note: We use a compatible approach (no lookbehind) for older browsers
  return text.replace(
    /(\\)?:([a-z0-9_+-]+):/gi,
    (match, escaped, shortcode: string) => {
      // If preceded by backslash, return without the backslash (escape sequence)
      if (escaped) {
        return `:${shortcode}:`;
      }
      const emoji = SHORTCODE_TO_EMOJI.get(shortcode.toLowerCase());
      return emoji || match; // Return original if no match
    },
  );
}

/**
 * Check if text contains unconverted shortcodes (for preview hints)
 */
export function hasShortcodes(text: string): boolean {
  // Check for :shortcode: patterns that are not escaped
  // Use compatible approach (no lookbehind) for older browsers
  const matches = text.match(/(\\)?:([a-z0-9_+-]+):/gi);
  if (!matches) return false;

  // Check if any matches are not escaped
  return matches.some((match) => !match.startsWith("\\"));
}

/**
 * Extract all shortcode matches from text (for autocomplete highlighting)
 */
export function extractShortcodes(
  text: string,
): Array<{ shortcode: string; start: number; end: number }> {
  const matches: Array<{ shortcode: string; start: number; end: number }> = [];
  const regex = /:([a-z0-9_+-]+):/gi;
  let match;

  while ((match = regex.exec(text)) !== null) {
    // Check if preceded by backslash (escaped)
    if (match.index > 0 && text[match.index - 1] === "\\") {
      continue;
    }
    const shortcode = match[1];
    if (shortcode) {
      matches.push({
        shortcode,
        start: match.index,
        end: match.index + match[0].length,
      });
    }
  }

  return matches;
}

// ═══════════════════════════════════════════════════════════════
// RECENT EMOJIS (localStorage)
// ═══════════════════════════════════════════════════════════════

const RECENT_EMOJIS_KEY = "commune_recent_emojis";
const MAX_RECENT = 16;

export function getRecentEmojis(): string[] {
  try {
    const stored = localStorage.getItem(RECENT_EMOJIS_KEY);
    return stored ? JSON.parse(stored) : [];
  } catch {
    return [];
  }
}

export function saveRecentEmoji(emoji: string): void {
  try {
    const recent = getRecentEmojis();
    const updated = [emoji, ...recent.filter((e) => e !== emoji)].slice(
      0,
      MAX_RECENT,
    );
    localStorage.setItem(RECENT_EMOJIS_KEY, JSON.stringify(updated));
  } catch {
    // Ignore localStorage errors
  }
}
