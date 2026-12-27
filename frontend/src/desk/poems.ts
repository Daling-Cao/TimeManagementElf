// 台历上的诗：都是公版古诗，每首四句，按季节分组。
import type { Season } from './daily';

export interface Poem {
  season: Season;
  title: string;
  dynasty: string;
  author: string;
  lines: [string, string, string, string];
}

export const POEMS: readonly Poem[] = [
  { season: 'spring', title: '春晓', dynasty: '唐', author: '孟浩然', lines: ['春眠不觉晓', '处处闻啼鸟', '夜来风雨声', '花落知多少'] },
  { season: 'spring', title: '绝句', dynasty: '唐', author: '杜甫', lines: ['两个黄鹂鸣翠柳', '一行白鹭上青天', '窗含西岭千秋雪', '门泊东吴万里船'] },
  { season: 'spring', title: '咏柳', dynasty: '唐', author: '贺知章', lines: ['碧玉妆成一树高', '万条垂下绿丝绦', '不知细叶谁裁出', '二月春风似剪刀'] },
  { season: 'spring', title: '早春呈水部张十八员外', dynasty: '唐', author: '韩愈', lines: ['天街小雨润如酥', '草色遥看近却无', '最是一年春好处', '绝胜烟柳满皇都'] },
  { season: 'spring', title: '春日', dynasty: '宋', author: '朱熹', lines: ['胜日寻芳泗水滨', '无边光景一时新', '等闲识得东风面', '万紫千红总是春'] },
  { season: 'spring', title: '游园不值', dynasty: '宋', author: '叶绍翁', lines: ['应怜屐齿印苍苔', '小扣柴扉久不开', '春色满园关不住', '一枝红杏出墙来'] },
  { season: 'spring', title: '惠崇春江晚景', dynasty: '宋', author: '苏轼', lines: ['竹外桃花三两枝', '春江水暖鸭先知', '蒌蒿满地芦芽短', '正是河豚欲上时'] },
  { season: 'spring', title: '绝句', dynasty: '唐', author: '杜甫', lines: ['迟日江山丽', '春风花草香', '泥融飞燕子', '沙暖睡鸳鸯'] },
  { season: 'spring', title: '鸟鸣涧', dynasty: '唐', author: '王维', lines: ['人闲桂花落', '夜静春山空', '月出惊山鸟', '时鸣春涧中'] },
  { season: 'spring', title: '泊船瓜洲', dynasty: '宋', author: '王安石', lines: ['京口瓜洲一水间', '钟山只隔数重山', '春风又绿江南岸', '明月何时照我还'] },
  { season: 'spring', title: '题都城南庄', dynasty: '唐', author: '崔护', lines: ['去年今日此门中', '人面桃花相映红', '人面不知何处去', '桃花依旧笑春风'] },
  { season: 'spring', title: '村居', dynasty: '清', author: '高鼎', lines: ['草长莺飞二月天', '拂堤杨柳醉春烟', '儿童散学归来早', '忙趁东风放纸鸢'] },
  { season: 'summer', title: '小池', dynasty: '宋', author: '杨万里', lines: ['泉眼无声惜细流', '树阴照水爱晴柔', '小荷才露尖尖角', '早有蜻蜓立上头'] },
  { season: 'summer', title: '晓出净慈寺送林子方', dynasty: '宋', author: '杨万里', lines: ['毕竟西湖六月中', '风光不与四时同', '接天莲叶无穷碧', '映日荷花别样红'] },
  { season: 'summer', title: '山亭夏日', dynasty: '唐', author: '高骈', lines: ['绿树阴浓夏日长', '楼台倒影入池塘', '水精帘动微风起', '满架蔷薇一院香'] },
  { season: 'summer', title: '六月二十七日望湖楼醉书', dynasty: '宋', author: '苏轼', lines: ['黑云翻墨未遮山', '白雨跳珠乱入船', '卷地风来忽吹散', '望湖楼下水如天'] },
  { season: 'summer', title: '约客', dynasty: '宋', author: '赵师秀', lines: ['黄梅时节家家雨', '青草池塘处处蛙', '有约不来过夜半', '闲敲棋子落灯花'] },
  { season: 'summer', title: '三衢道中', dynasty: '宋', author: '曾几', lines: ['梅子黄时日日晴', '小溪泛尽却山行', '绿阴不减来时路', '添得黄鹂四五声'] },
  { season: 'summer', title: '采莲曲', dynasty: '唐', author: '王昌龄', lines: ['荷叶罗裙一色裁', '芙蓉向脸两边开', '乱入池中看不见', '闻歌始觉有人来'] },
  { season: 'summer', title: '竹里馆', dynasty: '唐', author: '王维', lines: ['独坐幽篁里', '弹琴复长啸', '深林人不知', '明月来相照'] },
  { season: 'summer', title: '池上', dynasty: '唐', author: '白居易', lines: ['小娃撑小艇', '偷采白莲回', '不解藏踪迹', '浮萍一道开'] },
  { season: 'summer', title: '客中初夏', dynasty: '宋', author: '司马光', lines: ['四月清和雨乍晴', '南山当户转分明', '更无柳絮因风起', '惟有葵花向日倾'] },
  { season: 'summer', title: '饮湖上初晴后雨', dynasty: '宋', author: '苏轼', lines: ['水光潋滟晴方好', '山色空蒙雨亦奇', '欲把西湖比西子', '淡妆浓抹总相宜'] },
  { season: 'summer', title: '闲居初夏午睡起', dynasty: '宋', author: '杨万里', lines: ['梅子留酸软齿牙', '芭蕉分绿与窗纱', '日长睡起无情思', '闲看儿童捉柳花'] },
  { season: 'autumn', title: '山行', dynasty: '唐', author: '杜牧', lines: ['远上寒山石径斜', '白云生处有人家', '停车坐爱枫林晚', '霜叶红于二月花'] },
  { season: 'autumn', title: '秋夕', dynasty: '唐', author: '杜牧', lines: ['银烛秋光冷画屏', '轻罗小扇扑流萤', '天阶夜色凉如水', '卧看牵牛织女星'] },
  { season: 'autumn', title: '枫桥夜泊', dynasty: '唐', author: '张继', lines: ['月落乌啼霜满天', '江枫渔火对愁眠', '姑苏城外寒山寺', '夜半钟声到客船'] },
  { season: 'autumn', title: '秋词', dynasty: '唐', author: '刘禹锡', lines: ['自古逢秋悲寂寥', '我言秋日胜春朝', '晴空一鹤排云上', '便引诗情到碧霄'] },
  { season: 'autumn', title: '望洞庭', dynasty: '唐', author: '刘禹锡', lines: ['湖光秋月两相和', '潭面无风镜未磨', '遥望洞庭山水翠', '白银盘里一青螺'] },
  { season: 'autumn', title: '赠刘景文', dynasty: '宋', author: '苏轼', lines: ['荷尽已无擎雨盖', '菊残犹有傲霜枝', '一年好景君须记', '最是橙黄橘绿时'] },
  { season: 'autumn', title: '九月九日忆山东兄弟', dynasty: '唐', author: '王维', lines: ['独在异乡为异客', '每逢佳节倍思亲', '遥知兄弟登高处', '遍插茱萸少一人'] },
  { season: 'autumn', title: '菊花', dynasty: '唐', author: '元稹', lines: ['秋丛绕舍似陶家', '遍绕篱边日渐斜', '不是花中偏爱菊', '此花开尽更无花'] },
  { season: 'autumn', title: '静夜思', dynasty: '唐', author: '李白', lines: ['床前明月光', '疑是地上霜', '举头望明月', '低头思故乡'] },
  { season: 'autumn', title: '暮江吟', dynasty: '唐', author: '白居易', lines: ['一道残阳铺水中', '半江瑟瑟半江红', '可怜九月初三夜', '露似真珠月似弓'] },
  { season: 'autumn', title: '峨眉山月歌', dynasty: '唐', author: '李白', lines: ['峨眉山月半轮秋', '影入平羌江水流', '夜发清溪向三峡', '思君不见下渝州'] },
  { season: 'autumn', title: '十五夜望月', dynasty: '唐', author: '王建', lines: ['中庭地白树栖鸦', '冷露无声湿桂花', '今夜月明人尽望', '不知秋思落谁家'] },
  { season: 'winter', title: '江雪', dynasty: '唐', author: '柳宗元', lines: ['千山鸟飞绝', '万径人踪灭', '孤舟蓑笠翁', '独钓寒江雪'] },
  { season: 'winter', title: '梅花', dynasty: '宋', author: '王安石', lines: ['墙角数枝梅', '凌寒独自开', '遥知不是雪', '为有暗香来'] },
  { season: 'winter', title: '问刘十九', dynasty: '唐', author: '白居易', lines: ['绿蚁新醅酒', '红泥小火炉', '晚来天欲雪', '能饮一杯无'] },
  { season: 'winter', title: '逢雪宿芙蓉山主人', dynasty: '唐', author: '刘长卿', lines: ['日暮苍山远', '天寒白屋贫', '柴门闻犬吠', '风雪夜归人'] },
  { season: 'winter', title: '寒夜', dynasty: '宋', author: '杜耒', lines: ['寒夜客来茶当酒', '竹炉汤沸火初红', '寻常一样窗前月', '才有梅花便不同'] },
  { season: 'winter', title: '雪梅', dynasty: '宋', author: '卢钺', lines: ['梅雪争春未肯降', '骚人阁笔费评章', '梅须逊雪三分白', '雪却输梅一段香'] },
  { season: 'winter', title: '别董大', dynasty: '唐', author: '高适', lines: ['千里黄云白日曛', '北风吹雁雪纷纷', '莫愁前路无知己', '天下谁人不识君'] },
  { season: 'winter', title: '元日', dynasty: '宋', author: '王安石', lines: ['爆竹声中一岁除', '春风送暖入屠苏', '千门万户曈曈日', '总把新桃换旧符'] },
  { season: 'winter', title: '墨梅', dynasty: '元', author: '王冕', lines: ['我家洗砚池头树', '朵朵花开淡墨痕', '不要人夸好颜色', '只留清气满乾坤'] },
  { season: 'winter', title: '夜雪', dynasty: '唐', author: '白居易', lines: ['已讶衾枕冷', '复见窗户明', '夜深知雪重', '时闻折竹声'] },
  { season: 'winter', title: '终南望余雪', dynasty: '唐', author: '祖咏', lines: ['终南阴岭秀', '积雪浮云端', '林表明霁色', '城中增暮寒'] },
  { season: 'winter', title: '除夜作', dynasty: '唐', author: '高适', lines: ['旅馆寒灯独不眠', '客心何事转凄然', '故乡今夜思千里', '霜鬓明朝又一年'] },
];
