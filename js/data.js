/* ==========================================================================
   Sunnyvale Wellness Hub — resource data
   --------------------------------------------------------------------------
   Everything the site shows lives in this one file, so volunteers can update
   it without touching the page code.

   To add a resource, copy any entry in RESOURCES and change the fields:
     id       unique short id (letters, numbers, dashes)
     name     what people call it
     cats     list of "category/subcategory" ids (see CATEGORIES below)
     desc     one or two plain, gentle sentences
     address  street address (optional; makes a "Directions" link)
     phone    phone number as people dial it (optional)
     email    email address (optional; shown on the resource's own page)
     text     text-message instructions (optional)
     url      website (optional; can be a page on this site, like calm.html)
     hours    hours or "Call for hours" (optional)
     cost     short cost label people will read, like "Free" (optional)
     costs    cost filters it belongs to: "free", "sliding", "lowincome"
     tags     short labels like "24/7", "Ages 12–25" (optional)
     for      who it is especially for — ids from AUDIENCES (optional)
     langs    languages offered besides English (optional)
     interp   true if they offer interpreters for any language
     featured true to show it in "Sunnyvale places to start" on the home page
     keywords extra search words (optional)

   Each resource gets its own page at resource.html?id=<id>, which shows all
   of these details. Details were last checked in December 2026.
   ========================================================================== */

const SITE = {
  name: "Sunnyvale Wellness Hub",
  lastReviewed: "December 2026",
  // Replace with the inbox that should receive "Suggest a resource" emails.
  contactEmail: "hello@sunnyvalewellbeing.org"
};

/* Need-based categories. The site is light, so `color` is a deep accent that
   reads well on cream. `flower` is the picture on the category's card: "sun",
   "daisy", "cosmos", "bluebell", "sunflower", "marigold", "blossom" or "lotus"
   (drawn by bloom() in js/app.js). */
const CATEGORIES = [
  {
    id: "now", name: "Get help now", short: "Help now", color: "#962244", flower: "sun",
    icon: "lifebuoy",
    blurb: "If you're in crisis or worried about someone, you can talk to a caring person right now — free, any time.",
    subs: [
      { id: "call", name: "Call or text, 24/7" },
      { id: "inperson", name: "Urgent in-person care" },
      { id: "youth", name: "For kids & teens" },
      { id: "home", name: "Not safe at home" }
    ]
  },
  {
    id: "counseling", name: "Counseling you can afford", short: "Counseling", color: "#095862", flower: "daisy",
    icon: "chat",
    blurb: "Therapy can cost $150–$200 a session. These places offer free, sliding-scale or Medi-Cal counseling instead.",
    subs: [
      { id: "local", name: "Counseling near Sunnyvale" },
      { id: "medi", name: "With Medi-Cal or no insurance" },
      { id: "online", name: "Low-cost & online therapy" },
      { id: "navigate", name: "Help choosing where to start" }
    ]
  },
  {
    id: "school", name: "School & teen stress", short: "School stress", color: "#553EA2", flower: "cosmos",
    icon: "book",
    blurb: "Grades, college pressure, not enough sleep. Free help at school, places made for teens, and people your age to talk to.",
    subs: [
      { id: "school", name: "Help at your school" },
      { id: "youth", name: "Teen & young adult centers" },
      { id: "talk", name: "Text or call someone" },
      { id: "tips", name: "Sleep & stress tips" }
    ]
  },
  {
    id: "work", name: "Job loss & career stress", short: "Job stress", color: "#20518C", flower: "bluebell",
    icon: "briefcase",
    blurb: "Layoffs and job worries weigh on the whole family. Get support for your mind and practical help finding what's next.",
    note: "Recently laid off? Ask your former employer's HR whether your Employee Assistance Program (EAP) still covers free counseling sessions. Some plans continue for a while after you leave.",
    subs: [
      { id: "talk", name: "Someone to talk to" },
      { id: "jobs", name: "Job search & training" },
      { id: "benefits", name: "Unemployment & health coverage" }
    ]
  },
  {
    id: "money", name: "Stressed about money or housing?", short: "Money & housing", color: "#7E3856", flower: "sunflower",
    icon: "home",
    blurb: "Rent, bills and debt can keep anyone up at night. Emotional support plus real help with rent, food and costs.",
    subs: [
      { id: "talk", name: "Someone to talk to" },
      { id: "basics", name: "Emergency money & food" },
      { id: "housing", name: "Rent & tenant help" },
      { id: "coverage", name: "Free health coverage" }
    ]
  },
  {
    id: "culture", name: "In your language & culture", short: "Language & culture", color: "#235B30", flower: "marigold",
    icon: "globe",
    blurb: "Talk with people who understand your language, your culture and your family — without having to explain everything.",
    subs: [
      { id: "chinese", name: "中文 · Chinese-speaking" },
      { id: "southasian", name: "हिन्दी · South Asian & Hindi-speaking" },
      { id: "spanish", name: "Español · Spanish-speaking" },
      { id: "vietnamese", name: "Tiếng Việt · Vietnamese & other Asian languages" },
      { id: "any", name: "Any language, with an interpreter" }
    ]
  },
  {
    id: "support", name: "Support groups & someone to talk to", short: "Support groups", color: "#8C285E", flower: "blossom",
    icon: "people",
    blurb: "You don't have to be in crisis to reach out. Warmlines, peer support and groups for people going through the same thing.",
    subs: [
      { id: "groups", name: "Support groups & peers" },
      { id: "warm", name: "Warmlines (not a crisis)" },
      { id: "grief", name: "Grief & loss" },
      { id: "family", name: "For families & caregivers" }
    ]
  },
  {
    id: "calm", name: "Everyday calm", short: "Everyday calm", color: "#125955", flower: "lotus",
    icon: "leaf",
    blurb: "Small things that help: a breathing exercise, sleep tips, quiet places in Sunnyvale and free apps.",
    subs: [
      { id: "tools", name: "Calming tools & apps" },
      { id: "places", name: "Calm places in Sunnyvale" },
      { id: "learn", name: "Learn & help someone else" }
    ]
  }
];

