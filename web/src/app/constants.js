/** 用户网页的固定文案与选项。 */
export const TYPE = {
  sightseeing: { label: '观光', icon: 'camera' },
  location: { label: '地点', icon: 'pin' },
  transport: { label: '交通', icon: 'route' },
  food: { label: '美食', icon: 'food' },
  hotel: { label: '住宿', icon: 'bed' },
  shopping: { label: '购物', icon: 'bag' },
  free: { label: '自由活动', icon: 'coffee' },
};
export const ACT_TYPES = ['sightseeing', 'location', 'transport', 'food', 'hotel', 'shopping', 'free'];
export const LOC_TAGS = {
  highSpeedRail: '高铁站', railStation: '火车站', metroStation: '地铁站', airport: '机场',
  busStop: '公交站', coachStation: '客运站', ferryTerminal: '码头', other: '其他',
};

export const CAT = {
  transport: { label: '交通', icon: 'route' },
  hotel: { label: '住宿', icon: 'bed' },
  food: { label: '餐饮', icon: 'food' },
  ticket: { label: '门票', icon: 'ticket' },
  shopping: { label: '购物', icon: 'bag' },
  other: { label: '其他', icon: 'more' },
};
export const BOOK = { flight: '机票', hotel: '酒店', train: '火车', other: '其他' };
export const BOOK_ICON = { flight: 'plane', hotel: 'bed', train: 'train', other: 'ticket' };
export const MOOD = { okay: '一般', fine: '还行', happy: '开心', surprised: '惊喜', unforgettable: '难忘' };
export const PACKING_TEMPLATE = [
  '身份证 / 护照', '充电器与充电宝', '换洗衣物', '舒适步行鞋', '洗漱包',
  '常用药', '防晒霜', '雨伞', '水杯', '相机 / 存储卡',
];
export const QUICK_TODOS = ['办理签证', '预订机票', '预订酒店', '兑换外币', '购买旅行保险', '下载离线地图'];
export const TIMES = ['09:00', '13:30', '18:30', '20:30'];
export const PHOTOS = {
  kyoto: { src: 'assets/stock/kyoto.jpg', w: 1280, h: 550, alt: '京都清水寺的朱红色三重塔与本堂' },
  dali: { src: 'assets/stock/dali.jpg', w: 1400, h: 788, alt: '大理洱海湖面上停歇的海鸥与远山' },
  chengdu: { src: 'assets/stock/chengdu.jpg', w: 1400, h: 933, alt: '成都的大熊猫在吃竹子' },
  chiangmai: { src: 'assets/stock/chiangmai.jpg', w: 1280, h: 853, alt: '清迈的金色佛塔寺庙' },
  iceland: { src: 'assets/stock/iceland.jpg', w: 1400, h: 933, alt: '冰岛斯科加瀑布与彩虹' },
  santorini: { src: 'assets/stock/santorini.jpg', w: 1400, h: 934, alt: '圣托里尼的蓝顶教堂与爱琴海' },
};
export const PLACES = {
  kyoto: ['京都', 'kyoto', '关西'],
  dali: ['大理', 'dali', '洱海'],
  chengdu: ['成都', 'chengdu'],
  chiangmai: ['清迈', 'chiang mai', 'chiangmai'],
  iceland: ['冰岛', 'iceland', '雷克雅未克'],
  santorini: ['圣托里尼', 'santorini'],
};
export const NAV = [
  { id: 'home', label: '首页', icon: 'home' },
  { id: 'trips', label: '行程', icon: 'suitcase' },
  { id: 'dests', label: '目的地', icon: 'compass' },
];
export const NAV_OF = { home: 'home', trips: 'trips', trip: 'trips', dests: 'dests', dest: 'dests', ai: 'trips' };
export const TITLES = { home: '首页', trips: '我的行程', trip: '行程详情', dests: '目的地', dest: '目的地', ai: 'AI 助手' };
export const TABS = [
  { id: 'plan', label: '安排', icon: 'list' },
  { id: 'todo', label: '待办', icon: 'checks' },
  { id: 'pack', label: '行李', icon: 'luggage' },
  { id: 'budget', label: '预算', icon: 'wallet' },
  { id: 'book', label: '预订', icon: 'ticket' },
  { id: 'journal', label: '日记', icon: 'book' },
  { id: 'members', label: '同行', icon: 'users' },
];
export const TAG_FILTERS = ['全部', '美食', '人文', '自然', '海岛', '慢生活', '古城', '夜市'];
export const AI_SUGGEST = [
  '京都 4 天,秋天看红叶,节奏慢一点',
  '大理 3 天,想骑行环洱海',
  '成都周末 3 天,主要为了吃',
  '冰岛 5 天自驾,冬天追极光',
];
export const CHAT_SUGGEST = ['第二天改成去博物馆', '第一天改成去咖啡馆', '加一天'];
export const PHONE_RE = /^1[3-9]\d{9}$/;
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
