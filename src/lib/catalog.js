// The overlays that come with Streamerz, OAuth providers and platform capabilities. Each overlay has a picture in
// public/images/overlays, taken by dev/overlay-pictures.mjs.

export const BUILTIN_OVERLAYS = [
  {
    slug: "theme-doodles", name: "Doodles", category: "sets",
    platforms: ["twitch", "kick", "youtube", "tiktok"],
    summary: "Hand-drawn doodles, fat letters and a cat that waits with your viewers.",
  },
  {
    slug: "theme-naturalist", name: "Naturalist", category: "sets",
    platforms: ["twitch", "kick", "youtube", "tiktok"],
    summary: "Flowers, birds and butterflies from old books. Every alert is a letter.",
  },
  {
    slug: "theme-arcana", name: "Arcana", category: "sets",
    platforms: ["twitch", "kick", "youtube", "tiktok"],
    summary: "A tarot reading by candlelight. Each alert turns a card.",
  },
  {
    slug: "theme-tiny-town", name: "Tiny Town", category: "sets",
    platforms: ["twitch", "kick", "youtube", "tiktok"],
    summary: "A pixel town where the people in chat are the villagers.",
  },
  {
    slug: "theme-meadow", name: "Meadow", category: "sets",
    platforms: ["twitch", "kick", "youtube", "tiktok"],
    summary: "A hillside cottage, wildflowers and drifting petals.",
  },
  {
    slug: "theme-afterglow", name: "Afterglow", category: "sets",
    platforms: ["twitch", "kick", "youtube", "tiktok"],
    summary: "A neon sunset, a mountain skyline and shooting stars.",
  },
  {
    slug: "theme-matrix", name: "Matrix", category: "sets",
    platforms: ["twitch", "kick", "youtube", "tiktok"],
    summary: "Green code rain and a pixel terminal.",
  },
  {
    slug: "alert-box", name: "Alert box", category: "alerts",
    platforms: ["twitch", "kick", "youtube", "tiktok"],
    summary: "Your picture, sound and words for each follow, sub, gift, cheer and raid.",
  },
  {
    slug: "alerts", name: "Alerts", category: "alerts",
    platforms: ["twitch", "kick", "youtube", "tiktok"],
    summary: "One card for each event, in the color of its platform.",
  },
  {
    slug: "tiktok-gifts", name: "TikTok gifts", category: "alerts",
    platforms: ["tiktok"],
    summary: "Who sent which gift, with a count that grows through a combo.",
  },
  {
    slug: "ad", name: "Ad break", category: "alerts",
    platforms: ["twitch"],
    summary: "The time left while Twitch plays an ad.",
  },
  {
    slug: "chat", name: "Chat overlay", category: "chat",
    platforms: ["twitch", "kick", "youtube", "tiktok"],
    summary: "The chat of every platform, with badges, emotes and replies.",
  },
  {
    slug: "danmaku", name: "Flying chat", category: "chat",
    platforms: ["twitch", "kick", "youtube", "tiktok"],
    summary: "Messages fly across the screen from right to left.",
  },
  {
    slug: "emote-wall", name: "Emote wall", category: "chat",
    platforms: ["twitch", "kick", "youtube", "tiktok"],
    summary: "The emotes of chat float up the screen.",
  },
  {
    slug: "chat-aloud", name: "Read chat aloud", category: "chat",
    platforms: ["twitch", "kick", "youtube", "tiktok"],
    summary: "Reads chat out loud on its own OBS source, with a caption.",
  },
  {
    slug: "studio", name: "Studio layers", category: "chat",
    platforms: ["twitch", "kick", "youtube", "tiktok"],
    summary: "Carved gold and velvet for League, logs and hanging signs for Minecraft. Chat, alerts and camera.",
  },
  {
    slug: "clock", name: "Clock", category: "clocks",
    platforms: ["local"],
    summary: "The time of day in the font you like.",
    studioKind: "clock",
  },
  {
    slug: "countdown-to", name: "Countdown to", category: "clocks",
    platforms: ["local"],
    summary: "Counts down to a day and time, then says so with a sound.",
    studioKind: "starting-soon",
  },
  {
    slug: "subathon", name: "Subathon", category: "goals",
    platforms: ["twitch"],
    summary: "Time that grows with subs and donations, even with the page closed.",
  },
  {
    slug: "goal", name: "Goal bar", category: "goals",
    platforms: ["twitch", "kick", "youtube", "tiktok"],
    summary: "Fills with follows, subs, cheers or coins, and remembers its count.",
    studioKind: "goal",
  },
  {
    slug: "top-gifters", name: "Top gifters", category: "goals",
    platforms: ["twitch"],
    summary: "Who gifted the most subs, period by period.",
  },
  {
    slug: "now-playing", name: "Now playing", category: "music",
    platforms: ["spotify"],
    summary: "Cover, title and progress of the song on Spotify. No login.",
    studioKind: "now-playing",
  },
  {
    slug: "song-queue", name: "Song request queue", category: "music",
    platforms: ["spotify"],
    summary: "The songs chat asked for, in order.",
  },
  {
    slug: "poll", name: "Poll", category: "interactive",
    platforms: ["twitch", "kick", "youtube", "tiktok"],
    summary: "Starts with !poll and counts the votes of every platform.",
  },
  {
    slug: "wheel", name: "Prize wheel", category: "interactive",
    platforms: ["twitch", "kick", "youtube", "tiktok"],
    summary: "Your own slices. !spin turns it.",
  },
  {
    slug: "chat-dock", name: "Chat dock", category: "docks",
    platforms: ["twitch", "kick", "youtube", "tiktok"],
    summary: "Read and answer chat inside OBS.",
  },
  {
    slug: "control-dock", name: "Buttons dock", category: "docks",
    platforms: ["obs"],
    summary: "A button in OBS for each of your actions.",
  },
  {
    slug: "sound-board", name: "Sound board", category: "docks",
    platforms: ["obs"],
    summary: "Sounds one click away, on their own OBS track.",
  },
  {
    slug: "viewers", name: "Viewer counter", category: "screens",
    platforms: ["twitch", "kick", "youtube", "tiktok"],
    summary: "Live viewers on each platform and in total.",
  },
  {
    slug: "starting-soon", name: "Starting soon", category: "screens",
    platforms: ["local"],
    summary: "Your picture, a countdown and music before the stream.",
    studioKind: "starting-soon",
  },
  {
    slug: "scene-banner", name: "Scene banner", category: "screens",
    platforms: ["obs"],
    summary: "Says which part of the show it is when the scene changes.",
  },
  {
    slug: "credits", name: "Credits roll", category: "screens",
    platforms: ["twitch", "kick", "youtube", "tiktok"],
    summary: "The people who followed, subbed and helped, as in a movie.",
  },
];

