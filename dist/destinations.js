import {asiaCities} from './asia.js';
import {photoSubjects} from './destination-photos.js';

export const originAirports = {
  深圳: 'SZX', 上海: 'SHA', 北京: 'BJS', 广州: 'CAN', 杭州: 'HGH', 成都: 'CTU',
};

// A missing airport code means the city is browsable and needs a ground connection.
const entries = [
  ['xiamen', '厦门', 'XMN', '海边', '厦门双子塔', '走到沙坡尾，沿海看双子塔。', true],
  ['chengdu', '成都', 'CTU', '美食', '大熊猫繁育基地', '去熊猫基地看大熊猫，再吃一顿火锅。', true],
  ['guilin', '桂林', 'KWL', '山野', '兴坪漓江', '从兴坪看漓江绕过村落和峰林。', true],
  ['chongqing', '重庆', 'CKG', '美食', '洪崖洞夜景', '从千厮门大桥看江边灯火，再去吃火锅。', true],
  ['haikou', '海口', 'HAK', '海边', '假日海滩', '沿西海岸散步，再去骑楼老街喝老爸茶。', true],
  ['kunming', '昆明', 'KMG', '山野', '滇池红嘴鸥', '冬天到滇池大堤，看红嘴鸥贴着水面飞。', true],
  ['dali', '大理', 'DLU', '山野', '崇圣寺三塔', '看苍山下的三塔，沿洱海骑一小段。', true],
  ['qingdao', '青岛', 'TAO', '海边', '五四广场', '在五四广场看红色的「五月的风」，再沿浮山湾走到奥帆中心。', true],
  ['beijing', '北京', 'BJS', '城市', '故宫太和殿', '从中轴线走进故宫，看太和殿的金瓦和汉白玉台基。'],
  ['shanghai', '上海', 'SHA', '城市', '外滩 · 陆家嘴', '傍晚站在外滩，隔着黄浦江看东方明珠和陆家嘴天际线。'],
  ['guangzhou', '广州', 'CAN', '美食', '广州塔夜景', '入夜到珠江边，抬头看广州塔亮起彩灯。'],
  ['shenzhen', '深圳', 'SZX', '城市', '深圳市民中心', '看市民中心舒展的屋顶和身后的福田楼群。'],
  ['hangzhou', '杭州', 'HGH', '山野', '西湖 · 雷峰夕照', '傍晚到西湖边，看雷峰塔的轮廓映在湖面上。'],
  ['wuhan', '武汉', 'WUH', '美食', '黄鹤楼', '晴天登蛇山，从台阶下就能望见黄鹤楼的整座楼体。'],
  ['suzhou', '苏州', null, '城市', '拙政园', '沿着拙政园的池塘散步，看柳荫、荷叶和临水亭台。'],
  ['xian', '西安', 'XIY', '城市', '西安城墙 · 安远门', '从北门看灯光勾出城楼的轮廓，再沿城墙走一段。'],
  ['nanjing', '南京', 'NKG', '城市', '夫子庙 · 秦淮夜景', '夜里沿夫子庙的河岸走，看看秦淮河里的灯火倒影。'],
  ['changsha', '长沙', 'CSX', '美食', '橘子洲 · 青年毛泽东雕塑', '沿湘江走到橘子洲头，看看掩映在绿树间的青年雕塑。'],
  ['tianjin', '天津', 'TSN', '城市', '海河 · 天津之眼', '沿海河走到永乐桥，看摩天轮和两岸天际线。'],
  ['wuxi', '无锡', 'WUX', '山野', '鼋头渚', '沿太湖走到鼋头渚，春天可以赏樱。'],
  ['fuzhou', '福州', 'FOC', '美食', '三坊七巷 · 南后街', '从南后街牌坊走进三坊七巷，沿老街找鱼丸和肉燕。'],
  ['jinan', '济南', 'TNA', '城市', '趵突泉', '从趵突泉走到大明湖，看老城的泉水。'],
  ['dalian', '大连', 'DLC', '海边', '星海湾跨海大桥', '在星海广场吹海风，入夜看跨海大桥亮灯。'],
  ['shenyang', '沈阳', 'SHE', '城市', '沈阳故宫', '逛沈阳故宫，再从中街走到大帅府。'],
  ['haerbin', '哈尔滨', 'HRB', '城市', '圣索菲亚教堂', '到索菲亚广场看红砖墙、绿色圆顶和塔尖。'],
  ['changchun', '长春', 'CGQ', '城市', '伪满皇宫博物院 · 同德殿', '从同德殿前的庭园往里走，逛建筑和历史展览。'],
  ['nanchang', '南昌', 'KHN', '城市', '滕王阁', '登滕王阁看赣江，再尝拌粉和瓦罐汤。'],
  ['guiyang', '贵阳', 'KWE', '美食', '甲秀楼夜景', '入夜沿南明河看甲秀楼和石桥亮灯，再进巷子吃酸汤。'],
  ['nanning', '南宁', 'NNG', '美食', '青秀山 · 龙象塔观景', '沿青秀山林间步道上龙象塔，俯瞰邕江的弯道。'],
  ['urumqi', '乌鲁木齐', 'URC', '美食', '新疆国际大巴扎夜景', '等大巴扎亮灯再去逛，找烤包子和街头烤串。'],
  ['zhuhai', '珠海', 'ZUH', '海边', '珠海日月贝', '沿情侣路看海，也能从岸上望见日月贝的贝壳轮廓。'],
  ['shaoxing', '绍兴', null, '城市', '八字桥', '到八字桥沿河走一走，看看白墙灰瓦和水上的乌篷船。'],
  ['jiaxing', '嘉兴', 'JNH', '城市', '乌镇西栅', '沿西栅的河道散步，看木楼临水、摇橹船过桥。'],
  ['changzhou', '常州', 'CZX', '城市', '中华恐龙园', '从两只巨型恐龙守着的大门进去，一天从恐龙馆玩到主题游乐区。'],
  ['xuzhou', '徐州', 'XUZ', '美食', '云龙湖', '沿着云龙湖湖边走，傍晚再进城吃徐州烧烤。'],
  ['yangzhou', '扬州', 'YTY', '美食', '瘦西湖', '吃完早茶去瘦西湖和东关街。'],
  ['sanya', '三亚', 'SYX', '海边', '亚龙湾', '沿亚龙湾的沙滩走一段，看浪花、海湾和远处的山。'],
  ['lijiang', '丽江', 'LJG', '山野', '玉龙雪山', '从丽江古城去雪山，也可以慢逛束河。'],
  ['jinghong', '西双版纳', 'JHG', '山野', '景洪大金塔夜景', '入夜到星光夜市，顺着灯火走到景洪大金塔。'],
  ['shangrila', '香格里拉', 'DIG', '山野', '松赞林寺', '去松赞林寺和独克宗古城，留时间适应海拔。'],
  ['zhangjiajie', '张家界', 'DYG', '山野', '武陵源', '在武陵源看石柱峰林，或坐索道上天门山。'],
  ['huangshan', '黄山', 'TXN', '山野', '黄山风景区', '可以上山看云海，也能去宏村逛徽派老宅。'],
  ['jiuzhaigou', '九寨沟', 'JZH', '山野', '九寨沟风景区', '沿栈道看彩池和瀑布，给机场接驳留时间。'],
  ['dunhuang', '敦煌', 'DNH', '山野', '鸣沙山月牙泉', '走到沙丘高处，往下看月牙泉和沙山环抱的绿洲。'],
  ['luoyang', '洛阳', 'LYA', '城市', '龙门石窟 · 奉先寺', '到伊河西岸看奉先寺，石壁上的卢舍那大佛和造像依山排开。'],
  ['lhasa', '拉萨', 'LXA', '城市', '布达拉宫', '在八廓街散步，留出适应高原的时间。'],
  ['kashgar', '喀什', 'KHG', '美食', '喀什古城', '穿过砖墙和木雕门廊，找一家老茶馆吃馕喝茶。'],
  ['altay', '阿勒泰', 'AAT', '山野', '喀纳斯湖', '到阿勒泰地区看喀纳斯湖，沿湖走进山林和蓝绿色水面。'],
  ['yining', '伊宁', 'YIN', '山野', '六星街', '走进六星街的蓝色木门和小巷，找家店尝手工冰淇淋。'],
  ['weihai', '威海', 'WEH', '海边', '刘公岛', '乘船去刘公岛，再沿威海湾散步。'],
  ['enshi', '恩施', 'ENH', '山野', '恩施大峡谷', '沿峡谷栈道看石峰和峭壁，晴天能望见对面的山脊。'],
  ['zhoushan', '舟山', 'HSN', '海边', '普陀山 · 普济寺', '到普陀山走进普济寺，看林荫里的殿宇。'],
];

