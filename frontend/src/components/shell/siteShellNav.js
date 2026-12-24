import {
  Award,
  Building2,
  BookOpen,
  Compass,
  GraduationCap,
  HandHeart,
  Heart,
  HeartHandshake,
  Languages,
  Link2,
  MessageCircle,
  ClipboardCheck,
  TreePine,
  ShoppingBag,
  Smile,
  UserRound,
  UsersRound,
  UtensilsCrossed,
} from 'lucide-react';

export const SITE_PRIMARY_NAV_ITEMS = [
  {
    key: 'agent',
    labelZh: '校园助手',
    labelEn: 'Campus assistant',
    to: '/agent',
    icon: MessageCircle,
    matchPrefixes: ['/agent'],
  },
  {
    key: 'confession',
    labelZh: '万能墙',
    labelEn: 'Wall',
    to: '/confession',
    icon: Heart,
    matchPrefixes: ['/confession'],
  },
  {
    key: 'square',
    labelZh: '广场',
    labelEn: 'Square',
    to: '/about',
    icon: Compass,
    matchPrefixes: [
      '/about/map',
      '/about/profile',
      '/about/algorithm',
      '/about/level-algorithm',
      '/about/campus',
      '/about/trending',
      '/about/admin/orgs',
    ],
    exact: true,
  },
  {
    key: 'treehole',
    labelZh: '树洞',
    labelEn: 'TreeHole',
    to: '/',
    icon: TreePine,
    matchPrefixes: ['/post/', '/posts/', '/treehole'],
    exact: true,
  },
  {
    key: 'shop', labelZh: '订水 / 超市', labelEn: 'Water & groceries', to: '/shop', icon: ShoppingBag, matchPrefixes: ['/shop'],
  },
  {
    key: 'canteen',
    labelZh: '食堂',
    labelEn: 'Canteen',
    to: '/eat',
    icon: UtensilsCrossed,
    matchPrefixes: ['/eat'],
  },
  {
    key: 'clubs',
    labelZh: '社团',
    labelEn: 'Clubs',
    to: '/about/club',
    icon: UsersRound,
    matchPrefixes: ['/about/club'],
  },
  {
    key: 'marketplace',
    labelZh: '二手',
    labelEn: 'Second Hand',
    to: '/about/second-hand',
    icon: ShoppingBag,
    matchPrefixes: ['/about/second-hand'],
  },
  {
    key: 'freshman-guide',
    labelZh: '新生指南',
    labelEn: 'Guide',
    to: '/about/freshman-guide',
    icon: BookOpen,
    matchPrefixes: ['/about/freshman-guide'],
  },
  {
    key: 'malay',
    labelZh: '马来语',
    labelEn: 'Malay',
    to: '/malay',
    icon: Languages,
    matchPrefixes: ['/malay'],
  },
  {
    key: 'errands',
    labelZh: '跑腿',
    labelEn: 'Errands',
    to: '/about/errands',
    icon: HandHeart,
    matchPrefixes: ['/about/errands'],
  },
  {
    key: 'date',
    labelZh: '交友',
    labelEn: 'Meet',
    to: '/about/date',
    icon: Smile,
    matchPrefixes: ['/about/date'],
  },
  {
    key: 'contribute',
    labelZh: '贡献站',
    labelEn: 'Contribute',
    to: '/about/contribute',
    icon: Award,
    matchPrefixes: ['/about/contribute'],
  },
  {
    key: 'join-us',
    labelZh: '加入我们',
    labelEn: 'Join Us',
    to: '/about/join-us',
    icon: HeartHandshake,
    matchPrefixes: ['/about/join-us'],
  },
  {
    key: 'friendly-links',
    labelZh: '友情链接',
    labelEn: 'Useful links',
    to: '/about/links',
    icon: Link2,
    matchPrefixes: ['/about/links'],
  },
  {
    key: 'myzone',
    labelZh: '我的',
    labelEn: 'My Zone',
    to: '/myzone',
    icon: UserRound,
    matchPrefixes: ['/myzone'],
  },
];

export const SITE_FRIENDLY_LINK_ITEMS = [
  {
    key: 'aska',
    labelZh: 'ASKA 报修',
    labelEn: 'ASKA Repairs',
    href: 'https://app.xmu.edu.my/Maintenance',
    icon: Building2,
  },
  {
    key: 'ac',
    labelZh: 'AC 系统',
    labelEn: 'AC System',
    href: 'https://ac.xmu.edu.my/',
    icon: GraduationCap,
  },
  {
    key: 'moodle',
    labelZh: 'Moodle',
    labelEn: 'Moodle',
    href: 'https://l.xmu.edu.my/',
    icon: BookOpen,
  },
  {
    key: 'checkin',
    labelZh: '签到系统',
    labelEn: 'Class Check-in',
    href: 'https://acad.xmu.edu.my/mobile',
    icon: ClipboardCheck,
  },
];

export function isSiteNavActive(pathname, item) {
  if (!pathname || !item) return false;

  if (item.to === '/' && pathname === '/') {
    return true;
  }

  if (Array.isArray(item.matchPrefixes) && item.matchPrefixes.some((prefix) => pathname.startsWith(prefix))) {
    return true;
  }

  if (item.exact) {
    return pathname === item.to;
  }

  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}
