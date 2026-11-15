/**
 * Categories of well-known services, for the Your Subscriptions category filter. A reference list,
 * not a guess: a service that isn't listed is "Other" (never assigned a category from its name's
 * wording). Matched on the whole name or its first words ("Netflix Premium" → Netflix); words
 * that are also ordinary names (Max, Box, Calm…) are left out so they never match by accident.
 * Pure, so it is tested on its own (supabase/tests/categories_lib.test.ts).
 */
export const CATEGORIES = [
  'Entertainment',
  'Music',
  'AI',
  'Productivity',
  'Design',
  'Developer tools',
  'Cloud storage',
  'Communication',
  'News & reading',
  'Education',
  'Health & fitness',
  'Gaming',
  'Shopping',
  'Security',
  'Other',
] as const;

export type Category = (typeof CATEGORIES)[number];

const SERVICES: Record<string, Category> = {
  netflix: 'Entertainment',
  'disney+': 'Entertainment',
  'disney plus': 'Entertainment',
  hulu: 'Entertainment',
  'hbo max': 'Entertainment',
  'prime video': 'Entertainment',
  'amazon prime': 'Shopping',
  'apple tv+': 'Entertainment',
  'apple tv': 'Entertainment',
  'paramount+': 'Entertainment',
  peacock: 'Entertainment',
  crunchyroll: 'Entertainment',
  'youtube premium': 'Entertainment',
  'youtube tv': 'Entertainment',
  twitch: 'Entertainment',
  spotify: 'Music',
  'apple music': 'Music',
  'youtube music': 'Music',
  tidal: 'Music',
  deezer: 'Music',
  soundcloud: 'Music',
  audible: 'News & reading',
  chatgpt: 'AI',
  openai: 'AI',
  anthropic: 'AI',
  perplexity: 'AI',
  midjourney: 'AI',
  grok: 'AI',
  'github copilot': 'Developer tools',
  github: 'Developer tools',
  vercel: 'Developer tools',
  netlify: 'Developer tools',
  heroku: 'Developer tools',
  supabase: 'Developer tools',
  jetbrains: 'Developer tools',
  slack: 'Communication',
  zoom: 'Communication',
  discord: 'Communication',
  telegram: 'Communication',
  notion: 'Productivity',
  'microsoft 365': 'Productivity',
  'office 365': 'Productivity',
  'google workspace': 'Productivity',
  evernote: 'Productivity',
  todoist: 'Productivity',
  trello: 'Productivity',
  asana: 'Productivity',
  grammarly: 'Productivity',
  calendly: 'Productivity',
  hubspot: 'Productivity',
  adobe: 'Design',
  'adobe creative cloud': 'Design',
  canva: 'Design',
  figma: 'Design',
  sketch: 'Design',
  dropbox: 'Cloud storage',
  icloud: 'Cloud storage',
  'icloud+': 'Cloud storage',
  'google one': 'Cloud storage',
  onedrive: 'Cloud storage',
  'new york times': 'News & reading',
  'the new york times': 'News & reading',
  substack: 'News & reading',
  kindle: 'News & reading',
  'kindle unlimited': 'News & reading',
  scribd: 'News & reading',
  duolingo: 'Education',
  coursera: 'Education',
  udemy: 'Education',
  skillshare: 'Education',
  masterclass: 'Education',
  'linkedin premium': 'Education',
  headspace: 'Health & fitness',
  strava: 'Health & fitness',
  peloton: 'Health & fitness',
  fitbit: 'Health & fitness',
  'xbox game pass': 'Gaming',
  'playstation plus': 'Gaming',
  'nintendo switch online': 'Gaming',
  'ea play': 'Gaming',
  nordvpn: 'Security',
  expressvpn: 'Security',
  '1password': 'Security',
  lastpass: 'Security',
  bitwarden: 'Security',
  'proton mail': 'Security',
  'proton vpn': 'Security',
  'monday.com': 'Productivity',
  'claude pro': 'AI',
  dashlane: 'Security',
};

function normalize(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** The listed category of a service, else "Other". The longest listed prefix wins. */
export function categoryOf(name: string): Category {
  const value = normalize(name);
  if (SERVICES[value]) {
    return SERVICES[value];
  }
  const words = value.split(' ');
  for (let length = words.length - 1; length >= 1; length -= 1) {
    const prefix = words.slice(0, length).join(' ');
    if (SERVICES[prefix]) {
      return SERVICES[prefix];
    }
  }
  return 'Other';
}
