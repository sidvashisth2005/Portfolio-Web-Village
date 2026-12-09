// What the admin can edit, section by section. Each field is [path, label, type, options]:
//   text · area (several lines) · num · url · email · color · bool · select (opts.choices)
//   img (a photo, uploaded) · file (opts.accept: pdf / audio) · tags (a list of words) · lines (a list of sentences)
// A list is { list: path, item: [fields], title(item), add() }. Paths inside a list's item are relative to the item.
// `hint` on a field shows under it; `rich: true` means *word* turns red on the site.

const RARITY = ['UR', 'SSR', 'SR', 'R'];
const uid = () => Math.random().toString(36).slice(2, 8);

export const SECTIONS = [
  {
    key: 'intro', kj: '顔', title: 'Intro', desc: 'Your name, headline and the first screen of both sites.',
    groups: [
      ['Name', [
        ['profile.first', 'First name', 'text'], ['profile.last', 'Last name', 'text'], ['profile.name', 'Full name (titles, SEO, AI clone)', 'text'],
        ['profile.initials', 'Initials on the seal', 'text', { max: 3 }],
      ]],
      ['Headline', [
        ['profile.headline', 'Headline', 'text', { hint: 'One line: what you are. Used by the AI clone and the 3D live board.' }],
        ['profile.role', 'Role under your name (header)', 'text'], ['profile.tagline', 'Tagline', 'text'], ['profile.taglineJp', 'Tagline in Japanese', 'text'],
        ['profile.classOf', 'Class of', 'text'],
      ]],
      ['First screen', [
        ['hero.eyebrow', 'Small line above your name', 'text'], ['hero.lede', 'Intro paragraph', 'area', { rich: true }],
        ['hero.ctaPrimary', 'Main button', 'text'], ['hero.ctaSecondary', 'Second button', 'text'],
        ['hero.rankNum', 'Big badge (e.g. #1)', 'text'], ['hero.rankLine', 'Badge line', 'text'], ['hero.rankSub', 'Badge small line', 'text'],
        ['hero.marqueeA', 'Scrolling band 1', 'text'], ['hero.marqueeB', 'Scrolling band 2', 'text'],
        ['hero.hint', 'Hint over the portrait', 'text'], ['hero.welcome', 'Welcome line (after the zoom-out)', 'text'],
      ]],
      ['Loading screen', [['loader.sub', 'Line under your name', 'text'], ['loader.year', 'Corner label', 'text']]],
      ['Photo', [['profile.avatar', 'Small round photo (3D header and study)', 'img', { max: 400 }]]],
    ],
  },
  {
    key: 'contact', kj: '連', title: 'Contact & links', desc: 'Email, phone, socials and your résumé.',
    groups: [
      ['Reach me', [
        ['profile.email', 'Email', 'email'], ['profile.phone', 'Phone', 'text'],
        ['profile.location', 'Location (full)', 'text'], ['profile.locationShort', 'Location (short)', 'text'],
      ]],
      ['Profiles', [['profile.linkedin', 'LinkedIn', 'url'], ['profile.github', 'GitHub', 'url', { hint: 'The live GitHub board reads the GITHUB_USER setting on Vercel, not this link.' }]]],
      ['Résumé', [['profile.resume', 'Résumé PDF', 'file', { accept: 'application/pdf', hint: 'Every “Résumé” button on both sites downloads this.' }]]],
    ],
  },
  {
    key: 'about', kj: '本', title: 'About', desc: 'The headline with photo squares, and the badges on lanyards.',
    groups: [
      ['Headline', [
        ['about.lines', 'Headline lines', 'lines', { hint: 'One line each. *word* is red. [[img/gallery/09.webp|alt text]] adds a red square that opens that photo.' }],
        ['about.lede', 'Paragraph', 'area', { rich: true }], ['about.hint', 'Small hint after it', 'text'],
      ]],
      ['Badges', [
        ['about.badges.0.event', 'Left badge: event', 'text'], ['about.badges.0.big', 'Left badge: big text', 'text'], ['about.badges.0.who', 'Left badge: small line', 'text'],
        ['about.badges.1.event', 'Right badge: event', 'text'], ['about.badges.1.big', 'Right badge: big text', 'text'], ['about.badges.1.who', 'Right badge: small line', 'text'],
      ]],
    ],
  },
  {
    key: 'sides', kj: '二', title: 'Two sides', desc: 'Strategist and builder: the word that flips, on both sites.',
    groups: [
      ['2D site', [
        ['duality.top', 'Label at the top', 'text'], ['duality.words.0', 'Word A (bends in 3D)', 'text'], ['duality.words.1', 'Word B', 'text'],
        ['duality.a.label', 'Side A label', 'text'], ['duality.a.text', 'Side A line', 'text'], ['duality.b.label', 'Side B label', 'text'], ['duality.b.text', 'Side B line', 'text'],
        ['duality.hint', 'Hint', 'text'],
      ]],
      ['3D village', [
        ['world.sides.kicker', 'Label', 'text'], ['world.sides.title', 'Title', 'text'], ['world.sides.intro', 'Line', 'text'],
        ['world.sides.a.title', 'Side A title', 'text'], ['world.sides.a.kj', 'Side A kanji', 'text'], ['world.sides.a.line', 'Side A line', 'text'], ['world.sides.a.items', 'Side A points', 'lines'],
        ['world.sides.b.title', 'Side B title', 'text'], ['world.sides.b.kj', 'Side B kanji', 'text'], ['world.sides.b.line', 'Side B line', 'text'], ['world.sides.b.items', 'Side B points', 'lines'],
      ]],
    ],
  },
  {
    key: 'stats', kj: '戦', title: 'Battle stats', desc: 'The collectible number cards (and the plaques in the village).',
    groups: [
      ['Section', [['sections.numbers.kicker', 'Label', 'text'], ['sections.numbers.title', 'Title', 'area', { rich: true, hint: '{stats} becomes the number of cards in words (Six).' }], ['sections.numbers.hint', 'Hint', 'text'], ['sections.numbers.secret', 'Secret-card hint', 'text'], ['sections.numbers.band', 'Background band', 'text']]],
    ],
    list: {
      path: 'stats', label: 'Cards', in3d: true, title: (s) => `${s.from !== undefined && s.from !== '' && s.from !== null ? `${s.from}→` : ''}${s.value}${s.suffix || ''} · ${s.label || ''}`,
      item: [
        ['value', 'Number', 'num'], ['from', 'Counts down from (optional)', 'num', { hint: 'Leave empty to count up from 0.' }], ['suffix', 'After the number (%, +)', 'text'],
        ['label', 'What it means', 'area'], ['kanji', 'Kanji', 'text'], ['meaning', 'Kanji meaning', 'text'], ['type', 'Type', 'text'],
        ['rarity', 'Rarity', 'select', { choices: RARITY }], ['stars', 'Stars (0–5)', 'num'], ['bar', 'Power bar (0 to 1)', 'num', { step: 0.05 }],
      ],
      add: () => ({ value: 10, suffix: '%', label: 'New number', bar: 0.5, kanji: '新', meaning: 'new', type: 'Build', rarity: 'SR', stars: 3 }),
    },
    extra: [['Secret card', [['specialCard.image', 'Photo', 'img'], ['specialCard.label', 'Line', 'text'], ['specialCard.meaning', 'Kanji meaning', 'text'], ['specialCard.type', 'Type', 'text'], ['specialCard.alt', 'Photo description', 'text'], ['specialCard.off', 'Hide the secret card', 'bool']]]],
  },
  {
    key: 'projects', kj: '技', title: 'Projects', desc: 'Special moves: each project, its photo, numbers and links.',
    groups: [['Section', [['sections.moves.kicker', 'Label', 'text'], ['sections.moves.title', 'Title', 'area', { rich: true }]]]],
    list: {
      path: 'moves', label: 'Projects', in3d: true, title: (m) => m.title,
      item: [
        ['title', 'Title', 'text'], ['label', 'Short name (tab)', 'text'], ['category', 'Category', 'text'],
        ['image', 'Photo', 'img'], ['big', 'Big number', 'text'], ['bigLabel', 'What the number means', 'text'], ['award', 'Award (optional)', 'text'],
        ['bullets', 'Points', 'lines'], ['tags', 'Tools and tags', 'tags'], ['github', 'Link (GitHub or live)', 'url'],
        ['kanji', 'Kanji', 'text'], ['kanjiMeaning', 'Kanji meaning', 'text'], ['technique', 'Technique name', 'text'],
      ],
      add: () => ({ id: uid(), kanji: '新', kanjiMeaning: 'new', label: 'New', title: 'New project', category: '', technique: '', big: '', bigLabel: '', award: '', image: '', github: '', tags: [], bullets: [] }),
    },
  },
  {
    key: 'experience', kj: '修', title: 'Experience', desc: 'Internships and roles, newest first.',
    groups: [['Section', [['sections.training.kicker', 'Label', 'text'], ['sections.training.title', 'Title', 'area', { rich: true, hint: '{stages} becomes the number of stages in words (Four).' }], ['sections.training.skills', 'Skills label', 'text']]]],
    list: {
      path: 'dojos', label: 'Roles (newest first)', in3d: true, title: (d) => `${d.short || d.company} · ${d.period || ''}`,
      item: [
        ['company', 'Company', 'text'], ['name', 'Display name (optional)', 'text'], ['short', 'Short name (track)', 'text'],
        ['role', 'Role', 'text'], ['where', 'Where', 'text'], ['period', 'Period (ends with the year)', 'text'],
        ['metric', 'Big number', 'text'], ['metricLabel', 'What it means', 'text'], ['classChange', 'Growth (e.g. Intern → Team Lead)', 'text'],
        ['brief', 'Points shown on the card', 'lines'], ['skills', 'Skills', 'tags'], ['notes', 'Full detail (for the AI clone)', 'lines'],
      ],
      add: () => ({ company: 'New company', short: 'New', role: 'Role', where: 'Remote', period: 'Jan – Mar 2027', metric: '', metricLabel: '', skills: [], brief: [], notes: [] }),
    },
  },
  {
    key: 'awards', kj: '栄', title: 'Awards', desc: 'The trophy room.',
    groups: [['Section', [['sections.training.awardsKicker', 'Label', 'text'], ['sections.training.awardsTitle', 'Title', 'text']]]],
    list: { path: 'awards', label: 'Awards', title: (a) => a.title, item: [['title', 'Title', 'text'], ['scope', 'Scope (National…)', 'text'], ['desc', 'Description', 'area']], add: () => ({ title: 'New award', scope: 'National', desc: '' }) },
  },
  {
    key: 'leadership', kj: '外', title: 'Side quests', desc: 'Leadership, clubs and events.',
    groups: [
      ['Section', [['sections.training.questsKicker', 'Label', 'text'], ['sections.training.questsTitle', 'Title', 'text']]],
      ['Quests', [['leadership', 'One per line: “Title: what you did”', 'lines']]],
    ],
  },
  {
    key: 'education', kj: '学', title: 'Education', desc: 'Degrees, schools and certifications.',
    groups: [['Certifications', [['certifications', 'Certifications (one line)', 'area']]]],
    list: { path: 'education', label: 'Education', title: (e) => e.title || e.detail, item: [['title', 'Degree (bold line)', 'text'], ['detail', 'School · years · score', 'text']], add: () => ({ title: '', detail: '' }) },
  },
  {
    key: 'gallery', kj: '写', title: 'Photos', desc: 'The flashback spiral, the photo orbit and the village’s photo grove.',
    groups: [['Section', [['sections.flashbacks.title', 'Title', 'text', { rich: true }], ['sections.flashbacks.quote', 'Quote', 'text'], ['sections.flashbacks.counter', 'Counter end', 'text'], ['sections.flashbacks.note', 'Note', 'text', { hint: '{#photos} becomes the number of photos.' }], ['world.flashbacks.title', '3D: title', 'text'], ['world.flashbacks.lede', '3D: line', 'text']]]],
    list: { path: 'gallery', label: 'Photos', grove: true, grid: true, multi: 'src', title: (g) => g.caption, item: [['src', 'Photo', 'img', { max: 1600 }], ['caption', 'Caption', 'text']], add: () => ({ src: '', caption: '' }) },
  },
  {
    key: 'podcast', kj: '放', title: 'Podcast', desc: 'The On air section: title, clip and episodes.',
    groups: [
      ['2D site', [['sections.onair.title', 'Title', 'area', { rich: true }], ['sections.onair.playerTitle', 'Player line', 'text'], ['sections.onair.clipLabel', 'Player label', 'text'], ['sections.onair.audio', 'Audio clip', 'file', { accept: 'audio/*' }]]],
      ['3D village', [['world.onair.title', 'Title', 'text'], ['world.onair.intro', 'Line', 'text']]],
    ],
    list: { path: 'episodes', label: 'Episodes', title: (e) => `${e.ep} · ${e.title}`, item: [['ep', 'Number (EP 05)', 'text'], ['title', 'Title', 'text']], add: () => ({ ep: 'EP 0', title: 'New episode' }) },
  },
  {
    key: 'linkedin', kj: '告', title: 'LinkedIn posts', desc: 'The live board in the 3D village shows your latest three.',
    list: { path: 'linkedinPosts', label: 'Posts (newest first)', title: (x) => `${x.date || ''} · ${x.text || ''}`, item: [['date', 'Date (YYYY-MM-DD)', 'text'], ['text', 'First line or two', 'area'], ['url', 'Link to the post', 'url']], add: () => ({ date: new Date().toISOString().slice(0, 10), text: '', url: '' }) },
  },
  {
    key: 'footer', kj: '続', title: 'Closing & availability', desc: 'The last card on the 2D site, and the end of the 3D tour.',
    groups: [
      ['2D site', [['footer.tagA', 'Big line 1', 'text'], ['footer.tagB', 'Big line 2 (red)', 'text'], ['footer.lede', 'Availability', 'area'], ['footer.cta', 'Button', 'text'], ['footer.credit', 'Credit line', 'text'], ['footer.photo', 'Photo (cut-out, transparent PNG or WebP)', 'img']]],
      ['3D village', [['world.contact.kicker', 'Label', 'text'], ['world.contact.title', 'Title', 'text'], ['world.contact.lede', 'Availability', 'area'], ['world.index', 'Index card line', 'area']]],
    ],
  },
  {
    key: 'world', kj: '村', title: '3D village texts', desc: 'The words on the first stops of the 3D tour.',
    groups: [
      ['Arrival', [['world.loader', 'Loading line', 'text'], ['world.welcomeSub', 'Welcome small line', 'text']]],
      ['Headquarters', [['world.about.kicker', 'Label', 'text'], ['world.about.title', 'Title', 'text'], ['world.about.lede', 'Line', 'text']]],
      ['The monument', [['world.monument.kicker', 'Label', 'text'], ['world.monument.title', 'Title', 'text'], ['world.monument.lede', 'Line', 'area']]],
      ['The tournament', [['world.tournament.kicker', 'Label', 'text'], ['world.tournament.title', 'Title', 'text'], ['world.tournament.lede', 'Line', 'area']]],
      ['Rank', [['world.rank.kicker', 'Label', 'text'], ['world.rank.num', 'Big number', 'text'], ['world.rank.of', 'Under it', 'text'], ['world.rank.lede', 'Paragraph', 'area'], ['world.rank.meta', 'Small line', 'text']]],
    ],
    list: { path: 'world.about.facts', label: 'Headquarters facts', title: (f) => `${f.big} ${f.text}`, item: [['big', 'Big', 'text'], ['text', 'Line', 'text']], add: () => ({ big: '', text: '' }) },
  },
  { key: 'layout', kj: '構', title: 'Layout & blocks', desc: 'Order the 2D site’s sections, hide some, add your own blocks.', custom: 'layout' },
  {
    key: 'theme', kj: '色', title: 'Theme & banner', desc: 'The accent colours, and an announcement strip.',
    groups: [
      ['Colours', [['theme.crimson', 'Accent (red)', 'color'], ['theme.crimsonHot', 'Accent, bright', 'color'], ['theme.ki', 'Highlight (gold)', 'color']]],
      ['Announcement', [['banner.on', 'Show the announcement', 'bool'], ['banner.text', 'Text', 'text'], ['banner.label', 'Button', 'text'], ['banner.link', 'Link (or #contact)', 'url']]],
    ],
  },
  {
    key: 'seo', kj: '索', title: 'Search & sharing', desc: 'How the site appears on Google, LinkedIn and WhatsApp.',
    groups: [['Search', [['seo.title', 'Page title', 'text', { max: 70 }], ['seo.description', 'Description', 'area', { max: 170 }], ['seo.jobTitle', 'Job title', 'text'], ['seo.alumniOf', 'University', 'text'], ['seo.award', 'Top award', 'text']]],
      ['Sharing card', [['seo.ogTitle', 'Title', 'text'], ['seo.ogDescription', 'Description', 'area'], ['seo.ogImage', 'Image (1200 × 630)', 'img', { max: 1200 }]]]],
  },
  { key: 'inbox', kj: '巻', title: 'Inbox', desc: 'Messages people sent from the site.', custom: 'inbox', noEdit: true },
  { key: 'history', kj: '暦', title: 'History', desc: 'Every published version. Put an old one back in one click.', custom: 'history', noEdit: true },
];

export const LAYOUT_NAMES = { about: 'About', duality: 'Two sides', numbers: 'Battle stats', moves: 'Projects', training: 'Experience · awards · side quests', flashbacks: 'Photo spiral', onair: 'Podcast' };
export const newBlock = () => ({ id: uid(), kicker: '新 · New', title: 'A new *block*', text: 'Write something here.', image: '', imageSide: 'right', alt: '', button: { label: '', href: '' }, menu: '', menuJp: '' });