export const destinations = entries.map(([id, city, airport, tag, landmark, caption, hasPhoto = false]) =>
  ({id, city, airport, tag, landmark, caption, photoSubject: photoSubjects[id] || landmark,
    hasPhoto: hasPhoto || Object.hasOwn(photoSubjects, id)}));

const international = [
  {id:'jeju', city:'济州岛', country:'韩国', airport:'CJU', airports:['CJU'],
    tag:'海边', landmark:'城山日出峰', caption:'沿海边走到城山日出峰，看火山口和海岸线。'},
  {id:'seoul', city:'首尔', country:'韩国', airport:'SEL', airports:['ICN', 'GMP'],
    tag:'城市', landmark:'景福宫 · 勤政殿', caption:'白天逛景福宫和北村，晚上去广藏市场吃小吃。'},
  {id:'cheongju', city:'清州', country:'韩国', airport:'CJJ', airports:['CJJ'],
    tag:'城市', landmark:'上党山城', caption:'沿着上党山城的城墙走一段，再逛寿岩谷和老城区。'},
  {id:'tokyo', city:'东京', country:'日本', airport:'TYO', airports:['HND', 'NRT'],
    tag:'城市', landmark:'东京晴空塔 · 隅田川', caption:'从浅草走到隅田川，等晴空塔亮灯。'},
  {id:'osaka', city:'大阪', country:'日本', airport:'OSA', airports:['KIX', 'ITM', 'UKB'],
    tag:'美食', landmark:'大阪城天守阁', caption:'白天绕大阪城散步，晚上去道顿堀吃章鱼烧。'},
  {id:'kota-kinabalu', city:'亚庇', country:'马来西亚', airport:'BKI', airports:['BKI'],
    tag:'海边', landmark:'丹绒亚路海滩日落', caption:'傍晚去丹绒亚路海滩看晚霞，第二天沿亚庇海滨散步。'},
];

destinations.push(...international.map(city => ({...city,
  photoSubject:photoSubjects[city.id] ?? city.landmark, hasPhoto:Object.hasOwn(photoSubjects, city.id)})));

destinations.push(...asiaCities);
export const internationalAirports = Object.fromEntries([...international,...asiaCities].map(({city, airports}) => [city, airports]));
