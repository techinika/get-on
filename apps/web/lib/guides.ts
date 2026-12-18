type Guide = {
  path: string;
  title: string;
  description: string;
  steps: string[];
  template?: string;
};
export const guides: Guide[] = [
  {
    path: "ai-website-builder",
    title: "AI website builder",
    description:
      "Turn a description of your business into a draft you can edit. Choose the look, check the credit estimate and review each page before it goes live.",
    steps: [
      "Start with what you sell, who it helps and where you work. Include one action you want visitors to take.",
      "Describe the design in everyday terms. For example: warm colors, large photographs and a short contact form.",
      "You can leave while your draft is being written. Return to the website overview to check progress, finish any missing text and review the result.",
    ],
  },
  {
    path: "website-builder-for-small-business",
    title: "Website builder for small businesses",
    description:
      "Build a small business website that answers three questions: what you offer, where you work and how customers can reach you.",
    steps: [
      "Lead with the problem you solve. Put your main service and service area in the first sentence.",
      "Add examples of real work, prices you can honor and current opening hours.",
      "Try the contact options from a phone before sharing your web address.",
    ],
  },
  {
    path: "free-website-builder",
    title: "Free website builder",
    description:
      "Start with a free Get-On web address and publish a simple website without buying a domain.",
    steps: [
      "Pick a short address that matches your business name and is easy to say out loud.",
      "Fit the essentials on one page: a headline, an introduction, your main offer and a way to get in touch.",
      "Review the Free plan limits before choosing extra features. You can connect your own domain on an eligible paid plan.",
    ],
  },
  {
    path: "pricing",
    title: "Website builder pricing",
    description:
      "Compare website plans, included features and monthly prices in US dollars. Choose a prepaid term when you upgrade.",
    steps: [
      "Start with the number of websites and pages you need. Then compare storage, contact options and AI credits.",
      "Paid terms do not renew automatically. Review your invoice before paying.",
    ],
  },
  {
    path: "features",
    title: "Website builder features",
    description:
      "Explore the tools for designing, editing and publishing a website with Get-On.",
    steps: [
      "Start from a template or describe the business to the assistant. Both give you an editable draft.",
      "Review the mobile layout, page titles and search descriptions before publishing.",
    ],
  },
  {
    path: "how-it-works",
    title: "How to create your website",
    description:
      "From choosing a business name to sharing a live web address, follow the steps to launch a website with Get-On.",
    steps: [
      "Gather your logo, a few photos you own and the contact details you want to make public.",
      "Build a draft and check the preview. Publishing is a separate step so you can edit privately first.",
    ],
  },
  {
    path: "website-builder/restaurant",
    template: "restaurant",
    title: "Restaurant website builder",
    description:
      "Make your menu, hours and location easy to find from a phone.",
    steps: [
      "Group dishes by course and put prices alongside each item. Use text so visitors can read the menu without downloading a file.",
      "Show kitchen hours separately from opening hours when they differ. Explain how to request a table and when a booking is confirmed.",
    ],
  },
  {
    path: "website-builder/law-firm",
    template: "law-firm",
    title: "Law firm website builder",
    description:
      "Introduce your practice areas, attorneys and consultation process to potential clients.",
    steps: [
      "Organize practice areas around the questions clients ask. Include the jurisdictions where you practice.",
      "Explain what happens after a consultation request. Ask for basic contact details rather than confidential case information.",
    ],
  },
  {
    path: "website-builder/salon",
    template: "salon-beauty",
    title: "Salon website builder",
    description:
      "Help clients choose a treatment and request an appointment with your salon.",
    steps: [
      "List each treatment with its duration and any preparation clients should know about.",
      "Show recent work with permission. Include the salon location, opening hours and how clients can change an appointment.",
    ],
  },
  {
    path: "website-builder/photographer",
    template: "creative-studio",
    title: "Photography website builder",
    description:
      "Build a focused portfolio that helps clients decide whether your photography suits their event or campaign.",
    steps: [
      "Lead with your strongest photograph. Group work by shoot type and include a short caption about the assignment.",
      "Explain what a session includes, when clients receive their images and how to enquire about a date.",
    ],
  },
  {
    path: "website-builder/consultant",
    template: "starter",
    title: "Consulting website builder",
    description:
      "Describe your expertise, working process and first consultation in language your clients use.",
    steps: [
      "For each service, describe the starting problem, the work involved and the deliverable.",
      "Use a real case study with permission. End with a clear invitation to discuss a project and a short list of details to send.",
    ],
  },
  {
    path: "website-builder/church",
    template: "community-church",
    title: "Church website builder",
    description:
      "Help visitors plan their first visit and keep members informed about services and community activities.",
    steps: [
      "List service times, languages, directions and what families can expect when they arrive.",
      "Give each program a contact person and a clear next meeting date. Review the schedule after holidays.",
    ],
  },
  {
    path: "website-builder/online-shop",
    template: "boutique-shop",
    title: "Online shop website builder",
    description:
      "Create a product catalog with clear photos, prices and ordering instructions.",
    steps: [
      "Group products by category and include sizes, materials and available variations.",
      "Tell customers how to place an order, confirm availability and arrange payment or pickup. Explain delivery areas and return terms.",
    ],
  },
];
