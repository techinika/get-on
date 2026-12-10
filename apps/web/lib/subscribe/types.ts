export type SubscribeLayout =
  | "stacked"
  | "inline-bar"
  | "split-card"
  | "centered-banner"
  | "minimal-strip";

export type SubscribeDesign =
  | "surface"
  | "soft"
  | "accent"
  | "outline"
  | "dark";

export type SubscribeFieldConfig = {
  showName: boolean;
  showEmail: boolean;
  showPhone: boolean;
};

export type CampaignBrandingMode = "text" | "logo" | "none";

export type SubscribeSettings = SubscribeFieldConfig & {
  defaultLayout: SubscribeLayout;
  defaultDesign: SubscribeDesign;
  submitLabel: string;
  successMessage: string;
  fromName: string;
  brandingMode: CampaignBrandingMode;
  brandLogoUrl: string;
};

export type SubscriberStatus = "active" | "unsubscribed";

export type SubscriberRecord = {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  status: SubscriberStatus;
  sourcePage: string;
  formId: string | null;
  createdAt: string;
  updatedAt: string;
  unsubscribedAt: string | null;
};

export type CampaignRecord = {
  id: string;
  templateId: string | null;
  subject: string;
  preheader: string;
  html: string;
  createdAt: string;
  sentAt: string;
  recipientCount: number;
  sentCount: number;
  failedCount: number;
  status?: "sending" | "sent" | "partial";
};

export type SubscribeDataStore = {
  settings: SubscribeSettings;
  subscribers: SubscriberRecord[];
  campaigns: CampaignRecord[];
};

export type CampaignTemplate = {
  id: string;
  name: string;
  badge: string;
  description: string;
  subject: string;
  preheader: string;
  html: string;
};

export const SUBSCRIBE_LAYOUT_OPTIONS: Array<{
  value: SubscribeLayout;
  label: string;
  description: string;
}> = [
  {
    value: "inline-bar",
    label: "Inline bar",
    description: "Inputs and button arranged side by side on a clean strip.",
  },
  {
    value: "stacked",
    label: "Stacked card",
    description: "Header alongside a structured vertical signup card.",
  },
  {
    value: "split-card",
    label: "Split feature",
    description: "Editorial copy on the left with a bordered signup panel on the right.",
  },
  {
    value: "centered-banner",
    label: "Centered banner",
    description: "Focused centered callout built for high-visibility signups.",
  },
  {
    value: "minimal-strip",
    label: "Minimal strip",
    description: "Compact underline-style strip that blends neatly above a footer.",
  },
];

export const SUBSCRIBE_DESIGN_OPTIONS: Array<{
  value: SubscribeDesign;
  label: string;
  description: string;
}> = [
  { value: "surface", label: "Clean surface", description: "Crisp surface background with crisp border." },
  { value: "soft", label: "Soft tint", description: "Gentle tinted surface matching your theme palette." },
  { value: "accent", label: "Brand accent", description: "Bold primary color backdrop with high contrast text." },
  { value: "outline", label: "Framed outline", description: "Structured 2px architectural border framing." },
  { value: "dark", label: "High contrast", description: "Deep ink background with crisp light inputs." },
];

export const SUBSCRIBE_SETTINGS_DEFAULTS: SubscribeSettings = {
  showName: false,
  showEmail: true,
  showPhone: false,
  defaultLayout: "inline-bar",
  defaultDesign: "soft",
  submitLabel: "Subscribe",
  successMessage: "You're subscribed! Thanks for joining.",
  fromName: "",
  brandingMode: "text",
  brandLogoUrl: "",
};

export const SUBSCRIBE_CAMPAIGN_TEMPLATES: CampaignTemplate[] = [
  {
    id: "welcome-note",
    name: "Welcome Note",
    badge: "Onboarding",
    description: "Warm introduction for new subscribers explaining what to expect next.",
    subject: "Welcome — thanks for subscribing!",
    preheader: "Glad to have you with us. Here is what we share.",
    html: `<h2>Thanks for joining us</h2><p>We are delighted to welcome you to our community. Every update we send focuses on practical news, fresh openings, and subscriber-first perks.</p><ul><li>Early access to new releases and seasonal menus</li><li>Quiet, useful updates with zero noise</li><li>Direct reply whenever you have a question</li></ul><p>Reply to this email anytime to say hello or let us know what you would love to see next.</p>`,
  },
  {
    id: "product-launch",
    name: "Product or Service Launch",
    badge: "Announcement",
    description: "Highlight something brand new with room for a photo or product demo video.",
    subject: "Just launched: something new for you",
    preheader: "Take a closer look at our latest release.",
    html: `<h2>Introducing our newest arrival</h2><p>After months of refining every detail, it is finally ready. Designed with our subscribers in mind, you get first access before everyone else.</p><blockquote>"Built to save you time and bring thoughtful quality into your everyday routine."</blockquote><p>Use the image or video tools above to drop in a photo showcase or walkthrough clip, then share your link below.</p><p><a href="https://example.com">Explore what is new</a></p>`,
  },
  {
    id: "seasonal-offer",
    name: "Subscriber-Only Offer",
    badge: "Promotion",
    description: "Clean perk or seasonal offer with urgency and zero hype clutter.",
    subject: "A thank-you offer for our subscribers",
    preheader: "Enjoy your subscriber perk before Sunday.",
    html: `<h2>A little thank you from our team</h2><p>Because you subscribed to hear from us directly, we have set aside a special seasonal perk just for this list.</p><p><strong>How it works:</strong> Mention code <strong>SUBSCRIBER15</strong> when booking or checking out this week.</p><p>Availability is limited, so feel free to reserve your spot early or forward this note to a friend.</p>`,
  },
  {
    id: "monthly-digest",
    name: "Monthly Digest",
    badge: "Newsletter",
    description: "Structured roundup of highlights, stories, and upcoming dates.",
    subject: "This month's highlights & updates",
    preheader: "Three quick stories and dates worth saving.",
    html: `<h2>This month at a glance</h2><p>Here is a quick roundup of what we have been working on and what is coming up next month.</p><h3>1. Behind the scenes</h3><p>Share a short story or milestone from your team this month.</p><h3>2. Featured highlight</h3><p>Spotlight a customer favorite service, article, or resource.</p><h3>3. Save the date</h3><p>Let subscribers know about upcoming hours, workshops, or releases.</p>`,
  },
  {
    id: "event-invite",
    name: "Event or Video Showcase",
    badge: "Invitation",
    description: "Invite subscribers to an upcoming gathering, workshop, or video premiere.",
    subject: "You're invited: join our upcoming session",
    preheader: "Save your spot and watch our quick preview.",
    html: `<h2>Save your spot with us</h2><p>We are hosting an intimate session and would love for our subscribers to be in the room first.</p><ul><li><strong>When:</strong> Thursday at 6:00 PM</li><li><strong>Where:</strong> Our studio &amp; livestream</li><li><strong>Format:</strong> Short walkthrough followed by open Q&amp;A</li></ul><p>Embed a YouTube teaser or upload a short clip above to give subscribers a quick preview before they RSVP.</p>`,
  },
];
