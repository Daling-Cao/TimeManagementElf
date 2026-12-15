// 小白猫各姿势的骨骼定义（坐标是原图像素，原图 362×362，猫朝右）。
// 这一步以后由“标关节”界面 / AI 自动标注产生；原型里先手工标。

export const STAND = {
  source: { file: '向右走.gif', frame: 0 },
  cell: 4,
  blend: 10,
  rootPivot: [178, 298], // 脚底中间：整体缩放、旋转都以这里为支点
  parts: [
    { id: 'legBF', z: 0 },
    { id: 'legFF', z: 0 },
    { id: 'tail', z: 1 },
    { id: 'body', z: 2 },
    { id: 'legBN', z: 3 },
    { id: 'legFN', z: 3 },
    {
      id: 'head',
      z: 4,
      // 头（含耳朵）的轮廓：头盖在身体上，用区域切比“离骨头最近”准
      region: [
        [170, 96], [196, 60], [226, 90], [242, 96], [270, 96], [292, 60], [322, 90], [324, 140],
        [336, 158], [332, 204], [302, 216], [262, 226], [225, 224], [188, 216], [163, 198], [156, 165], [160, 128],
      ],
    },
  ],
  bones: [
    { id: 'root', parent: null, head: [172, 236], tail: [172, 210], part: 'body', pixels: false },
    { id: 'hips', parent: 'root', head: [172, 236], tail: [116, 228], part: 'body' },
    { id: 'chest', parent: 'root', head: [172, 236], tail: [226, 232], part: 'body' },
    { id: 'head', parent: 'chest', head: [214, 216], tail: [250, 112], part: 'head' },
    { id: 'tail1', parent: 'hips', head: [122, 208], tail: [101, 172], part: 'tail' },
    { id: 'tail2', parent: 'tail1', head: [101, 172], tail: [95, 136], part: 'tail' },
    { id: 'tail3', parent: 'tail2', head: [95, 136], tail: [96, 108], part: 'tail' },
    { id: 'legBN', parent: 'hips', head: [122, 242], tail: [117, 274], part: 'legBN' },
    { id: 'pawBN', parent: 'legBN', head: [117, 274], tail: [115, 296], part: 'legBN' },
    { id: 'legBF', parent: 'hips', head: [150, 246], tail: [152, 278], part: 'legBF' },
    { id: 'pawBF', parent: 'legBF', head: [152, 278], tail: [153, 296], part: 'legBF' },
    { id: 'legFN', parent: 'chest', head: [200, 246], tail: [200, 276], part: 'legFN' },
    { id: 'pawFN', parent: 'legFN', head: [200, 276], tail: [200, 296], part: 'legFN' },
    { id: 'legFF', parent: 'chest', head: [233, 246], tail: [235, 268], part: 'legFF' },
    { id: 'pawFF', parent: 'legFF', head: [235, 268], tail: [236, 284], part: 'legFF' },
  ],
};

// 坐姿：正面坐着（418×418）。头绕脖子转 = 歪头。
export const SIT = {
  source: { file: '坐着.gif', frame: 0 },
  cell: 4,
  blend: 10,
  rootPivot: [200, 360],
  parts: [
    // 尾巴紧贴着身体右边，用轮廓切，不然身体右半边会被算成尾巴
    { id: 'tail', z: 1, region: [[278, 352], [280, 262], [300, 248], [346, 248], [368, 264], [364, 302], [342, 348], [300, 356]] },
    { id: 'body', z: 2 },
    {
      id: 'head',
      z: 3,
      region: [
        [94, 60], [134, 54], [182, 86], [250, 86], [290, 56], [334, 60], [336, 150], [322, 168],
        [330, 202], [308, 228], [272, 242], [200, 248], [138, 242], [102, 218], [88, 200], [92, 150], [86, 120],
      ],
    },
  ],
  bones: [
    { id: 'root', parent: null, head: [200, 345], tail: [200, 300], part: 'body', pixels: false },
    { id: 'body', parent: 'root', head: [200, 345], tail: [200, 248], part: 'body' },
    { id: 'head', parent: 'body', head: [205, 240], tail: [205, 110], part: 'head' },
    { id: 'tail1', parent: 'body', head: [272, 335], tail: [300, 305], part: 'tail' },
    { id: 'tail2', parent: 'tail1', head: [300, 305], tail: [328, 280], part: 'tail' },
    { id: 'tail3', parent: 'tail2', head: [328, 280], tail: [348, 262], part: 'tail' },
  ],
};

// 睡姿：趴着睡、尾巴卷在右边（438×439）。
export const SLEEP = {
  source: { file: '睡觉.gif', frame: 0 },
  cell: 4,
  blend: 10,
  rootPivot: [220, 378],
  parts: [
    { id: 'body', z: 1 },
    // 耳朵排在头前面判断（区域按 z 从小到大找第一个包含像素的）
    { id: 'earL', z: 2, region: [[66, 212], [126, 210], [150, 250], [136, 282], [96, 288], [66, 270]] },
    { id: 'earR', z: 2, region: [[222, 210], [272, 210], [280, 262], [262, 286], [228, 276]] },
    { id: 'head', z: 3, region: [[66, 270], [96, 288], [136, 282], [150, 250], [222, 250], [228, 276], [262, 286], [284, 300], [276, 346], [244, 352], [82, 352], [62, 320]] },
  ],
  bones: [
    { id: 'root', parent: null, head: [220, 378], tail: [220, 340], part: 'body', pixels: false },
    { id: 'body', parent: 'root', head: [240, 365], tail: [340, 300], part: 'body' },
    { id: 'head', parent: 'body', head: [175, 350], tail: [175, 262], part: 'head' },
    { id: 'earL', parent: 'head', head: [104, 258], tail: [98, 220], part: 'earL' },
    { id: 'earR', parent: 'head', head: [250, 260], tail: [252, 220], part: 'earR' },
  ],
};