export const OAUTH_PROVIDERS = [
  {
    id: "twitch",
    name: "Twitch",
    mode: "Direct desktop + Managed web",
    defaultScopes: ["chat:read", "chat:edit", "channel:manage:broadcast", "moderator:read:followers"],
    roles: ["broadcaster", "bot"],
    notes: "Desktop already connects directly with broadcaster and bot roles. Web hub adds synced channel status and multi-device pairing.",
    productionGate: "Register production Twitch app callback URLs before public managed OAuth.",
  },
  {
    id: "kick",
    name: "Kick",
    mode: "Managed OAuth priority",
    defaultScopes: ["user:read", "channel:read", "chat:write"],
    roles: ["broadcaster", "bot"],
    notes: "Lets streamers connect Kick chat and events without manually creating their own Kick developer app.",
    productionGate: "Register owner-controlled Kick staging/production app and verify token refresh rotation.",
  },
  {
    id: "youtube",
    name: "YouTube",
    mode: "Google OAuth + Quota audit",
    defaultScopes: ["https://www.googleapis.com/auth/youtube.readonly", "https://www.googleapis.com/auth/youtube.force-ssl"],
    roles: ["broadcaster", "bot"],
    notes: "Separate consent from website Google sign-in. Powers live chat writes, Super Chats, and broadcast metadata.",
    productionGate: "Complete Google sensitive scope verification and YouTube API quota review.",
  },
  {
    id: "tiktok",
    name: "TikTok",
    mode: "Live reader + Login Kit",
    defaultScopes: ["user.info.basic"],
    roles: ["broadcaster"],
    notes: "Public live gift and chat reading works locally in desktop. Web account connection uses official Login Kit identity only.",
    productionGate: "Submit TikTok Login Kit app review for verified domain.",
  },
  {
    id: "spotify",
    name: "Spotify",
    mode: "Local app + Web API",
    defaultScopes: ["user-read-playback-state", "user-modify-playback-state", "user-read-currently-playing"],
    roles: ["broadcaster"],
    notes: "Now Playing works locally with zero login via OS media sessions. OAuth unlocks chat song requests (!sr), queue, and volume.",
    productionGate: "Requires Spotify extended quota approval for public multi-user OAuth.",
  },
];

export const CATEGORIES = [
  { id: "", label: "All categories" },
  { id: "sets", label: "Full sets" },
  { id: "alerts", label: "Alerts" },
  { id: "chat", label: "Chat" },
  { id: "clocks", label: "Clocks & Timers" },
  { id: "goals", label: "Goals & Subathon" },
  { id: "music", label: "Music" },
  { id: "interactive", label: "Interactive" },
  { id: "docks", label: "OBS Docks" },
  { id: "screens", label: "Screens & Counters" },
];