const AUDIENCES = [
  { id: "teens", name: "Teens & students", icon: "teen", blurb: "School stress, sleep, friendships and someone your age to talk to." },
  { id: "parents", name: "Parents & families", icon: "family", blurb: "Help for your child, and for you." },
  { id: "newcomers", name: "Immigrants & newcomers", icon: "globe", blurb: "Counselors who speak your language and understand your culture." },
  { id: "workers", name: "Workers & job seekers", icon: "briefcase", blurb: "Burnout, layoffs and career worries." },
  { id: "seniors", name: "Older adults", icon: "senior", blurb: "Loneliness, loss and caring for loved ones." },
  { id: "lgbtq", name: "LGBTQ+", icon: "heart", blurb: "Affirming support, any time." }
];

/* Cost filters. "Sliding scale" is explained everywhere it appears. */
const COSTS = [
  { id: "free", name: "Free", blurb: "No cost to you." },
  { id: "sliding", name: "Sliding scale", blurb: "The price is based on your income, so you pay what you can afford." },
  { id: "lowincome", name: "Low-income programs", blurb: "For people with Medi-Cal, no insurance or a lower income." }
];

/* Language filter. A resource matches if any word in `match` appears in its
   langs list. Resources with interp: true match every language. */
const LANG_FILTERS = [
  { id: "es", name: "Español", en: "Spanish", match: ["Spanish"] },
  { id: "zh", name: "中文", en: "Chinese", match: ["Mandarin", "Cantonese", "Chinese"] },
  { id: "hi", name: "हिन्दी", en: "Hindi", match: ["Hindi"] },
  { id: "vi", name: "Tiếng Việt", en: "Vietnamese", match: ["Vietnamese"] }
];

/* Plain, everyday words people type, mapped to words in the listings. */
const SYNONYMS = {
  "stressed": "stress", "stressful": "stress", "overwhelmed": "stress", "burnout": "stress", "burned out": "stress", "pressure": "stress",
  "anxious": "anxiety", "worried": "anxiety", "worry": "anxiety", "panic": "anxiety", "nervous": "anxiety",
  "sad": "depression", "depressed": "depression", "hopeless": "depression", "lonely": "loneliness", "alone": "loneliness",
  "therapy": "counseling", "therapist": "counseling", "counselor": "counseling", "psychologist": "counseling",
  "cheap": "sliding", "affordable": "sliding", "low cost": "sliding", "no insurance": "uninsured", "medicaid": "medi-cal",
  "suicide": "crisis", "suicidal": "crisis", "emergency": "crisis", "hotline": "crisis", "urgent": "crisis",
  "laid off": "layoff", "fired": "layoff", "lost my job": "layoff", "job loss": "layoff", "unemployed": "unemployment", "career": "job",
  "evicted": "eviction", "landlord": "tenant", "bills": "money", "debt": "money", "broke": "money",
  "exam": "school", "exams": "school", "grades": "school", "college": "school", "homework": "school", "student": "school", "teen": "teens", "kid": "youth", "kids": "youth", "child": "youth",
  "insomnia": "sleep", "can't sleep": "sleep", "cant sleep": "sleep", "tired": "sleep",
  "breathe": "breathing", "breath": "breathing", "relax": "calm", "meditation": "calm", "mindfulness": "calm",
  "died": "grief", "death": "grief", "loss": "grief",
  "mandarin": "chinese", "cantonese": "chinese", "indian": "south asian", "punjabi": "south asian", "espanol": "spanish", "latino": "spanish",
  "gay": "lgbtq", "lesbian": "lgbtq", "trans": "lgbtq", "queer": "lgbtq",
  "abuse": "domestic violence", "dv": "domestic violence", "unsafe": "domestic violence",
  "drugs": "substance use", "alcohol": "substance use", "drinking": "substance use", "addiction": "substance use",
  "parent": "parents", "family": "families", "caregiver": "caregivers", "elderly": "seniors", "senior": "seniors"
};

/* Popular searches shown under the big search box. */
const POPULAR = [
  { label: "Feeling overwhelmed", q: "stress" },
  { label: "Free counseling", href: "resources.html?c=counseling&cost=free" },
  { label: "Can't sleep", q: "sleep" },
  { label: "Lost my job", href: "resources.html?c=work" },
  { label: "Worried about rent", href: "resources.html?c=money" },
  { label: "中文", href: "resources.html?lang=zh" },
  { label: "हिन्दी", href: "resources.html?lang=hi" },
  { label: "Español", href: "resources.html?lang=es" }
];

const RESOURCES = [
  /* ---------------- Get help now ---------------- */
  {
    id: "988", name: "988 Suicide & Crisis Lifeline",
    cats: ["now/call", "culture/spanish", "culture/any"],
    desc: "Call or text 988 if you're struggling, feeling hopeless, or worried about someone. A trained counselor will listen without judging. In Santa Clara County, local calls are answered by county counselors who can send a mobile team if you need one.",
    phone: "988", text: "Text 988 · Chat at 988lifeline.org", url: "https://988lifeline.org", hours: "24 hours, 7 days",
    cost: "Free & confidential", costs: ["free"], tags: ["24/7", "Call, text or chat", "Press 2 for Spanish"],
    for: ["teens", "parents", "newcomers", "workers", "seniors", "lgbtq"], langs: ["Spanish"], interp: true,
    keywords: "suicide crisis hotline emergency depression hopeless mobile crisis team urgent stress anxiety"
  },
  {
    id: "crisis-text", name: "Crisis Text Line",
    cats: ["now/call", "now/youth", "school/talk"],
    desc: "Text with a trained crisis counselor when talking out loud feels too hard.",
    text: "Text HOME to 741741", url: "https://www.crisistextline.org", hours: "24 hours, 7 days",
    cost: "Free", costs: ["free"], tags: ["24/7", "Text only"], for: ["teens", "workers"],
    keywords: "text crisis help teens anxiety stress"
  },
  {
    id: "bhs", name: "Santa Clara County Behavioral Health Call Center",
    cats: ["counseling/medi", "counseling/navigate", "now/call", "culture/any"],
    desc: "The County's one number for mental health and substance use help. They'll listen, check what you need and connect you to free or low-cost counseling. Press 1 for crisis support if your phone has an out-of-area number.",
    phone: "1-800-704-0900", url: "https://bhsd.santaclaracounty.gov", hours: "24 hours, 7 days",
    cost: "Free to call; care is free or low-cost with Medi-Cal or no insurance", costs: ["free", "lowincome"],
    tags: ["24/7", "Interpreters in every language", "TTY 711"],
    for: ["teens", "parents", "newcomers", "workers", "seniors"], interp: true,
    keywords: "mental health counseling therapy referral medi-cal uninsured substance use alcohol drugs anxiety depression stress county"
  },
  {
    id: "bhuc", name: "Behavioral Health Urgent Care (County)",
    cats: ["now/inperson"],
    desc: "Walk-in mental health care for when you need help soon but are not in immediate danger. The location and hours have changed recently, so please call first.",
    address: "871 Enborg Ct., San Jose, CA 95128", phone: "408-885-7855", url: "https://bhsd.santaclaracounty.gov/behavioral-health-urgent-care-0",
    hours: "Daily — call to confirm hours and location", cost: "County service — ask about cost", costs: ["lowincome"],
    tags: ["Walk-in", "Call first"], for: ["workers", "seniors", "newcomers"], interp: true,
    keywords: "urgent care walk in crisis same day psychiatric"
  },
  {
    id: "trevor", name: "The Trevor Project",
    cats: ["now/youth", "school/talk", "support/warm"],
    desc: "Caring, affirming crisis support for LGBTQ+ young people by phone, text or chat.",
    phone: "1-866-488-7386", text: "Text START to 678-678", url: "https://www.thetrevorproject.org", hours: "24 hours, 7 days",
    cost: "Free", costs: ["free"], tags: ["LGBTQ+ youth", "24/7"], for: ["teens", "lgbtq"],
    keywords: "lgbtq gay trans queer youth crisis"
  },
  {
    id: "bill-wilson", name: "Bill Wilson Center — Youth Crisis Line",
    cats: ["now/youth", "school/youth"],
    desc: "A Santa Clara County line for young people and families. Call about stress, family conflict, grief, loneliness or hard times, and get connected to counseling.",
    phone: "408-850-6125", url: "https://www.billwilsoncenter.org", hours: "Call for current hours",
    cost: "Free", costs: ["free"], tags: ["Youth & families"], for: ["teens", "parents"],
    keywords: "youth crisis line teen family conflict counseling stress loneliness"
  },
  {
    id: "next-door", name: "Next Door Solutions to Domestic Violence",
    cats: ["now/home"],
    desc: "24-hour hotline for anyone being hurt or controlled by a partner. Counseling, safety planning, shelter and support groups.",
    phone: "408-279-2962", url: "https://www.nextdoor.org", hours: "Hotline 24 hours, 7 days",
    cost: "Free & confidential", costs: ["free"], tags: ["24/7"], for: ["parents", "newcomers"], langs: ["Spanish"],
    keywords: "domestic violence abuse partner safety shelter"
  },
  {
    id: "ywca", name: "YWCA Golden Gate Silicon Valley — Support Line",
    cats: ["now/home"],
    desc: "24-hour support for survivors of domestic violence and sexual assault, with counseling and advocacy.",
    phone: "1-800-572-2782", url: "https://yourywca.org", hours: "24 hours, 7 days",
    cost: "Free & confidential", costs: ["free"], tags: ["24/7"], for: ["parents", "teens"],
    keywords: "domestic violence sexual assault survivor"
  },
  {
    id: "maitri", name: "Maitri",
    cats: ["culture/southasian", "now/home", "support/warm"],
    desc: "A Bay Area nonprofit for South Asian families facing family conflict, emotional abuse, domestic violence or cultural isolation. Emotional support and peer counseling in many South Asian languages.",
    phone: "1-888-862-4874", url: "https://www.maitri.org", hours: "Live helpline weekday mornings; leave a message any time for a call back",
    cost: "Free & confidential", costs: ["free"], tags: ["South Asian community"], for: ["newcomers", "parents"],
    langs: ["Hindi", "Bengali", "Gujarati", "Marathi", "Punjabi", "Tamil", "Telugu", "Urdu"],
    keywords: "south asian indian pakistani desi family conflict abuse in-laws peer counseling hindi"
  },

  /* ---------------- Counseling you can afford ---------------- */
  {
    id: "lighthouse", name: "Lighthouse of Hope Counseling Center",
    cats: ["counseling/local", "money/talk"], featured: true,
    desc: "Community counseling for lower-income residents of Sunnyvale and Mountain View. Talk with a counselor about stress, anxiety, family or life changes.",
    address: "1515 Partridge Ave., Sunnyvale, CA 94087", phone: "408-716-8101",
    hours: "Call to make an appointment", cost: "For lower-income residents — ask about fees", costs: ["lowincome"],
    tags: ["In Sunnyvale"], for: ["parents", "workers", "newcomers", "seniors"],
    keywords: "counseling therapy low income sunnyvale mountain view anxiety depression stress family"
  },
  {
    id: "fcs", name: "Family & Children Services of Silicon Valley",
    cats: ["counseling/local", "work/talk"],
    desc: "Counseling for adults, couples, kids and teens. Sliding-scale fees if you don't have insurance, and they take most insurance and Employee Assistance Program (EAP) referrals.",
    address: "950 W. Julian St., San Jose, CA 95126", phone: "408-292-9353", url: "https://www.fcservices.org",
    hours: "Call for an appointment", cost: "Sliding scale; most insurance accepted", costs: ["sliding"],
    tags: ["Individual, couples & family", "EAP accepted"], for: ["parents", "teens", "workers"],
    keywords: "counseling therapy family couples teens sliding scale eap stress"
  },
  {
    id: "pacific-mv", name: "Pacific Clinics — Mountain View (formerly CHAC)",
    cats: ["counseling/local", "school/youth"],
    desc: "Mental health counseling for kids, teens and adults at the long-time CHAC office near Sunnyvale. Pacific Clinics took over CHAC's services in 2024.",
    address: "590 W. El Camino Real, Mountain View, CA 94040", url: "https://www.pacificclinics.org",
    hours: "Call or check the website", cost: "Ask about cost", costs: ["lowincome"],
    tags: ["Kids, teens & adults"], for: ["parents", "teens", "newcomers"],
    keywords: "chac counseling therapy mountain view youth family"
  },
  {
    id: "momentum", name: "Momentum for Health",
    cats: ["counseling/medi"],
    desc: "A large nonprofit offering county-funded mental health care for adults and young people, including counseling and urgent support.",
    phone: "408-261-7777", url: "https://momentumforhealth.org", hours: "Weekdays 8:30 AM – 5 PM",
    cost: "Medi-Cal & county-funded", costs: ["lowincome"], tags: ["Adults & youth"], for: ["workers", "newcomers", "seniors"],
    keywords: "mental health medi-cal county counseling psychiatry"
  },
  {
    id: "vhc-sunnyvale", name: "Valley Health Center Sunnyvale",
    cats: ["counseling/medi", "money/coverage"],
    desc: "The County clinic in Sunnyvale. Tell your doctor if you've been stressed, low or not sleeping — they can help or connect you to counseling. Financial help if you're uninsured.",
    address: "660 S. Fair Oaks Ave., Sunnyvale, CA 94086", phone: "408-885-5000", url: "https://scvmc.scvh.org/hospitals-clinics/valley-health-center-sunnyvale",
    hours: "Call for appointments", cost: "Low cost / Medi-Cal", costs: ["lowincome"],
    tags: ["In Sunnyvale", "County clinic"], for: ["parents", "newcomers", "seniors"], langs: ["Spanish", "Vietnamese", "Chinese"],
    keywords: "doctor clinic county medi-cal uninsured primary care sleep"
  },
  {
    id: "mayview", name: "MayView Community Health Center — Sunnyvale",
    cats: ["counseling/medi", "money/coverage"],
    desc: "Community clinic for the whole family. Fees on a sliding scale, with or without insurance or papers. Ask your provider about support for stress and mood.",
    address: "785 Morse Ave., Sunnyvale, CA 94085", phone: "408-746-0455", url: "https://www.ravenswoodfhn.org",
    hours: "Call for appointments", cost: "Sliding scale", costs: ["sliding", "lowincome"],
    tags: ["In Sunnyvale", "Uninsured welcome"], for: ["parents", "newcomers"], langs: ["Spanish"],
    keywords: "clinic doctor sliding scale uninsured undocumented"
  },
  {
    id: "open-path", name: "Open Path Collective",
    cats: ["counseling/online", "work/talk"],
    desc: "A nonprofit network of therapists who see clients for about $40–$70 a session (or $30 with a supervised student intern) after a one-time membership fee. In person near Sunnyvale or online.",
    url: "https://openpathcollective.org", hours: "Search and book online",
    cost: "Sliding scale: $30–$70 a session", costs: ["sliding"],
    tags: ["Online or in person", "Household income under $100k"], for: ["workers", "parents", "newcomers"],
    keywords: "therapy low cost online therapist sliding scale affordable private"
  },
  {
    id: "asianmhc", name: "Asian Mental Health Collaborative — Find a Therapist",
    cats: ["culture/chinese", "culture/southasian", "culture/vietnamese", "counseling/online"],
    desc: "A directory of Asian and Asian American therapists you can filter by language and location, plus a list of free therapy funds.",
    url: "https://www.asianmhc.org", hours: "Online directory",
    cost: "Varies by therapist — ask about sliding scale", costs: [],
    tags: ["Therapist directory"], for: ["newcomers", "workers", "parents"],
    keywords: "asian american therapist directory chinese indian korean vietnamese filipino culture"
  },
  {
    id: "samhin", name: "SAMHIN — South Asian Therapist Directory",
    cats: ["culture/southasian"],
    desc: "The South Asian Mental Health Initiative & Network lists South Asian therapists. Many speak South Asian languages and understand family expectations; check each listing.",
    url: "https://samhin.org", hours: "Online directory",
    cost: "Varies by therapist — ask about sliding scale", costs: [],
    tags: ["Therapist directory"], for: ["newcomers", "workers", "parents"],
    keywords: "south asian indian desi therapist hindi punjabi tamil telugu"
  },

  /* ---------------- Help choosing where to start ---------------- */
  {
    id: "bhnav", name: "Behavioral Health Navigator at Sunnyvale Community Services",
    cats: ["counseling/navigate", "money/talk", "support/groups"], featured: true,
    desc: "Not sure where to start? A peer navigator — someone with lived experience — will listen, answer your questions and connect you to local mental health, substance use and support group resources. In person at SCS or by phone.",
    address: "1160 Kern Ave., Sunnyvale, CA 94085", phone: "1-800-704-0900", text: "Press 4 for the Navigator · BHNavigator@hhs.sccgov.org",
    url: "https://bhsd.santaclaracounty.gov/node/2751", hours: "In person at SCS on Mondays, 1 – 4 PM; by phone other times",
    cost: "Free", costs: ["free"], tags: ["In Sunnyvale", "Peer support"],
    for: ["parents", "newcomers", "workers", "seniors"],
    keywords: "navigator peer support where to start help finding counseling questions sunnyvale community services scs"
  },
  {
    id: "211", name: "211 Bay Area",
    cats: ["counseling/navigate", "money/basics", "culture/any"],
    desc: "Dial 211 to talk to a person who can find local help for anything — counseling, food, rent or bills — in your language.",
    phone: "211", text: "Text your ZIP code to 898-211", url: "https://www.211bayarea.org", hours: "24 hours, 7 days",
    cost: "Free", costs: ["free"], tags: ["24/7", "Any language"], for: ["parents", "newcomers", "seniors", "workers"], interp: true,
    keywords: "211 referral information help line"
  },

  /* ---------------- School & teen stress ---------------- */
  {
    id: "ssd", name: "Sunnyvale School District — Student Health & Mental Health",
    cats: ["school/school"], featured: true,
    desc: "Free mental health support for Sunnyvale School District students (TK–8) from school counselors, psychologists, social workers and nurses, plus small groups on feelings and friendship skills. No cost to families, with or without insurance.",
    phone: "408-522-8200", url: "https://www.sesd.org/Page/5777", hours: "Ask your school's office or counselor",
    cost: "Free for families", costs: ["free"], tags: ["At school", "TK–8", "Insurance not required"], for: ["teens", "parents"],
    keywords: "school counselor psychologist elementary middle school student wellness kids children stress"
  },
  {
    id: "fuhsd", name: "Fremont Union High School District — Student Wellness",
    cats: ["school/school"],
    desc: "Sunnyvale's Fremont and Homestead High Schools are in this district. Talk to your school counselor; they can listen and refer you to free counseling through the district's School Linked Services.",
    url: "https://www.fuhsd.org/fs/pages/503", hours: "Visit your school counseling office",
    cost: "Free for students", costs: ["free"], tags: ["At school", "High school"], for: ["teens", "parents"],
    keywords: "high school counselor fremont homestead wellness student stress college pressure"
  },
  {
    id: "allcove", name: "allcove Youth Drop-In Centers",
    cats: ["school/youth", "support/groups", "counseling/local"],
    desc: "Welcoming centers made with young people, for ages 12–25. Talk with a therapist or a peer, get help with stress, school, relationships and more. Centers in Palo Alto and San Jose.",
    address: "2741 Middlefield Rd., Suite 102, Palo Alto, CA 94306", url: "https://www.allcove.org", hours: "Weekdays — check hours before you visit",
    cost: "Free or low cost", costs: ["free", "lowincome"], tags: ["Ages 12–25", "Peer support"], for: ["teens", "lgbtq"],
    keywords: "youth teen young adult drop in therapy peer support college students stress"
  },
  {
    id: "teen-line", name: "Teen Line",
    cats: ["school/talk", "support/warm"],
    desc: "Talk or text with a trained teen volunteer about anything — stress, school, friends, family. Adults are there to help if needed.",
    phone: "1-800-852-8336", text: "Text TEEN to 839863 (6 – 9 PM PT)", url: "https://didihirsch.org/teenline/", hours: "Calls 6 – 10 PM PT every night",
    cost: "Free & confidential", costs: ["free"], tags: ["Teens helping teens"], for: ["teens"],
    keywords: "teen peer support text talk stress school friends"
  },
  {
    id: "soluna", name: "Soluna — California's Free Mental Health App",
    cats: ["school/talk", "calm/tools"],
    desc: "A free app from the State of California for ages 13–25. One-on-one coaching, moderated peer groups and calming tools. No ads, no cost.",
    url: "https://solunaapp.com", hours: "Any time in the app",
    cost: "Free", costs: ["free"], tags: ["Ages 13–25", "Coaching"], for: ["teens"], langs: ["Spanish", "phone coaching in 19 languages"],
    keywords: "app coaching teen young adult free california phone stress"
  },
  {
    id: "sleep-tips", name: "Sleep & stress tips for students",
    cats: ["school/tips", "calm/tools"],
    desc: "Simple, doable ideas for better sleep, handling pressure and talking with your parents about stress. From this site.",
    url: "calm.html#sleep", cost: "Free", costs: ["free"], tags: ["On this site"], for: ["teens", "parents"],
    keywords: "sleep tired insomnia tips stress exams pressure grades"
  },
  {
    id: "library", name: "Sunnyvale Public Library",
    cats: ["calm/places", "school/tips"],
    desc: "A quiet, free place to study, read or just be. Teen programs, study rooms and books in many languages — including books about feelings and mental health.",
    address: "665 W. Olive Ave., Sunnyvale, CA 94086", phone: "408-730-7300", url: "https://www.library.sunnyvale.ca.gov",
    hours: "Mon–Thu 10 AM – 9 PM · Fri–Sat 10 AM – 6 PM · Sun 1 – 6 PM", cost: "Free", costs: ["free"],
    tags: ["In Sunnyvale", "Quiet study space", "Books in many languages"], for: ["teens", "parents", "seniors", "newcomers"],
    keywords: "library quiet study books teens calm place"
  },

  /* ---------------- Job loss & career stress ---------------- */
  {
    id: "novaworks", name: "NOVAworks Job Center",
    cats: ["work/jobs"],
    desc: "Free career coaching, job search workshops, resume and interview help, and funding for training — with people who understand how hard a layoff can be.",
    address: "456 W. Olive Ave., Sunnyvale, CA 94086", phone: "408-730-7232", url: "https://novaworks.org",
    hours: "Weekdays 8 AM – 5 PM", cost: "Free", costs: ["free"],
    tags: ["In Sunnyvale", "Layoff support", "Career coaching"], for: ["workers", "newcomers"],
    keywords: "job center career coaching resume interview workshop training layoff tech"
  },
  {
    id: "edd", name: "EDD — Unemployment Insurance",
    cats: ["work/benefits"],
    desc: "Apply for unemployment benefits soon after losing your job, so money worries don't pile up.",
    phone: "1-800-300-5616", url: "https://edd.ca.gov", cost: "Free to apply", costs: ["free"],
    tags: ["Apply online"], for: ["workers"], langs: ["Spanish", "Chinese", "Vietnamese"],
    keywords: "unemployment benefits laid off layoff edd claim"
  },
  {
    id: "caljobs", name: "CalJOBS",
    cats: ["work/jobs"],
    desc: "California's free job board and training finder.",
    url: "https://www.caljobs.ca.gov", cost: "Free", costs: ["free"], tags: ["Job listings"], for: ["workers"],
    keywords: "job board openings resume"
  },
  {
    id: "covered-ca", name: "Covered California",
    cats: ["work/benefits", "money/coverage"],
    desc: "Lost your work health insurance? You can usually sign up within 60 days of losing it. Plans include mental health care, and most people get help paying.",
    phone: "1-800-300-1506", url: "https://www.coveredca.com", hours: "Open enrollment Nov 1 – Jan 31, or within 60 days of losing coverage",
    cost: "Free help to enroll; financial help available", costs: ["lowincome"],
    tags: ["Health insurance"], for: ["workers", "parents", "newcomers"], langs: ["Spanish", "Chinese", "Vietnamese", "and more"],
    keywords: "health insurance lost coverage layoff cobra marketplace"
  },

  /* ---------------- Money & housing ---------------- */
  {
    id: "scs", name: "Sunnyvale Community Services",
    cats: ["money/basics", "money/housing", "money/talk"], featured: true,
    desc: "Sunnyvale's main safety-net nonprofit. Free groceries and emergency help with rent and utility bills — and home to the County's Behavioral Health Navigator on Mondays.",
    address: "1160 Kern Ave., Sunnyvale, CA 94085", phone: "408-738-4321", url: "https://svcs.org",
    hours: "Weekdays, closed midday. Call to confirm.", cost: "Free", costs: ["free", "lowincome"],
    tags: ["In Sunnyvale", "Rent & bill help"], for: ["parents", "seniors", "newcomers", "workers"], langs: ["Spanish"],
    keywords: "food pantry groceries rent help emergency financial assistance bills money"
  },
  {
    id: "calfresh-county", name: "CalFresh & Medi-Cal — Santa Clara County",
    cats: ["money/basics", "money/coverage", "work/benefits"],
    desc: "Apply for CalFresh food benefits and Medi-Cal. Medi-Cal covers counseling and mental health care at no or low cost.",
    phone: "1-877-962-3633", url: "https://benefitscal.com", hours: "Phone weekdays 8 AM – 5 PM; apply online any time",
    cost: "Free", costs: ["free", "lowincome"], tags: ["Apply online"], for: ["parents", "seniors", "newcomers", "workers"],
    langs: ["Spanish", "Vietnamese", "Chinese", "Tagalog"],
    keywords: "food stamps snap ebt medi-cal benefits health coverage insurance"
  },
  {
    id: "project-sentinel", name: "Project Sentinel",
    cats: ["money/housing"],
    desc: "Free help working things out with your landlord, and fair-housing help if you face discrimination.",
    phone: "408-720-9888", url: "https://www.housing.org", cost: "Free", costs: ["free"],
    tags: ["Tenant–landlord mediation"], for: ["parents", "seniors", "newcomers"],
    keywords: "tenant landlord rent dispute mediation eviction discrimination"
  },
  {
    id: "law-foundation", name: "Law Foundation of Silicon Valley",
    cats: ["money/housing"],
    desc: "Free legal help if you're facing eviction, plus help with benefits and immigration.",
    phone: "408-280-2424", url: "https://www.lawfoundation.org", cost: "Free", costs: ["free", "lowincome"],
    tags: ["Eviction help"], for: ["parents", "newcomers"], langs: ["Spanish", "Vietnamese"],
    keywords: "eviction lawyer legal aid tenant immigration rent"
  },
  {
    id: "here4you", name: "Here4You Shelter Hotline",
    cats: ["money/housing", "now/call"],
    desc: "If you have nowhere safe to sleep tonight, call for a shelter bed anywhere in Santa Clara County.",
    phone: "408-385-2400", hours: "Daily 9 AM – 7 PM", cost: "Free", costs: ["free"],
    tags: ["Shelter beds"], for: ["parents", "workers"],
    keywords: "shelter homeless bed housing"
  },
  {
    id: "vita", name: "Free Tax Prep — IRS VITA",
    cats: ["money/basics"],
    desc: "Volunteers prepare your taxes for free and help you get credits like CalEITC — often a welcome boost when money is tight.",
    phone: "1-800-906-9887", url: "https://irs.treasury.gov/freetaxprep/", hours: "February – April",
    cost: "Free", costs: ["free", "lowincome"], tags: ["Seasonal"], for: ["parents", "workers", "newcomers"],
    keywords: "taxes free tax preparation earned income credit money"
  },

  /* ---------------- Language & culture ---------------- */
  {
    id: "aaci", name: "AACI — Asian Americans for Community Involvement",
    cats: ["culture/chinese", "culture/vietnamese", "culture/spanish", "counseling/medi"],
    desc: "Culturally caring mental health services for Asian American and immigrant families. You may be asked to start with the County call center (1-800-704-0900) and request AACI.",
    address: "2400 Moorpark Ave., Suite 300, San Jose, CA 95128", phone: "408-975-2730", url: "https://aaci.org",
    hours: "Weekdays 8:30 AM – 5:30 PM", cost: "Medi-Cal & low-income programs", costs: ["lowincome"],
    tags: ["Asian American community"], for: ["newcomers", "parents", "seniors"], langs: ["Mandarin", "Vietnamese", "Spanish"],
    keywords: "asian chinese vietnamese immigrant refugee culture counseling family"
  },
  {
    id: "mekong", name: "Mekong Community Center",
    cats: ["culture/vietnamese"],
    desc: "Free counseling, support groups and case management for Vietnamese and Asian Pacific Islander residents of Santa Clara County — children, adults and seniors. In person or by video.",
    address: "2670 S. White Rd., Suite 200, San Jose, CA 95148", phone: "408-937-1553",
    hours: "Weekdays 8:30 AM – 5:30 PM", cost: "Free", costs: ["free"],
    tags: ["No citizenship requirement"], for: ["newcomers", "seniors", "parents"], langs: ["Vietnamese"],
    keywords: "vietnamese asian pacific islander counseling support group free"
  },
  {
    id: "mhacc", name: "Mental Health Association for Chinese Communities",
    cats: ["culture/chinese", "support/warm", "support/groups"],
    desc: "A Bay Area warmline and online support groups for Chinese-speaking families, in Mandarin, Cantonese and English.",
    phone: "1-800-881-8502", url: "https://www.mhacc-usa.org", hours: "Call for hours",
    cost: "Free", costs: ["free"], tags: ["Warmline", "Online groups"], for: ["newcomers", "parents", "seniors"],
    langs: ["Mandarin", "Cantonese"],
    keywords: "chinese mandarin cantonese warmline support group family"
  },
  {
    id: "chi", name: "El Camino Health — Chinese Health Initiative",
    cats: ["culture/chinese", "calm/learn"],
    desc: "Talks, classes and guides on emotional well-being for the Chinese community, including a Chinese-language mental health resource guide.",
    url: "https://www.elcaminohealth.org/community/chinese-health-initiative", hours: "See website for classes",
    cost: "Free", costs: ["free"], tags: ["Classes & guides"], for: ["newcomers", "parents", "seniors"], langs: ["Mandarin", "Cantonese"],
    keywords: "chinese community health classes emotional wellbeing guide mountain view"
  },

  /* ---------------- Support groups ---------------- */
  {
    id: "nami", name: "NAMI Santa Clara County",
    cats: ["support/groups", "support/family", "support/warm", "culture/chinese", "culture/spanish", "calm/learn"],
    desc: "Free support groups and classes for people living with mental health conditions and for their families. Family groups meet in several languages. Call the helpline for information and a listening ear.",
    phone: "408-453-0400", url: "https://namisantaclara.org", hours: "Helpline weekdays 10 AM – 6 PM (press 1)",
    cost: "Free", costs: ["free"], tags: ["Support groups", "Family classes"], for: ["parents", "seniors", "teens", "newcomers"],
    langs: ["Spanish", "Mandarin", "Cantonese", "Korean"],
    keywords: "support group family caregiver mental illness peer class helpline warmline"
  },
  {
    id: "ca-warmline", name: "California Peer-Run Warm Line",
    cats: ["support/warm"],
    desc: "Not in crisis, but need to talk? Call or text someone who has been there. Free emotional support for anyone in California.",
    phone: "1-855-600-9276", text: "Text 855-600-9276 · Chat online", url: "https://www.mentalhealthsf.org/peer-run-warmline/",
    hours: "Call or check the website for hours", cost: "Free", costs: ["free"],
    tags: ["Peer support"], for: ["workers", "seniors", "parents", "lgbtq"],
    keywords: "warmline warm line peer talk lonely loneliness support stress"
  },
  {
    id: "kara", name: "Kara — Grief Support",
    cats: ["support/grief"],
    desc: "Support after the death of someone you love — one-on-one peer counseling, grief groups for kids, teens and adults, and caregiver support.",
    address: "457 Kingsley Ave., Palo Alto, CA 94301", phone: "650-321-5272", url: "https://www.kara-grief.org",
    hours: "Mon–Thu 9 AM – 4 PM · Fri 9 AM – 1 PM", cost: "Call to ask about cost", costs: [],
    tags: ["Kids, teens & adults"], for: ["parents", "teens", "seniors"],
    keywords: "grief loss death died bereavement support group"
  },
  {
    id: "fca", name: "Family Caregiver Alliance",
    cats: ["support/family"],
    desc: "Caring for a loved one is hard. Free support, counseling and planning help for family caregivers.",
    phone: "1-800-445-8106", url: "https://www.caregiver.org", cost: "Free", costs: ["free"],
    tags: ["Caregivers"], for: ["seniors", "parents"],
    keywords: "caregiver caring for parent dementia respite burnout stress"
  },

  /* ---------------- Everyday calm ---------------- */
  {
    id: "breathe", name: "One-minute breathing exercise",
    cats: ["calm/tools"],
    desc: "A gentle animated guide to slow your breathing. Works on any phone, no sign-up, nothing to download.",
    url: "calm.html", cost: "Free", costs: ["free"], tags: ["On this site"], for: ["teens", "workers", "parents", "seniors"],
    keywords: "breathing breathe calm anxiety panic relax stress"
  },
  {
    id: "baylands", name: "Baylands Park & the Bay Trail",
    cats: ["calm/places"],
    desc: "Open space, wide skies and walking paths by the bay. Time outside is one of the simplest ways to lower stress.",
    address: "999 E. Caribbean Dr., Sunnyvale, CA 94089", url: "https://www.sunnyvale.ca.gov/recreation-and-community/parks-and-trails",
    cost: "Free; parking fee on some days", costs: ["free"], tags: ["In Sunnyvale", "Outdoors"], for: ["parents", "workers", "seniors"],
    keywords: "park walk nature outside bay trail calm stress"
  },
  {
    id: "parks-map", name: "Sunnyvale Parks & Trails Map",
    cats: ["calm/places"],
    desc: "Find a park near you for a short walk, a quiet bench or fresh air.",
    url: "https://www.sunnyvale.ca.gov/recreation-and-community/parks-and-trails/parks-and-facilities-map", cost: "Free", costs: ["free"],
    tags: ["In Sunnyvale"], for: ["parents", "seniors", "teens"],
    keywords: "park walk outside map"
  },
  {
    id: "help-someone", name: "How to help someone who's struggling",
    cats: ["calm/learn", "support/family"],
    desc: "Simple steps from 988 for checking in with a friend or family member: ask, listen, help them stay safe and stay connected.",
    url: "https://988lifeline.org/help-someone-else/", cost: "Free", costs: ["free"], tags: ["Guide"], for: ["parents", "teens", "workers"],
    keywords: "help a friend family member worried about someone warning signs"
  }
];
